// 规则内核测试：node --test client/tests/
import test from 'node:test';
import assert from 'node:assert/strict';

import {
  Wall, empty, isWin, isWin258, isTing, canKaiGang, tile, tileName,
  birdTarget, payOne, settleXu, dealHuTypes, sum,
} from '../js/rules.js';

const c = (pairs) => {
  const h = empty();
  for (const [t, n] of pairs) h[t] += n;
  return h;
};

test('牌墙：前后双游标，后端按 107→108→105→106 顺序取', () => {
  const w = new Wall(Array.from({ length: 108 }, (_, i) => i));
  assert.deepEqual(w.drawBack(), 106);
  assert.deepEqual(w.drawBack(), 107);
  assert.deepEqual(w.drawBack(), 104);
  assert.deepEqual(w.drawBack(), 105);
  assert.equal(w.drawFront(), 0);
  assert.equal(w.count, 108 - 4 - 1);
});

test('牌墙：亮墩会先占掉一墩，后端随之跳过那一墩', () => {
  const w = new Wall(Array.from({ length: 108 }, (_, i) => i));
  w.takePile(53);
  assert.deepEqual(w.drawBack(), 104);
  assert.deepEqual(w.drawBack(), 105);
});

test('牌墙：剩余 1 张时能拿到海底牌', () => {
  const w = new Wall(Array.from({ length: 108 }, (_, i) => i));
  for (let i = 0; i < 107; i++) w.drawFront();
  assert.equal(w.remaining(), 1);
  assert.equal(w.lastIndex(), 107);
  assert.equal(w.peekLast(), 107);
  const got = w.drawLast();
  assert.equal(got, 107);
  assert.equal(w.remaining(), 0);
});

test('胡牌：四组一句话 + 一对', () => {
  assert.equal(isWin(c([[0, 3], [1, 3], [2, 3], [3, 3], [4, 2]]), 4), true);
  const bad = c([[0, 1], [3, 1], [6, 1], [9, 1], [12, 1], [15, 1], [18, 1], [21, 1], [24, 1],
    [1, 1], [4, 1], [7, 1], [10, 1], [13, 1]]);
  assert.equal(isWin(bad, 4), false);
});

test('胡牌：七小对', () => {
  const h = c([[0, 2], [1, 2], [2, 2], [3, 2], [4, 2], [5, 2], [6, 2]]);
  assert.equal(isWin(h, 4), true);
});

test('小胡必须 258 做将（D19 修复的核心）', () => {
  const bad = c([[0, 2], [1, 3], [2, 3], [3, 3], [4, 3]]);   // 1万 做将
  assert.equal(isWin(bad, 4), true);
  assert.equal(isWin258(bad, 4), false);
  const good = c([[1, 2], [0, 3], [2, 3], [3, 3], [4, 3]]);  // 2万 做将
  assert.equal(isWin258(good, 4), true);
});

test('听牌：与胡牌用同一套判定', () => {
  const ting = c([[0, 3], [1, 3], [2, 3], [3, 3], [4, 1]]);   // 13 张，听 5万
  assert.equal(isTing(ting, 4), true);
  const notTing = c([[0, 1], [2, 1], [4, 1], [6, 1], [8, 1],
    [9, 1], [11, 1], [13, 1], [15, 1], [17, 1], [18, 1], [20, 1], [22, 1]]);
  assert.equal(isTing(notTing, 4), false);
});

test('开杠校验：14 张扣掉 4 张剩 10 张必须听牌', () => {
  const ok = c([[0, 4], [1, 1], [2, 1], [3, 3], [4, 3], [5, 2]]);
  assert.equal(canKaiGang(ok, 0, {}, 0), true);
  const bad = c([[0, 4], [9, 1], [12, 1], [16, 1], [20, 1], [24, 1], [25, 1], [26, 1], [10, 1], [11, 1]]);
  assert.equal(canKaiGang(bad, 0, {}, 0), false);
});

test('鸟：按胡家往下的座位数（rank-1）', () => {
  assert.equal(birdTarget(tile(0, 1), 0, 4), 0);   // 1万 → 自己
  assert.equal(birdTarget(tile(0, 2), 0, 4), 1);   // 2万 → 下家
  assert.equal(birdTarget(tile(0, 3), 0, 4), 2);   // 3万 → 对家
  assert.equal(birdTarget(tile(0, 4), 0, 4), 3);   // 4万 → 上家
  assert.equal(birdTarget(tile(0, 4), 2, 4), 1);   // 对家坐庄，4万 → 下家付
});

test('计分：小胡 2 鸟，付钱人中 1 鸟 → 4 分', () => {
  assert.equal(payOne(2, 1, 'mul', 1, 0, 56), 4);
  assert.equal(payOne(2, 1, 'add', 2, 0, 56), 6);
});

test('计分：小胡 2 鸟分别指 1/2 号位', () => {
  const r = settleXu({ mode: 'mul', n: 2, x: 1, birdTiles: [tile(0, 2), tile(0, 3)],
    winnerSeat: 0, payers: [1, 2, 3], seatCount: 4, cap: 56 });
  assert.deepEqual(r.pay, { 1: 4, 2: 4, 3: 2 });
  assert.equal(r.total, 10);
});

test('计分：兴 3 重 + 1 鸟，中间封顶 28', () => {
  const r = settleXu({ mode: 'mul', n: 7, x: 3, birdTiles: [tile(0, 2)],
    winnerSeat: 0, payers: [1], seatCount: 4, cap: 28 });
  assert.deepEqual(r.pay, { 1: 28 });
});

test('起手胡：六六顺 / 缺一色 / 大四喜 / 板板胡', () => {
  const liu = c([[0, 3], [1, 3], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1], [9, 1]]);
  assert.ok(dealHuTypes(liu).includes('六六顺'));
  const que = c([[0, 1], [1, 1], [2, 1], [3, 1], [4, 1], [5, 1], [6, 1], [7, 1], [8, 1],
    [9, 1], [10, 1], [11, 1], [12, 1], [13, 1]]);
  assert.ok(dealHuTypes(que).includes('缺一色'));
  const da = c([[0, 4], [1, 3], [2, 3], [3, 2], [9, 2]]);   // 只有万、筒，缺条
  const types = dealHuTypes(da);
  assert.ok(types.includes('大四喜'));
  assert.ok(types.includes('缺一色'));
  assert.ok(!dealHuTypes(que).includes('大四喜'));
});

test('累计张数守恒', () => {
  const h = c([[0, 4], [1, 2]]);
  assert.equal(sum(h), 6);
});

test('牌名与花色', () => {
  assert.equal(tileName(tile(0, 1)), '1万');
  assert.equal(tileName(tile(1, 5)), '5筒');
  assert.equal(tileName(tile(2, 9)), '9条');
});
