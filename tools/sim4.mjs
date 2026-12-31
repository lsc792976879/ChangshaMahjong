// 4 AI 自动对局 + 不变量校验
// 用法: node tools/sim4.mjs [局数=100] [种子=1] [--verbose]
import {backgroundReview} from '../server/moment_worker.mjs';
import {reviewMoments} from '../server/moments.mjs';
import {checkProgress} from './check_progress.mjs';
import { Game } from '../client/js/game.js';
import { playBotTurn, botClaim, CLAIM_ORDER } from '../client/js/bots.js';
import { Rng } from '../client/js/rules.js';
import assert from 'node:assert/strict';

import {writeFileSync} from 'node:fs';
import {settledWaits} from '../client/js/logic3d.js';
let sample=process.argv.includes('--sample');
const N = Number(process.argv[2] || 100);
const SEED0 = Number(process.argv[3] || 1);
const VERBOSE = process.argv.includes('--verbose');

function check(g) {
  const counts = Array(27).fill(0);
  for (let i = 0; i < 108; i++) if (!g.wall.isTaken(i)) counts[g.wall.tiles[i]]++;
  assert.equal(counts.reduce((a,b) => a+b), g.wall.remaining());
  for (const p of g.players) {
    p.hand.forEach((n,i) => { assert.ok(n >= 0 && n <= 4); counts[i] += n; });
    for (const m of p.melds) for (const t of m.tiles) counts[t]++;
    for (const t of p.discards) counts[t]++;
    if (g.phase !== 'SETTLE') {
      if (p.reveal) {
        const shown=Array(27).fill(0);
        for(const t of p.reveal.tiles)assert.ok(++shown[t]<=p.hand[t], '亮牌多于实际手牌');
        if(!p.reveal.types.includes('中途四喜'))assert.deepEqual(shown,p.hand,'亮牌与剩余手牌不符');
      }
      const extra = g.phase === 'TURN' && g.current === p.seat ? 1 : 0;
      assert.equal(p.hand.reduce((a,b) => a+b) + 3*p.melds.length, 13 + extra);
    }
  }
  for (const t of g.revealed) counts[t]++;
  if (g.phase === 'SETTLE') {
    const win = g.log.find(e => e.ev === 'win');
    const filled = g.log.find(e => e.ev === 'bird_fill')?.count || 0;
    if (win) for (const t of win.birds.slice(0, win.birds.length - filled)) counts[t]++;
    for (const p of g.players) {
      const { early, gain, loss } = g.paymentsFor(p.seat);
      assert.equal(p.score, early + gain - loss);
    }
  }
  if (counts.some(n => n !== 4)) throw Error('牌数异常 ' + counts);
  assert.equal(g.players.reduce((a,p) => a+p.score,0),0);
}

const stats = {
  games: 0, win: 0, draw: 0, multi: 0, robbing: 0, kong: 0,
  types: {}, jiangGames: 0, jiangWins: 0, maxSteps: 0, fail: [],
};

function oneGame(seed) {
  const rng = new Rng(seed ^ 9876);
  Math.random = () => rng.next();
  const mode = seed & 1 ? 'mul' : 'add';
  const rules = { mode, dealFour:true, gangReveal: seed & 2 ? 4 : 2, birds: seed & 4 ? 4 : 2,
    dealHu: !!(seed & 8), gangSmall: !!(seed & 16), selfDrawOnly: !!(seed & 32),
    yaoJiang: !!(seed & 64), cap: [0,16,mode === 'mul' ? 64 : 32][seed%3] };
  const g = new Game({ seed, dealer: seed % 4, rules });
  g.start();
  let steps = 0, robbing = 0, kongs = 0;
  const MAX = 4000;

  while (steps++ < MAX) {
    if (g.phase === 'SETTLE') break;
    check(g);
    if (g.phase === 'TURN') {
      playBotTurn(g);
      continue;
    }

    if (g.phase === 'CLAIM') {
      const cs = g.claimers() || [];
      const hus = cs.filter((c) => c.kind === 'hu');
      if (hus.length > 1) { g.doMultiWin([...new Set(hus.map((c) => c.seat))]); stats.multi += 1; continue; }
      if (hus.length === 1) { g.doClaim(hus[0].seat, 'hu'); continue; }
      let picked = null;
      for (const seat of [0, 1, 2, 3]) {
        const c = botClaim(g, seat);
        if (!c) continue;
        if (!picked || CLAIM_ORDER[c.kind] < CLAIM_ORDER[picked.kind]) picked = c;
      }
      if (picked) g.doClaim(picked.seat, picked.kind, picked.tiles || null);
      else g.passClaims();
      continue;
    }

    if (g.phase === 'REVEAL_CLAIM') {
      const cs = g.revealClaimers();
      let c=cs[0];
      if(c&&c.kind!=='hu'){
        const seen=new Set(),picks=new Set();
        for(const {seat} of cs){
          if(seen.has(seat))continue;
          seen.add(seat);
          const choice=botClaim(g,seat,cs.filter(o=>o.seat===seat));
          g.respond(seat,choice,'bot');
          if(choice)picks.add(choice);
        }
        c=cs.find(o=>picks.has(o));
      }
      if (!c) g.passReveal();
      else if (c.kind === 'hu' && c.seat !== g.current) g.doRevealWin(cs);
      else g.doRevealClaim(c.seat, c.kind, c.tile, c.tiles ?? null);
      continue;
    }

    if (g.phase === 'ROBBING') {
      const r = g.robbers() || [];
      if (r.length) { robbing += 1; g.resolveRobbing(r[0]); }
      else g.resolveRobbing(null);
      continue;
    }

    if (g.phase === 'SEA') {
      const asker = g.seaAsker();
      if (asker === null || asker === undefined) { g.seaPass(); continue; }
      if (g.seaAvailable(asker).includes('sea_take')) g.seaTake();
      else g.seaPass();
      continue;
    }

    throw new Error('unknown phase ' + g.phase);
  }

  stats.maxSteps = Math.max(stats.maxSteps, steps);
  if (steps >= MAX) throw new Error('game did not finish in ' + MAX + ' steps');

  const sumScore = g.players.reduce((a, p) => a + p.score, 0);
  if (sumScore !== 0) throw new Error('score sum ' + sumScore);

  check(g);
  kongs = g.log.filter(e => e.ev === 'reveal_gang').length;
  const replay = new Game({ seed, dealer: g.dealer, rules });
  replay.start({wallTiles:g.wall.tiles,rolls:g.rolls});
  replay._replay = true;
  for (const {op, args} of JSON.parse(JSON.stringify(g.intents))) replay[op](...args);
  assert.deepEqual(replay.log, g.log);
  assert.deepEqual(replay.players.map(p=>p.score), g.players.map(p=>p.score));

  if (g.players.some((p) => p._style === 'jiang')) stats.jiangGames += 1;

  const win = [...g.log].reverse().find((e) => e.ev === 'win');
  if (win) {
    stats.win += 1;
    stats.robbing += robbing;
    stats.kong += kongs;
    if (g.players[win.seat] && g.players[win.seat]._style === 'jiang') stats.jiangWins += 1;
    for (const b of win.bigs || ['小胡']) stats.types[b] = (stats.types[b] || 0) + 1;
  } else {
    stats.draw += 1;
  }
  return g;
}

