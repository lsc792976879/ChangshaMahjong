// 验证：多种 13 将牌手，明杠 2万/8万/2筒 是否都能杠
import { Game } from '../js/game.js';

function tryGang(handArr, discard) {
  const g = new Game({ seed: 3, dealer: 0 });
  g.start();
  const p = g.players[0];
  p.melds = [];
  p.hand = new Array(27).fill(0);
  handArr.forEach(t => p.hand[t]++);
  g.phase = 'CLAIM';
  g.lastDiscard = discard;
  g.lastDiscarder = 3;   // 上家
  const cs = g.claimers();
  const gang = cs.find(c => c.kind === 'gang' && c.seat === 0);
  return { handArr, discard, gang: !!gang, all: cs.map(c => c.kind + ':' + c.seat).join(',') };
}

// 2万×3,5万×3,8万×3,2筒×2,5筒×2 —— 打 2万(1)
console.log('打2万:', JSON.stringify(tryGang([1,1,1,4,4,4,7,7,7,10,10,13,13], 1)));
// 同上 —— 打 8万(7)
console.log('打8万:', JSON.stringify(tryGang([1,1,1,4,4,4,7,7,7,10,10,13,13], 7)));
// 同上 —— 打 2筒(10)
console.log('打2筒:', JSON.stringify(tryGang([1,1,1,4,4,4,7,7,7,10,10,13,13], 10)));
// 2万×3,5万×3,8万×3,2筒×2,5筒×2 —— 打 2万(1)，上家(seat 3)
console.log('打2万(上家3):', JSON.stringify(tryGang([1,1,1,4,4,4,7,7,7,10,10,13,13], 1)));
// 同上 —— 打 8万(7)，上家(seat 3)
console.log('打8万(上家3):', JSON.stringify(tryGang([1,1,1,4,4,4,7,7,7,10,10,13,13], 7)));
