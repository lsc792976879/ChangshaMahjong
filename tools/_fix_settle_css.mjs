import fs from 'node:fs';

const p = 'client/game3d.html';
let s = fs.readFileSync(p, 'utf8');

// 1) 修掉被写坏的一行（里面混进了字面量 \n）
const bad = s.split('\n').find((l) => l.includes('#settle .srows') && l.includes('\\n'));
if (bad) {
  s = s.replace(bad, [
    '  #settle .srows { flex: 1 1 auto; display: flex; flex-direction: column; min-height: 0; }',
    '  #settle .srow { flex: 1 1 0; min-height: 0; }',
  ].join('\n'));
  console.log('fixed bad rule');
} else {
  console.log('no bad rule');
}

// 2) 牌图放大一点（贴图本身带留白，视觉尺寸要比原来的大）
s = s.replace('.stiles img { width: 22px; height: 30px;', '.stiles img { width: 27px; height: 36px;');
s = s.replace('.stiles img { width: 17px; height: 24px; }', '.stiles img { width: 21px; height: 28px; }');
s = s.replace('.sbirds img { width: 20px; height: 27px;', '.sbirds img { width: 25px; height: 33px;');

fs.writeFileSync(p, s);
console.log('ok');
