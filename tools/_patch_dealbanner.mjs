import fs from 'node:fs';
const p = 'client/js/render3d.js';
let s = fs.readFileSync(p, 'utf8');
if (s.includes('dealbanner')) { console.log('ALREADY'); process.exit(0); }

// 1) 造一个横幅元素
const anchorRender = 'function render() {';
if (!s.includes(anchorRender)) { console.log('MISS render'); process.exit(1); }
s = s.replace(anchorRender, `const dealBanner = document.createElement('div');
dealBanner.id = 'dealbanner';
dealBanner.style.cssText = 'position:fixed;left:10px;top:44px;z-index:9990;max-width:360px;padding:8px 10px;border-radius:8px;background:rgba(8,26,20,.92);border:1px solid #d9c07a;color:#ffe9a8;font:600 12px/1.5 sans-serif;white-space:pre-line;display:none';
document.body.appendChild(dealBanner);

function renderDealHu() {
  const evs = (g.log || []).filter((e) => e.ev === 'deal_hu');
  if (!evs.length) { dealBanner.style.display = 'none'; return; }
  const lines = evs.map((e) => {
    const pay = Object.entries(e.pay || {}).map(([k, v]) => name(+k) + (v >= 0 ? '+' : '') + v).join('  ');
    return name(e.seat) + ' 起手胡 ' + e.type + (pay ? '  ' + pay : '');
  });
  dealBanner.textContent = '【起手胡】\\n' + lines.join('\\n');
  dealBanner.style.display = 'block';
}

` + anchorRender);

// 2) 每帧刷新
s = s.replace('function render() {\n', 'function render() {\n  renderDealHu();\n');

// 3) 演示参数：伪造一条起手胡
const hook = "  if (location.search.includes('revealdemo')) {";
if (s.includes(hook)) {
  s = s.replace(hook, `  if (location.search.includes('dealdemo')) {
    if (!g.log.some((e) => e.ev === 'deal_hu')) {
      g.log.push({ ev: 'deal_hu', seat: 2, type: '六六顺', pay: { 0: -12, 1: -2, 2: 12, 3: -2 } });
      g.log.push({ ev: 'deal_hu', seat: 2, type: '缺一色', pay: { 0: -2, 1: -2, 2: 4, 3: -2 } });
    }
  }
  if (location.search.includes('revealdemo')) {`);
} else { console.log('MISS hook'); }

fs.writeFileSync(p, s);
console.log('DEAL BANNER ADDED');
