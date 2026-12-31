// 测量每张 SVG 的真实包围盒，并把它写成紧贴内容的 viewBox。
// 用法：node tools/fit_svg_bbox.mjs <svg目录> <输出html>
import fs from 'node:fs';
import path from 'node:path';

const [, , SRC, OUT_HTML] = process.argv;
const files = fs.readdirSync(SRC).filter((f) => f.endsWith('.svg') && !f.startsWith('test'));
const parts = [];
for (const f of files) {
  let s = fs.readFileSync(path.join(SRC, f), 'utf8')
    .replace(/<\?xml[^>]*\?>/g, '')
    .replace(/viewBox="[^"]*"/, '');
  s = s.replace('<svg ', `<svg id="i${encodeURIComponent(f)}" width="600" height="800" `);
  parts.push(s);
}
const html = `<!doctype html><meta charset="utf-8"><title>-</title>
<style>body{margin:0;background:#fff} svg{display:block}</style>
${parts.join('\n')}
<script>
const out = {};
for (const el of document.querySelectorAll('svg')) {
  try {
    const b = el.getBBox();
    out[decodeURIComponent(el.id.slice(1))] = [b.x, b.y, b.width, b.height].map((n) => Math.round(n * 100) / 100);
  } catch (e) { out[decodeURIComponent(el.id.slice(1))] = null; }
}
document.title = JSON.stringify(out);
</script>`;
fs.writeFileSync(OUT_HTML, html);
console.log(`bbox html: ${files.length} svg -> ${OUT_HTML}`);
