import { Game } from '../js/game.js';
import { tile, empty, countsFrom, sum } from '../js/rules.js';

// 复现：自己 4 张 2 筒开杠 → 无人认领 → 检查不变量
function invariant(g, tag) {
  const wall = g.wall;
  // 统计所有牌：手牌 + 副露 + 牌河(discards) + 牌墙剩余
  const total = empty();
  let wallRemaining = 0;
  for (let i = 0; i < 108; i++) {
    if (!wall.isTaken(i)) { total[wall.tiles[i]] += 1; wallRemaining += 1; }
  }
  for (const p of g.players) {
    for (let t = 0; t < 27; t++) total[t] += p.hand[t];
    for (const m of p.melds) for (const x of m.tiles) total[x] += 1;
    for (const x of p.discards) total[x] += 1;
  }
  for (const x of (g.revealed || [])) total[x] += 1;
  const bad = [];
  for (let t = 0; t < 27; t++) if (total[t] > 4) bad.push(`${t}=${total[t]}`);
  const handSum = g.players.map((p) => sum(p.hand)).join(',');
  const meldSum = g.players.map((p) => p.melds.reduce((a, m) => a + m.tiles.length, 0)).join(',');
  const discSum = g.players.map((p) => p.discards.length).join(',');
  console.log(`${tag} | 超4:${bad.length ? bad.join(' ') : '无'} | 手牌:${handSum} 副露:${meldSum} 牌河:${discSum} 墙剩:${wallRemaining} | phase=${g.phase} current=${g.current}`);
  return bad;
}

const seed = 42;
const g = new Game({ seed, seats: 4, rules: { gangReveal: 2 } });
g.start();
// 直接注入我的手牌（seat 0）：4×2筒 + 1万×3 + 2,3,4万 + 5,6,7万 + 5筒
const T2 = tile(1, 2); // 2筒 = 10
const me = g.players[0];
me.hand = countsFrom([T2, T2, T2, T2, 0, 0, 0, 1, 2, 3, 4, 5, 6, 13]);
g.current = 0;
g.phase = 'TURN';
g.lastDiscarder = null;

console.log('开杠前 2筒 inHand=', me.hand[T2]);
invariant(g, '开杠前');

// 开杠
g.declare('kai_gang', T2, 0);
console.log('declare 后 phase=', g.phase, 'melds=', me.melds.length, 'hand2筒=', me.hand[T2]);
invariant(g, '开杠后(ROBBING)');

// 无人抢杠
const r = g.robbers();
console.log('robbers=', r);
g.resolveRobbing(null);
console.log('resolveRobbing 后 phase=', g.phase, 'revealed=', g.revealed, 'revealStage=', g.revealStage);
invariant(g, '亮墩后(REVEAL_CLAIM)');

// 模拟 advanceReveal 无人认领
const claims = g.revealClaims();
console.log('revealClaims=', claims.length);
g.passReveal();
console.log('passReveal 后 phase=', g.phase, 'current=', g.current);
invariant(g, 'passReveal 后(轮到下家)');
console.log('owner discards=', me.discards, '下家(seat1) 该摸牌');
