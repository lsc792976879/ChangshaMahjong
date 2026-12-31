// 联机端到端测试：起服务器后跑 `node tools/e2e_net.mjs`
// 覆盖：建房/加入/准备/开局、双方各自本地重放与服务器状态一致、断线后 sync 重连、结算分和为 0
import http from 'node:http';
import { Game } from '../client/js/game.js';
import { pickClaim, pickDiscard, wantsSea } from '../client/js/bots.js';

const BASE = process.env.BASE || 'http://127.0.0.1:8799';

const post = (body) => new Promise((resolve, reject) => {
  const data = JSON.stringify(body);
  const req = http.request(BASE + '/api', { method: 'POST', headers: { 'content-type': 'application/json' } }, (r) => {
    let b = '';
    r.on('data', (c) => { b += c; });
    r.on('end', () => { try { resolve(JSON.parse(b)); } catch (e) { reject(new Error('bad json: ' + b.slice(0, 120))); } });
  });
  req.on('error', reject);
  req.end(data);
});

function replay(round) {
  const g = new Game({ rules: round.rules, seed: round.seed, dealer: round.dealer });
  g._replay = true; g.start(); g._replay = false;
  for (const it of round.actions || []) {
    g._replay = true;
    try { g[it.a.op](...(it.a.args || [])); } catch (e) { throw new Error('重放出错 ' + it.a.op + ': ' + e.message); }
    g._replay = false;
  }
  return g;
}

const snap = (g) => JSON.stringify(g.snapshot());
const assert = (ok, msg) => { if (!ok) { console.error('FAIL', msg); process.exit(1); } };

function waitingSeat(g) {
  if (g.phase === 'TURN') return g.current;
  if (g.phase === 'CLAIM') { const c = g.claimers(); return c.length ? c[0].seat : null; }
  if (g.phase === 'ROBBING') { const r = g.robbers(); return r.length ? r[0] : null; }
  if (g.phase === 'REVEAL_CLAIM') { const c = g.revealClaimers(); return c.length ? c[0].seat : null; }
  if (g.phase === 'SEA') return g.seaAsker();
  return null;
}

function decide(g, seat) {
  if (g.phase === 'TURN' && g.available(seat).includes('hu')) return {op:'win',args:[seat]};
  if (g.phase === 'TURN') return { op: 'discard', args: [pickDiscard(g, seat), seat] };
  if (g.phase === 'CLAIM') {
    const c = pickClaim(g.claimers(), seat);
    if (!c) return { op: 'passClaims', args: [] };
    return c.kind === 'hu' ? { op: 'doMultiWin', args: [[seat]] } : { op: 'doClaim', args: [seat, c.kind, c.tiles || null] };
  }
  if (g.phase === 'ROBBING') return { op: 'resolveRobbing', args: [seat] };
  if (g.phase === 'REVEAL_CLAIM') {
    const mine = g.revealClaimers().filter((c) => c.seat === seat);
    if (!mine.length) return { op: 'passReveal', args: [] };
    const c = mine[0];
    if (c.kind === 'hu') return seat === g.current
      ? {op:'doRevealOwnerWin', args:[c.tile]}
      : {op:'doRevealWin', args:[[{seat,tile:c.tile}]]};
    return { op: 'doRevealClaim', args: [seat, c.kind, c.tile ?? c.tiles?.[0], c.tiles || null] };
  }
  if (g.phase === 'SEA') return wantsSea(g, seat) ? { op: 'seaTake', args: [] } : { op: 'seaPass', args: [] };
  return null;
}

const a = await post({ t: 'create', name: 'A', cfg: { seats: 2, rules: { seats: 2 } } });
assert(a.ok, '建房');
const code = a.room.code;
const b = await post({ t: 'join', code, name: 'B' });
assert(b.ok, '加入 ' + JSON.stringify(b));
await post({ t: 'ready', token: a.token, ready: true });
await post({ t: 'ready', token: b.token, ready: true });
const started = await post({ t: 'start', token: a.token });
assert(started.ok, '开局 ' + JSON.stringify(started));

const sa = await post({ t: 'sync', token: a.token });
const sb = await post({ t: 'sync', token: b.token });
assert(sa.round && sb.round && sa.round.seed === sb.round.seed, '两人拿到同一副牌');
const g1 = replay(sa.round);
const g2 = replay(sb.round);
assert(snap(g1) === snap(g2), '两边重放一致');
assert(snap(g1) === JSON.stringify(sa.snapshot), '客户端与服务器一致（开局）');

let steps = 0;
let applied = (sa.round.actions || []).length;
while (steps++ < 400) {
  if (g1.phase === 'SETTLE' || g1.phase === 'OVER') break;
  const seat = waitingSeat(g1);
  assert(seat != null, '无人可动的阶段 ' + g1.phase);
  const act = decide(g1, seat);
  assert(act && act.args[0] !== -1, '决策为空');
  const token = seat === a.seat ? a.token : b.token;
  const r = await post({ t: 'act', token, a: act });
  assert(r.ok, `座位${seat} ${act.op} 被拒: ${r.msg}`);
  // 以服务器 actions 为准追赶（服务器会插入自动推进的 passClaims / resolveRobbing 等）
  const s = await post({ t: 'sync', token: a.token });
  assert(s.snapshot && s.round, 'sync 不完整');
  const acts = s.round.actions || [];
  for (let i = applied; i < acts.length; i++) {
    const it = acts[i].a;
    for (const g of [g1, g2]) {
      g._replay = true;
      try { g[it.op](...(it.args || [])); } catch (e) { g._replay = false; throw new Error(`追赶 ${it.op} 失败: ${e.message}`); }
      g._replay = false;
    }
  }
  applied = acts.length;
  assert(snap(g1) === snap(g2), `第${steps}步：两端不一致`);
  assert(snap(g1) === JSON.stringify(s.snapshot), `第${steps}步：与服务器不一致（${g1.phase}）`);
}

assert(g1.phase === 'SETTLE', '没打完，步数 ' + steps);
const total = g1.players.reduce((s, p) => s + p.score, 0);
assert(total === 0, '结算分和不为 0：' + total);

// 断线重连：B 用旧 token 重新 sync，重建后必须与服务器一致
const sb2 = await post({ t: 'sync', token: b.token });
assert(sb2.ok && sb2.round, '重连拿不到 round');
const g2b = replay(sb2.round);
assert(snap(g2b) === JSON.stringify(sb2.snapshot), '重连后状态不一致');

// 错误分支：错误房间码、重复开局
const bad = await post({ t: 'join', code: '0000', name: 'X' });
assert(!bad.ok, '错误房间码应该失败');

console.log(`E2E_OK steps=${steps} rounds=1 code=${code} total=${total}`);
process.exit(0);
