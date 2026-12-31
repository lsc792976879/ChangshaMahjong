// 澧县狂欢麻将 · 联机服务器（零依赖：node:http + SSE + POST + UDP 局域网发现）
// 用法：node server/mj_server.mjs [--port 8788] [--udp 8789] [--dir client/dist]
// 协议：POST /api  {t:'create'|'join'|'ready'|'start'|'act'|'sync'|'leave'|'add_bot'|'remove_bot', ...}
//       GET  /events?token=...   SSE 推送 {t:'room'|'round'|'act'|'error'}
//       UDP  8789 收到 MJ_DISCOVER -> 回复 MJ_SERVER <port>
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import dgram from 'node:dgram';
import os from 'node:os';
import { fileURLToPath } from 'node:url';
import { Game, DEFAULT_RULES } from '../client/js/game.js';
import {openingTiles} from '../client/js/rules.js';
import {tileCallMs} from '../client/js/callTiming.js';
import { viewFor } from './table_view.mjs';
import { botClaim, botDecision, BOT_TURN_MS } from '../client/js/bots.js';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const args = process.argv.slice(2);
const argv = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const PORT = Number(argv('port', 8788));
const UDP_PORT = Number(argv('udp', 8789));
const ROOT = path.resolve(argv('dir', path.join(HERE, '..', 'client', 'dist')));
const LOG_DIR = path.resolve(argv('logs', path.join(HERE, 'logs')));
const HOST = argv('host', '0.0.0.0');
try { fs.mkdirSync(LOG_DIR, { recursive: true }); } catch { /* ignore */ }

const rooms = new Map();          // code -> room
import {communityService} from './community.mjs';
import {attachVoice} from './voice.mjs';
const tokenRoom = new Map();      // token -> {code, seat}

import {updateLifetime,removeRoom} from './room_lifetime.mjs';
import {pollChannel} from './transport.mjs';
import {beginFlip,flipMove,otherWinWindow,resolveOtherWins} from './flip.mjs';
import {extensionView,endExtension,extendMatch} from './extension.mjs';
import {dissolveVote,voting,stopVote} from './dissolve.mjs';
import {watchRoom,revokeView,audience,seatAudience,MAX_WATCHERS,keepHost,enterAudience,audienceHost} from './watch.mjs';
import {isArchiveRequest,webAccess} from './webAccess.mjs';
import {startPublic} from './public.mjs';
import {backgroundReview} from './moment_worker.mjs';
import {archive} from './archive.mjs';
import {practiceWall,HU_TYPES} from '../client/js/logic3d.js';
import {release,releaseFor,versionGate} from './app_version.mjs';
import {webDownloads,entryPage} from './downloads.mjs';
const downloads=webDownloads(ROOT,rooms,release.latest);
import {feedbackQueue} from './feedback.mjs';
const records=archive(LOG_DIR);
let tickets;
const community=communityService(LOG_DIR,rooms,tokenRoom,records.media);
const town=args.includes('--town-preview')&&HOST==='127.0.0.1'&&args.includes('--logs')&&
  !Number(argv('lan',0))&&!Number(argv('web',0))?
  (await import('../tools/town/demo.mjs')).townDemo(path.join(LOG_DIR,'town-preview.sqlite')):null;
const authorize=webAccess({community,rooms,tokenRoom});
const MIME = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.wav': 'audio/wav', '.mp3':'audio/mpeg', '.webp':'image/webp', '.jpg':'image/jpeg',
  '.json': 'application/json; charset=utf-8', '.svg': 'image/svg+xml',
};

const rid = (n) => crypto.randomBytes(n).toString('hex');
const newCode = () => {
  let c;
  do { c = String(1000 + Math.floor(Math.random() * 9000)); } while (rooms.has(c));
  return c;
};

function send(res, code, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(code, { 'Content-Type': MIME['.json'],'Cache-Control':'no-store' });
  res.end(body);
}

// ------------------------------------------------------------------ 房间
function makeRoom(cfg) {
  const room = {
    code: newCode(), createdAt:Date.now(), cfg: { ...cfg }, seats: [], game: null, round: null,
    actions: [], phase: 'waiting', timer: null, streams: new Map(), pending: null,
  };
  rooms.set(room.code, room);
  return room;
}

const isAutoSeat = (room, seat) => {
  const s = room.seats[seat];
  // 单机真人始终自己决策，即使恢复时座位上还带着旧的托管标记。
  return !s || !!s.bot || (!room.solo && s.auto === true);
};

function seatView(room) {
  return {
    code: room.code, createdAt:room.createdAt, phase: room.phase,watchers:audience(room),extension:extensionView(room),
    cfg: room.cfg,
    seats: room.seats.map((s, i) => (s ? {
      name: s.name, uid:s.uid, avatar:s.avatar,watch:s.watch!==false, ready: !!s.ready, online: s.online, bot: !!s.bot, host: !!s.host,
    } : null)),
    roundNo: room.round ? room.round.roundNo : 0,
    mySeat: null,
  };
}

function broadcast(room, type, payload, exceptToken) {
  for (const [token, res] of room.streams) {
    if (token === exceptToken) continue;
    if (res.table3d && (type==='act'||type==='round')) continue;
    push(res, type, payload);
  }
}

function push(res, type, payload) {
  try { res.write(`data: ${JSON.stringify({ t: type, ...payload })}\n\n`); } catch { /* 流已断 */ }
}

function roundMsg(room) {
  return {
    seed: room.round.seed, dealer: room.round.dealer,
    roundNo: room.round.roundNo, rules: room.round.rules,
    actions: room.actions, scores:room.round.scores,
  };
}

// Only the seed and confirmations survive a restart. Never broadcast the next game.
const previewCache=new WeakMap();
function confirmed(room){
  return room.seats.map((s,i)=>!!(s?.bot||room.round.upcoming?.ready[i]));
}
function privateHand(room,i){
  const plan=room.round.upcoming;
  let game=previewCache.get(plan);
  if(!game){
    game=newGame({seed:plan.seed,dealer:room.game.nextDealer,rules:{...room.round.rules,dealHu:false}});
    previewCache.set(plan,game);
  }
  return {hand:game.players[i].hand,dealTiles:openingTiles(game,i),dealer:game.dealer,wallSide:game.wallSide,
    extra:i===game.dealer?game.dealExtra:null};
}
function roomMsg(room, token) {
  const v = seatView(room);
  const i = room.seats.findIndex((s) => s && s.token === token);
  v.mySeat = i >= 0 ? i : null;
  if(i>=0)v.prayCooldown=prayerStatus(room.seats[i].uid);
  if(i>=0&&room.dissolve)v.dissolve={...room.dissolve,remaining:Math.max(0,room.dissolve.until-Date.now())};
  const round=room.round,ids=round?.extensionUnlocks?.[i];
  if(i>=0&&room.phase==='settle'){
    v.repeats=round?.repeats;
    if(room.privateTable&&!room.seats[i].bot&&round?.upcoming){
      const ready=confirmed(room);
      v.continuation={roundNo:round.roundNo,ready,preview:ready[i]?privateHand(room,i):undefined};
    }
  }
  if(ids?.length&&round.users[i]===room.seats[i]?.uid&&!room.seats[i].bot)
    v.extensionAwards={game:round.id,ids};
  return v;
}

function checkLifetime(room){
  const now=Date.now();
  if(voting(room)&&now>=room.dissolve.until){
    stopVote(room,'timeout',now);
    resumeAfterVote(room);
  }
  // A join without an event stream must not keep a room alive forever.
  for(const s of room.seats){
    if(!s||s.bot||!s.online||room.streams.has(s.token))continue;
    s.joinedAt??=now;
    if(now-s.joinedAt>=30000){s.online=false;if(room.privateTable&&room.phase==='waiting')s.ready=false;}
  }
  const state=updateLifetime(room,now);
  if(state.expired)removeRoom(room,rooms,tokenRoom,records);
  else if(state.changed)records.checkpoint(room);
}
function broadcastRoom(room) {
  checkLifetime(room);
  for (const [token, res] of room.streams) push(res, 'room', roomMsg(room, token));
}

// ------------------------------------------------------------------ 引擎驱动
import {handPeek,peekBlocks,cancelPeek,notePeekDiscard} from './handPeek.mjs';
function newGame(round) {
  const g = new Game({ rules: {lockAfterGang:false,...round.rules}, seed: round.seed, dealer: round.dealer });
  g._replay = true;            // 服务器自己跑牌，不记录 intent
  g.start(round.practice?{wallTiles:practiceWall(g,round.practice)}:{});
  g.players.forEach((p,i)=>p.score+=round.scores?.[i]||0);
  g._replay = false;
  return g;
}

function applyIntent(g, it) {
  const fn = g[it.op];
  if (typeof fn !== 'function') throw new Error(`未知操作 ${it.op}`);
  g._replay = true;
  try { fn.apply(g, it.args || []); } finally { g._replay = false; }
}

/** 执行一个意图，写入 actions 并广播（顺序严格单调） */
function runAction(room, seat, op, argsArr = [], manual=false) {
  const it = { op, args: argsArr };
  const g=room.game,context=g.actionContext(op,argsArr);
  const at=Date.now();
  applyIntent(g, it);
  if(op==='discard')notePeekDiscard(room.round,seat,g.log.length-1,at);
  room.actions.push({...context,seat:seat??context.seat,a:it,responses:g.responses.splice(0),
    ...(op==='discard'?{manual}: {})});
  broadcast(room, 'act', { seat, a: it, seq: room.actions.length,roundNo:room.round.roundNo });
  return it;
}

