// 程序化搜索：是否存在「当前已胡 + 某张打出后 maxBase 严格更大」的场景
import { Game, makePlayer } from '../js/game.js';
import { discardOptions } from '../js/logic3d.js';

const tile = (s, r) => s * 9 + (r - 1);
const W = 0, T = 1, S = 2;

function mkGame(handArr, melds) {
  const g = new Game({ seed: 1 });
  g.players = [makePlayer(0), makePlayer(1), makePlayer(2), makePlayer(3)];
  g.current = 0; g.phase = 'TURN';
  const h = new Array(27).fill(0);
  for (const t of handArr) h[t] += 1;
  g.players[0].hand = h;
  g.players[0].melds = melds.map((m) => ({ type: m.type, tiles: m.tiles }));
  return g;
}
function curBase(g) {
  const me = g.players[0];
  const mode = g.rules.mode || 'mul'; const B = g.rules.base || 1;
  const meldTiles = me.melds.flatMap((m) => m.tiles);
  const hasChi = me.melds.some((m) => m.type === 'chi');
  const bigs = g.bigHuTypesOn(me.hand.slice(), me.melds, { hasChi, meldTiles, fromSeat: null });
  const x = bigs.length || 1; const n = bigs.length ? 8 : 2;
  return { bigs, base: (mode === 'add' ? n * x : n * 2 ** (x - 1)) * B };
}

// 候选：各种 4 刻子+将 / 3 吃1 刻+将 / 清一色 / 将一色 的手牌（带或不带副露）
const candidates = [];
const t = tile;
// 平胡：2吃+1刻+将，带 1 副露
candidates.push({ name: '平胡2吃1刻+将(带副露)', hand: [t(W,2),t(W,3),t(W,4), t(W,5),t(W,6),t(W,7), t(W,8),t(W,8),t(W,8), t(T,5),t(T,5)], melds: [{type:'peng', tiles:[t(W,1),t(W,1),t(W,1)]}] });
// 门清平胡：3吃+刻+将
candidates.push({ name: '门清3吃1刻+将', hand: [t(W,1),t(W,2),t(W,3), t(W,4),t(W,5),t(W,6), t(W,7),t(W,8),t(W,9), t(W,2),t(W,2),t(W,2), t(W,5),t(W,5)], melds: [] });
// 大对胡+门清
candidates.push({ name: '大对胡门清', hand: [t(W,2),t(W,2),t(W,2), t(W,5),t(W,5),t(W,5), t(W,8),t(W,8),t(W,8), t(T,2),t(T,2),t(T,2), t(T,5),t(T,5)], melds: [] });
// 将一色(无结构 4+4+3+3)
candidates.push({ name: '将一色14无结构', hand: [t(W,2),t(W,2),t(W,2),t(W,2), t(W,5),t(W,5),t(W,5),t(W,5), t(W,8),t(W,8),t(W,8), t(T,2),t(T,2),t(T,2)], melds: [] });

for (const c of candidates) {
  const g = mkGame(c.hand, c.melds);
  const me = g.players[0];
  const win = g.canWinWith(me, me.hand.slice());
  const cur = curBase(g);
  if (!win) { console.log(`[${c.name}] 不胡 (canWin=false)`); continue; }
  const opts = discardOptions(g, 0);
  const bigger = opts.filter((o) => o.maxBase > cur.base);
  console.log(`[${c.name}] 胡=${win} 番型=${cur.bigs} 底分=${cur.base} 可打${opts.length}张`);
  for (const o of opts) console.log(`   打${o.tile} maxBase=${o.maxBase} ${o.maxBase > cur.base ? '★更大' : ''}`);
  if (bigger.length) console.log('   => 发现「更大」案例！', bigger.map(b => b.tile).join(','));
}
