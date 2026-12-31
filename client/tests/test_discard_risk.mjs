import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Game,makePlayer} from '../js/game.js';
import {countsFrom} from '../js/rules.js';
import {remainingOf} from '../js/logic3d.js';
import {advice} from '../js/advice.js';
import {publicDiscardRisk,rankDiscards,botDecision,POLICIES} from '../js/bots.js';
const tiles=Array.from({length:27},(_,i)=>i);
const chi=t=>({type:'chi',tiles:[t,t+1,t+2]});
const peng=t=>({type:'peng',tiles:[t,t,t]});
function game(){
  const g=new Game();
  g.players=[0,1,2,3].map(makePlayer);
  g.phase='TURN';g.current=0;
  return g;
}
function risk(g,drawn=null){
  return publicDiscardRisk(g,0,tiles,tiles.map(t=>remainingOf(g,0,t)),drawn);
}
test('可胡却吃二三四万退五筒，防一到五万及四到六筒，线索有时效',()=>{
  const g=game(),p=g.players[1];
  p.melds=[chi(18),chi(21),chi(9)];
  p.hand=countsFrom([2,3,13,13]);
  g.players[0].hand=countsFrom([0,1,4,6,7,8,9,10,11,12,13,14,15,16]);
  g.discard(1);
  const offers=g.claimers().filter(o=>o.seat===1);
  assert.ok(offers.some(o=>o.kind==='hu'));
  g.doClaim(1,'chi',offers.find(o=>o.kind==='chi').tiles);
  g.discard(13);
  Object.defineProperty(p,'hand',{get(){throw Error('不能看其他玩家暗手')}});
  const r=risk(g);
  assert.deepEqual(tiles.filter(t=>r[t]>0),[0,1,2,3,4,12,13,14]);
  assert.ok(r[13]>r[12]);
  g.log.push({ev:'draw',seat:1});
  assert.ok(risk(g).every(n=>!n));
});
test('下家清一色、将一色和直杠风险，公开的反例能排除推断',()=>{
  const g=game(),p=g.players[1];
  p.melds=[chi(0),chi(5)];
  assert.ok(risk(g)[8]>0&&!risk(g)[9]);
  p.melds.push(chi(9));
  assert.ok(risk(g).every(n=>!n));
  p.melds=[peng(1),peng(13)];
  const r=risk(g);
  assert.ok(r[22]>0&&!r[23]);
  g.players[0].hand[22]=2;
  assert.ok(risk(g)[22]<r[22]);
  g.players[2].melds=p.melds;p.melds=[];
  assert.ok(risk(g).every(n=>!n));
});
test('连续六打不见将或某花色，吃走的弃牌也算',()=>{
  const g=game();
  for(const t of [0,2,3,9,11])g.log.push({ev:'discard',seat:1,tile:t});
  assert.ok(risk(g).every(n=>!n));
  g.log.push({ev:'discard',seat:1,tile:12});
  assert.ok(risk(g)[4]>0&&risk(g)[18]>0);
  g.log.unshift({ev:'discard',seat:1,tile:19});
  assert.ok(risk(g).every(n=>!n));
});
test('残局新摸未见幺九需防，已露、未摸、墙长均排除',()=>{
  const g=game();g.players[0].hand[26]=1;
  g.wall={remaining:()=>13};
  assert.equal(risk(g,26)[26],0);
  g.wall.remaining=()=>12;
  assert.ok(risk(g,26)[26]>0);
  assert.equal(risk(g)[26],0);
  g.players[2].discards=[26];
  assert.equal(risk(g,26)[26],0);
});
test('自己可以听清一色仍抢攻，推荐和机器人一致',()=>{
  const g=game();g.players[0].melds=[chi(0)];g.players[0].hand=countsFrom([0,1,2,3,4,5,6,7,4,4,13]);
  g.players[1].melds=[chi(9),chi(14)];
  assert.ok(risk(g)[13]>0);
  for(const [style,policy] of Object.entries(POLICIES)){
    g.policies=[policy];
    assert.equal(rankDiscards(g,0)[0].tile,13);
    assert.equal(advice(g,style,true,[])[0].tile,13);
    assert.deepEqual(botDecision(g,0),{op:'discard',args:[13,0]});
  }
});