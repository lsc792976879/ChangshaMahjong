import { Game, makePlayer } from '../js/game.js';

const tile = (suit, rank) => suit * 9 + (rank - 1);
const W = 0, T = 1, S = 2;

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

// 场景：14 张 = 13 将 + 1 非将（二万×4 + 五万×3 + 八万×3 + 二筒×3 + 一万）
// 用户要求：13 张 258 时不能杠（杠了会少一张无法胡）；这里 14 张里混了 1 万（非将）→ 不能杠
{
  const g = mk([tile(W,2),tile(W,2),tile(W,2),tile(W,2),   // 二万×4
    tile(W,5),tile(W,5),tile(W,5),                         // 五万×3
    tile(W,8),tile(W,8),tile(W,8),                         // 八万×3
    tile(T,2),tile(T,2),tile(T,2),                         // 二筒×3
    tile(W,1)]);                                           // 一万（非将）
  const t = tile(W,2);
  const acts = g.available(0);
  console.log('acts =', acts.filter(a => a.includes('gang') || a === 'hu' || a === 'bu'));
  console.log('kai_gang allowed?', acts.includes(`kai_gang:${t}`));
}
