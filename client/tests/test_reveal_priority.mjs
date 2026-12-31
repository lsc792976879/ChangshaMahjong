import {test} from 'node:test';
import assert from 'node:assert/strict';
import {serialize,deserialize} from 'node:v8';
import {Game} from '../js/game.js';
import {countsFrom} from '../js/rules.js';
import {choicesFor} from '../../server/table_view.mjs';
import {beginFlip,otherWinWindow,resolveOtherWins} from '../../server/flip.mjs';

test('多人抢杠和抢补按开杠者下家起算，换庄和跨过 0 号位不改变相对顺序',()=>{
  for(let owner=0;owner<4;owner++)for(const kind of ['bu','kai_gang']){
    const g=new Game({seed:93,dealer:owner,rules:{dealHu:false,birds:0,selfDrawOnly:false}});
    g.start();
    g.players[owner].hand=countsFrom([9,0,1,2,3,4,5,6,7,8,1]);
    g.players[owner].melds=[{type:'peng',tiles:[9,9,9]}];
    const near=(owner+1)%4,far=(owner+3)%4;
    g.players[near].hand=countsFrom([10,11,12,13,14,15,16,17,0,1,2,4,4]);
    g.players[far].hand=countsFrom([10,11,18,19,20,21,22,23,24,25,26,13,13]);
    g.players[(owner+2)%4].hand=countsFrom([0,2,4,5,6,8,10,12,15,17,18,20,25]);
    g.declare(kind,9);
    assert.deepEqual(g.robbers(),[near,far]);
    g.resolveRobbing(g.robbers()[0]);
    assert.equal(g.nextDealer,near);
    assert.equal(g.players[owner].melds[0].tiles.length,3);
    assert.equal(g.players[near].hand[9],1);
    assert.equal(g.players[far].hand[9],0);
  }
});

function example(){
  const g=new Game({seed:602,dealer:3,rules:{birds:0,dealHu:false,gangReveal:4}});
  g.start();
  g.phase='REVEAL_CLAIM';g.revealStage='owner_hu';g.current=0;
  g.players[0].hand=countsFrom([16,16,16,0,1,2,3,4,5,19]);
  g.players[0].melds=[{type:'kai_gang',tiles:[8,8,8,8]}];
  g.players[1].hand=countsFrom([0,1,2,3,4,5,9,10,11,12,13,14,22]);
  g.players[2].hand=countsFrom([9,10,11,12,13,14,18,19,20,24,25,26,22]);
  g.players[3].hand=countsFrom([1,3,6,7,9,11,13,15,17,18,21,24,26]);
  g.revealed=[19,16,22,17];
  g.log.push({ev:'reveal_gang',seat:0,tiles:g.revealed.slice()});
  assert.equal(g.revealOwnerHuTile(),19);
  const c=g.revealClaims().find(x=>x.kind==='continue_gang');
  assert.equal(c.tile,16);
  g.respond(0,c);g.revealNextStage();
  return {g,c};
}
function apply(g,p){
  const [,op,args]=resolveOtherWins(p);
  g[op](...args);
}
test('预选续杠不能跳过他人胡牌，收齐决定前不给开杠者新的按钮',()=>{
  const {g,c}=example();
  const p=otherWinWindow(g,s=>s===2,c);
  assert.deepEqual([...p.waiting],[1]);
  const room={game:g,phase:'playing',pending:p};
  assert.deepEqual(choicesFor(room,0),[]);
  assert.deepEqual(choicesFor(room,1).map(a=>a.kind),['hu','pass']);
  p.decisions.set(1,p.hus.find(h=>h.seat===1));p.waiting.clear();
  apply(g,deserialize(serialize(p)));
  assert.equal(g.phase,'SETTLE');
  const wins=g.log.filter(e=>e.ev==='win');
  assert.equal(wins.length,2);
  assert.equal(wins.filter(w=>w.took).length,1);
  assert.equal(g.players[0].hand[16],3);
  assert.equal(g.nextDealer,0);
  assert.equal(g.players.reduce((sum,p)=>sum+p.score,0),0);
});
test('真人放过或超时不能取消机器人已选的胡牌，唯一胡家坐庄',()=>{
  for(const timeout of [true,false]){
    const {g,c}=example();
    const p=otherWinWindow(g,s=>s===2,c);
    if(!timeout)p.decisions.set(1,null);
    apply(g,p);
    assert.equal(g.phase,'SETTLE');assert.equal(g.nextDealer,2);
    assert.ok(!g.log.some(e=>e.ev==='continue_gang'));
  }
});
test('其他人全过，续杠只执行一次，新的四张亮牌重新进入公示',()=>{
  const {g,c}=example();
  const p=otherWinWindow(g,()=>false,c);
  for(const s of p.waiting)p.decisions.set(s,null);
  apply(g,deserialize(serialize(p)));
  assert.equal(g.log.filter(e=>e.ev==='continue_gang').length,1);
  assert.equal(g.players[0].hand[16],0);
  assert.deepEqual(g.players[0].discards,[19,22,17]);
  assert.equal(g.revealed.length,4);
  const room={game:g,privateTable:true,actions:[{}],seats:[{bot:false}]};
  assert.equal(beginFlip(room),true);assert.equal(beginFlip(room),false);
  assert.deepEqual(room.pending.open,[false,false,false,false]);
});
test('没有预选时全部放过仍需进入普通认领阶段',()=>{
  const {g}=example();
  apply(g,otherWinWindow(g,()=>false));
  assert.equal(g.revealStage,'claim');
  assert.ok(g.revealClaims().some(c=>c.kind==='continue_gang'));
});