function clearTimer(room) { clearTimeout(room.idleWarning); if (room.timer) { clearTimeout(room.timer); room.timer = null; } }

function resumeAfterVote(room){
  if(room.phase==='playing')drive(room);
  else records.checkpoint(room);
  broadcastRoom(room);
}

function finishRound(room) {
  endExtension(room,'expired');
  clearTimer(room);
  room.phase = 'settle';
  room.watchers?.clear();
  keepHost(room);
  room.pending = null;
  records.checkpoint(room);
  saveRoundLog(room);
  broadcastRoom(room);
  if(room.round.humanOnly){
    const {game,round,actions}=room;
    setImmediate(async()=>{
      try{
        const result=await backgroundReview({game,round,actions});
        if(room.round===round&&room.phase==='settle'&&rooms.get(room.code)===room){
          Object.assign(round,result);
          broadcast(room,'highlights',{gameId:round.id,...result});
        }
        records.saveHighlights(round.id,result);
      }catch(e){console.warn('亮点复盘已跳过',round.roundNo,e.message);}
    });
  }
}

function saveRoundLog(room) {
  const g = room.game;
  if (!g || !room.round || room.round._logged) return;
  room.round._logged = true;
  try {
    const now = new Date();
    const stamp = now.toISOString().replace(/[:.]/g, '-');
    const info = {
      gameId:room.round.id,time: now.toISOString(),
      code: room.code,
      roundNo: room.round.roundNo,
      version:2,wallTiles:g.wall.tiles,rolls:g.rolls,startScores:room.round.scores,
      scoresBefore:room.round.scores,
      seed: room.round.seed,
      dealer: room.round.dealer,
      rules: room.round.rules,
      seats: room.seats.map((s, i) => (s ? { seat: i, name: s.name, bot: !!s.bot, host: !!s.host } : { seat: i, empty: true })),
      actions: room.actions,
      players: g.players.map((p) => ({
        seat: p.seat, name: p.name, score: p.score, total: p.total,
        hand: p.hand, melds: p.melds, discards: p.discards,
      })),
      log: g.log,
      snapshot: typeof g.snapshot === 'function' ? g.snapshot() : null,
    };
    const base = `round-${room.code}-${room.round.roundNo}-${stamp}`;
    fs.writeFileSync(path.join(LOG_DIR, base + '.json'), JSON.stringify(info, null, 2), 'utf8');
    const wins = (g.log || []).filter((e) => e.ev === 'win').map((e) => `seat${e.seat}+${e.x}`).join(',');
    const line = JSON.stringify({
      gameId:room.round.id,time: now.toISOString(), code: room.code, roundNo: room.round.roundNo,
      seed: room.round.seed, dealer: room.round.dealer,
      scores: g.players.map((p) => p.score), wins, file: base + '.json',
    });
    fs.appendFileSync(path.join(LOG_DIR, 'rounds.log'), line + '\n', 'utf8');
  } catch (e) { console.error('[mj] 保存日志失败', e); }
}

// ---------------- 认领决策
const claimRank = { hu: 0, gang: 1, bu: 2, peng: 3, chi: 4 };

function resolveClaimDecisions(room, picks) {
  const g = room.game;
  const hus = [...new Set(picks.filter((c) => c.kind === 'hu').map((c) => c.seat))];
  if (hus.length) { runAction(room, null, 'doMultiWin', [hus]); return; }
  if (!picks.length) { runAction(room, null, 'passClaims', []); return; }
  const last = g.lastDiscarder ?? 0;
  const seats = g.rules.seats;
  const order = (s) => (s - (last + 1) + seats) % seats;
  const sorted = picks.slice().sort((a, b) => (claimRank[a.kind] - claimRank[b.kind]) || (order(a.seat) - order(b.seat)));
  const best = sorted[0];
  runAction(room, best.seat, 'doClaim', [best.seat, best.kind, best.tiles || null]);
}

function prepareClaim(room) {
  const g = room.game;
  const at=room.privateTable?Date.now()+tileCallMs(g.lastDiscard):0;
  const claims = g.claimers();
  if (!claims.length) { runAction(room, null, 'passClaims', []); return true; }
  const bySeat = new Map();
  for (const c of claims) {
    if (!bySeat.has(c.seat)) bySeat.set(c.seat, []);
    bySeat.get(c.seat).push(c);
  }
  const botPicks = [];
  const waiting = new Set();
  for (const [s] of bySeat) {
    if (isAutoSeat(room, s)) { const c = botClaim(g, s); g.respond(s,c,'bot');if (c) botPicks.push(c); }
    else waiting.add(s);
  }
  // 所有人先看到出牌。报牌期间不下发选项，也不接受提前操作。
  // 真人响应限时从选项开放时开始，机器人全过不需要等待。
  const next=waiting.size?{kind:'CLAIM',optsBySeat:bySeat,botPicks,waiting,decisions:new Map()}:null;
  if(at && (next||botPicks.length)){
    room.pending={kind:'CLAIM_DELAY',at,next,picks:botPicks};
    return false;
  }
  if(next){room.pending=next;return false;}
  resolveClaimDecisions(room,botPicks);
  return true;
}

// ---------------- 开杠亮墩认领
function resolveRevealClaimDecisions(room, picks) {
  const g = room.game;
  const claims = g.revealClaims();
  for (const c of claims) {
    const hit = picks.find((p) => p.seat === c.seat && p.kind === c.kind && p.tile === c.tile
      && (c.kind !== 'chi' || JSON.stringify(p.tiles || null) === JSON.stringify(c.tiles || null)));
    if (hit) { runAction(room, c.seat, 'doRevealClaim', [c.seat, c.kind, c.tile, c.tiles || null]); return; }
  }
  runAction(room, null, 'passReveal', []);
}

function prepareReveal(room,continuation=null) {
  const g = room.game;
  const owner = g.current;
  const stage = g.revealStage || 'owner_hu';
  if (stage === 'owner_hu') {
    const tile = g.revealOwnerHuTile();
    if (tile == null) { runAction(room, null, 'revealNextStage', []); return true; }
    if (isAutoSeat(room, owner)) { runAction(room, owner, 'doRevealOwnerWin', [tile]); return true; }
    room.pending = { kind: 'REVEAL_OWNER', owner, tile, allowedContinue: g.revealClaims().filter((c) => c.seat === owner && c.kind === 'continue_gang') };
    return false;
  }
  if (stage === 'other_hu') {
    const pending=otherWinWindow(g,s=>isAutoSeat(room,s),continuation);
    if(!pending.waiting.size){runAction(room,...resolveOtherWins(pending));return true;}
    room.pending=pending;
    return false;
  }
  const claims = g.revealClaims();
  if (!claims.length) { runAction(room, null, 'passReveal', []); return true; }
  const bySeat = new Map();
  for (const c of claims) {
    if (!bySeat.has(c.seat)) bySeat.set(c.seat, []);
    bySeat.get(c.seat).push(c);
  }
  const botPicks = [];
  const waiting = new Set();
  for (const [s, opts] of bySeat) {
    if (isAutoSeat(room, s)){
      const c=botClaim(g,s,opts);
      g.respond(s,c,'bot');
      if(c)botPicks.push(c);
    }
    else waiting.add(s);
  }
  if (!waiting.size) { resolveRevealClaimDecisions(room, botPicks); return true; }
  room.pending = { kind: 'REVEAL_CLAIMS', optsBySeat: bySeat, botPicks, waiting, decisions: new Map() };
  return false;
}

// ---------------- 抢杠
function prepareRobbing(room) {
  const g = room.game;
  const robbers = g.robbers();
  if (!robbers.length) { runAction(room, null, 'resolveRobbing', [null]); return true; }
  for(const s of robbers)if(isAutoSeat(room,s))g.respond(s,{kind:'hu'},'bot');
  const humanRobbers = robbers.filter((s) => !isAutoSeat(room, s));
  if (!humanRobbers.length) { runAction(room, robbers[0], 'resolveRobbing', [robbers[0]]); return true; }
  room.pending = { kind: 'ROBBING', robbers, waiting: new Set(humanRobbers), decisions: new Map() };
  return false;
}

function resolveRobbingPending(room, p) {
  const chosen = p.robbers.find((s) => (isAutoSeat(room, s) ? true : p.decisions.get(s) === true));
  runAction(room, chosen ?? null, 'resolveRobbing', [chosen ?? null]);
}

// ---------------- 海底
function prepareSea(room) {
  const g = room.game;
  const asker = g.seaAsker();
  if (asker == null) { runAction(room, null, 'seaPass', []); return true; }
  const avail = g.seaAvailable(asker) || [];
  if (isAutoSeat(room, asker)) {
    if (avail.includes('sea_take')) runAction(room, asker, 'seaTake', []);
    else runAction(room, asker, 'seaPass', []);
    return true;
  }
  if (!avail.includes('sea_take')) { runAction(room, asker, 'seaPass', []); return true; }
  room.pending = { kind: 'SEA', asker };
  return false;
}

function botTurn(room,seat,timeout=false){
  const {op,args}=botDecision(room.game,seat,{timeout,blocked:room.round.peeked?.[seat]!=null});
  runAction(room,seat,op,args);
  if(timeout){
    room.actions.at(-1).timeout=true;
    push(room.streams.get(room.seats[seat].token),'idleMove',{op});
  }
}

