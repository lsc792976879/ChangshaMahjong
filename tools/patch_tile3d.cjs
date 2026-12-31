const fs = require('fs');
const p = 'client/js/ui.js';
let s = fs.readFileSync(p, 'utf8');
const re = /function tileImg\(t, cls = ''\) \{[\s\S]*?\n\}/;
if (!re.test(s)) { console.log('MISS'); process.exit(1); }
s = s.replace(re, `function tileImg(t, cls = '') {
  const box = el('div', 't3' + (cls ? ' ' + cls : ''));
  const img = el('img', 'face');
  img.src = tileSrc(t);
  img.alt = tname ? tname(t) : String(t);
  box.append(img, el('i', 'side'));
  box.dataset.t = String(t);
  return box;
}`);
fs.writeFileSync(p, s);
console.log('tileImg patched -> t3 box');
