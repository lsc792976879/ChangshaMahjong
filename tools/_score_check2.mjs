import { capOf, settleXu, payOne } from '../client/js/rules.js';

const a = (got, want, name) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  console.log((ok ? 'OK  ' : 'FAIL') + ' ' + name + (ok ? '' : `  got=${JSON.stringify(got)} want=${JSON.stringify(want)}`));
  if (!ok) process.exitCode = 1;
};

// 1. 底分缩放：3 大胡 + 下家中 1 鸟 + 自己中 1 鸟（用户 m11420 的例子，底分 1）
//    settleXu(n=8,x=3,鸟: 自己1 + 下家1) → 下家 8*2^2*2^1*2^1=128? 注意 settleXu 把 kSelf 并入 kPayer
//    下家 kPayer=1, kSelf=1 → v = 8*2^(3-1)*2^2 = 8*4*4 = 128；其他 kPayer=0 → 8*4*2 = 64
let r = settleXu({ mode: 'mul', n: 8, x: 3, birdTiles: [], winnerSeat: 1, payers: [0, 2, 3], seatCount: 4, cap: 0 });
// birdTiles 空时鸟不命中任何人，这里单独测 payOne 的 k 组合
a(payOne(8, 3, 'mul', 2, 0, 0), 128, 'payOne 3大胡 k付=2 (下家+自己)');
a(payOne(8, 3, 'mul', 1, 0, 0), 64, 'payOne 3大胡 k付=1 (自己)');

// 2. 底分 2：n 翻倍
a(payOne(8 * 2, 3, 'mul', 2, 0, 0), 256, '底分2: 3大胡 k付=2');
a(payOne(8 * 2, 3, 'mul', 1, 0, 0), 128, '底分2: 3大胡 k付=1');

// 3. capOf
a(capOf('full', 'mul', 1), 64, 'capOf full mul 底1');
a(capOf('full', 'add', 1), 32, 'capOf full add 底1');
a(capOf('full', 'mul', 2), 128, 'capOf full mul 底2');
a(capOf('big2', 'mul', 1), 16, 'capOf big2 mul 底1');
a(capOf('big2', 'add', 2), 32, 'capOf big2 add 底2');
a(capOf('none', 'mul', 1), 0, 'capOf none');
a(capOf(0, 'mul', 1), 0, 'capOf 0 兼容');
a(capOf(56, 'mul', 1), 64, 'capOf 旧56→full mul');
a(capOf(28, 'mul', 1), 16, 'capOf 旧28→big2');

// 4. 封顶生效：3大胡+2鸟 乘算封顶 64，底分 1
a(payOne(8, 3, 'mul', 4, 0, 64), 64, '封顶64: 3大胡k付4 本应128 截到64');
// 底分 2 时封顶 128，同牌 本应 256 截到 128
a(payOne(16, 3, 'mul', 4, 0, 128), 128, '封顶128: 底2 3大胡k付4 截到128');

console.log('done');
