// 整局状态机测试：随机打 300 局，检查张数、分数守恒、无异常、能结算
import test from 'node:test';
import assert from 'node:assert/strict';

import { Game, DEFAULT_RULES } from '../js/game.js';
import { pickClaim, pickDiscard, wantsSea, CLAIM_ORDER } from '../js/bots.js';
import { sum } from '../js/rules.js';

function playOne(seed) {
  const g = new Game({ rules: DEFAULT_RULES, seed, dealer: seed % 4 });
  g.start();
  let steps = 0;
  while (!['SETTLE', 'OVER'].includes(g.phase) && steps++ < 400) {
    const wasDealer = g.current;
    if (g.phase === 'TURN') {
      const seat = g.current;
      const t = pickDiscard(g, seat);
      assert.ok(t >= 0, `摸牌后无牌可打 seed=${seed}`);
      assert.equal(sum(g.players[seat].hand) % 3, 2, `出牌前张数 seed=${seed} seat=${seat}`);
      g.discard(t, seat);
    } else if (g.phase === 'CLAIM') {
      const cs = g.claimers();
      if (!cs.length) { g.passClaims(); continue; }
      const best = CLAIM_ORDER[cs[0].kind];
      const cands = cs.filter((c) => CLAIM_ORDER[c.kind] === best);
      if (best === 0) {
        g.doMultiWin(cands.map((c) => c.seat).sort());
      } else {
        const c = cands[0];
        g.doClaim(c.seat, c.kind, c.tiles || null);
        if (g.phase === 'ROBBING') {
          const robbers = g.robbers();
          g.resolveRobbing(robbers.length ? robbers[0] : null);
        }
      }
    } else if (g.phase === 'ROBBING') {
      const robbers = g.robbers();
      g.resolveRobbing(robbers.length ? robbers[0] : null);
    } else if (g.phase === 'REVEAL_CLAIM') {
      const stage = g.revealStage || 'owner_hu';
      if (stage === 'owner_hu') {
        const tile = g.revealOwnerHuTile();
        if (tile != null) { g.doRevealOwnerWin(tile); continue; }
        g.revealStage = 'other_hu'; continue;
      }
      if (stage === 'other_hu') {
        const hus = g.revealOtherHus();
        if (hus.length) { g.doRevealWin(hus); continue; }
        g.revealStage = 'claim'; continue;
      }
      const claims = g.revealClaims();
      if (!claims.length) { g.passReveal(); continue; }
      const c = claims[0];
      g.doRevealClaim(c.seat, c.kind, c.tile, c.tiles || null);
      continue;
    } else if (g.phase === 'SEA') {
      const seat = g.seaAsker();
      if (wantsSea(g, seat)) g.seaTake();
      else g.seaPass();
    } else {
      throw new Error(`未知阶段 ${g.phase} seed=${seed}`);
    }
    const total = g.players.reduce((a, p) => a + p.score, 0);
    assert.equal(total, 0, `分数不守恒 seed=${seed} step=${steps}`);
    for (const p of g.players) {
      const hand = sum(p.hand);
      const kongs = p.melds.filter((m) => m.type === 'gang' || m.type === 'kai_gang').length;
      const totalTiles = hand + p.melds.reduce((a, m) => a + m.tiles.length, 0);
      assert.ok([13 + kongs, 14 + kongs].includes(totalTiles),
        `手牌总数异常 seed=${seed} seat=${p.seat} = ${totalTiles} (杠 ${kongs})`);
    }
    void wasDealer;
  }
  assert.ok(['SETTLE', 'OVER'].includes(g.phase), `没能收局 seed=${seed} phase=${g.phase}`);
  return g;
}

test('随机整局：300 局不崩、能收局、分数守恒', () => {
  let settle = 0;
  let drawn = 0;
  let win = 0;
  let sea = 0;
  for (let seed = 1; seed <= 300; seed++) {
    const g = playOne(seed);
    settle += g.phase === 'SETTLE' ? 1 : 0;
    if (g.log.some((e) => e.ev === 'win')) win++;
    if (g.log.some((e) => e.ev === 'sea_start')) sea++;
    if (g.log.some((e) => e.ev === 'liuju')) drawn++;
  }
  assert.equal(settle, 300);
  console.log(`300 局：胡 ${win}，流局 ${drawn}，进海底 ${sea}`);
});

