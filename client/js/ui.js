// 对局界面：牌桌、手牌、认领、开杠亮牌、海底、结算。单机/联机共用（remote 模式）。
// 皮肤：所有牌面走 assets/skins/<SKIN>/tiles/<t>.<EXT>，换皮肤只改下面两行。
import {orderedActions,meldColumns,groupChiChoices,closeChiPicker} from './chiPicker.js';
import { Game, chiOptions } from './game.js';
import { playBotTurn, pickClaim, BOT_TURN_MS } from './bots.js';
import { tileName, tileSuit, sum } from './rules.js';

const SKIN = 'riichi';
const EXT = 'svg';
const RELATIVE_NAMES = { 0: '你', 1: '下家', 2: '对家', 3: '上家' };
const WINDS = ['东', '南', '西', '北'];
const tileSrc = (t) => `assets/skins/${SKIN}/tiles/${t}.${EXT}`;

function el(tag, cls, text) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (text != null) n.textContent = text;
  return n;
}
function appendMelds(container,melds) {
  for(const col of melds.flatMap(meldColumns)){
    if(col.length===1){container.appendChild(tileImg(col[0],'small'));continue;}
    const stack=document.createElement('span');
    stack.style.display='inline-grid';
    col.forEach((t,i)=>{
      const img=tileImg(t,'small');
      img.style.gridArea='1 / 1';
      if(i)img.style.transform='translateY(-28%)';
      stack.appendChild(img);
    });
    container.appendChild(stack);
  }
}
function tileImg(t, extra) {
  const box = el('div', 't3' + (extra ? ' ' + extra : ''));
  const face = el('img', 'face');
  face.src = tileSrc(t);
  face.alt = tileName(t);
  face.dataset.t = String(t);
  box.append(face, el('i', 'side'));
  return box;
}
function tileBack(extra) {
  const box = el('div', 't3 back' + (extra ? ' ' + extra : ''));
  const face = el('span', 'face');
  box.append(face, el('i', 'side'));
  return box;
}

// 音效：wav 打包在 assets/audio，缺文件时静默
let audioCtx = null;
import {tableFx} from './sound.js';
function playSound(name, muted) {
  if(!muted&&name)tableFx('tile');
}

