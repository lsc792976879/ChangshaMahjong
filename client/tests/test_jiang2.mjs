import { Game, makePlayer } from '../js/game.js';

const tile = (suit, rank) => suit * 9 + (rank - 1);
const W = 0, T = 1, S = 2;   // 万 筒 条

const mk = (list) => {
  const g = new Game({ seed: 1 });
  g.players = [makePlayer(0), makePlayer(1), makePlayer(2), makePlayer(3)];
  g.current = 0;
  g.phase = 'TURN';
  const c = new Array(27).fill(0);
  for (const t of list) c[t] += 1;
  g.players[0].hand = c;
  return g;
};

const gang = (list) => list.concat([list[0], list[0], list[0], list[0]]);

let pass = 0, fail = 0;
const check = (name, got, want) => {
  const ok = got === want;
  console.log(`${ok ? 'OK' : 'FAIL'}  ${name}: got=${got} want=${want}`);
  ok ? pass++ : fail++;
};

// 1. 14将 结构 (4刻子+将) → 胡
{
  const g = mk([tile(W,2),tile(W,2),tile(W,2), tile(W,5),tile(W,5),tile(W,5),
    tile(W,8),tile(W,8),tile(W,8), tile(T,2),tile(T,2),tile(T,2), tile(T,5),tile(T,5)]);
  check('14将(结构) 胡', g.canWinWith(g.players[0], g.players[0].hand), true);
  check('  含将一色', g.bigHuTypes(g.players[0]).includes('将一色'), true);
}
// 2. 14将 无结构 (4+4+3+3) → 胡（本次修复点）
{
  const g = mk([tile(W,2),tile(W,2),tile(W,2),tile(W,2), tile(W,5),tile(W,5),tile(W,5),tile(W,5),
    tile(W,8),tile(W,8),tile(W,8), tile(T,2),tile(T,2),tile(T,2)]);
  check('14将(无结构4+4+3+3) 胡', g.canWinWith(g.players[0], g.players[0].hand), true);
  check('  含将一色', g.bigHuTypes(g.players[0]).includes('将一色'), true);
}
// 3. 15将 (1杠) → 胡
{
  const g = mk([tile(W,2),tile(W,2),tile(W,2), tile(W,5),tile(W,5),tile(W,5),
    tile(W,8),tile(W,8),tile(W,8), tile(T,2),tile(T,2),tile(T,2), tile(T,5)]);
  g.players[0].melds = [{ type: 'kai_gang', tiles: [tile(T,5),tile(T,5),tile(T,5),tile(T,5)] }];
  check('15将(1杠) 胡', g.canWinWith(g.players[0], g.players[0].hand), true);
}
// 4. 13将 + 1 非将 → 不胡
{
  const g = mk([tile(W,2),tile(W,2),tile(W,2), tile(W,5),tile(W,5),tile(W,5),
    tile(W,8),tile(W,8),tile(W,8), tile(T,2),tile(T,2),tile(T,2), tile(T,5), tile(W,1)]);
  check('14张(13将+1万) 不胡', g.canWinWith(g.players[0], g.players[0].hand), false);
}
// 5. 14将(4相同) 可杠
{
  const g = mk([tile(W,2),tile(W,2),tile(W,2),tile(W,2), tile(W,5),tile(W,5),tile(W,5),
    tile(W,8),tile(W,8),tile(W,8), tile(T,2),tile(T,2),tile(T,2), tile(T,5)]);   // 二万×4 + 五万×3 + 八万×3 + 二筒×3 + 五筒 = 14
  const t = tile(W,2);
  const ok = g.available(0).includes(`kai_gang:${t}`);
  check('14将(4相同) 可杠', ok, true);
}
// 6. 4+4+4+2 无结构，杠 4 张后仍将一色可胡（gangJiangOk 边角）
{
  const g = mk([tile(W,2),tile(W,2),tile(W,2),tile(W,2), tile(W,5),tile(W,5),tile(W,5),tile(W,5),
    tile(W,8),tile(W,8),tile(W,8),tile(W,8), tile(T,2),tile(T,2)]);
  const t = tile(W,2);
  check('4+4+4+2 杠后可胡(结构)', g.available(0).includes(`kai_gang:${t}`), true);
}

// 7. 13将 + 1非将 且 4相同，杠后无法胡（9将无法成 3 刻子）→ 不能杠
{
  const g = mk([tile(W,2),tile(W,2),tile(W,2),tile(W,2), tile(W,5),tile(W,5),tile(W,5),
    tile(W,8),tile(W,8),tile(W,8), tile(T,2),tile(T,2), tile(T,5), tile(W,1)]);   // 二万×4 + 五万×3 + 八万×3 + 二筒×2 + 五筒 + 一万 = 14
  const t = tile(W,2);
  const acts = g.available(0);
  check('13将+1万(杠后无胡) 不可杠', acts.includes(`kai_gang:${t}`), false);
}

console.log(`\nPASS ${pass}  FAIL ${fail}`);
if (fail) process.exit(1);
