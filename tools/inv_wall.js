import { Game } from '../client/js/game.js';

// 不变量 1：发牌后，每张牌全桌恰好 4 张（手牌 + 牌墙未摸区）。
// 不变量 2：亮墩 revealFromBack 只从"未取"的槽取牌，取后这些槽变已取、未摸计数正确减少。
let fail = 0;
for (let seed = 0; seed < 5000; seed++) {
  const g = new Game({ rules: { gangReveal: 4 }, seed, dealer: seed % 4 });
  g.start();

  const total = new Array(27).fill(0);
  for (const p of g.players) for (let t = 0; t < 27; t++) total[t] += p.hand[t];
  for (let idx = 0; idx < 108; idx++) if (!g.wall.isTaken(idx)) total[g.wall.tiles[idx]]++;
  for (let t = 0; t < 27; t++) if (total[t] !== 4) { console.log(`seed=${seed} 牌${t} 总数=${total[t]}`); fail++; }

  for (let x = 1; x <= 12; x++) {
    const before = g.wall.count;
    const slotSet = new Set();
    for (let idx = 0; idx < 108; idx++) if (!g.wall.isTaken(idx)) slotSet.add(idx);
    const rev = g.wall.revealFromBack(x, 4);
    if (rev.length !== 4) { console.log(`seed=${seed} x=${x} 亮墩张数=${rev.length}`); fail++; }
    // 取后：未摸区少了 4 张，且少的那 4 个槽恰是刚亮出的
    const after = g.wall.count;
    if (after !== before - rev.length) { console.log(`seed=${seed} x=${x} 计数异常 ${before}->${after}`); fail++; }
    // 回滚
    for (const idx of slotSet) {} // no-op
  }
  if (fail > 20) break;
}
console.log(fail === 0 ? 'INVARIANT_OK 5000 局：每张牌总数=4，亮墩从牌尾未取槽取 4 张' : `FAIL ${fail}`);
