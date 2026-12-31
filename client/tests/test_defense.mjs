import {test} from 'node:test';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {archive} from '../../server/archive.mjs';
import assert from 'node:assert/strict';
import {Game,makePlayer} from '../js/game.js';
import {badges} from '../js/progression.js';
import {roundReward} from '../js/store.js';
import {heldThreats,retainThreats,isolated} from '../../server/defense.mjs';

function example(){
  const g=new Game();
  g.players=[0,1,2,3].map(makePlayer);
  // Player 1 needs 2 dots to complete 123 dots, head 55 bamboo.
  for(const t of [9,11,0,1,2,3,4,5,24,25,26,22,22])g.players[1].hand[t]++;
  for(const t of [10,0,0,1,2,3,4,5,6,7,8,18,19,20])g.players[0].hand[t]++;
  return {game:g,seats:g.players,round:{}};
}
test('防守候选不依赖分数，不进永久成就',()=>{
  for(const score of [-10,0,12]){
    const room=example(),g=room.game;
    g.players[0].score=score;
    g.lastDiscarder=0;g.lastDiscard=10;
    const before=g.players.map(p=>p.hand.slice());
    assert.ok(g.claimers().some(c=>c.kind==='hu'&&c.seat===1));
    assert.deepEqual(heldThreats(g,0,0),[10]);
    assert.deepEqual(heldThreats(g,0,10),[]);
    retainThreats(room,0,'discard',[0],[10]);
    retainThreats(room,2,'win',[2]);
    assert.deepEqual(room.round.heldThreats[0],[10]);
    assert.deepEqual(g.players.map(p=>p.hand),before);
  }
  assert.ok(!badges({xp:0}).some(b=>b.title==='按兵不动'));
});
test('不把自摸限制、锁牌、对子、搭子、已碰可补或后来打掉的牌当成防守亮点',()=>{
  const room=example(),g=room.game,p=g.players[0];
  g.rules.selfDrawOnly=true;assert.deepEqual(heldThreats(g,0,0),[]);
  g.rules.selfDrawOnly=false;g.locked=0;assert.deepEqual(heldThreats(g,0,0),[]);
  g.locked=null;assert.ok(isolated(p,10));
  for(const t of [9,10,11,12]){
    p.hand[t]++;assert.equal(isolated(p,10),false);p.hand[t]--;
  }
  p.melds=[{type:'peng',tiles:[10,10,10]}];assert.equal(isolated(p,10),false);p.melds=[];
  retainThreats(room,0,'discard',[0],[10]);
  p.hand[10]=0;
  retainThreats(room,0,'discard',[10]);
  p.hand[10]=1;
  assert.deepEqual(room.round.heldThreats[0],[]);
});
test('永久奖杯仅第一次弹，后续同类事件给重复图标，未触发的旧奖不出现',()=>{
  const hand={humanOnly:true,scores:[0],facts:{early:1,draw:1}};
  const first=roundReward({xp:0},hand);
  assert.deepEqual(first.first.sort(),['draw']);
  assert.deepEqual(first.repeated,[]);
  const again=roundReward({xp:0,early:4,draw:1,comeback:1},hand);
  assert.deepEqual(again.first,[]);
  assert.deepEqual(again.repeated.sort(),['draw']);
  assert.deepEqual(roundReward({xp:0,draw:1},{...hand,humanOnly:false}).repeated,[]);
});
test('全真人局有无胡牌都记录扣住的孤张，上局回看按座次旋转',()=>{
  const db=archive(mkdtempSync(join(tmpdir(),'mj-defense-')));
  for(const result of ['draw','self','other','bot']){
    const game=new Game({seed:22});game.start();
    const users=['a','b','c','d'];
    const seats=users.map(uid=>({uid,name:uid}));
    if(result==='bot')seats[3].bot=true;
    game.log.push(result==='self'?{ev:'win',seat:0,from:null}:result==='other'?{ev:'win',seat:2,from:1}:{ev:'liuju'});
    game.phase='SETTLE';
    const round={id:result,roundNo:1,users,seed:22,dealer:0,scores:[0,0,0,0],heldThreats:[[0],[],[],[]]};
    db.checkpoint({phase:'settle',code:result,actions:[],round,seats,game});
    assert.deepEqual(round.defense,result==='bot'?undefined:[0,null,null,null]);
    assert.deepEqual(db.previous('b',result).defense,result==='bot'?undefined:[null,null,null,0]);
  }
});