export function openGame(shell, screen, opts = {}) {
  const rules = Object.assign({}, opts.rules || {});
  if (!rules.seats) rules.seats = 4;
  if (rules.birds == null) rules.birds = 2;
  if (!rules.gangReveal) rules.gangReveal = 4;
  if (rules.seats < 4) rules.seats = 4;
  if(!opts.game&&rules.seats===4)rules.dealFour=true;
  let human = opts.remote ? opts.remote.seat : 0;
  const SPACES = Array.from({length:4}, (_,s) => RELATIVE_NAMES[(s-human+4)%4]);
  const g = opts.game || new Game({ rules, seed: opts.seed || (Date.now() % 100000), dealer: opts.dealer || 0 });
  if (!opts.game) g.start();
  g.roundNo = opts.roundNo ?? g.roundNo ?? 1;
  const total = Array.from({ length: 4 }, (_, i) => (opts.total ? opts.total[i] : 0));
  let trustee = !!opts.trustee
    || (typeof location !== 'undefined' && /(^|[?&])trustee=1/.test(location.search || ''));
  let timer = null;
  let pendingClaim = null;
  let revealChoices = null;
  let settled = false;
  const remote = opts.remote || null;
  let waitingServer = false;

  screen.innerHTML = '';
  const root = el('div', 'game-root');
  screen.appendChild(root);

  // ---------------- 顶栏
  const head = el('div', 'head');
  const roundInfo = el('div', 'round', `第 ${g.roundNo || 1} 局`);
  const wallInfo = el('div', 'wall', '');
  const btns = el('div', 'hbtns');
  const bTrustee = el('button', 'btn', '托管');
  const bPeek = el('button', 'btn', '看牌');
  const bSound = el('button', 'btn', shell.settings.sound ? '音效开' : '音效关');
  const bLobby = el('button', 'btn', '大厅');
  btns.append(bTrustee, bPeek, bSound, bLobby);
  head.append(roundInfo, wallInfo, btns);
  root.appendChild(head);

  // ---------------- 牌桌（中央：四方牌河 + 方位盘）
  const mid = el('div', 'mid');
  const table = el('div', 'table');
  const riverTop = el('div', 'triver top');
  const riverLeft = el('div', 'triver left');
  const riverRight = el('div', 'triver right');
  const riverBottom = el('div', 'triver bottom');
  const compass = el('div', 'compass');
  const cWinds = el('div', 'cwinds');
  const cInfo = el('div', 'cinfo');
  compass.append(cWinds, cInfo);
  table.append(riverTop, riverLeft, compass, riverRight, riverBottom);
  const logBox = el('div', 'logbox');
  const log = el('div', 'log');
  logBox.appendChild(log);
  mid.append(table, logBox);
  root.appendChild(mid);

  // ---------------- 三家（牌河搬到桌面了）
  const seats = el('div', 'seats');
  const seatEls = [null, null, null, null];
  for (let offset = 1; offset <= 3; offset++) {
    const s = (human + offset) % 4;
    const box = el('div', 'seat');
    box.dataset.seat = String(offset);
    const top = el('div', 'stop');
    const name = el('div', 'sname', SPACES[s]);
    const score = el('div', 'sscore', '0');
    top.append(name, score);
    const hand = el('div', 'shand');
    const meld = el('div', 'smeld');
    box.append(top, hand, meld);
    seats.appendChild(box);
    seatEls[s] = { box, name, score, hand, meld, river: null };
  }
  // 座位号 → 桌面方位（我在下方）
  const seatRiver = {
    [(human + 1) % 4]: riverRight,
    [(human + 2) % 4]: riverTop,
    [(human + 3) % 4]: riverLeft,
    [human]: riverBottom,
  };
  for (let s = 0; s < 4; s++) if (s !== human) seatEls[s].river = seatRiver[s];
  root.insertBefore(seats, mid);

  // ---------------- 我的区
  const mine = el('div', 'mytiles');
  const myTop = el('div', 'mytop');
  const myInfo = el('div', 'myinfo');
  const myName = el('div', 'sname', `${SPACES[human]}（${human} 号位）`);
  const myScore = el('div', 'sscore', '');
  myInfo.append(myName, myScore);
  const acts = el('div', 'acts');
  myTop.append(myInfo, acts);
  const myMeld = el('div', 'mymeld');
  const myRow = el('div', 'row');
  const hint = el('div', 'hint');
  mine.append(myTop, myMeld, myRow, hint);
  root.appendChild(mine);

  // ---------------- 结算遮罩
  const over = el('div', 'over hidden');
  root.appendChild(over);

  bTrustee.onclick = () => {
    trustee = !trustee;
    render();
    if (!remote && (g.phase !== 'TURN' || g.current === human)) queueStep(30);
  };
  let peek = false;
  if (remote) bPeek.style.display = 'none';
  else bPeek.onclick = () => { peek = !peek; render(); };
  bSound.onclick = () => {
    shell.settings.sound = !shell.settings.sound;
    shell.saveSettings();
    render();
  };
  bLobby.onclick = () => { clearTimeout(timer); shell.showLobby(); };

  // ---------------- 渲染
  function remaining() {
    return g.wall && g.wall.count != null ? g.wall.count : (g.wall && g.wall.remaining ? g.wall.remaining() : 0);
  }

  function seatHint(s) {
    if (g.phase === 'SETTLE') return '本局结束';
    if (g.phase === 'CLAIM') return `等 ${SPACES[g.lastDiscarder]} 出牌`;
    if (g.phase === 'SEA') return '海底';
    return g.current === s ? '出牌中…' : '';
  }

  function render() {
    closeChiPicker();
    roundInfo.textContent = `第 ${g.roundNo || 1} 局`;
    wallInfo.textContent = g.phase === 'SETTLE' ? '本局结束' : `牌墙 ${remaining()} 张`;
    bTrustee.classList.toggle('on', trustee);
    bPeek.classList.toggle('on', peek);
    if (remote) bTrustee.style.display = 'none';
    bSound.textContent = shell.settings.sound ? '音效开' : '音效关';

    for (let offset = 1; offset <= 3; offset++) {
      const s = (human + offset) % 4;
      const p = g.players[s];
      const ui = seatEls[s];
      ui.name.textContent = (s===g.dealer?'庄 · ':'')+SPACES[s];
      ui.score.textContent = `${p.score >= 0 ? '+' : ''}${p.score}`;
      ui.box.classList.toggle('turn', g.current === s && g.phase !== 'SETTLE');
      ui.hand.innerHTML = '';
      if (peek) {
        for (let t = 0; t < 27; t++) for (let i = 0; i < p.hand[t]; i++) ui.hand.appendChild(tileImg(t));
      } else {
        const visible = p.reveal?.tiles || [];
        for (let i = 0; i < sum(p.hand); i++) ui.hand.appendChild(i < visible.length ? tileImg(visible[i]) : tileBack());
      }
      ui.meld.innerHTML = '';
      appendMelds(ui.meld,p.melds);
      ui.river.innerHTML = '';
      for (const t of p.discards) ui.river.appendChild(tileImg(t, 'small'));
    }

    const me = g.players[human];
    // 桌面：我的牌河 + 方位盘
    riverBottom.innerHTML = '';
    for (const t of me.discards) riverBottom.appendChild(tileImg(t, 'tiny'));
    cWinds.innerHTML = '';
    for (let i = 0; i < 4; i++) {
      const s2 = (human + i) % 4;
      const w = el('span', 'cw' + (g.current === s2 && g.phase !== 'SETTLE' ? ' on' : ''));
      w.textContent = WINDS[i];
      cWinds.appendChild(w);
    }
    cInfo.textContent = g.phase === 'SETTLE'
      ? '本局结束'
      : `余牌 ${remaining()}　${g.lastDice ? '骰 ' + g.lastDice.join('+') + '=' + g.lastDice.reduce((a, b) => a + b, 0) : ''}`;
    myName.textContent = (human===g.dealer?'庄 · ':'')+`${SPACES[human]}（${human} 号位）`;
    myScore.textContent = remote
      ? `${me.score >= 0 ? '+' : ''}${me.score}`
      : `${me.score >= 0 ? '+' : ''}${me.score}（累计 ${total[human]}）`;
    myMeld.innerHTML = '';
    appendMelds(myMeld,me.melds);

    myRow.innerHTML = '';
    const hand = me.hand;
    for (let t = 0; t < 27; t++) {
      for (let i = 0; i < hand[t]; i++) {
        const img = tileImg(t);
        if (g.phase === 'TURN' && g.current === human && !trustee && !waitingServer) {
          img.classList.add('can');
          img.onclick = () => {
            if (remote) remoteSend('discard', [t, human]);
            else act(() => g.discard(t, human));
          };
        }
        myRow.appendChild(img);
      }
    }

    // 操作按钮
    acts.innerHTML = '';
    hint.textContent = '';
    if (remote) {
      pendingClaim = null;
      revealChoices = null;
      if (!waitingServer && !settled) {
        if (g.phase === 'CLAIM') pendingClaim = g.claimers().filter((c) => c.seat === human);
        else if (g.phase === 'REVEAL_CLAIM') revealChoices = remoteRevealChoices();
      }
    }
    if (waitingServer) {
      hint.textContent = '等待服务器确认…';
    } else if (g.phase === 'SETTLE') {
      hint.textContent = '本局结束';
    } else if (g.phase === 'TURN' && g.current === human && !trustee) {
      const turnActs = g.available(human);
      const names = { an_gang: '中途四喜', hu: '胡', kai_gang: '杠', bu: '补' };
      for (const kind of ['an_gang', 'hu', 'kai_gang', 'bu']) {
        for (const a of turnActs) {
          const [k, t] = a.split(':');
          if (k !== kind) continue;
          const b = el('button', 'btn act',
            (kind === 'an_gang' || t == null) ? names[kind] : `${names[kind]} ${tileName(+t)}`);
          b.onclick = () => {
            if (remote) {
              if (kind === 'hu') remoteSend('win', [human]);
              else remoteSend('declare', [kind, t == null ? undefined : +t, human]);
            } else {
              act(() => kind === 'hu' ? g.win(human) : g.declare(kind, t == null ? undefined : +t, human));
            }
          };
          acts.appendChild(b);
        }
      }
      hint.textContent = acts.children.length ? '请出牌或选择操作' : '请出牌';
    } else if (g.phase === 'CLAIM' && pendingClaim && pendingClaim.length) {
      const pick = c => {
          if (remote) remoteSend(c.kind === 'hu' ? 'doMultiWin' : 'doClaim', c.kind === 'hu' ? [human] : [human, c.kind, c.tiles || null]);
          else act(() => resolveLocalClaim(c));
      };
      for (const {choice:c,onClick} of groupChiChoices(orderedActions(pendingClaim),pick)) {
        const label = {hu:'胡',gang:'杠',bu:'补',peng:'碰'}[c.kind] || c.kind;
        const b = el('button','btn act',c.kind==='chi'?'吃':label+' '+tileName(c.tile ?? g.lastDiscard));
        b.onclick=onClick;
        acts.appendChild(b);
      }
      const pass = el('button', 'btn', '过');
      pass.onclick = () => { if (remote) remoteSend('passClaims', []); else act(() => resolveLocalClaim(null)); };
      acts.appendChild(pass);
    } else if (g.phase === 'REVEAL_CLAIM' && revealChoices && revealChoices.length) {
      const pick = c => {
          if (!remote) return;
          if (c.op === 'doRevealOwnerWin') remoteSend('doRevealOwnerWin', [c.tile]);
          else if (c.op === 'doRevealWin') remoteSend('doRevealWin', [[{ seat: human, tile: c.tile }]]);
          else if (c.op === 'doRevealClaim') remoteSend('doRevealClaim', [human, c.kind, c.tile, c.tiles || null]);
          else if (c.op === 'revealNextStage') remoteSend('revealNextStage', []);
          else if (c.op === 'passReveal') remoteSend('passReveal', []);
      };
      for(const {choice:c,onClick} of groupChiChoices(orderedActions(revealChoices),pick)) {
        const b=el('button','btn act',c.kind==='chi'?'吃':c.label);
        b.onclick=onClick;
        acts.appendChild(b);
      }
    } else if (g.phase === 'ROBBING') {
      const robbers = g.robbers();
      if (remote ? robbers.includes(human) : robbers[0]===human) {
        const b = el('button', 'btn act', g.pending.kind==='bu'?'抢补':'抢杠胡');
        b.onclick = () => { if (remote) remoteSend('resolveRobbing', [human]); else act(() => g.resolveRobbing(human)); };
        const p = el('button', 'btn', '过');
        p.onclick = () => { if (remote) remoteSend('resolveRobbing', [null]); else act(() => g.resolveRobbing(robbers.find(s => s !== human) ?? null)); };
        acts.append(b, p);
      }
    } else if (g.phase === 'SEA') {
      const seaActs = g.seaAvailable(human) || [];
      if (seaActs.includes('sea_take')) {
        const b = el('button', 'btn act', '抢海底');
        b.onclick = () => { if (remote) remoteSend('seaTake', []); else act(() => g.seaTake()); };
        const p = el('button', 'btn', '过');
        p.onclick = () => { if (remote) remoteSend('seaPass', []); else act(() => g.seaPass()); };
        acts.append(b, p);
      }
    }
  }

  function resolveLocalClaim(choice) {
    const accepted = g.claimers().filter(c => c.seat !== human);
    if (choice) accepted.push(choice);
    const rank = {hu:0,gang:1,bu:2,peng:3,chi:4};
    const best = accepted.sort((a,b) => rank[a.kind]-rank[b.kind])[0];
    if (best) g.doClaim(best.seat,best.kind,best.tiles);
    else g.passClaims();
  }

  function remoteRevealChoices() {
    const out = [];
    const stage = g.revealStage || 'owner_hu';
    if (stage === 'owner_hu') {
      if (g.current === human) {
        const t = g.revealOwnerHuTile();
        if (t != null) {
          out.push({ op: 'doRevealOwnerWin', tile: t, label: '胡' });
          for (const c of g.revealClaims().filter((c) => c.seat === human && c.kind === 'continue_gang')) {
            out.push({ op: 'doRevealClaim', kind: 'continue_gang', tile: c.tile, label: `杠 ${tileName(c.tile)}` });
          }
          out.push({ op: 'revealNextStage', label: '过' });
        }
      }
    } else if (stage === 'other_hu') {
      const hus = g.revealOtherHus().filter((h) => h.seat === human);
      for (const h of hus) out.push({ op: 'doRevealWin', tile: h.tile, label: '胡' });
      if (hus.length) out.push({ op: 'revealNextStage', label: '过' });
    } else {
      const claims = g.revealClaims().filter((c) => c.seat === human);
      for (const c of claims) {
        const nm = c.kind === 'continue_gang' || c.kind === 'gang' ? '杠' : c.kind === 'peng' ? '碰' : '吃';
        out.push({ op: 'doRevealClaim', kind: c.kind, tile: c.tile, tiles: c.tiles, label: `${nm} ${tileName(c.tile)}` });
      }
      if (claims.length) out.push({ op: 'passReveal', label: '过' });
    }
    return out;
  }

  function remoteSend(op, args = []) {
    if (!remote || settled || waitingServer) return;
    waitingServer = true;
    try { remote.send({ op, args }); }
    catch (e) { waitingServer = false; hint.textContent = '网络错误：' + e.message; return; }
    pendingClaim = null;
    revealChoices = null;
    render();
  }

  function applyRemote(a) {
    if (!remote || !a) return;
    g._replay = true;
    try { g[a.op](...(a.args || [])); }
    catch (e) {
      g._replay = false;
      waitingServer = false;
      hint.textContent = '同步失败：' + e.message;
      renderLog();
      return;
    }
    g._replay = false;
    waitingServer = false;
    pendingClaim = null;
    revealChoices = null;
    afterState();
    render();
    renderLog();
    if (g.phase === 'SETTLE') settle();
  }

  function cancelWaiting(msg) {
    waitingServer = false;
    pendingClaim = null;
    revealChoices = null;
    render();
    if (msg) hint.textContent = msg;
  }

  // ---------------- 日志
  const LOG_TEXT = {
    draw: (e) => remote && e.seat !== human ? SPACES[e.seat] + " 摸牌" : `${SPACES[e.seat]} 摸 ${tileName(e.tile)}`,
    discard: (e) => `${SPACES[e.seat]} 打出 ${tileName(e.tile)}`,
    claim: (e) => `${SPACES[e.seat]} ${({ hu: '胡', gang: '杠', bu: '补', peng: '碰', chi: '吃' })[e.kind]} ${(e.tiles || []).map(tileName).join(' ')}`,
    win: (e) => `${SPACES[e.seat]} ${e.from == null ? '自摸' : '胡（' + SPACES[e.from] + '点炮）'} ${e.parts ? e.parts.map(p => p.tiles.map(tileName).join('、') + ' ' + p.bigs.join('、') + ' ×' + p.x + ' +' + p.total).join(' / ') : (e.bigs || []).join('、') + ' ×' + (e.x ?? 1)}${e.winTile != null ? ' ' + tileName(e.winTile) : ''}`,
    deal_hu: (e) => `${SPACES[e.seat]} 起手胡 ${e.type}`,
    reveal: (e) => `${SPACES[e.seat]} 亮牌 ${[].concat(e.tiles ?? []).map((t) => (t == null ? '?' : tileName(t))).join(' ')}`,
    reveal_off: (e) => `${SPACES[e.seat]} 收牌`,
    sea_start: () => '抢海底',
    bird_fill: () => '牌不足，已自动补齐',
    reveal_gang: e => '开杠亮牌 ' + e.tiles.map(tileName).join(' '),
    sea_pass: (e) => `${SPACES[e.seat]} 不抢海底`,
    liuju: () => '流局',
  };

  function renderLog() {
    const lines = [];
    for (const e of g.log) {
      const f = LOG_TEXT[e.ev];
      if (f) lines.push(f(e));
    }
    log.textContent = lines.slice(-120).join('\n');
    logBox.scrollTop = logBox.scrollHeight;
  }

  // ---------------- 流程
  function act(fn, sound) {
    if (settled || remote) return;
    try {
      fn();
    } catch (err) {
      hint.textContent = `操作失败：${err.message}`;
      return;
    }
    if (sound) playSound(sound, !shell.settings.sound);
    pendingClaim = null;
    revealChoices = null;
    drive();
  }

  function afterState() {
    for (const e of g.log.slice(-3)) {
      if (e.ev === 'claim' && e.seat !== human) playSound(e.kind, !shell.settings.sound);
      if (e.ev === 'win') playSound(e.from == null ? 'zimo' : 'hu', !shell.settings.sound);
    }
  }

  function settle() {
    if (settled) return;
    settled = true;
    if (!remote) {
      for (const p of g.players) {
        total[p.seat] += p.score;
        p.total = total[p.seat];
      }
    }
    const rows = g.players.map(p => `${SPACES[p.seat]}：${p.score >= 0 ? '+' : ''}${p.score}`);
    over.innerHTML = '';
    over.appendChild(el('div', 'otitle', '本局结算'));
    for (const r of rows) over.appendChild(el('div', 'orow', r));
    const bar = el('div', 'obar');
    if (!remote && (!rules.rounds || g.roundNo < rules.rounds)) {
      const again = el('button', 'btn act', '再来一局');
      again.onclick = () => shell.startRound({
        dealer: g.nextDealer,
        total,
        roundNo: (g.roundNo || 1) + 1,
        rules,
      });
      bar.append(again);
    }
    const lobby = el('button', 'btn', '回大厅');
    lobby.onclick = () => shell.showLobby();
    if(!bar.childElementCount)bar.append(lobby);
    over.appendChild(bar);
    over.classList.remove('hidden');
    if (!remote) shell.onRoundEnd && shell.onRoundEnd(g, total);
  }

  function step() {
    if (settled || remote) return;
    if (g.phase === 'SETTLE') { settle(); render(); renderLog(); return; }

    if (g.phase === 'TURN') {
      if (g.current === human && !trustee) { render(); renderLog(); return; }
      playBotTurn(g);
      render(); renderLog();
      queueStep();
      return;
    }

    if (g.phase === 'CLAIM') {
      const claims = g.claimers();
      const winners = claims.filter(c => c.kind === 'hu').map(c => c.seat);
      if (winners.some(s => s !== human)) {
        g.doMultiWin(winners);
        render(); renderLog(); queueStep();
        return;
      }
      const mine = claims.filter((c) => c.seat === human);
      if (mine.length && !trustee) { pendingClaim = mine; render(); renderLog(); return; }
      const others = trustee ? claims : claims.filter((c) => c.seat !== human);
      if (others.length) {
        const RANK = { hu: 0, gang: 1, bu: 2, peng: 3, chi: 4 };
        let best = null;
        for (const c of others) {
          const b = pickClaim(others, c.seat);
          if (b && (!best || RANK[b.kind] < RANK[best.kind])) best = b;
        }
        if (best?.kind === 'hu') g.doMultiWin(others.filter(c => c.kind === 'hu').map(c => c.seat));
        else if (best) g.doClaim(best.seat, best.kind, best.tiles);
        else g.passClaims();
      } else {
        g.passClaims();
      }
      render(); renderLog();
      queueStep();
      return;
    }

    if (g.phase === 'REVEAL_CLAIM') {
      const stage = g.revealStage || 'owner_hu';
      if (stage === 'owner_hu') {
        const t = g.revealOwnerHuTile();
        if (t != null) { g.doRevealOwnerWin(t); }
        else g.revealStage = 'other_hu';
      } else if (stage === 'other_hu') {
        const hus = g.revealOtherHus();
        if (hus.length) { g.doRevealWin(hus); }
        else g.revealStage = 'claim';
      } else {
        const claims = g.revealClaims();
        if (!claims.length) g.passReveal();
        else { const c = claims[0]; g.doRevealClaim(c.seat, c.kind, c.tile, c.tiles || null); }
      }
      render(); renderLog();
      queueStep();
      return;
    }

    if (g.phase === 'ROBBING') {
      const robbers = g.robbers();
      if (robbers[0]===human && !trustee) { render(); renderLog(); return; }
      g.resolveRobbing(robbers[0] ?? null);
      render(); renderLog();
      queueStep();
      return;
    }

    if (g.phase === 'SEA') {
      if (g.seaAvailable(g.seaAsker()).includes('sea_take')) {
        if (g.seaAsker() === human && !trustee) { render(); renderLog(); return; }
        g.seaTake();
      } else g.seaPass();
      render(); renderLog();
      queueStep();
      return;
    }

    render(); renderLog();
  }

  function queueStep(delay=950) {
    clearTimeout(timer);
    timer = setTimeout(step, g.phase==='TURN'&&g.current!==human ? BOT_TURN_MS : delay);
  }
  function drive() {
    if (remote) return;
    if (g.phase==='TURN' && g.current!==human) queueStep();
    else step();
  }

  try {
    render();
  } catch (e) {
    document.title = "RENDER_ERR " + (e && e.stack ? e.stack : e);
    throw e;
  }
  renderLog();
  drive();
  if (remote && g.phase === 'SETTLE') settle();
  return {
    game: g,
    render,
    renderLog,
    applyRemote,
    cancelWaiting,
    exit() { clearTimeout(timer); },
  };
}