/** 自动推进：机器人行动、无人认领跳过、无人类可决策的阶段切换 */
function sendViews(room) {
  if(!room.game)return;
  for(const [token,res] of room.streams){
    const seat=tokenRoom.get(token)?.seat;
    if(res.table3d && seat!=null)push(res,'table',viewFor(room,seat));
  }
}
function drive(room) {
  advanceRoom(room);
  if(room.phase==='playing')records.checkpoint(room);
  sendViews(room);
}
function advanceRoom(room) {
  clearTimer(room);
  if(voting(room))return;
  const g = room.game;
  if (!g || room.phase !== 'playing') return;
  if(!room.seats.some(s=>s&&!s.bot&&s.online))return;
  for (let guard = 0; guard < 2000; guard++) {
    if (g.phase === 'SETTLE') { finishRound(room); return; }
    if (room.pending) { armTimer(room); return; }
    // 中途四喜只暂停操作，不重新结算。
    const mid=g.log.at(-1);
    if(room.privateTable&&room.cfg.openingDice&&mid?.ev==='an_gang'&&mid.dice?.length&&room.round.midBirdAt!==g.log.length){
      room.round.midBirdAt=g.log.length;
      room.pending={kind:'OPENING',index:-1,owner:mid.seat,rolling:true,at:Date.now()+3800*Math.ceil(mid.dice.length/2)};
      armTimer(room);return;
    }
    if (g.phase === 'TURN') {
      if (isAutoSeat(room, g.current)) {
        if(!room.privateTable){botTurn(room,g.current);continue;}
        const seat=g.current,seq=room.actions.length;
        room.timer=setTimeout(()=>{
          room.timer=null;
          if(room.game!==g||room.phase!=='playing'||g.current!==seat||room.actions.length!==seq)return;
          if(isAutoSeat(room,seat))botTurn(room,seat);
          drive(room);
        },BOT_TURN_MS+Math.max(0,(room.round.dealUntil||0)-Date.now()));
        return;
      }
      armTimer(room); return;
    }
    if (g.phase === 'CLAIM') { if (prepareClaim(room)) continue; armTimer(room); return; }
    if (g.phase === 'REVEAL_CLAIM') { if(beginFlip(room)){armTimer(room);return;} if (prepareReveal(room)) continue; armTimer(room); return; }
    if (g.phase === 'ROBBING') { if (prepareRobbing(room)) continue; armTimer(room); return; }
    if (g.phase === 'SEA') { if (prepareSea(room)) continue; armTimer(room); return; }
    break;
  }
  if (g.phase === 'SETTLE') finishRound(room);
  else armTimer(room);
}

// 起手胡在发牌时已按规则记账。倒牌和摇骰只推进演出，不再改分或重掷。
function openingStage(room,index=0,rolling=false){
  const events=room.game.log.filter(e=>e.ev==='deal_hu'&&!e.seq);
  const e=events[index];
  if(!e){room.pending=null;return;}
  const delay=rolling?Math.ceil(e.dice.length/2)*3800:950+(index?0:Math.max(0,(room.round.dealUntil||0)-Date.now()));
  room.pending={kind:'OPENING',index,owner:e.seat,rolling,at:Date.now()+delay};
}
function armTimer(room) {
  clearTimer(room);
  if(voting(room))return;
  const g = room.game;
  if (!g || room.phase !== 'playing') return;
  if(room.pending?.kind==='CLAIM_DELAY'){
    const p=room.pending;
    room.timer=setTimeout(()=>{
      if(room.pending!==p||room.game!==g||room.phase!=='playing'||g.phase!=='CLAIM'||voting(room))return;
      room.pending=p.next??null;
      if(!p.next)resolveClaimDecisions(room,p.picks);
      drive(room);
    },Math.max(0,p.at-Date.now()));
    return;
  }
  if(room.pending?.kind==='OPENING'){
    const p=room.pending;
    room.timer=setTimeout(()=>{
      if(room.pending!==p||room.game!==g||room.phase!=='playing')return;
      if(p.index===-1){room.pending=null;drive(room);return;}
      const hasDice=g.log.filter(e=>e.ev==='deal_hu'&&!e.seq)[p.index]?.dice?.length;
      const next=p.rolling||!hasDice;
      openingStage(room,p.index+Number(next),!next);
      drive(room);
    },Math.max(0,p.at-Date.now()));
    return;
  }
  if(room.pending?.kind==='FLIP'){
    const p=room.pending;
    room.timer=setTimeout(()=>{
      if(room.pending!==p)return;
      if(p.done&&Date.now()>=p.at)room.pending=null;
      else if(Date.now()>=p.at)flipMove(room,p.owner,'auto');
      drive(room);
    },Math.max(0,p.at-Date.now()));
    return;
  }
  if(room.solo)return;
  if (room.pending) {
    room.timer = setTimeout(() => {
      room.timer = null;
      try { timeoutPending(room); } catch (e) { console.error('timeout pending failed', e.message); }
    }, 12000);
    return;
  }
  if (g.phase === 'TURN' && !isAutoSeat(room, g.current)) {
    const seat=g.current;
    room.idleWarning=setTimeout(()=>{
      if(room.game===g&&g.phase==='TURN'&&g.current===seat)
        push(room.streams.get(room.seats[seat].token),'idleMove',{op:'warning'});
    },30000);
    room.timer = setTimeout(() => {
      room.timer = null;
      try { timeoutTurn(room); } catch (e) { console.error('timeout turn failed', e.message); }
    }, 35000);
  }
}

function timeoutTurn(room) {
  if (room.solo) return;
  const g = room.game;
  if (!g || room.phase !== 'playing' || g.phase !== 'TURN') return;
  const seat = g.current;
  if (isAutoSeat(room, seat)) { drive(room); return; }
  botTurn(room,seat,true);
  drive(room);
}

function timeoutPending(room) {
  if (room.solo) return;
  const p = room.pending;
  const g = room.game;
  if (!p || !g) { drive(room); return; }
  const k = p.kind;
  for(const s of p.waiting||[p.owner??p.asker])if(s!=null)g.respond(s,null,'timeout');
  room.pending = null;
  if (k === 'CLAIM') {
    const picks = p.botPicks.slice();
    for (const c of p.decisions.values()) if (c) picks.push(c);
    resolveClaimDecisions(room, picks);
  } else if (k === 'ROBBING') {
    for (const s of p.waiting) p.decisions.set(s, false);
    resolveRobbingPending(room, p);
  } else if (k === 'REVEAL_OWNER') {
    runAction(room, null, 'revealNextStage', []);
  } else if (k === 'REVEAL_OTHER') {
    runAction(room,...resolveOtherWins(p));
  } else if (k === 'REVEAL_CLAIMS') {
    const picks = p.botPicks.slice();
    for (const c of p.decisions.values()) if (c) picks.push(c);
    resolveRevealClaimDecisions(room, picks);
  } else if (k === 'SEA') {
    runAction(room, p.asker, 'seaPass', []);
  }
  drive(room);
}