test('一炮多响：两家同时点炮都胡，只有第一家拿到那张牌', () => {
  const g = new Game({ rules: DEFAULT_RULES, seed: 7, dealer: 0 });
  g.start();
  const t = 1; // 2万
  const ready = () => {
    const h = new Array(27).fill(0);
    h[0] = 3;  // 1万×3
    h[2] = 3;  // 3万×3
    h[3] = 3;  // 4万×3
    h[4] = 3;  // 5万×3
    h[1] = 1;  // 2万 单张，听 2万 做将
    return h;
  };
  for (const seat of [1, 2, 3]) {
    g.players[seat].hand = ready();
    g.players[seat].melds = [];
    g.players[seat].score = 0;
  }
  g.lastDiscard = t;
  g.lastDiscarder = 1;
  g.phase = 'CLAIM';
  g.doMultiWin([2, 3]);
  const wins = g.log.filter((e) => e.ev === 'win');
  assert.equal(wins.length, 2);
  assert.equal(wins[0].took, true);
  assert.equal(wins[1].took, false);
  for (const w of wins) assert.deepEqual(Object.keys(w.pay), ['1']);
  assert.equal(g.players.reduce((a, p) => a + p.score, 0), 0);
});

test('四个座位自摸、接炮、杠上花胡多张均由唯一胡家坐庄，荒庄连庄',()=>{
  for(let dealer=0;dealer<4;dealer++){
    const g=new Game({rules:DEFAULT_RULES,seed:3,dealer});
    g.phase='SETTLE';
    for(let seat=0;seat<4;seat++){
      for(const from of [null,(seat+2)%4]){
        g.log=[{ev:'deal_hu',seat:(seat+1)%4},{ev:'win',seat,from,multi:1}];
        assert.equal(g.nextDealer,seat);
      }
      g.log=[{ev:'win',seat,from:null,parts:[{x:2},{x:3}]}];
      assert.equal(g.nextDealer,seat);
      g.log=[{ev:'win',seat:(seat+1)%4,from:seat,multi:3}];
      assert.equal(g.nextDealer,seat);
    }
    g.log=[{ev:'deal_hu',seat:(dealer+1)%4},{ev:'liuju'}];
    assert.equal(g.nextDealer,dealer);
  }
});

test('庄家轮转：一炮双响 → 点炮者坐庄', () => {
  const g = new Game({ rules: DEFAULT_RULES, seed: 3, dealer: 0 });
  g.phase = 'SETTLE';
  g.log.push({ ev: 'win', seat: 2, from: 3, multi: 2 });
  assert.equal(g.nextDealer, 3);
  g.log = [{ ev: 'win', seat: 1, from: null }];
  assert.equal(g.nextDealer, 1);
  g.log = [{ ev: 'liuju' }];
  assert.equal(g.nextDealer, 0);
});

