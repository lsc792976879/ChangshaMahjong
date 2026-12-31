import { Game } from '../js/game.js';

function mk(seed) { const g = new Game({ seed }); g.start(); return g; }

let ok = 0, bad = 0;
const check = (name, cond) => { cond ? ok++ : (bad++, console.log('FAIL', name)); };

// 情形 A：四副露（全是碰）+ 单钓将，和牌后手上 2 张
{
  const g = mk(11);
  const p = g.players[0];
  p.melds = [
    { type: 'peng', tiles: [0, 0, 0] },
    { type: 'peng', tiles: [1, 1, 1] },
    { type: 'peng', tiles: [2, 2, 2] },
    { type: 'peng', tiles: [3, 3, 3] },
  ];
  p.hand = new Array(27).fill(0);
  p.hand[4] = 2;                     // 单钓将
  const t = g.bigHuTypes(p);
  check('全求人(四碰+单钓)', t.includes('全求人'));
}

// 情形 B：四副露里有一个杠，手上只剩 1 张（和牌后 2 张里那张是刚摸的）
{
  const g = mk(12);
  const p = g.players[0];
  p.melds = [
    { type: 'peng', tiles: [0, 0, 0] },
    { type: 'peng', tiles: [1, 1, 1] },
    { type: 'peng', tiles: [2, 2, 2] },
    { type: 'gang', tiles: [3, 3, 3, 3] },
  ];
  p.hand = new Array(27).fill(0);
  p.hand[4] = 2;                     // 和牌那一刻手里已成对（1 张 + 刚摸/胡的那张）
  const t = g.bigHuTypes(p);
  check('全求人(带杠)', t.includes('全求人'));
}

// 情形 C：三副露 + 手上 5 张，不该算全求人
{
  const g = mk(13);
  const p = g.players[0];
  p.melds = [
    { type: 'peng', tiles: [0, 0, 0] },
    { type: 'peng', tiles: [1, 1, 1] },
    { type: 'peng', tiles: [2, 2, 2] },
  ];
  p.hand = new Array(27).fill(0);
  p.hand[4] = 2; p.hand[5] = 2;
  const t = g.bigHuTypes(p);
  check('三副露不算全求人', !t.includes('全求人'));
}

console.log(bad ? `FAILED ${bad}` : `HU_TYPES_OK ${ok}`);
process.exit(bad ? 1 : 0);

