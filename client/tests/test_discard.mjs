import { Game } from '../js/game.js';
import { discardOptions, remainingOf } from '../js/logic3d.js';

function mk(seed) { const g = new Game({ seed }); g.start(); return g; }

let ok = 0, bad = 0;
const check = (name, cond) => { cond ? ok++ : (bad++, console.log('FAIL', name)); };

// 九莲宝灯 13 张 + 摸到 9万：打 9万 听 1~9万（清一色 + 门清 = 2 大胡 = 16 底分）
{
  const g = mk(7);
  const p = g.players[0];
  p.melds = [];
  p.hand = new Array(27).fill(0);
  for (const t of [0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8, 8]) p.hand[t] += 1;   // 万 1×3,2~8,9×4
  const opts = discardOptions(g, 0);
  const o9 = opts.find((o) => o.tile === 8);                                     // 打 9万
  check('存在打9万选项', !!o9);
  check('打9万听9种', !!o9 && o9.waits.length === 9);
  check('9种都是1~9万', !!o9 && o9.waits.every((w) => w.tile >= 0 && w.tile <= 8));
  check('清一色+门清=2大胡底分16', !!o9 && o9.waits.every((w) => w.base === 16));
  check('maxBase=16', !!o9 && o9.maxBase === 16);
}

// remainingOf 上限 4（开局后任何牌最多剩 4 张）
{
  const g = mk(3);
  let allOk = true;
  for (let t = 0; t < 27; t++) if (remainingOf(g, 0, t) > 4) allOk = false;
  check('remainingOf 上限 4', allOk);
}

// 一个「打什么都听不了」的极端：不存在的空手（除了一张）不该报错、不该有选项
{
  const g = mk(5);
  const p = g.players[0];
  p.melds = [];
  p.hand = new Array(27).fill(0);
  p.hand[0] = 14;   // 14 张全是 1万
  const opts = discardOptions(g, 0);
  check('全同牌不出错且返回数组', Array.isArray(opts));
}

console.log(bad ? `FAILED ${bad}` : `DISCARD_OK ${ok}`);
process.exit(bad ? 1 : 0);
