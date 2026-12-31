import { Game, makePlayer } from '../client/js/game.js';
import { canKaiGang, countsFrom, isYao } from '../client/js/rules.js';

const W = 0, T = 9, S = 18;
const wan = (n) => W + n - 1, tong = (n) => T + n - 1, suo = (n) => S + n - 1;

function mk(handTiles, melds = []) {
  const g = new Game({ rules: {} });
  g.players = [makePlayer(0), makePlayer(1), makePlayer(2), makePlayer(3)];
  const p = g.players[0];
  p.hand = countsFrom(handTiles);
  p.melds = melds;
  return g;
}

let fail = 0;
function chk(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  if (!ok) { console.log(`✗ ${name}: got=${JSON.stringify(got)} want=${JSON.stringify(want)}`); fail++; }
  else console.log(`✓ ${name}`);
}

// 1. 将一色：14 张全将，有结构（4 刻 + 将）→ 胡
{
  const g = mk([wan(2), wan(2), wan(2), wan(5), wan(5), wan(5), wan(8), wan(8), wan(8), tong(2), tong(2), tong(2), tong(5), tong(5)]);
  chk('14将(结构) 胡', g.canWinWith(g.players[0], g.players[0].hand), true);
}

// 2. 将一色：14 张全将，无结构（4+4+3+3）→ 应该胡（当前可能拒绝）
{
  const g = mk([wan(2), wan(2), wan(2), wan(2), wan(5), wan(5), wan(5), wan(5), wan(8), wan(8), wan(8), tong(2), tong(2), tong(2)]);
  chk('14将(无结构 4+4+3+3) 胡', g.canWinWith(g.players[0], g.players[0].hand), true);
}

// 3. 将一色带杠：杠一次 15 张 → 胡
{
  const g = mk(
    [wan(5), wan(5), wan(5), wan(8), wan(8), wan(8), tong(2), tong(2), tong(2), tong(5), tong(5)],
    [{ type: 'kai_gang', tiles: [wan(2), wan(2), wan(2), wan(2)] }],
  );
  chk('15将(1杠) 胡', g.canWinWith(g.players[0], g.players[0].hand), true);
}

// 4. 杠资格：14 张全将 + 4 相同 → 能杠
{
  const hand = countsFrom([wan(2), wan(2), wan(2), wan(2), wan(5), wan(5), wan(5), wan(8), wan(8), wan(8), tong(2), tong(2), tong(2), tong(5)]);
  chk('14将(4相同) 可杠', canKaiGang(hand.slice(), wan(2), {}, 0), true);
}

// 5. 杠资格：13 张全将 + 4 相同（模拟扣掉一张后的 13 张）→ 不能杠
{
  // 13 张 = 14张去掉一张（比如去掉一张 5筒）
  const hand = countsFrom([wan(2), wan(2), wan(2), wan(2), wan(5), wan(5), wan(5), wan(8), wan(8), wan(8), tong(2), tong(2), tong(2)]);
  chk('13将(4相同) 不可杠', canKaiGang(hand.slice(), wan(2), {}, 0), false);
}

console.log(fail === 0 ? 'ALL_PASS' : `FAIL ${fail}`);