/** 外壳（shell.js）用的入口：管理多局轮转、累计分、与大厅/统计的对接 */
export class App {
  constructor(holder, opts = {}) {
    this.holder = holder;
    this.opts = opts;
    this.rules = { ...opts.rules, rounds: opts.rounds ?? 0 };
    this.total = [0, 0, 0, 0];
    this.roundNo = 1;
    this.dealer = 0;
    const self = this;
    this.shell = {
      settings: { speed: opts.speed ?? 2, sound: opts.sound !== false },
      saveSettings() {
        opts.onSettings && opts.onSettings({ speed: self.shell.settings.speed, sound: self.shell.settings.sound });
      },
      showLobby() { opts.onExit && opts.onExit(); },
      startRound(o) { self.startRound(o); },
      onRoundEnd(g, total) {
        opts.onSettle && opts.onSettle({
          ts: Date.now(), seed: g.seed, rules: g.rules, dealer: g.dealer,
          scores: g.players.map(p=>p.score),
          winners: g.log.filter(e=>e.ev==='win').map(({seat,from,bigs})=>({seat,from,bigs})),
          wins: g.players.map(p=>g.log.some(e=>e.ev==='win' && e.seat===p.seat)),
          total: total.slice(),
          roundNo: self.roundNo,
          log: g.log,
          players: g.players.map((p) => ({ seat: p.seat, score: p.score })),
        });
      },
    };
    this.startRound({ dealer: this.dealer, total: this.total, roundNo: 1 });
  }

  startRound({ dealer = this.dealer, total = this.total, roundNo = 1, rules = this.rules } = {}) {
    this.total = total.slice();
    this.roundNo = roundNo;
    this.dealer = dealer;
    if (this.view) this.view = null;
    this.view = openGame(this.shell, this.holder, {
      rules, dealer, total: this.total, roundNo, seed: Date.now() % 100000,
    });
  }
}