test('D4 小胡必须自摸：点炮只许大胡', () => {
  // 纯小胡手牌：4 组顺子 + 5筒做将（258），无任何番型 → 只能是「小胡」
  const ready = () => {
    const h = new Array(27).fill(0);
    h[0] = 1; h[1] = 1; h[2] = 1;              // 1万 2万 3万
    h[3] = 1; h[4] = 1; h[5] = 1;              // 4万 5万 6万
    h[6] = 1; h[7] = 1; h[8] = 1;              // 7万 8万 9万
    h[9] = 1; h[10] = 1; h[11] = 1;            // 1筒 2筒 3筒
    h[13] = 1;                                  // 5筒 单张，听 5筒 做将
    return h;
  };
  const g = new Game({ rules: { ...DEFAULT_RULES, selfDrawOnly: false }, seed: 1, dealer: 0 });
  g.start();
  g.players[1].hand = ready();
  g.players[1].melds = [];
  g.lastDiscard = 13; g.lastDiscarder = 0; g.phase = 'CLAIM';
  assert.ok(g.claimers().some((c) => c.seat === 1 && c.kind === 'hu'));

  g.rules = { ...DEFAULT_RULES, selfDrawOnly: true };
  assert.ok(!g.claimers().some((c) => c.seat === 1 && c.kind === 'hu'));

  // 清一色（真大胡）听 9条 → 开关开也能点炮
  const qys = () => {
    const h = new Array(27).fill(0);
    h[9] = 1; h[10] = 2; h[11] = 2; h[12] = 1;    // 1条×1 2条×2 3条×2 4条×1
    h[13] = 1; h[14] = 1; h[15] = 1;               // 5条 6条 7条 各×1
    h[16] = 3; h[17] = 1;                          // 8条×3 9条×1（听 9条 做将）
    return h;
  };
  const g2 = new Game({ rules: { ...DEFAULT_RULES, selfDrawOnly: true }, seed: 1, dealer: 0 });
  g2.start();
  g2.players[1].hand = qys();
  g2.players[1].melds = [];
  g2.lastDiscard = 17; g2.lastDiscarder = 0; g2.phase = 'CLAIM';
  const hu = g2.claimers().find((c) => c.seat === 1 && c.kind === 'hu');
  assert.ok(hu);
  g2.doClaim(1, 'hu');
  const win = g2.log.filter((e) => e.ev === 'win').at(-1);
  assert.ok(win.bigs.includes('清一色'), win.bigs.join(','));
});

test('D40 门清必须自摸：非258将的门清点炮不能胡、自摸能胡', () => {
  // 六万七万九万九万 + 123456789条，门清听58万（9万做将，非258）
  const hand = () => {
    const h = new Array(27).fill(0);
    h[5] = 1; h[6] = 1; h[8] = 2;             // 6万 7万 9万 9万
    for (let i = 18; i <= 26; i++) h[i] = 1;   // 1~9条
    return h;
  };
  const g = new Game({ rules: { ...DEFAULT_RULES, selfDrawOnly: false }, seed: 1, dealer: 0 });
  g.start();
  g.players[1].hand = hand();
  g.players[1].melds = [];
  // 点炮 5万 → 不能胡（门清必须自摸 + 9万将非258，小胡也不成立）
  g.lastDiscard = 4; g.lastDiscarder = 0; g.phase = 'CLAIM';
  assert.ok(!g.claimers().some((c) => c.seat === 1 && c.kind === 'hu'));
  // 点炮 8万 → 同样不能胡
  g.lastDiscard = 7;
  assert.ok(!g.claimers().some((c) => c.seat === 1 && c.kind === 'hu'));
  // 自摸 5万 → 能胡（门清大胡）
  const c = hand();
  c[4] += 1;
  assert.ok(g.canWinWith(g.players[1], c));
});

test('托管用机器人策略能自己打完一局', () => {
  const g = new Game({ rules: DEFAULT_RULES, seed: 11, dealer: 0 });
  g.start();
  let steps = 0;
  while (!['SETTLE', 'OVER'].includes(g.phase) && steps++ < 400) {
    if (g.phase === 'TURN') {
      g.discard(pickDiscard(g, g.current), g.current);
    } else if (g.phase === 'CLAIM') {
      const c = pickClaim(g.claimers(), (g.lastDiscarder + 1) % 4);
      if (c) g.doClaim(c.seat, c.kind, c.tiles || null);
      else g.passClaims();
    } else if (g.phase === 'ROBBING') {
      const r = g.robbers();
      g.resolveRobbing(r.length ? r[0] : null);
    } else if (g.phase === 'REVEAL_CLAIM') {
      const stage = g.revealStage || 'owner_hu';
      if (stage === 'owner_hu') {
        const tile = g.revealOwnerHuTile();
        if (tile != null) { g.doRevealOwnerWin(tile); continue; }
        g.revealStage = 'other_hu'; continue;
      }
      if (stage === 'other_hu') {
        const hus = g.revealOtherHus();
        if (hus.length) { g.doRevealWin(hus); continue; }
        g.revealStage = 'claim'; continue;
      }
      const claims = g.revealClaims();
      if (!claims.length) { g.passReveal(); continue; }
      const c = claims[0];
      g.doRevealClaim(c.seat, c.kind, c.tile, c.tiles || null);
      continue;
    } else if (g.phase === 'SEA') {
      g.seaPass();
    } else break;
  }
  assert.ok(['SETTLE', 'OVER'].includes(g.phase));
});

