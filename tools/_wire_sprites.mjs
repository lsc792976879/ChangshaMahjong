import fs from 'node:fs';

// 1) 3D 结算面板的牌图 → 立体牌贴图
const r3 = 'client/js/render3d.js';
let a = fs.readFileSync(r3, 'utf8');
const before = "return '<img src=\"assets/skins/default/tiles/' + t + '.png\" alt=\"\">';";
const after = "return '<img src=\"assets/skins/default/sprites/' + t + '.png\" alt=\"\">';";
if (!a.includes(before)) { console.log('MISS render3d'); process.exit(1); }
a = a.replace(before, after);
fs.writeFileSync(r3, a);

// 2) 2D 页面（大厅/历史/回放/对局）的牌图 → 立体牌贴图
const ui = 'client/js/ui.js';
let b = fs.readFileSync(ui, 'utf8');
const line = b.split('\n').find((l) => l.includes('const tileSrc'));
const backLine = b.split('\n').find((l) => l.includes('const backSrc'));
console.log('BEFORE tileSrc:', line);
console.log('BEFORE backSrc:', backLine);
b = b.replace(/const tileSrc = \(t\) => `assets\/skins\/\$\{SKIN\}\/tiles\/\$\{t\}\.\$\{EXT\}`;/, 'const tileSrc = (t) => `assets/skins/${SKIN}/sprites/${t}.png`;');
b = b.replace(/const backSrc = \(\) => '[^']*';/, "const backSrc = () => 'assets/skins/default/sprites/back.png';");
fs.writeFileSync(ui, b);
console.log('AFTER  tileSrc:', b.split('\n').find((l) => l.includes('const tileSrc')));
console.log('AFTER  backSrc:', b.split('\n').find((l) => l.includes('const backSrc')));
