// 两个开杠 bug 的回归测试：
// 1) 亮墩能胡并且还能继续杠时，revealClaims 必须同时给出胡之外继续杠选项（UI 显示胡/杠/过）
// 2) 骰子鸟只按点数（牌面数字）选牌，花色取场上还有实体牌的，不能出现手里/副露 4 张的牌
import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, DEFAULT_RULES } from '../js/game.js';
import { tile, birdTarget, tileName } from '../js/rules.js';

test('开杠亮墩：开杠者能胡又能继续杠时，两种选项都在', () => {
  const g = new Game({ rules: { ...DEFAULT_RULES }, seed: 11, dealer: 0 });
  g.start();
  const p = g.players[0];
  p.hand = new Array(27).fill(0);
  // 手里 10 张：八筒×3（可继续杠）+ 123万、456万 + 二条（单吊）
  const baTong = tile(1, 8);
  const erTiao = tile(2, 2);
  for (const t of [baTong, baTong, baTong,
    tile(0, 1), tile(0, 2), tile(0, 3), tile(0, 4), tile(0, 5), tile(0, 6), erTiao]) {
    p.hand[t] += 1;
  }
  // 已开杠一副露（9万×4）
  p.melds = [{ type: 'kai_gang', tiles: [tile(0, 9), tile(0, 9), tile(0, 9), tile(0, 9)] }];
  g.current = 0;
  g.phase = 'REVEAL_CLAIM';
  g.revealed = [erTiao, baTong];
  g.revealStage = 'owner_hu';

  assert.equal(g.revealOwnerHuTile(), erTiao, '二条应能杠上花胡');
  const claims = g.revealClaims();
  assert.ok(claims.some((c) => c.seat === 0 && c.kind === 'continue_gang' && c.tile === baTong),
    '八筒应提供继续杠选项');
  assert.ok(claims.some((c) => c.seat === 0 && c.kind === 'continue_gang' && c.tile === baTong),
    '继续杠选项应排在 claim 列表里');
});

test('骰子鸟：手里 4 张二万时，鸟牌数字仍是 2 但不能是二万', () => {
  const g = new Game({ rules: { ...DEFAULT_RULES, birds: 2 }, seed: 5, dealer: 0 });
  g.start();
  const p = g.players[0];
  p.hand = new Array(27).fill(0);
  const erWan = tile(0, 2);
  p.hand[erWan] = 4;
  assert.equal(g.diceBirdTile(2) % 9 + 1, 2, '鸟牌面数字应保持 2');
  assert.notEqual(g.diceBirdTile(2), erWan, '不能再显示二万');
  // rollDiceBirds / rollBirds 每个鸟牌都要符合：rank 保持不变且避开已占满的牌
  const birds = g.rollDiceBirds();
  for (const b of birds) {
    assert.ok(b % 9 + 1 >= 1 && b % 9 + 1 <= 6);
    assert.notEqual(b, erWan, '骰子抓鸟不能出现二万');
  }
});

test('骰子鸟：用虚拟点数编号，永远不占用实体牌（不会出现第 5 张）', () => {
  const g = new Game({ rules: { ...DEFAULT_RULES, birds: 4 }, seed: 5, dealer: 0 });
  g.start();
  const p = g.players[0];
  p.hand = new Array(27).fill(0);
  // 三个花色的「2」各 4 张都在手里，仍然不能把鸟牌映射成任何一张实体牌
  for (const t of [tile(0, 2), tile(1, 2), tile(2, 2)]) p.hand[t] = 4;
  const b = g.diceBirdTile(2);
  assert.ok(b >= 27, '骰子鸟应是虚拟编号');
  assert.equal(b % 9 + 1, 2, '点数仍是 2');
  assert.equal(tileName(b), '2点');
  assert.equal(birdTarget(b, 0), 1, '中鸟映射只看数字 2 → 下家');
  const birds = g.rollDiceBirds();
  assert.equal(birds.length, 4);
  for (const x of birds) assert.ok(x >= 27, '掷骰产生的鸟全部是虚拟编号');
});