function handlePendingAction(room, seat, it) {
  const p = room.pending;
  if (!p) return { ok: false, msg: '当前不需要操作' };
  const op = it.op;
  const a = it.args || [];
  const done = () => {
    if (room.pending && room.pending.waiting && room.pending.waiting.size === 0) {
      const q = room.pending;
      room.pending = null;
      if (q.kind === 'CLAIM') {
        const picks = q.botPicks.slice();
        for (const c of q.decisions.values()) if (c) picks.push(c);
        resolveClaimDecisions(room, picks);
      } else if (q.kind === 'ROBBING') {
        resolveRobbingPending(room, q);
      } else if (q.kind === 'REVEAL_OTHER') {
        runAction(room,...resolveOtherWins(q));
      } else if (q.kind === 'REVEAL_CLAIMS') {
        const picks = q.botPicks.slice();
        for (const c of q.decisions.values()) if (c) picks.push(c);
        resolveRevealClaimDecisions(room, picks);
      }
      drive(room);
    } else {
      records.checkpoint(room);
      sendViews(room);
    }
  };

  if (p.kind === 'CLAIM') {
    if (!p.waiting.has(seat)) return { ok: false, msg: '当前不需要你操作' };
    if (op === 'passClaims') {
      room.game.respond(seat,null);p.decisions.set(seat, null); p.waiting.delete(seat); done(); return { ok: true };
    }
    if (op !== 'doClaim' && op !== 'doMultiWin') return { ok: false, msg: '当前只能认领或过' };
    const opts = p.optsBySeat.get(seat) || [];
    let chosen = null;
    if (op === 'doMultiWin') {
      const h = opts.find((c) => c.kind === 'hu');
      if (!h) return { ok: false, msg: '不能胡' };
      chosen = h;
    } else {
      const kind = a[1];
      const tiles = a[2] || null;
      chosen = opts.find((c) => c.kind === kind
        && (c.kind !== 'chi' || JSON.stringify(c.tiles) === JSON.stringify(tiles)));
      if (!chosen) return { ok: false, msg: '不能这样认领' };
    }
    room.game.respond(seat,chosen);p.decisions.set(seat, chosen); p.waiting.delete(seat); done(); return { ok: true };
  }

  if (p.kind === 'ROBBING') {
    if (!p.waiting.has(seat)) return { ok: false, msg: '当前不需要你操作' };
    if (op !== 'resolveRobbing') return { ok: false, msg: '当前只能抢杠或过' };
    const r = a.length ? a[0] : null;
    const want = r === seat || r === true;
    room.game.respond(seat,want?{kind:'hu'}:null);p.decisions.set(seat, want); p.waiting.delete(seat); done(); return { ok: true };
  }

  if (p.kind === 'REVEAL_OWNER') {
    if (seat !== p.owner) return { ok: false, msg: '当前不需要你操作' };
    if (op === 'doRevealOwnerWin') {
      if (a[0] != null && a[0] !== p.tile) return { ok: false, msg: '胡张不对' };
      room.pending = null;
      runAction(room, seat, 'doRevealOwnerWin', [p.tile]);
      drive(room); return { ok: true };
    }
    if (op === 'doRevealClaim') {
      const kind = a[1];
      const tile = a[2];
      if (kind !== 'continue_gang') return { ok: false, msg: '当前只支持继续杠' };
      const hit = p.allowedContinue.find((c) => c.tile === tile);
      if (!hit) return { ok: false, msg: '不能继续杠' };
      room.pending = null;
      room.game.respond(seat,hit);
      runAction(room,null,'revealNextStage',[]);
      prepareReveal(room,hit);
      drive(room); return { ok: true };
    }
    if (op === 'revealNextStage') {
      room.game.respond(seat,null);
      room.pending = null;
      runAction(room, null, 'revealNextStage', []);
      drive(room); return { ok: true };
    }
    return { ok: false, msg: '当前只能胡、继续杠或过' };
  }

  if (p.kind === 'REVEAL_OTHER') {
    if (!p.waiting.has(seat)) return { ok: false, msg: '当前不需要你操作' };
    if (op === 'doRevealWin') {
      const h = p.hus.find((x) => x.seat === seat);
      if (!h) return { ok: false, msg: '不能胡' };
      room.game.respond(seat,{...h,kind:'hu'});p.decisions.set(seat, h);
    } else if (op === 'revealNextStage') {
      room.game.respond(seat,null);p.decisions.set(seat, null);
    } else return { ok: false, msg: '当前只能胡或过' };
    p.waiting.delete(seat); done(); return { ok: true };
  }

  if (p.kind === 'REVEAL_CLAIMS') {
    if (!p.waiting.has(seat)) return { ok: false, msg: '当前不需要你操作' };
    if (op === 'passReveal') {
      room.game.respond(seat,null);p.decisions.set(seat, null);
    } else if (op === 'doRevealClaim') {
      const opts = p.optsBySeat.get(seat) || [];
      const kind = a[1], tile = a[2], tiles = a[3] || null;
      const hit = opts.find((c) => c.kind === kind && c.tile === tile
        && (kind !== 'chi' || JSON.stringify(c.tiles) === JSON.stringify(tiles)));
      if (!hit) return { ok: false, msg: '不能这样认领亮牌' };
      room.game.respond(seat,hit);p.decisions.set(seat, hit);
    } else return { ok: false, msg: '当前只能认领亮牌或过' };
    p.waiting.delete(seat); done(); return { ok: true };
  }

  if (p.kind === 'SEA') {
    if (seat !== p.asker) return { ok: false, msg: '当前不需要你操作' };
    if (op !== 'seaTake' && op !== 'seaPass') return { ok: false, msg: '当前只能抢海底或过' };
    if (op === 'seaTake' && !(room.game.seaAvailable(seat) || []).includes('sea_take')) {
      return { ok: false, msg: '现在不能抢海底' };
    }
    room.pending = null;
    runAction(room, seat, op, []);
    drive(room); return { ok: true };
  }
  return { ok: false, msg: '当前不需要操作' };
}

function actAs(room, seat, it) {
  if (!it || typeof it.op !== 'string') return { ok: false, msg: 'bad action' };
  if(peekBlocks(room,seat,it))return {ok:false,msg:'你都看过其他人的牌了'};
  if (room.pending) return handlePendingAction(room, seat, it);
  const g = room.game;
  if (!g || room.phase !== 'playing') return { ok: false, msg: '对局未开始' };
  if (g.phase === 'TURN' && g.current === seat) {
    const acts = g.available(seat);
    const a = it.args || [];
    let allowed = false;
    if (it.op === 'discard') allowed = Number.isInteger(a[0]) && g.players[seat].hand[a[0]] > 0;
    else if(it.op==='passSelf')allowed=acts.includes('hu')&&g.selfDrawTurn(seat);
    else if (it.op === 'win') allowed = acts.includes('hu');
    else if (it.op === 'declare') {
      const kind = a[0];
      const t = a[1];
      allowed = Number.isInteger(t) && acts.some((x) => x === `${kind}:${t}`);
    }
    if (!allowed) return { ok: false, msg: '当前不能执行这个操作' };
    const args = ['win','passSelf'].includes(it.op) ? [seat] : it.op === 'declare' ? [a[0], a[1], seat] : [a[0], seat];
    try { runAction(room, seat, it.op, args,true); }
    catch (e) { return { ok: false, msg: e.message }; }
    drive(room);
    return { ok: true };
  }
  return { ok: false, msg: '还没轮到你操作' };
}

// ------------------------------------------------------------------ API
const fortunes=[],prayed=new Map();
function prayerStatus(uid,now=Date.now()){
  const at=prayed.get(uid),duration=2000;
  if(at&&at+duration>now)return {at,duration,remaining:at+duration-now};
}
setInterval(()=>{
  const now=Date.now();
  for(const room of rooms.values()){
    if(room.round?.extension?.until<=now&&endExtension(room,'timeout')){
      records.checkpoint(room);broadcastRoom(room);
    }
    if(!room.watchers?.size)continue;
    let changed=false;
    for(const [id,v] of room.watchers)if(now-v.last>(room.phase==='waiting'?20000:6000)){room.watchers.delete(id);changed=true;}
    if(changed){keepHost(room);broadcastRoom(room);if(room.phase==='waiting')records.checkpoint(room);}
  }
  for(const [id,time] of prayed)if(now-time>30000)prayed.delete(id);
},2000).unref();
function tableConfig(cfg){
  const r=cfg?.rules??{};
  const {base=1,birds=2,gangReveal=4,mode='mul',cap=0,rounds=16,
    yaoJiang=false,selfDrawOnly=false,dealHu=true,gangSmall=true}=r;
  if(cfg?.seats!==4||typeof r!=='object'||Array.isArray(r)||![1,2,5].includes(base)||
     ![2,4].includes(birds)||![2,4].includes(gangReveal)||!['add','mul'].includes(mode)||
     ![0,4,8,16].includes(rounds)||typeof cap!=='number'||![0,16,32,64].includes(cap/base)||
     ![yaoJiang,selfDrawOnly,dealHu,gangSmall,cfg.hidden??false].every(v=>typeof v==='boolean'))
    throw Error('无效的房间规则');
  return {seats:4,hidden:!!cfg.hidden,rules:{base,birds,gangReveal,mode,cap,rounds,yaoJiang,selfDrawOnly,dealHu,gangSmall}};
}