function robScenario(opts = {}) {
  const g = new Game({ rules: { ...DEFAULT_RULES, birds: 0, cap: 56, ...opts.rules }, seed: 1, dealer: 0 });
  g.start();
  g.players[0].hand = new Array(27).fill(0);
  g.players[0].hand[9] = 1;                 // 碰后摸到第四张一筒
  for (let i = 0; i < 9; i++) g.players[0].hand[i] = 1;   // 1万~9万
  g.players[0].hand[1] += 1;                 // 多 1 张 2万 → 手牌共 11 张
  g.players[0].melds = [{type:'peng',tiles:[9,9,9]}];
  g.players[1].hand = new Array(27).fill(0); // 听 1筒：2筒3筒 + 4~9筒 + 1万2万3万 + 5万做将
  [10, 11, 12, 13, 14, 15, 16, 17, 0, 1, 2].forEach((i) => { g.players[1].hand[i] = 1; });
  g.players[1].hand[4] = 2;
  g.players[1].melds = [];
  g.phase = 'TURN';
  g.current = 0;
  return g;
}

test('碰后摸第四张：明补被抢=小胡(2分)，明杠被抢=大胡(8分)', () => {
  const g = robScenario();
  g.declare('bu', 9);
  assert.equal(g.phase, 'ROBBING');
  assert.deepEqual(g.robbers(), [1]);
  g.resolveRobbing(1);
  assert.equal(g.phase, 'SETTLE');
  assert.equal(g.players[1].score, 2, `补被抢应=小胡2分，实际 ${g.players[1].score}`);
  assert.equal(g.players[0].score, -2);

  const g2 = robScenario();
  g2.declare('kai_gang', 9);
  assert.equal(g2.phase, 'ROBBING');
  assert.deepEqual(g2.robbers(), [1]);
  g2.resolveRobbing(1);
  assert.equal(g2.phase, 'SETTLE');
  assert.equal(g2.players[1].score, 8, `杠被抢应=大胡8分，实际 ${g2.players[1].score}`);
  assert.equal(g2.players[0].score, -8);
});

test('抢杠 D4：自摸开关只拦补(小胡)，不拦杠(大胡)', () => {
  const g = robScenario({ rules: { selfDrawOnly: true } });
  g.declare('kai_gang', 9);
  assert.deepEqual(g.robbers(), [1], '开杠(大胡)在 D4 开时仍可抢');

  const g2 = robScenario({ rules: { selfDrawOnly: true } });
  g2.declare('bu', 9);
  assert.deepEqual(g2.robbers(), [], '补(小胡)在 D4 开时不能被抢');
  g2.resolveRobbing();
  assert.equal(g2.phase, 'TURN');
});

test('番型逐项校验：将一色/清一色(非258将)/大对胡(副露)', () => {
  const mk = (arr) => { const c = new Array(27).fill(0); for (const x of arr) c[x] += 1; return c; };
  const T = (suit, rank) => suit * 9 + (rank - 1);
  const mkG = () => { const g = new Game({ rules: DEFAULT_RULES, seed: 1, dealer: 0 }); g.start(); return g; };
  const wins = (hand, melds, expectBig) => {
    const g = mkG();
    const p = g.players[0];
    p.hand = mk(hand); p.melds = melds;
    assert.equal(g.canWinWith(p, p.hand.slice()), true, '结构应可胡');
    const bigs = g.bigHuTypes(p);
    assert.ok(bigs.includes(expectBig), `应含番型 ${expectBig}，实际 ${bigs.join(',')}`);
  };

  // 将一色：全 258，无副露
  wins([T(0,2),T(0,2),T(0,2), T(0,5),T(0,5),T(0,5), T(0,8),T(0,8),T(0,8), T(1,2),T(1,2),T(1,2), T(1,5),T(1,5)], [], '将一色');
  // 将一色：一副露(碰2万)，手里 5万5万5万 8万8万8万 2筒2筒2筒 5筒5筒
  wins([T(0,5),T(0,5),T(0,5), T(0,8),T(0,8),T(0,8), T(1,2),T(1,2),T(1,2), T(1,5),T(1,5)], [{type:'peng', tiles:[T(0,2),T(0,2),T(0,2)]}], '将一色');
  // 清一色：全万，pair 1万(非258)，无副露
  wins([T(0,1),T(0,1), T(0,2),T(0,3),T(0,4), T(0,5),T(0,6),T(0,7), T(0,7),T(0,8),T(0,9), T(0,3),T(0,4),T(0,5)], [], '清一色');
  // 清一色：全万，pair 1万 + 一副露(碰9万)
  wins([T(0,1),T(0,1), T(0,2),T(0,3),T(0,4), T(0,5),T(0,6),T(0,7), T(0,3),T(0,4),T(0,5)], [{type:'peng', tiles:[T(0,9),T(0,9),T(0,9)]}], '清一色');
  // 大对胡：四碰 + 将，带副露
  wins([T(0,2),T(0,2),T(0,2), T(0,5),T(0,5),T(0,5), T(1,2),T(1,2),T(1,2), T(1,5),T(1,5)], [{type:'peng', tiles:[T(0,8),T(0,8),T(0,8)]}], '大对胡');
});

