import test from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../js/game.js';
import {countsOf,waitRates} from '../js/logic3d.js';

test('同手门清逐张判定接炮资格，选牌和出牌后结果一致，不改手牌',()=>{
  const g=new Game({rules:{base:2}});g.start();
  const p=g.players[0];
  p.hand=countsOf([0,1,2,9,10,11,18,19,20,12,12,22,22,8]);
  const before=p.hand.slice();
  assert.deepEqual(waitRates(g,0,12,8),{claim:2,self:8,closed:true});
  assert.deepEqual(waitRates(g,0,22,8),{claim:null,self:8,closed:true});
  assert.deepEqual(p.hand,before);
  p.hand[8]--;
  assert.deepEqual(waitRates(g,0,12),{claim:2,self:8,closed:true});
  g.rules.selfDrawOnly=true;
  assert.equal(waitRates(g,0,12).claim,null);
});
test('清一色七小对按房间加乘与封顶分别展示两种倍率，副露不显示门清',()=>{
  const g=new Game({rules:{base:5,selfDrawOnly:true}});g.start();
  const p=g.players[0];
  p.hand=countsOf([0,0,1,1,2,2,3,3,4,4,5,5,6]);
  assert.deepEqual(waitRates(g,0,6),{claim:16,self:32,closed:true});
  g.rules.mode='add';
  assert.deepEqual(waitRates(g,0,6),{claim:16,self:24,closed:true});
  g.rules.cap=80;
  assert.deepEqual(waitRates(g,0,6),{claim:16,self:16,closed:true});
  p.melds=[{type:'chi',tiles:[19,18,20]}];
  p.hand=countsOf([3,4,5,10,12,12,15,16,25,25,17]);
  assert.deepEqual(waitRates(g,0,12,10),{claim:null,self:2,closed:false});
  g.rules.selfDrawOnly=false;
  let calls=0;
  const classify=g.bigHuTypes.bind(g);
  g.bigHuTypes=(p,opts)=>{calls++;assert.equal(opts.ignoreMenqing,true);return classify(p,opts);};
  assert.deepEqual(waitRates(g,0,12,10),{claim:2,self:2,closed:false});
  assert.equal(calls,1);
});
