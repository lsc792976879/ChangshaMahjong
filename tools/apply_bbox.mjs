// 渚濇嵁 bbox.json 缁欐瘡寮犵墝 SVG 鍐欏叆绱ц创鍐呭鐨?viewBox
import fs from 'node:fs';

const DIR = 'C:/mjroot/client/assets/skins/riichi/tiles/';
const bbox = JSON.parse(fs.readFileSync(process.env.TEMP + '/bbox.json', 'utf8').replace(/^\uFEFF/, ''));
let n = 0;
for (const [file, b] of Object.entries(bbox)) {
  if (!b || !file || !file.endsWith('.svg')) continue;
  const p = DIR + file;
  let s = fs.readFileSync(p, 'utf8');
  const pad = 6;
  const vb = [b[0] - pad, b[1] - pad, b[2] + pad * 2, b[3] + pad * 2]
    .map((v) => Math.round(v * 100) / 100).join(' ');
  if (/viewBox="[^"]*"/.test(s)) s = s.replace(/viewBox="[^"]*"/, `viewBox="${vb}"`);
  else s = s.replace('<svg ', `<svg viewBox="${vb}" `);
  fs.writeFileSync(p, s);
  n++;
}
console.log('viewBox set', n);