test('开杠：4 张成副露，无人认领后轮到下家，不补牌且锁定', () => {
  const g = new Game({ rules: { ...DEFAULT_RULES }, seed: 1, dealer: 0 });
  g.start();
  const p = g.players[0];
  p.hand = new Array(27).fill(0);
  p.hand[0] = 4;                                            // 4 张 1万（杠）
  [1, 1, 1, 2, 3, 4, 5, 6, 7, 13].forEach((i) => { p.hand[i] += 1; }); // 2万×3 + 3~8万 + 5筒 = 10 张听牌
  g.phase = 'TURN'; g.current = 0;
  g.declare('kai_gang', 0);
  assert.equal(g.players[0].melds.filter((m) => m.tiles.length === 4).length, 1, '4 张应成副露');
  assert.equal(sum(g.players[0].hand), 10, '杠后手牌应剩 10 张');
  assert.equal(g.isLocked(0), false, '抢杠前还未锁定');
  g.resolveRobbing(null);                                   // 无人抢杠 → 摇骰亮墩
  assert.equal(g.phase, 'REVEAL_CLAIM');
  g.revealStage = 'claim';
  const handBefore = g.players[0].hand.slice();
  g.passReveal();                                           // 无人认领 → 轮到下家
  assert.equal(g.phase, 'TURN');
  assert.equal(g.current, 1, '无人认领应轮到下家');
  assert.deepEqual(g.players[0].hand, handBefore, '开杠者不补牌');
  assert.equal(g.isLocked(0),true);
  assert.equal(Game.fromSnapshot(g.snapshot()).isLocked(0),true);
  g.current=0;g.lastDrawn=1;p.hand[1]++;
  assert.throws(()=>g.discard(2),/锁|摸/);
  assert.throws(()=>g.declare('bu',1),/锁/);
  g.discard(1);
});

test('起手胡：AI 亮牌，摸牌后取消亮牌', () => {
  const g = new Game({ rules: DEFAULT_RULES, seed: 7, dealer: 0 });
  g.start();
  const p = g.players[1];
  p.reveal = null; p.dealHu = null;
  // 下家(seat1)手工设成缺一色：只用万+筒两门，共 13 张
  p.hand = new Array(27).fill(0);
  [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].forEach((t) => { p.hand[t] += 1; });
  g.settleDealHu();
  assert.ok(p.reveal && p.reveal.tiles, 'AI 起手胡后应亮牌');
  assert.equal(p.reveal.tiles.length, 13, '缺一色应亮整手 13 张');
  assert.ok(p.dealHu && p.dealHu.includes('缺一色'), '应判出缺一色');
  assert.ok(g.log.some((e) => e.ev === 'reveal' && e.seat === 1), '应记录 reveal 事件');
  // 下家摸牌 → 取消亮牌
  g.phase = 'TURN'; g.current = 1;
  g.draw(1);
  assert.equal(p.reveal, null, 'AI 摸牌后应取消亮牌');
  assert.ok(g.log.some((e) => e.ev === 'reveal_off' && e.seat === 1), '应记录 reveal_off');
});


