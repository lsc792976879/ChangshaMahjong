// 把 riichi-mahjong-tiles 的 TSX 组件（MIT）转成纯 SVG 文件。
// 用法：node tools/tsx2svg.mjs <包内 components 目录> <输出目录>
import fs from 'node:fs';
import path from 'node:path';

const [, , SRC, OUT] = process.argv;
const MAP = [
  ['RegularMan', 'man'], ['RegularPin', 'pin'], ['RegularSou', 'sou'],
];

const KEBAB = {
  fillOpacity: 'fill-opacity', fillRule: 'fill-rule', strokeWidth: 'stroke-width',
  strokeLinecap: 'stroke-linecap', strokeLinejoin: 'stroke-linejoin',
  strokeOpacity: 'stroke-opacity', strokeMiterlimit: 'stroke-miterlimit',
  strokeDasharray: 'stroke-dasharray', clipRule: 'clip-rule', clipPath: 'clip-path',
  fillRule2: 'fill-rule',
};

/** 把 JSX 里的 style={{fill:"#000", fillOpacity:1}} 变成 style="fill:#000;fill-opacity:1" */
function convertStyle(block) {
  const body = block.replace(/^style=\{\{/, '').replace(/\}\}$/, '');
  const parts = [];
  for (const m of body.matchAll(/([A-Za-z]+)\s*:\s*("([^"]*)"|'([^']*)'|([-\d.]+))/g)) {
    const key = m[1];
    const val = m[3] ?? m[4] ?? m[5];
    parts.push(`${KEBAB[key] || key}:${val}`);
  }
  return `style="${parts.join(';')}"`;
}

function tsxToSvg(src) {
  const start = src.indexOf('<svg');
  const end = src.lastIndexOf('</svg>');
  if (start < 0 || end < 0) return null;
  let svg = src.slice(start, end + 6);
  svg = svg.replace(/\{\.\.\.props\}/g, '').replace(/\s*\.\.\.props/g, '');
  svg = svg.replace(/style=\{\{[\s\S]*?\}\}/g, (b) => convertStyle(b));
  svg = svg.replace(/([A-Za-z]+)=/g, (m, name) => {
    const k = KEBAB[name];
    return k ? `${k}=` : m;
  });
  return `<?xml version="1.0" encoding="UTF-8"?>\n` + svg.trim();
}

fs.mkdirSync(OUT, { recursive: true });
let made = 0;
for (const [prefix, kind] of MAP) {
  for (let n = 1; n <= 9; n++) {
    const file = path.join(SRC, `${prefix}${n}.tsx`);
    if (!fs.existsSync(file)) continue;
    const svg = tsxToSvg(fs.readFileSync(file, 'utf8'));
    if (!svg) continue;
    const idx = { man: 0, pin: 9, sou: 18 }[kind] + (n - 1);
    fs.writeFileSync(path.join(OUT, `${idx}.svg`), svg);
    made++;
  }
}
const backFile = path.join(SRC, 'RegularBack.tsx');
if (fs.existsSync(backFile)) {
  const svg = tsxToSvg(fs.readFileSync(backFile, 'utf8'));
  if (svg) { fs.writeFileSync(path.join(OUT, 'back.svg'), svg); made++; }
}
console.log(`tsx2svg: ${made} files -> ${OUT}`);
