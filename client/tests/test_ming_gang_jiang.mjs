// 验证：13 张将牌（含 3 张 2 万），别人打 2 万 → claimers() 应包含 gang（明杠）
import { Game } from '../js/game.js';

// 13 张将牌：2万×3, 5万×3, 8万×3, 2筒×2, 5筒×2（将一色听牌，无结构）
// 万2=index1, 万5=index4, 万8=index7, 筒2=index10, 筒5=index13
function mk() {
  const g = new Game({ seed: 3, dealer: 0 });
  g.start();
  const p = g.players[0];
  p.melds = [];
  p.hand = new Array(27).fill(0);
  [1,1,1, 4,4,4, 7,7,7, 10,10, 13,13].forEach(t => p.hand[t]++);
  g.phase = 'CLAIM';
  g.lastDiscard = 1;      // 别人打 2 万
  g.lastDiscarder = 1;
  return g;
}

const g = mk();
const cs = g.claimers();
console.log('claimers:', JSON.stringify(cs));
const gang = cs.find(c => c.kind === 'gang' && c.seat === 0);
console.log(gang ? 'MING_GANG_OK' : 'MING_GANG_FAIL');

// 顺带验证 doClaim 能通过
if (gang) {
  g.doClaim(0, 'gang');
  console.log('doClaim gang 通过');
  console.log('hand 2万 =', g.players[0].hand[1], '(应 0)');
  console.log('meld =', JSON.stringify(g.players[0].melds));
  console.log('phase =', g.phase, '(应 TURN，补牌后)');
}
