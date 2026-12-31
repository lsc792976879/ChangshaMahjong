import fs from 'node:fs';
const p = 'client/js/render3d.js';
let s = fs.readFileSync(p, 'utf8');
const before = 'addTile(t, x0 + i * step, RIVER + 74, true, -Math.PI / 2, 0, 0, null, 0.8);';
const after = 'addHandTile(t, x0 + i * step, 22, false, 0.7);';
if (!s.includes(before)) { console.log('MISS'); process.exit(1); }
s = s.replace(before, after);
fs.writeFileSync(p, s);
console.log('SELF REVEAL IN BAND');
