import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Game,makePlayer} from '../js/game.js';
import {botClaim,botDecision,rankDiscards,liveKongOuts,waitValue} from '../js/bots.js';
import {advice} from '../js/advice.js';
import {discardOptions} from '../js/logic3d.js';

function table(tiles){
  const g=new Game();
  g.players=[0,1,2,3].map(makePlayer);
  for(const t of tiles)g.players[0].hand[t]++;
  return g;
}
test('优先胡牌，与服务器的候选顺序无关',()=>{
  const g=table([2,2,2]);
  const hu={seat:0,kind:'hu'},gang={seat:0,kind:'gang'};
  g.kongWaits=()=>{throw Error('可以胡时无需先评估杠');};
  assert.equal(botClaim(g,0,[gang,hu]),hu);
  assert.equal(botClaim(g,0,[hu,gang]),hu);
});
test('听口同张数同自摸分，兼可接炮优先，门清仍有自摸价值',()=>{
  const score=t=>{
    const g=table([0,1,2,3,4,5,9,10,11,24,25,26,t,17]);
    const discard=discardOptions(g,0).find(o=>o.tile===17);
    const w=discard.waits.find(x=>x.tile===t);
    assert.ok(w&&w.left===3);
    const before=g.players[0].hand.slice();
    const v=waitValue(g,0,{tile:17,waits:[w]});
    assert.deepEqual(g.players[0].hand,before);
    return [v,w.base];
  };
  const [either,base]=score(13),[only,self]=score(15);
  assert.equal(base,self);
  assert.ok(either>only&&only>0);
});
test('同种牌同时出现在亮墩和对手公示手牌时合并扣除',()=>{
  const g=table([0,0,0,0,3,4,5,9,10,11,24,25,26,13]);
  assert.equal(liveKongOuts(g,0,0),3);
  g.players[1].reveal={tiles:[13,13]};
  assert.equal(liveKongOuts(g,0,0),1);
  g.phase='REVEAL_CLAIM';g.revealed=[13,12,11,10];
  assert.equal(liveKongOuts(g,0,0),0);
  g.phase='TURN';g.players[2].discards=[13];
  assert.equal(liveKongOuts(g,0,0),0);
});
test('建议只读取己方手牌及公开信息',()=>{
  const g=table([0,1,2,3,4,5,9,10,11,24,25,26,13,17]);
  const deny=()=>{throw Error('不应读取未公示的牌');};
  for(const p of g.players.slice(1))Object.defineProperty(p,'hand',{get:deny});
  Object.defineProperty(g,'wall',{get:deny});
  assert.ok(rankDiscards(g,0).length);
});

test('七对活听不为暗补拆散，代打和建议一致',()=>{
  const g=table([0,0,0,0,1,1,3,3,9,9,10,10,24,26]);
  g.phase='TURN';g.players[0].anGang=[0];
  assert.ok(g.available(0).includes('bu:0'));
  const d=botDecision(g,0);
  assert.equal(d.op,'discard');
  assert.ok([24,26].includes(d.args[0]));
  for(const style of ['fast','big','score']){
    const a=advice(g,style,true,[{kind:'bu',tile:0}]);
    assert.equal(a[0].kind,'discard');
    assert.ok([24,26].includes(a[0].tile));
  }
});


function revealed(tiles,shown){
  const g=table(tiles);
  g.phase='REVEAL_CLAIM';g.current=3;g.revealStage='claim';g.revealed=shown;
  g.lastDiscard=16; // 上一次打出的牌与亮墩无关
  return g;
}
test('亮墩不为吃牌破坏活听，推荐和代打都可过',()=>{
  const g=revealed([0,1,2,3,4,5,9,10,11,24,25,26,13],[2,8,6,19]);
  const opts=g.revealClaims().filter(c=>c.seat===0);
  assert.ok(opts.some(c=>c.kind==='chi'));
  const before=g.players[0].hand.slice();
  const deny=()=>{throw Error('不应读取暗牌');};
  for(const p of g.players.slice(1))Object.defineProperty(p,'hand',{get:deny});
  Object.defineProperty(g,'wall',{get:deny});
  assert.equal(botClaim(g,0,opts),null);
  assert.equal(advice(g,'score',false,[...opts,{kind:'pass'}])[0].kind,'pass');
  assert.deepEqual(g.players[0].hand,before);
});
test('亮墩多种续杠挑余张多的，余张全无时不杠，有胡优先',()=>{
  const g=revealed([0,0,0,5,5,5,9,10,11,13],[0,5,8,19]);
  g.current=0;
  const opts=[0,5].map(tile=>({kind:'continue_gang',tile,seat:0}));
  g.kongWaits=(s,t)=>[{tile:13,left:t===0?1:3}];
  assert.equal(botClaim(g,0,opts),opts[1]);
  assert.equal(botClaim(g,0,opts.slice().reverse()),opts[1]);
  assert.equal(advice(g,'score',false,[...opts,{kind:'pass'}])[0].tile,5);
  assert.equal(advice(g,'fast',false,[...opts,{kind:'pass'}])[0].kind,'pass');
  g.players[1].reveal={tiles:[13,13,13]};
  assert.equal(botClaim(g,0,opts),null);
  const hu={seat:0,kind:'hu',tile:8};
  assert.equal(botClaim(g,0,[...opts,hu]),hu);
});
test('将一色按亮墩的实际牌选择碰牌，不套用上一张弃牌',()=>{
  const g=revealed([0,0,1,1,4,4,7,7,10,10,13,13,24],[0,1,18,21]);
  g.lastDiscard=null;
  const claims=g.revealClaims().filter(c=>c.seat===0);
  assert.equal(claims[0].tile,0);
  assert.equal(botClaim(g,0,claims).tile,1);
});

test('同一张六万的两种吃法，避开已碰光的单钓八万，前后台选项次序不影响选择',()=>{
  // 固定牌墙 183801 第 67 步。八万已碰出三张，第四张在自己手里。
  const g=table([2,4,6,7,14,15,16,19,20,21]);
  g.phase='CLAIM';g.current=g.lastDiscarder=3;g.lastDiscard=5;
  g.players[0].melds=[{type:'chi',tiles:[19,21,20]}];
  g.players[1].melds=[{type:'peng',tiles:[7,7,7]}];
  g.players[3].discards=[2,16,23,2,18,23,5];
  const opts=g.claimers().filter(c=>c.seat===0);
  assert.deepEqual(opts.map(o=>o.tiles),[[4,6,5],[6,7,5]]);
  const before=g.players[0].hand.slice();
  const counts=opts.map(c=>{
    const m=Object.create(g);m.players=structuredClone(g.players);
    m.players[3].discards.pop();
    for(const t of c.tiles.slice(0,2))m.players[0].hand[t]--;
    m.players[0].melds.push({type:'chi',tiles:c.tiles});
    return discardOptions(m,0).find(o=>o.tile===2).totalLeft;
  });
  assert.deepEqual(counts,[0,3]);
  for(const p of g.players.slice(1))Object.defineProperty(p,'hand',{get(){throw Error('不能读暗牌')}});
  for(const options of [opts,[...opts].reverse()]){
    assert.equal(botClaim(g,0,options),opts[1]);
    const rows=advice(g,'score',false,[{kind:'chi',options},{kind:'pass'}]);
    assert.equal(rows[0].choice,opts[1]);
    assert.equal(rows[0].group.reduce((a,r)=>a+r.percent,0),100);
  }
  assert.deepEqual(g.players[0].hand,before);
  assert.deepEqual(g.players[3].discards,[2,16,23,2,18,23,5]);
  assert.equal(g.players[0].melds.length,1);
});

