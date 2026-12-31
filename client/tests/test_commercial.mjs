import test from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../js/game.js';
import {reportData,matchXP} from '../js/store.js';
import {countsOf,settledWaits} from '../js/logic3d.js';
import {replayAt,describeStep} from '../js/tableSession.js';

test('多响只记一次点炮，多牌型分别计数，练习不增加经验',()=>{
  const records=[
    {scores:[-14],winners:[{from:0,seat:1},{from:0,seat:2}]},
    {scores:[12],winners:[{seat:0,bigs:['门清','七小对','门清']}]},
    {scores:[2],winners:[{seat:0,bigs:[]}]}
  ];
  const {big,small,loss,trend,types}=reportData(records);
  assert.deepEqual([big,small,loss],[1,1,1]);
  assert.deepEqual(trend,[2,14,0]);
  assert.equal(new Map(types).get('门清'),1);
  assert.equal(new Map(types).get('七小对'),1);
  assert.deepEqual(records.map(matchXP),[0,12,2]);
  assert.equal(matchXP({...records[1],practice:'any'}),0);
});

test('结算才显示两面听，区分墙内剩余和对手持有，赢家不显示',()=>{
  const g=new Game({seed:10});g.start();
  g.players[0].hand=countsOf([0,1,2,3,4,5,9,10,11,13,13,20,21]);
  assert.deepEqual(settledWaits(g),[]);
  g.phase='SETTLE';
  assert.deepEqual(settledWaits(g),[{tile:19,wall:1,held:2},{tile:22,wall:2,held:2}]);
  while(g.wall.remaining())g.wall.drawFront();
  assert.ok(settledWaits(g).every(w=>!w.wall&&w.held===2));
  g.log.push({ev:'win',seat:0});assert.deepEqual(settledWaits(g),[]);
});

test('替换随机种子后仍按记录的牌墙和骰点发牌，缺少骰点时拒绝重建',()=>{
  const g=new Game({seed:10});g.start();
  assert.ok(g.rolls.length);
  const rec={seed:111,version:2,rules:g.rules,wallTiles:g.wall.tiles,rolls:g.rolls,actions:[]};
  const copy=replayAt(rec,0);
  assert.deepEqual(copy.players.map(p=>[p.score,...p.hand]),g.players.map(p=>[p.score,...p.hand]));
  assert.deepEqual(copy.log.filter(e=>e.ev==='deal_hu'),g.log.filter(e=>e.ev==='deal_hu'));
  assert.throws(()=>replayAt({...rec,rolls:[]},0),/随机记录/);
  assert.equal(describeStep({mySeat:2,names:['甲'],actions:[{seat:2,op:'doClaim',args:[2,'chi',[0,1,2]]}]},1),'甲 吃一万 二万 三万');
});