function api(body,local=false,autoStart=false) {
  const t = body.t;
  if(t==='community'){
    const result=community(body);
    if(result.ok&&(body.op==='avatar'||body.op==='register')){
      const user=community({op:'me',key:body.key||result.key});
      for(const room of rooms.values()){
        const seat=room.seats.find(s=>s?.uid===user.id&&!s.bot);
        if(!seat||seat.name===user.name&&seat.avatar===user.avatar)continue;
        seat.name=user.name;seat.avatar=user.avatar;
        records.checkpoint(room);broadcastRoom(room);
      }
    }
    return result;
  }
  const account=body.key?community({op:'me',key:body.key}):null;
  if(body.key&&!account.ok)return account;
  if(t==='town'&&town&&local){
    if(!account?.ok)return {ok:false,msg:'请先登录'};
    return town.handle(account.id,body);
  }
  if(t==='feedback'){
    if(!account?.ok)return {ok:false,msg:'请先登录'};
    try{
      tickets??=feedbackQueue(LOG_DIR,{rooms,records});
      return tickets.submit(account.id,body);
    }catch(e){console.warn('反馈未保存',e.code);return {ok:false,msg:'反馈暂未保存，请稍后重试'};}
  }
  if(isArchiveRequest(t)){
    if(!account)return {ok:false,msg:'请先登录'};
    return records.access(account.id,body,local);
  }
  if(t==='watch')return watchRoom(rooms.get(body.code),account,body,seatView,broadcastRoom);
  if(t==='blessings'&&account)return {ok:true,items:fortunes.filter(f=>Date.now()-f.at<10000)};
  if(t==='rooms'){
    const available=[];
    for(const r of rooms.values()){
      if(!r.privateTable||!['playing','waiting'].includes(r.phase)||r.cfg.hidden)continue;
      const viewer=audienceHost(r),host=viewer||r.seats.find(s=>s?.host);
      if(!host||(!viewer&&(!r.streams.size||r.phase==='waiting'&&(!host.online||!r.streams.has(host.token)))))continue;
      const {rounds,base,birds,mode}=r.cfg.rules||{};
      available.push({code:r.code,phase:r.phase,watching:r.watchers?.size||0,people:r.seats.filter(s=>s?.online&&!s.bot).length,host:host.name,avatar:host.avatar,count:r.seats.filter(Boolean).length,
        rounds:rounds??16,base:base??1,birds:birds??2,mode});
    }
    return {ok:true,rooms:available.reverse()};
  }
  if (t === 'create') {
    let cfg = body.cfg || {};
    if(body.solo&&(!account||body.view!=='3d'||cfg.seats!==4))throw Error('请重新进入大厅');
    if(body.view==='3d'){
      const reuse=body.reuseRules===true&&!body.solo&&account;
      const preset=reuse&&community.roomPreset(account.id);
      cfg=tableConfig(preset?{seats:4,...preset}:cfg);
      if(reuse)community.roomPreset(account.id,cfg);
    }
    if(body.solo)cfg.hidden=true;
    const room = makeRoom(cfg);
    room.solo=!!body.solo;
    room.cfg.initialRounds=room.cfg.rules?.rounds??16;
    room.cfg.openingDice=body.openingDice===true&&body.view==='3d';
    if(room.solo)room.cfg.practice=HU_TYPES.includes(body.practice)?body.practice:null;
    room.privateTable=body.view==='3d' && Number(cfg.seats||4)===4;
    const token = rid(24);
    room.seats[0] = { token,uid:account?.id,watch:account?.watch!==false,name:account?.name||String(body.name || '玩家1').slice(0,16), avatar:account?.avatar??body.avatar,ready: !room.privateTable||room.solo, online: true, host: true, bot: false };
    tokenRoom.set(token, { code: room.code, seat: 0 });
    const n = Math.max(2, Math.min(4, Number(cfg.seats) || 4));
    room.seats.length = n;
    for (let i = 1; i < n; i++) room.seats[i] = null;
    if(room.solo){
      for(let i=1;i<4;i++)api({t:'add_bot',token});
      api({t:'start',token});
    }
    return { ok: true, token, seat: 0, room: roomMsg(room, token) };
  }
  if (t === 'join') {
    const room = rooms.get(String(body.code || ''));
    if(body.invitedAt!==undefined&&(!room||room.solo||!room.privateTable||room.createdAt!==body.invitedAt))
      return {ok:false,msg:'邀请已失效，请向房主索取新链接'};
    if (!room) return { ok: false, msg: '房间不存在' };
    const known = body.token ? tokenRoom.get(body.token) : null;
    if (known && known.code === room.code) {
      const st = room.seats[known.seat];
      if (st) { clearTimeout(st.offlineTimer);st.online = true;st.joinedAt=Date.now();st.auto=false; }
      broadcastRoom(room);
      const out = { ok: true, token: body.token, seat: known.seat, room: roomMsg(room, body.token), resumed: true };
      if(room.privateTable&&room.round)out.table=viewFor(room,known.seat);
      else if (room.round) out.round = roundMsg(room);
      return out;
    }
    // After invitation and seat checks, decide from the live phase, not a possibly stale lobby listing.
    if(room.phase==='playing'&&body.autoWatch===true)
      return watchRoom(room,account,{code:room.code,blankHands:body.blankHands},seatView,broadcastRoom);
    if (room.phase !== 'waiting') return { ok: false, msg: '这局已经开打了，不能中途加入' };
    if(account&&room.seats.some(s=>s?.uid===account.id))throw Error('已在本房间');
    const viewer=account&&room.watchers?.get(account.id);
    const seat=body.takeSeat===undefined?room.seats.findIndex(s=>!s):body.takeSeat;
    if(body.takeSeat!==undefined){
      if(!viewer||body.invitedAt!==room.createdAt)return {ok:false,msg:'请重新进入观战区'};
      if(!Number.isInteger(seat)||seat<0||seat>=room.seats.length||room.seats[seat])return {ok:false,msg:'座位已变动，请重新选择'};
    }
    if(seat<0&&body.autoWatch===true&&account&&room.privateTable&&!room.solo){
      if(!viewer&&room.watchers?.size>=MAX_WATCHERS)return {ok:false,msg:'观战区已满'};
      return enterAudience(room,account,!!viewer?.host,seatView,broadcastRoom,body.blankHands===true);
    }
    if (seat < 0) return { ok: false, msg: '房间满了' };
    if(voting(room))return {ok:false,msg:'房间正在投票解散'};
    if(viewer)room.watchers.delete(account.id);
    const token = rid(24);
    room.seats[seat] = { token,uid:account?.id,watch:account?.watch!==false,name:account?.name||String(body.name || `玩家${seat + 1}`).slice(0,16),avatar:account?.avatar??body.avatar, ready: false, online: true, host: !!viewer?.host, bot: false };
    keepHost(room);
    tokenRoom.set(token, { code: room.code, seat });
    broadcastRoom(room);
    return { ok: true, token, seat, room: roomMsg(room, token) };
  }
  if(t==='roomRules'){
    const room=rooms.get(body.code);
    if(!account||!room?.privateTable||room.solo||room.createdAt!==body.createdAt||room.phase!=='waiting'||
       !(room.seats.some(s=>s?.host&&s.uid===account.id&&s.token===body.token)||room.watchers?.get(account.id)?.host))
      return {ok:false,msg:'请由房主在开局前操作'};
    if(voting(room))return {ok:false,msg:'请先完成解散投票'};
    const version=room.cfg.rulesVersion??0;
    if(body.version!==version)return {ok:false,msg:'规则已变更，请重新打开'};
    const next=tableConfig(body.cfg);
    const changed=Object.entries(next.rules).some(([k,v])=>room.cfg.rules?.[k]!==v);
    if(!changed&&next.hidden===room.cfg.hidden)return {ok:true,changed:false};
    community.roomPreset(account.id,next);
    Object.assign(room.cfg,next,{initialRounds:next.rules.rounds,rulesVersion:version+1});
    if(changed){
      room.cfg.readyVersion=version+1;
      for(const player of room.seats)if(player&&!player.bot)player.ready=false;
    }
    records.checkpoint(room);
    broadcastRoom(room);
    return {ok:true,changed};
  }
  const managing=t==='audienceBot';
  const known = tokenRoom.get(body.token);
  const room = managing?rooms.get(body.code):known&&rooms.get(known.code);
  if(managing&&(!room?.privateTable||room.solo||room.phase!=='waiting'||room.createdAt!==body.createdAt||
      !account||!room.watchers?.get(account.id)?.host||!['add_bot','remove_bot'].includes(body.op)))
    return {ok:false,msg:'请由房主在开局前操作'};
  if (!room) return { ok: false, msg: '掉线太久，房间没了' };
  const seat = managing?null:known.seat;
  if(t==='dissolve'){
    const result=dissolveVote(room,seat,body);
    if(!result.ok)return result;
    if(result.dissolved){
      broadcast(room,'dissolved',{});
      removeRoom(room,rooms,tokenRoom,records);
    }else if(voting(room)){
      clearTimer(room);
      records.checkpoint(room);broadcastRoom(room);
    }else resumeAfterVote(room);
    return result;
  }
  if(voting(room)&&['ready','start','next','extend','act','flip','opening','standUp','audienceBot','add_bot','remove_bot','handPeek','auto','pray'].includes(t))
    return {ok:false,msg:'请先完成解散投票'};
  if(room.phase==='settle'&&room.round?.upcoming&&['act','opening','flip'].includes(t))
    return {ok:false,msg:'等待其他玩家确认上局结算'};
  if(t==='standUp'){
    const current=room.seats[seat];
    if(!account||!room.privateTable||room.solo||room.phase!=='waiting'||current?.uid!==account.id||current.bot)
      return {ok:false,msg:'只能在开局前让座'};
    if(room.watchers?.size>=MAX_WATCHERS)return {ok:false,msg:'观战区已满'};
    clearTimeout(current.offlineTimer);
    const stream=room.streams.get(body.token);
    room.streams.delete(body.token);
    tokenRoom.delete(body.token);
    room.seats[seat]=null;
    stream?.end();
    return enterAudience(room,account,!!current.host,seatView,broadcastRoom,body.blankHands===true);
  }
  if(t==='table'||(t==='sync'&&room.privateTable)){
    return {ok:true, room:roomMsg(room,body.token),table:room.game?viewFor(room,seat):null};
  }
  if(t==='previous'){
    const r=room.round,uid=room.seats[seat]?.uid;
    const record=room.phase==='playing'&&r?.previousId&&r.id===body.gameId&&uid&&uid===r.users[seat]&&
      records.previous(uid,r.previousId);
    if(!record||record.roundNo!==r.roundNo-1)return {ok:false,msg:'当前没有上局结算'};
    return {ok:true,record,repeats:r.previousRepeats};
  }
  if(t==='handPeek'){
    const result=handPeek(room,seat,account?.id,body,(stream,msg)=>push(stream,'handPeek',msg),records.checkpoint);
    if(result.ok&&body.reply===undefined)push(room.streams.get(body.token),'table',viewFor(room,seat));
    return result;
  }
  if(t==='pray'&&account){
    if(body.roundNo!=null&&(room.phase!=='playing'||room.round?.roundNo!==body.roundNo))return {ok:false,msg:'本局已结束'};
    const now=Date.now();
    const cooldown=prayerStatus(account.id,now);
    if(cooldown)return {ok:false,msg:'财神歇息中，稍后再拜',prayCooldown:cooldown};
    if(room.phase==='playing'&&room.round?.users[seat]===account.id){
      const prayers=room.round.prayers??={};
      (prayers[seat]??=[]).push({at:now,logIndex:room.game.log.length,seq:room.actions.length});
      records.checkpoint(room);
    }
    prayed.set(account.id,now);
    const item={id:rid(8),name:account.name,at:now};
    fortunes.push(item);if(fortunes.length>30)fortunes.shift();
    for(const active of rooms.values())broadcast(active,'blessing',item);
    return {ok:true,prayCooldown:prayerStatus(account.id,now)};
  }
  if(t==='permission'){
    if(!account)return {ok:false,msg:'请先登录'};
    community({op:'watchPreference',key:body.key,allow:body.allow});
    for(const table of rooms.values()){
      const i=table.seats.findIndex(s=>s?.uid===account.id&&!s.bot);
      if(i<0)continue;
      table.seats[i].watch=body.allow===true;
      if(!body.allow)revokeView(table,i);
      records.checkpoint(table);broadcastRoom(table);
    }
    return {ok:true};
  }
  if(t==='flip'){
    if(room.pending?.kind!=='FLIP'||body.seq!==room.actions.length||body.roundNo!==room.round.roundNo||
       !['one','all','urge'].includes(body.move)||!flipMove(room,seat,body.move,body.index))return {ok:false,msg:'翻牌状态已更新'};
    armTimer(room);records.checkpoint(room);sendViews(room);return {ok:true};
  }
  if(t==='social'){
    const s=room.seats[seat];
    if(!room.game || Date.now()-(s.lastChat||0)<700)return {ok:false,msg:'请稍后再发'};
    const {kind,index}=body;
    if(kind==='gesture'){
      if(!Number.isInteger(index)||index<0||index>5||!Number.isInteger(body.to)||body.to<0||
        body.to>3||body.to===seat||!room.seats[body.to])return {ok:false,msg:'无效互动'};
      s.lastChat=Date.now();
      broadcast(room,'social',{seat,kind,index,to:body.to});
      return {ok:true};
    }
    if(kind==='sticker'){
      if(!records.media.isSticker(body.image)){
        if(typeof body.image!=='string'||body.image.length>60000||
          !/^data:image\/(webp|png);base64,[A-Za-z0-9+/]+={0,2}$/.test(body.image))return {ok:false,msg:'无效图片'};
        const b=Buffer.from(body.image.split(',')[1],'base64');
        if(b.length<12||!(body.image.startsWith('data:image/webp')?b.toString('ascii',0,4)==='RIFF'&&b.toString('ascii',8,12)==='WEBP':b.readUInt32BE(0)===0x89504e47))return {ok:false,msg:'图片格式不符'};
      }
    }else if(!['voice','emoji'].includes(kind)||!Number.isInteger(index)||index<0||index>=(kind==='voice'?8:24))return {ok:false,msg:'无效消息'};
    s.lastChat=Date.now();
    // 仅转发资源标识，不接受客户端的地址、播放时长或结束事件来推进牌局。
    const event=kind==='sticker'?{seat,kind,image:body.image}:{seat,kind,index};
    if(kind==='emoji'&&index>=16&&body.pack==='mood')event.pack='mood';
    broadcast(room,'social',event);
    return {ok:true};
  }
  if (t === 'sync') {
    const out = { ok: true, room: roomMsg(room, body.token) };
    if (room.round) out.round = roundMsg(room);
    if (room.phase === 'playing' || room.phase === 'settle') out.played = room.actions.length;
    if (room.game) out.snapshot = room.game.snapshot();
    return out;
  }
  function waitingChanged(extra={}){
    const host=room.seats.find(s=>s?.host)||room.seats.find(s=>s&&!s.bot);
    if(room.privateTable&&!room.solo&&host&&room.seats.every(s=>s?.ready&&s.online)){
      // Only the server starts the round, including when the last seat is a bot.
      const result=api({t:'start',token:host.token},false,true);
      return {...result,...extra};
    }
    broadcastRoom(room);
    return {ok:true,room:roomMsg(room,body.token),...extra};
  }
  if (t === 'ready') {
    if(room.phase!=='waiting')return {ok:false,msg:'对局已开始'};
    if(body.ready&&(body.version??0)!==(room.cfg.readyVersion??0))
      return {ok:false,msg:'房主已修改玩法，请重新准备'};
    room.seats[seat].ready=!!body.ready;
    return waitingChanged();
  }
  if (t === 'add_bot'||managing&&body.op==='add_bot') {
    if (!managing&&!room.seats[seat].host) return { ok: false, msg: '只有房主能加机器人' };
    if (room.phase !== 'waiting') return { ok: false, msg: '对局已开始' };
    const i = body.seat===undefined?room.seats.findIndex(s=>!s):body.seat;
    if(!Number.isInteger(i)||i>=room.seats.length||room.seats[i])return {ok:false,msg:'座位已变动，请重新选择'};
    if (i < 0) return { ok: false, msg: '没有空位了' };
    if(managing&&room.seats.filter(s=>s?.bot).length>=3)return {ok:false,msg:'请为真人保留一个座位'};
    room.seats[i] = { name: ['小满','阿豚','团团','小橘'][i],avatar:i===0?7:12+i,ready: true, online: true, host: false, bot: true, token: null };
    return waitingChanged({botSeat:i});
  }
  if (t === 'remove_bot'||managing&&body.op==='remove_bot') {
    if (!managing&&!room.seats[seat].host) return { ok: false, msg: '只有房主能移除机器人' };
    if (room.phase !== 'waiting') return { ok: false, msg: '对局已开始' };
    const i = Number(body.seat);
    if (!(i >= 0 && room.seats[i] && room.seats[i].bot)) return { ok: false, msg: '这个位置不是机器人' };
    room.seats[i] = null;
    broadcastRoom(room);
    return { ok: true, room: roomMsg(room, body.token) };
  }
  if(t==='extend'){
    const result=extendMatch(room,seat,body);
    if(result.ok){records.checkpoint(room);broadcastRoom(room);}
    return result;
  }
  if (t === 'start'||t==='next') {
    if(room.round?.extension?.status==='pending')return {ok:false,msg:'请等待延长投票结束'};
    if (!autoStart&&!(t==='next'&&room.privateTable)&&!room.seats[seat].host) return { ok: false, msg: '只有房主能开始' };
    const next=t==='next';
    if(room.phase!==(next?'settle':'waiting'))return {ok:false,msg:'房间状态已改变'};
    const rounds=room.cfg.rules?.rounds??16;
    if(next && (body.roundNo!==room.round.roundNo || (rounds>0&&room.round.roundNo>=rounds)))return {ok:false,msg:'本场已结束或局号已变更'};
    if (room.seats.some((s) => !s || !s.ready)) return { ok: false, msg: '还有人没准备' };
    if(next&&room.privateTable){
      const plan=room.round.upcoming??={seed:crypto.randomInt(0,0x100000000),ready:room.seats.map(()=>false)};
      const first=!plan.ready[seat];
      plan.ready[seat]=true;
      if(!confirmed(room).every(Boolean)){
        if(first){records.checkpoint(room);broadcastRoom(room);}
        return {ok:true,waiting:true,room:roomMsg(room,body.token)};
      }
    }
    const round = {
      seriesId:next?(room.round.seriesId??room.round.id):rid(16),
      robHistory:next?room.round.robHistory:[],
      previousId:next?room.round.id:null,previousRepeats:next?room.round.repeats:null,
      lows:room.seats.map((s,i)=>next&&room.round.users[i]===(s.bot?null:s.uid)?room.round.lows?.[i]??0:0),
      humanMatch:room.seats.every(s=>s&&!s.bot)&&(!next||room.round.humanMatch!==false&&room.round.users.every(Boolean)),
      fullMatch:room.seats.map((s,i)=>!s.bot&&(!next||(room.round.fullMatch?.[i]!==false&&room.round.users[i]===s.uid))),
      warned:next?room.round.warned||[]:[],
      id:rid(16),users:room.seats.map(s=>s.bot?null:s.uid),practice:room.solo?room.cfg.practice:null,
      seed: next&&room.round.upcoming?room.round.upcoming.seed:crypto.randomInt(0,0x100000000),
      dealUntil:room.privateTable&&room.cfg.openingDice?Date.now()+(next?2550:3700):0,
      dealer: room.solo&&room.cfg.practice?1:next?room.game.nextDealer:0, roundNo: next?room.round.roundNo+1:1,
      scores:room.seats.map((_,i)=>next?room.game.players[i].score:0),
      rules: {
        ...DEFAULT_RULES,
        seats: room.seats.length,
        ...(room.cfg.rules || {}),
        dealFour:room.seats.length===4&&!(room.solo&&room.cfg.practice),
        lockAfterGang:true,
        rounds,
        seats: room.seats.length,
      },
      _logged: false,
    };
    room.round = round;
    room.actions = [];
    room.pending = null;
    room.timer && clearTimer(room);
    room.game = newGame(round);
    if(room.cfg.openingDice&&!round.practice)openingStage(room);
    room.phase = 'playing';
    seatAudience(room);
    broadcastRoom(room);
    broadcast(room, 'round', roundMsg(room));
    drive(room);
    return { ok: true };
  }
  if(t==='opening'){
    const p=room.pending;
    if(room.phase!=='playing'||p?.kind!=='OPENING'||p.rolling||seat!==p.owner||
       body.roundNo!==room.round.roundNo||body.index!==p.index)return {ok:false,msg:'起手胡已更新'};
    openingStage(room,p.index,true);drive(room);return {ok:true};
  }
  if (t === 'act') {
    if(room.pending?.kind==='OPENING')return {ok:false,msg:'正在起手摇骰'};
    if(room.pending?.kind==='FLIP')return {ok:false,msg:'请先翻牌'};
    if(room.privateTable&&(body.seq==null||body.roundNo==null))return {ok:false,msg:'请刷新牌局后重试'};
    if((body.seq!=null&&body.seq!==room.actions.length)||(body.roundNo!=null&&body.roundNo!==room.round?.roundNo))return {ok:false,msg:'局面已更新，请重新选择'};
    if (room.phase !== 'playing') return { ok: false, msg: '对局未开始' };
    const r = actAs(room, seat, body.a);
    return r.ok ? { ok: true } : r;
  }
  if (t === 'leave') {
    stopVote(room,'cancelled');
    endExtension(room,'cancelled');
    const leaving=room.seats[seat];
    clearTimeout(leaving.offlineTimer);
    room.streams.get(body.token)?.end();
    room.streams.delete(body.token);
    const others=room.seats.filter(s=>s&&s!==leaving&&!s.bot);
    if(!others.length&&!(room.phase==='waiting'&&room.watchers?.size)){
      clearTimer(room);
      removeRoom(room,rooms,tokenRoom,records);
      return {ok:true};
    }
    if(leaving.host&&others.length){
      leaving.host=false;
      (others.find(s=>s.online)||others[0]).host=true;
    }
    if (room.phase === 'waiting') {
      room.seats[seat] = null;
      keepHost(room);
      tokenRoom.delete(body.token);
    } else {
      leaving.online=false;leaving.auto=true;leaving.bot=true;leaving.ready=true;
      tokenRoom.delete(body.token);
      if(room.phase==='settle'&&room.round.upcoming&&confirmed(room).every(Boolean))
        return api({t:'next',token:others[0].token,roundNo:room.round.roundNo});
      drive(room);
    }
    broadcastRoom(room);
    return { ok: true };
  }
  return { ok: false, msg: 'unknown' };
}

