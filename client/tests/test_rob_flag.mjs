// 验证：普通点炮 win 不带 rob；抢杠 win 带 rob:true
import { Game } from '../js/game.js';

function mk() { const g = new Game({ seed: 9, dealer: 0 }); g.start(); return g; }

// 1. 普通点炮（模拟 UI 的 doMultiWin([HUMAN])）：win 事件 rob 应为 falsy
{
  const g = mk();
  // 直接构造一个点炮场景：给 0 号手牌凑成能胡，0 号胡 1 号打的 8筒
  const p = g.players[0];
  p.melds = [];
  p.hand = new Array(27).fill(0);
  [1,1,1, 4,4,4, 7,7,7, 10,10,10, 13].forEach(t => p.hand[t]++);  // 13 张将一色，听五筒(13)
  g.lastDiscard = 13; g.lastDiscarder = 1;
  g.doMultiWin([0]);
  const ev = g.log.filter(e => e.ev === 'win').pop();
  console.log('点炮 win.rob =', ev.rob, '(应为 undefined/false)');
  console.log(!ev.rob ? 'ROB_FLAG_OK_1' : 'ROB_FLAG_FAIL_1');
}

// 2. 抢杠：resolveRobbing → win 应带 rob:true
{
  const g = mk();
  const p = g.players[0];
  p.melds = [];
  p.hand = new Array(27).fill(0);
  [1,1,1, 4,4,4, 7,7,7, 10,10,10, 13].forEach(t => p.hand[t]++);  // 听五筒(13)
  g.phase = 'ROBBING';
  g.pending = { tile: 13, seat: 2, kind: 'gang' };
  g.players[2].melds = [{ type: 'gang', tiles: [13,13,13,13] }];
  g.resolveRobbing(0);
  const ev = g.log.filter(e => e.ev === 'win').pop();
  console.log('抢杠 win.rob =', ev.rob, '(应为 true)');
  console.log(ev.rob === true ? 'ROB_FLAG_OK_2' : 'ROB_FLAG_FAIL_2');
}
