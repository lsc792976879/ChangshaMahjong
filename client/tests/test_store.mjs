// 本地存档单元测试：node --test client/tests/test_store.mjs
import assert from 'node:assert/strict';
import { test } from 'node:test';

const storage = new Map();
globalThis.localStorage = {
  getItem: (k) => (storage.has(k) ? storage.get(k) : null),
  setItem: (k, v) => storage.set(k, String(v)),
  removeItem: (k) => storage.delete(k),
};

const { addRecord, clearHistory, loadHistory, loadProfile, saveProfile, summarize } = await import('../js/store.js');

function rec(scores, winners = []) {
  return { ts: Date.now(), roundNo: 1, dealer: 0, scores, totals: scores, winners, rules: { base: 1 }, logText: '局头' };
}

test('按座位统计胜率和自摸，全负时最高分仍为负数', () => {
  const history = [rec([-12,16,-2,-2],[{seat:1,from:null}]),rec([-4,-4,12,-4],[{seat:2,from:0}])];
  assert.equal(summarize(history).best,-4);
  assert.equal(summarize(history,3).best,-2);
  assert.equal(summarize(history,1).wins,1);
  assert.equal(summarize(history,1).selfDraw,1);
  assert.equal(summarize(history,2).selfDraw,0);
});

test('资料默认值可改可存', () => {
  const p = loadProfile();
  assert.equal(typeof p.nick, 'string');
  p.nick = '张三';
  saveProfile(p);
  assert.equal(loadProfile().nick, '张三');
});

test('历史新记录排最前、可读回', () => {
  storage.clear();
  addRecord(rec([-8, 4, 4, 0]));
  addRecord(rec([16, -8, -8, 0], [{ seat: 0, from: null, bigs: ['清一色'], x: 1 }]));
  const list = loadHistory();
  assert.equal(list.length, 2);
  assert.equal(list[0].scores[0], 16);
  assert.equal(list[0].logText, '局头');
});

test('统计：赢局、自摸、最高分、番型', () => {
  storage.clear();
  addRecord(rec([16, -8, -8, 0], [{ seat: 0, from: null, bigs: ['清一色'], x: 1 }]));
  addRecord(rec([-8, 4, 4, 0], [{ seat: 1, from: 0, bigs: [], x: 1 }]));
  addRecord(rec([0, 0, 0, 0]));
  const s = summarize(loadHistory());
  assert.equal(s.total, 3);
  assert.equal(s.wins, 1);
  assert.equal(s.selfDraw, 1);
  assert.equal(s.best, 16);
  assert.equal(s.fan['清一色'], 1);
});

test('清空历史', () => {
  clearHistory();
  assert.equal(loadHistory().length, 0);
});