// ------------------------------------------------------------------ HTTP
for(const saved of records.load()){
  const room={...saved,streams:new Map(),timer:null};
  if(room.round){
    room.game=newGame(room.round);
    room.game.replayingHistory=true;
    for(const action of room.actions)applyIntent(room.game,action.a);
    room.game.replayingHistory=false;
    // 旧版存档可能正等着其他玩家抢暗补。恢复后按无人可抢继续，无须等超时。
    if(room.pending?.kind==='ROBBING'&&room.game.concealedDeclaration()){
      room.pending=null;
      room.game.responses=[];
    }else room.game.responses=saved.responses||[];
    if(room.phase==='settle'&&room.round.humanOnly)
      Object.assign(room.round,records.highlights(room.round.id));
  }
  // Waiting spectators are ephemeral and are not restored from checkpoints.
  if(room.phase==='waiting')keepHost(room);
  rooms.set(room.code,room);
  room.seats.forEach((s,seat)=>{
    if(!s||s.bot)return;
    s.online=false;s.auto=false;
    if(room.privateTable&&room.phase==='waiting')s.ready=false;
    tokenRoom.set(s.token,{code:room.code,seat});
  });
}
for(const room of rooms.values())checkLifetime(room);
setInterval(()=>{for(const room of rooms.values())checkLifetime(room);},1000).unref();
const localLinks=new Map();
const lanPort=Number(argv('lan',0));
const webPort=Number(argv('web',lanPort===8798?8797:0));
let publicUrl=null;
function disconnected(room,known,token,stream){
  if(room.streams.get(token)!==stream)return;
  room.streams.delete(token);
  cancelPeek(room,known.seat);
  const s=room.seats[known.seat];
  if(!s||s.bot)return;
  s.online=false;
  if(room.privateTable&&room.phase==='waiting')s.ready=false;
  broadcastRoom(room);
  if(!room.seats.some(v=>v&&!v.bot&&v.online))clearTimer(room);
  clearTimeout(s.offlineTimer);
  if(room.solo)return;
  s.offlineTimer=setTimeout(()=>{
    if(s.online||room.seats[known.seat]!==s)return;
    s.auto=true;
    if(room.phase==='playing'&&room.game.phase==='TURN'&&room.game.current===known.seat)drive(room);
  },12000);
}
function poll(body){
  const {token,key}=body;
  const known=tokenRoom.get(token),room=rooms.get(known?.code);
  if(!room?.privateTable)throw Error('房间不存在');
  let channel=room.streams.get(token);
  if(!channel?.read||channel.key!==key||body.initial){
    channel=pollChannel(room,known.seat,token,key,stream=>{
      const s=room.seats[known.seat];
      clearTimeout(s.offlineTimer);s.auto=false;s.online=true;
      broadcastRoom(room);
      if(room.round){
        if(!room.timer&&room.phase==='playing')drive(room);
        else push(stream,'table',viewFor(room,known.seat));
      }
    },()=>disconnected(room,known,token,channel));
  }
  return channel.read();
}
function refreshLan(){
  const network=Object.values(os.networkInterfaces()).flat().filter(n=>n&&!n.internal&&n.family==='IPv4'&&/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(n.address));
  for(const [addr,entry] of localLinks){
    if(!network.some(n=>n.address===addr&&n.netmask===entry.netmask)){
      entry.listener.close();entry.listener.closeAllConnections();localLinks.delete(addr);
    }
  }
  const num=ip=>ip.split('.').reduce((a,x)=>a*256+Number(x),0);
  for(const {address,netmask} of network){
    if(localLinks.has(address))continue;
    const listener=http.createServer((req,res)=>{
      if((num(req.socket.remoteAddress)&num(netmask))!==(num(address)&num(netmask)))return send(res,403,{ok:false});
      serve(req,res);
    });
    localLinks.set(address,{listener,netmask});
    listener.on('error',err=>{localLinks.delete(address);console.error(err.message);});
    listener.listen(lanPort,address);
  }
}
function serve(req,res){
  const external=req.socket.localPort===webPort;
  const local=!external&&req.socket.remoteAddress==='127.0.0.1';
  const ip=external?String(req.headers['x-forwarded-for']||'relay').split(',').at(-1).trim():req.socket.remoteAddress;
  const protectedMode=!!(webPort||lanPort);
  const deny=()=>send(res,403,{ok:false,msg:'无法访问'});
  if(external&&req.headers['x-forwarded-proto']!=='https')return deny();
  if(external&&lanPort===8798&&publicUrl!=='https://'+req.headers.host)return deny();
  if(req.url==='/app-version.json'&&req.method==='GET'){
    if(req.headers.origin==='https://appassets.androidplatform.net')
      res.setHeader('Access-Control-Allow-Origin',req.headers.origin);
    res.setHeader('Vary','Origin');
    return send(res,200,releaseFor(req.headers['user-agent']));
  }
  // 安卓本地首页与云端不同源，只允许读取下载中心公开的静态资源。
  const packRead=req.method==='GET'&&req.headers.origin==='https://appassets.androidplatform.net'&&
    /^\/assets\/optional\/[a-z0-9-]+\.(?:webp|json)$/.test(req.url);
  if(packRead){
    res.setHeader('Access-Control-Allow-Origin',req.headers.origin);
    res.setHeader('Vary','Origin');
  }else if(protectedMode&&req.headers.origin&&req.headers.origin!==(external?'https://':'http://')+req.headers.host)return deny();
  res.setHeader('Referrer-Policy','no-referrer');
  res.setHeader('X-Content-Type-Options','nosniff');
  res.setHeader('Content-Security-Policy',"frame-ancestors 'self'; base-uri 'none'; object-src 'none'");
  let url;
  try{url=new URL(req.url,'http://x');}catch{return deny();}
  if(external&&url.pathname==='/health')return send(res,200,{ok:true,service:'lixian-v2'});
  if(url.pathname==='/health')return send(res,200,{ok:true,service:'lixian-v2',
    publicUrl,lan:[...localLinks].filter(([,v])=>v.listener.listening).map(([addr])=>'http://'+addr+':'+lanPort)});
  if(req.method==='GET'&&/^\/media\/[a-f0-9]{32}$/.test(url.pathname)){
    const image=records.media.get(url.pathname.slice(7));
    if(!image)return send(res,404,{ok:false});
    res.writeHead(200,{'Content-Type':image.mime,'Cache-Control':'private, max-age=60','Content-Security-Policy':"default-src 'none'"});
    return res.end(image.bytes);
  }
  if (req.method === 'OPTIONS') {
    if(protectedMode)return deny();
    res.writeHead(204, {
      'Access-Control-Allow-Origin': '*',
      'Access-Control-Allow-Headers': 'content-type, ngrok-skip-browser-warning',
      'Access-Control-Allow-Methods': 'GET,POST,OPTIONS',
    });
    return res.end();
  }
  if (url.pathname === '/api' && req.method === 'POST') {
    if(protectedMode&&!req.headers['content-type']?.startsWith('application/json'))return deny();
    let raw = '';req.setEncoding('utf8');
    req.on('data', (c) => { raw += c; if (raw.length > 1e6) req.destroy(); });
    req.on('end', async () => {
      let body;
      try { body = JSON.parse(raw || '{}'); } catch { return send(res, 400, { ok: false, msg: 'bad json' }); }
      let out;
      const priorCode=tokenRoom.get(body?.token)?.code;
      try {
        if(!body||typeof body.t!=='string')return deny();
        const gate=versionGate(body,req.headers['user-agent']);
        if(gate)return send(res,200,gate);
        const auth=await authorize(body,{external,local,ip,protectedMode});
        if(auth)return send(res,200,auth);
        if(body.t==='poll'&&protectedMode)return send(res,200,await poll(body));
        out=api(body,local);
        if(out.ok&&!(body.t==='join'&&out.room?.observing)&&['create','join','ready','add_bot','remove_bot','leave','standUp','audienceBot'].includes(body.t)){
          const room=rooms.get(out.room?.code||(body.t==='audienceBot'?body.code:tokenRoom.get(body.token)?.code)||priorCode);
          if(room)records.checkpoint(room);
        }
      } catch (e) { out = { ok: false, msg: e.message }; }
      send(res, 200, out);
    });
    return;
  }
  if (url.pathname === '/events') {
    if(external)return deny();
    const token=req.headers['x-room']||url.searchParams.get('token');
    const known = tokenRoom.get(token);
    const room = known && rooms.get(known.code);
    if(protectedMode){
      res.key=req.headers['x-player'];
      const me=community({op:'me',key:res.key});
      if(!room?.privateTable||!me.ok||room.seats[known.seat]?.uid!==me.id)return deny();
    }
    res.writeHead(200, {
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache', Connection: 'keep-alive',
    });
    res.write(': connected\n\n');
    if (room) {
      const old=room.streams.get(token);
      res.table3d=(room.privateTable||url.searchParams.get('view')==='3d')&&room.seats.length===4;
      room.streams.set(token, res);
      if(old)old.end();
      if (room.seats[known.seat]) {
        clearTimeout(room.seats[known.seat].offlineTimer);
        room.seats[known.seat].auto=false;
        room.seats[known.seat].online = true;
      }
      push(res, 'room', roomMsg(room, token));
      if (room.round) {
        if(res.table3d)push(res,'table',viewFor(room,known.seat));
        else push(res, 'round', roundMsg(room));
        if(!room.timer&&room.phase==='playing')drive(room);
      }
      broadcastRoom(room);
      req.on('close',()=>disconnected(room,known,token,res));
    }
    const ping = setInterval(() => { try { res.write(': ping\n\n'); } catch { /* ignore */ } }, 15000);
    res.on('close', () => clearInterval(ping));
    return;
  }
  if(downloads.serve(req,res,url.pathname))return;
  // 静态文件
  let p;
  try{p=decodeURIComponent(url.pathname);}catch{return deny();}
  if(p.includes('..')||/[\\:\x00]/.test(p))return deny();
  // Build-scoped static table files may be reused without per-module revalidation.
  const tableAsset=/^\/table-v([0-9]{1,8})\/(game3d\.html|(?:js|css|assets)\/.+)$/.exec(p);
  const currentTable=!!tableAsset&&Number(tableAsset[1])===release.latest;
  if(tableAsset)p='/'+tableAsset[2];
  if(p==='/.well-known/assetlinks.json')p='/assets/assetlinks.json';
  if(/^\/(?:join|invite)\/\d{4}\/\d{13}$/.test(p)){
    res.setHeader('Cache-Control','no-store');
    p='/assets/invite.html';
  }
  if(external&&!/^\/(?:index\.html|game3d\.html|bundle\.js|(?:css|js|assets)\/.+)?$/.test(p))return deny();
  if (p === '/') p = '/index.html';
  if(p==='/index.html'){
    res.setHeader('Cache-Control','no-cache');
    res.setHeader('Vary','User-Agent');
    if(!/ChangshaMJ\//.test(req.headers['user-agent']||'')&&fs.existsSync(path.join(ROOT,'assets/web-entry.html')))
      p='/assets/web-entry.html';
    fs.readFile(path.join(ROOT,p),'utf8',(err,html)=>{
      if(err)return send(res,404,{ok:false});
      // Keep the cloud origin and account reset hook, but load the same verified
      // entry, CSS and scripts as the installed game until a whole update commits.
      if(p==='/index.html'&&/\bMJHot\/\d+/.test(req.headers['user-agent']||'')){
        html='<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><script>const page=window.MJPlayer.gameEntry();document.write(page.slice(page.indexOf("<head>")+6))</script>';
      }else if(p==='/index.html'&&/ChangshaMJ\//.test(req.headers['user-agent']||'')){
        html=html.replace('src="bundle.js"','src="bundle.js?build='+release.latest+'"')
                 .replaceAll('href="css/','href="/table-v'+release.latest+'/css/');
      }
      const {tag,body}=entryPage(html,community.generation);
      res.setHeader('ETag',tag);
      if(req.headers['if-none-match']===tag){res.writeHead(304);res.end();return;}
      res.writeHead(200,{'Content-Type':MIME['.html'],'Content-Length':body.length});
      res.end(req.method==='HEAD'?undefined:body);
    });
    return;
  }
  const file = path.join(ROOT, p.replace(/\.\./g, ''));
  if (!file.startsWith(ROOT)) return send(res, 403, { ok: false });
  const ext=path.extname(file).toLowerCase();
  const artwork=p.startsWith('/assets/')&&['.png','.webp','.jpg','.jpeg','.svg'].includes(ext);
  if(artwork||['.css','.js'].includes(ext)||currentTable&&p==='/game3d.html'){
    fs.stat(file,(err,stat)=>{
      if(err||!stat.isFile()){res.writeHead(404);res.end();return;}
      const tag='W/"'+stat.size+'-'+stat.mtimeMs+'"';
      const homeFile=(p==='/bundle.js'||p==='/css/home.css')&&url.searchParams.get('build')===String(release.latest);
      const packedArt=/^\/assets\/table\/(friends|bear|heroes|panda|scene|first)-122\.webp$/.test(p);
      const ttl=currentTable||homeFile||packedArt?'public, max-age=31536000, immutable':/\/river-[a-f0-9]{12}\.jpg$/.test(p)?'public, max-age=31536000, immutable':
        artwork?'public, max-age=86400':'no-cache';
      res.setHeader('Cache-Control',ttl);
      res.setHeader('ETag',tag);
      if(req.headers['if-none-match']===tag){res.writeHead(304);res.end();return;}
      res.writeHead(200,{'Content-Type':MIME[ext]||'application/octet-stream','Content-Length':stat.size});
      if(req.method==='HEAD'){res.end();return;}
      const stream=fs.createReadStream(file);
      if(external)return void downloads.sendStream(res,stream);
      res.once('close',()=>stream.destroy());
      stream.on('error',()=>res.destroy()).pipe(res);
    });
    return;
  }
  if(ext==='.mp3'){
    // 安卓 WebView 播放长配乐、循环回到开头时会分段请求。
    fs.stat(file,(err,stat)=>{
      if(err||!stat.isFile()||!stat.size){res.writeHead(404);res.end();return;}
      const size=stat.size,range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range||'');
      let start=0,end=size-1;
      if(range){
        start=range[1]?Number(range[1]):Math.max(0,size-Number(range[2]));
        if(range[1]&&range[2])end=Math.min(end,Number(range[2]));
        if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+size});res.end();return;}
        res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+size);
      }
      res.writeHead(range?206:200,{'Content-Type':MIME['.mp3'],'Accept-Ranges':'bytes',
        'Cache-Control':'private, max-age=3600','Content-Length':end-start+1});
      if(req.method==='HEAD'){res.end();return;}
      const stream=fs.createReadStream(file,{start,end});
      if(external)return void downloads.sendStream(res,stream);
      res.once('close',()=>stream.destroy());
      stream.on('error',()=>res.destroy()).pipe(res);
    });
    return;
  }
  fs.readFile(file, (err, buf) => {
    if (err) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file).toLowerCase()] || 'application/octet-stream' });
    res.end(buf);
  });
}

