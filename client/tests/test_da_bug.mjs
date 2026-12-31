// 复现「将一色摸8筒，所有手牌都标大」的 bug 修复验证
import { Game } from '../js/game.js';
import { discardOptions } from '../js/logic3d.js';

const g = new Game({ seed: 1, dealer: 0, rules: { seats: 4, yaoJiang: false, menqing258: false, base: 1, mode: 'mul' } });
g.start();
const me = g.players[0];
me.melds = [];
me.hand = new Array(27).fill(0);
// 二万x3 五万x3 八万x3 二筒x3 五筒x1 八筒x1 = 14 张（听牌局摸到8筒）
[1,1,1, 4,4,4, 7,7,7, 10,10,10, 13, 16].forEach(t => me.hand[t]++);

// 当前胡牌底分（应=将一色+门清=2大胡=16）
const meldTiles = me.melds.flatMap(m => m.tiles);
const hasChi = me.melds.some(m => m.type === 'chi');
const curBigs = g.bigHuTypesOn(me.hand.slice(), me.melds.length, { hasChi, meldTiles, fromSeat: null });
const curX = curBigs.length || 1;
const curBase = (curBigs.length ? 8 : 2) * 2 ** (curX - 1);
console.log('curBigs =', JSON.stringify(curBigs), 'curBase =', curBase);

const opts = discardOptions(g, 0);
const names = ['一','二','三','四','五','六','七','八','九'];
function tn(t) { const s = Math.floor(t/9), r = t%9; return ['万','筒','条'][s] + names[r]; }
const bigger = opts.filter(o => o.maxBase > curBase);
console.log('标大的出张:', bigger.map(o => tn(o.tile) + ':' + o.maxBase).join(', '));
console.log('所有出张maxBase:', opts.map(o => tn(o.tile) + '=' + o.maxBase).join(', '));
// 打五筒(13)/八筒(16) 都能等另一张凑大对胡(32) → 标「大」；打二万/五万/八万/二筒 → 仍是将一色+门清(16) 持平 → 不标
const ok = bigger.length === 2 && bigger.every(o => o.tile === 13 || o.tile === 16);
console.log(ok ? 'DA_BUG_OK' : 'DA_BUG_FAIL');
