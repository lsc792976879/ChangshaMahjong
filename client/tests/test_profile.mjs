import {test} from 'node:test';
import assert from 'node:assert/strict';
import {profileSummary} from '../js/profile.js';

test('个人主页按局统计，复合大胡按牌型计数，一炮多响只记一次点炮',()=>{
  const history=[
    {scores:[0,0],winners:[]},
    {scores:[-14,8],winners:[{from:0,seat:1},{from:0,seat:2}]},
    {scores:[12,-4],winners:[{seat:0,from:null,bigs:['门清','七小对','门清']}]},
    {scores:[2,-2],winners:[{seat:0,from:1,bigs:[]}]}
  ];
  const s=profileSummary(history);
  assert.deepEqual([s.total,s.wins,s.selfDraw,s.loss,s.big,s.small,s.draws],[4,2,1,1,1,1,1]);
  assert.deepEqual([s.totalScore,s.worst,s.best],[0,-14,12]);
  assert.deepEqual(s.recent,[2,12,-14,0]);
  assert.equal(new Map(s.favorites).get('门清'),1);
  const other=profileSummary(history,1);
  assert.deepEqual([other.wins,other.small,other.loss,other.totalScore],[1,1,1,2]);
});

test('个人主页展示最近十局得分，全负和空战绩不虚构赢分',()=>{
  const list=Array.from({length:12},(_,i)=>({scores:[-i-1],winners:[{seat:1,from:0}]}));
  const s=profileSummary(list);
  assert.deepEqual(s.recent,[-10,-9,-8,-7,-6,-5,-4,-3,-2,-1]);
  assert.deepEqual([s.worst,s.best,s.totalScore,s.total],[-12,-1,-78,12]);
  assert.deepEqual(s.favorites,[]);
  assert.equal(profileSummary([]).total,0);
  assert.equal(list[0].scores[0],-1);
});
