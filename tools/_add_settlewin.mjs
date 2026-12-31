import fs from 'node:fs';

const p = 'client/js/render3d.js';
let s = fs.readFileSync(p, 'utf8');
const anchor = 'newRound();';
const idx = s.lastIndexOf(anchor);
if (idx < 0) { console.log('MISS'); process.exit(1); }
if (s.includes('settlewin')) { console.log('ALREADY'); process.exit(0); }
const add = [
  '',
  '// 调试：?settlewin=1 直接胡一把看结算页',
  "if (new URLSearchParams(location.search).has('settlewin')) {",
  '  setTimeout(() => {',
  '    try { g.win(HUMAN); render(); step(); }',
  "    catch (e) { document.title = 'SW ' + (e && e.message); }",
  '  }, 500);',
  '}',
  '',
].join('\n');
s = s.slice(0, idx + anchor.length) + add + s.slice(idx + anchor.length);
fs.writeFileSync(p, s);
console.log('added');
