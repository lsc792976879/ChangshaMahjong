// 清一色听牌演示：给 13 张牌，逐张测哪张能胡
import { isWin, isWin258 } from '../client/js/rules.js';

function hand13(list) {
  const h = new Array(27).fill(0);
  for (const t of list) h[t] += 1;
  return h;
}

function waits(list, opts = {}) {
  const h = hand13(list);
  const out = [];
  for (let t = 0; t < 27; t++) {
    const c = h.slice();
    c[t] += 1;
    if (isWin(c, 4, opts)) out.push(t);
  }
  return out;
}

function nm(t) {
  const CN = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
  const suit = t < 9 ? '万' : t < 18 ? '筒' : '条';
  const r = t % 9;
  return CN[r] + suit;
}

function show(list, opts = {}) {
  const w = waits(list, opts);
  console.log('手牌: ' + list.map(nm).join(' '));
  console.log('听牌: ' + (w.length ? w.map(nm).join(' ') : '(无)'));
  return w;
}

// 例1：九莲宝灯 1112345678999
show([0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 8, 8]);

console.log('---');
// 例2：111 234 567 999 + 8（单钓 8万）
show([0, 0, 0, 1, 2, 3, 4, 5, 6, 8, 8, 8, 7]);

console.log('---');
// 例3：清一色多面听 123 456 789 111 + 2
show([0, 0, 0, 1, 2, 3, 4, 5, 6, 7, 8, 1, 1]);