const server=http.createServer(serve);
server.listen(PORT, HOST, () => {
  if(webPort){
    const gateway=http.createServer(serve);
    attachVoice(gateway,{rooms,tokenRoom,community});
    gateway.on('error',e=>console.error('[web]',e.message));
    gateway.listen(webPort,'127.0.0.1',()=>{
      if(lanPort===8798)startPublic(webPort,url=>{publicUrl=url;});
    });
  }
  if(lanPort){refreshLan();setInterval(refreshLan,15000).unref();}
  console.log(`[mj] 服务已启动  http://localhost:${PORT}   静态目录 ${ROOT}`);
  try {
    const ifs = os.networkInterfaces();
    const addrs = [];
    for (const list of Object.values(ifs)) for (const x of list || []) {
      if (x && x.family === 'IPv4' && !x.internal) addrs.push(x.address);
    }
    if (addrs.length) console.log('[mj] 局域网地址：' + addrs.map((a) => `http://${a}:${PORT}`).join('  '));
  } catch { /* ignore */ }
});

// ------------------------------------------------------------------ UDP 局域网发现
const udp = dgram.createSocket({ type: 'udp4', reuseAddr: true });
udp.on('error', (e) => console.error('[mj] UDP 发现服务错误', e.message));
udp.on('message', (msg, rinfo) => {
  try {
    const s = msg.toString('utf8').trim();
    if (s.startsWith('MJ_DISCOVER')) {
      const out = Buffer.from(`MJ_SERVER ${PORT}`, 'utf8');
      udp.send(out, rinfo.port, rinfo.address);
    }
  } catch { /* ignore */ }
});
if(UDP_PORT)udp.bind(UDP_PORT, HOST, () => console.log(`[mj] 局域网自动发现已开启（UDP ${UDP_PORT}）`));
