import { settleXu, tile } from '../client/js/rules.js';
// 用户例子：3 大胡 自摸，自己 1 鸟（5 万=自己），下家 1 鸟（2 万=下家）
const birds = [tile(0, 5), tile(0, 2)];   // 5万→自己(seat0)，2万→下家(seat1)
const r = settleXu({ mode: 'mul', n: 8, x: 3, birdTiles: birds, winnerSeat: 0, payers: [1, 2, 3], seatCount: 4, cap: null });
console.log(JSON.stringify(r.pay));
console.log('下家(seat1) 期望128 =', r.pay[1] === 128 ? 'OK' : 'FAIL ' + r.pay[1]);
console.log('对家(seat2) 期望64 =', r.pay[2] === 64 ? 'OK' : 'FAIL ' + r.pay[2]);
console.log('上家(seat3) 期望64 =', r.pay[3] === 64 ? 'OK' : 'FAIL ' + r.pay[3]);