const checkWorker=process.argv.includes('--worker');
const checkMoments=checkWorker||process.argv.includes('--moments');
const dispatch=[];
const timings=[],frequency={};
const t0 = Date.now();
for (let i = 0; i < N; i++) {
  const seed = SEED0 + i;
  try {
    const game=oneGame(seed);
    if(process.argv.includes('--career'))checkProgress(game);
    if(checkMoments){
      // Stress-test the human review path on full generated hands without saving any accounts.
      const round={seed,dealer:game.dealer,scores:[0,0,0,0],users:['a','b','c','d']};
      const actions=game.intents.map(({op,args,...meta})=>({...meta,a:{op,args},manual:op==='discard'}));
      const before=JSON.stringify([game.snapshot(),game.rolls,actions]);
      const start=performance.now();
      Object.assign(round,{humanOnly:true,id:'sim-'+seed});
      const task=checkWorker?backgroundReview({round,game,actions}):reviewMoments({round,game,actions});
      dispatch.push(performance.now()-start);
      const {moments}=checkWorker?await task:task;
      timings.push(performance.now()-start);
      assert.equal(JSON.stringify([game.snapshot(),game.rolls,actions]),before);
      for(const {kind} of moments.flat())frequency[kind]=(frequency[kind]||0)+1;
    }
    if(sample&&game.rolls.length&&game.log.some(e=>e.ev==='win')&&settledWaits(game).some(w=>w.held&&!w.wall)){
      const scores=game.players.map(p=>p.score);
      const rec={version:2,seed,rules:game.rules,dealer:game.dealer,roundNo:1,
        names:['阿澧','阿豚','团团','小橘'],avatars:[2,13,14,15],
        wallTiles:game.wall.tiles,rolls:game.rolls,actions:game.intents,
        startScores:[0,0,0,0],scores,total:scores};
      writeFileSync(new URL('../client/assets/sample.json',import.meta.url),JSON.stringify(rec));
      console.log('sample',seed,game.intents.length,settledWaits(game));
      sample=false;
    }
    stats.games += 1;
    if (VERBOSE && i % 20 === 0) process.stdout.write('.');
  } catch (err) {
    stats.fail.push({ seed, msg: err.message });
    if (stats.fail.length <= 5) console.error('\nFAIL seed=' + seed + ' ' + err.message);
  }
}
if(timings.length){
  if(checkWorker){
    dispatch.sort((a,b)=>a-b);
    console.log('Worker dispatch ms (median, p95, max)',[.5,.95,1].map(q=>dispatch[Math.floor(q*(dispatch.length-1))].toFixed(3)));
    console.log('First cold review ms',timings[0].toFixed(2));
  }
  timings.sort((a,b)=>a-b);
  console.log('Moment review ms (median, p95, max)',[.5,.95,1].map(q=>timings[Math.floor(q*(timings.length-1))].toFixed(2)),frequency);
}
const ms = Date.now() - t0;
console.log('\n=== sim4 ===');
console.log('局数', N, '成功', stats.games, '失败', stats.fail.length, '用时', (ms / 1000).toFixed(1) + 's');
console.log('胡', stats.win, '流局', stats.draw, '一炮多响', stats.multi, '抢杠', stats.robbing, '杠', stats.kong);
console.log('番型分布', JSON.stringify(stats.types));
console.log('将一色锁定局', stats.jiangGames, '其中赢', stats.jiangWins);
console.log('单局最长步数', stats.maxSteps);
if (stats.fail.length) { console.log('失败样例', JSON.stringify(stats.fail.slice(0, 5))); process.exitCode = 1; }
