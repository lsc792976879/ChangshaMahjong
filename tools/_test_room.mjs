// 临时测试：1 真人 + 3 机器人完整一局 + 日志落盘
import { Game } from '../client/js/game.js';
import { pickDiscard, botClaim } from '../client/js/bots.js';

const BASE = process.argv[2] || 'http://127.0.0.1:8791';
const post = async (t, extra = {}) => {
  const r = await fetch(BASE + '/api', { method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ t, ...extra }) });
  return r.json();
};

const c = await post('create', { name: '测试', cfg: { seats: 4, rules: { seats: 4 } } });
if (!c.ok) { console.error('create fail', c); process.exit(1); }
const token = c.token;
for (let i = 0; i < 3; i++) {
  const b = await post('add_bot', { token });
  if (!b.ok) { console.error('add_bot fail', b); process.exit(1); }
}
const st = await post('start', { token });
if (!st.ok) { console.error('start fail', st); process.exit(1); }
let g = null; let seen = 0; let sent = 0; let idle = 0;
let lastActionCount = 0;
for (let step = 0; step < 3000; step++) {
  const s = await post('sync', { token });
  if (!s.ok) { console.error('sync fail', s); process.exit(1); }
  if (!s.round) { await sleep(20); continue; }
  const acts = s.round.actions || [];
  if (!g) {
    g = new Game({ rules: s.round.rules, seed: s.round.seed, dealer: s.round.dealer });
    g._replay = true; g.start(); g._replay = false;
  }
  while (seen < acts.length) {
    const it = acts[seen++];
    g._replay = true;
    try { g[it.a.op](...(it.a.args || [])); } catch (e) { console.error('replay fail', it, e.message); process.exit(1); }
    g._replay = false;
  }
  if (JSON.stringify(g.snapshot()) !== JSON.stringify(s.snapshot)) throw Error('服务器与本地重放不一致');
  if (s.room.phase === 'settle' || g.phase === 'SETTLE' || g.phase === 'OVER') {
    console.log('ROOM_OK actions=' + acts.length + ' log=' + g.log.length + ' phase=' + g.phase);
    console.log('scores', g.players.map((p) => p.score).join(','));
    await sleep(200);
    process.exit(0);
  }
  if (acts.length > sent) { sent = acts.length; idle = 0; }
  if (acts.length < lastActionCount) { console.error('actions shrank'); process.exit(1); }
  lastActionCount = acts.length;
  let act = null;
  if (g.phase === 'TURN' && g.current === 0) {
    if (g.available(0).includes('hu')) act = { op: 'win', args: [0] };
    else act = { op: 'discard', args: [pickDiscard(g, 0), 0] };
  } else if (g.phase === 'CLAIM') {
    const mine = g.claimers().filter((c) => c.seat === 0);
    if (mine.length) {
      const c0 = botClaim(g, 0);
      act = c0 && c0.kind === 'hu' ? { op: 'doMultiWin', args: [[0]] }
        : c0 ? { op: 'doClaim', args: [0, c0.kind, c0.tiles || null] }
        : { op: 'passClaims', args: [] };
    }
  } else if (g.phase === 'ROBBING') {
    if (g.robbers().includes(0)) act = { op: 'resolveRobbing', args: [0] };
  } else if (g.phase === 'REVEAL_CLAIM') {
    const stage = g.revealStage || 'owner_hu';
    if (stage === 'owner_hu') {
      const t = g.revealOwnerHuTile();
      if (t != null && g.current === 0) act = { op: 'doRevealOwnerWin', args: [t] };
    } else if (stage === 'other_hu') {
      const h = g.revealOtherHus().find((x) => x.seat === 0);
      if (h) act = { op: 'doRevealWin', args: [[h]] };
    } else {
      const claimed = g.revealClaims().filter((c) => c.seat === 0);
      if (claimed.length) {
        const c0 = claimed[0];
        act = { op: 'doRevealClaim', args: [0, c0.kind, c0.tile, c0.tiles || null] };
      }
    }
  } else if (g.phase === 'SEA') {
    if (g.seaAsker() === 0 && g.seaAvailable(0).includes('sea_take')) act = { op: 'seaTake', args: [] };
  }
  if (act) {
    // 避免重复发送：等 actions 已经比上次 sent 大再发
    if (acts.length <= sent) {
      const r = await post('act', { token, a: act });
      if (!r.ok) { console.error('act fail', act, r); }
      sent = acts.length + 1;
    }
  }
  await sleep(10);
  idle++;
  if (idle > 3000) { console.error('stuck', g.phase, g.current, acts.length); process.exit(1); }
}
console.error('too many steps');
process.exit(1);
function sleep(ms) { return new Promise((r) => setTimeout(r, ms)); }
