import fs from 'node:fs';
const p = 'client/js/render3d.js';
let s = fs.readFileSync(p, 'utf8');
const before = `    if (g.players[0] && !g.players[0].reveal) {
      g.players[0].reveal = { seat: 0, types: ['缺一色'], tiles: demo };
    }`;
const after = `    if (g.players[0] && !g.players[0].reveal) {
      g.players[0].reveal = { seat: 0, types: ['缺一色'], tiles: demo, until: 'nextDraw' };
      g.log.push({ ev: 'reveal', seat: 0, types: ['缺一色'], tiles: demo, until: 'nextDraw' });
    }`;
if (!s.includes(before)) { console.log('MISS'); process.exit(1); }
s = s.replace(before, after);
fs.writeFileSync(p, s);
console.log('SELF DEMO LOGGED');
