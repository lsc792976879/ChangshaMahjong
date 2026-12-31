import { Game } from '../client/js/game.js';

// 受控牌墙：庄家(0)拿 4 张八万 + 听牌结构，牌尾堆放已知牌，验证开杠亮墩是否泄出已杠的牌
const tiles = new Array(108).fill(0);   // 默认全是一万
// 庄家 0 号位摸牌序：idx 0,4,8,...,48 + 52(extra)
tiles[0] = 7; tiles[4] = 7; tiles[8] = 7; tiles[12] = 7;      // 八万 x4
tiles[16] = 0; tiles[20] = 0; tiles[24] = 0;                   // 一万 x3
tiles[28] = 1; tiles[32] = 1; tiles[36] = 1;                   // 二万 x3
tiles[40] = 2; tiles[44] = 2; tiles[48] = 2;                   // 三万 x3
tiles[52] = 3;                                                 // 四万 x1

const g = new Game({ rules: { gangReveal: 4 }, seed: 1, dealer: 0 });
g.start({ wallTiles: tiles });

console.log('庄家手牌 八万数 =', g.players[0].hand[7], '(应为4)');
console.log('牌墙剩余 =', g.wall.remaining());
// 检查牌墙里还有没有八万
let wall7 = 0;
for (let idx = 0; idx < 108; idx++) if (!g.wall.isTaken(idx) && g.wall.tiles[idx] === 7) wall7++;
console.log('牌墙未摸区 八万数 =', wall7, '(应为0)');

g.declare('kai_gang', 7);
console.log('开杠后 melds =', JSON.stringify(g.players[0].melds));
g.resolveRobbing(null);  // -> doReveal
console.log('revealed =', g.revealed, ' 含八万(7)?', g.revealed.includes(7));
g.passReveal();
console.log('牌河 discards =', g.players[0].discards, ' 含八万?', g.players[0].discards.includes(7));
