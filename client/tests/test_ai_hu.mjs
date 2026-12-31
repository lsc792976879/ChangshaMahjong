import { Game } from '../js/game.js';

// 复现用户场景：你（seat0）打出一张牌，下家（seat1）能胡 → claimers 必须包含 {seat:1, kind:'hu'}
const g = new Game({ rules: { seats: 4, birds: 2, mode: 'mul', cap: 64, base: 1, yaoJiang: false, selfDrawOnly: false, gangReveal: 2 }, dealer: 0 });
g.start();
for (const p of g.players) { p.dealHu = []; p.reveal = null; }

// 下家（seat1）13 张清一色听 5万（index 4）：1万×3 2万×3 3万×3 4万×3 + 5万×1
const p1 = g.players[1];
p1.hand = new Array(27).fill(0);
for (const t of [0,0,0, 1,1,1, 2,2,2, 3,3,3, 4]) p1.hand[t] += 1;

// 你（seat0）打 5万（index 4）
g.lastDiscard = 4;
g.lastDiscarder = 0;
g.current = 1;

const cs = g.claimers();
const hus = cs.filter((c) => c.kind === 'hu');
console.log('claimers =', JSON.stringify(cs));
console.log('AI hu seats =', JSON.stringify(hus.map((h) => h.seat)));
if (hus.some((h) => h.seat === 1)) {
  g.doMultiWin(hus.map((h) => h.seat));
  console.log('AI_HU_OK phase=' + g.phase);
  const wins = g.log.filter((e) => e.ev === 'win');
  console.log('win log =', JSON.stringify(wins.map((w) => ({ seat: w.seat, from: w.from }))));
} else {
  console.log('FAIL: AI hu missing');
  process.exit(1);
}
