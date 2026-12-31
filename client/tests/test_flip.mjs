import test from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../js/game.js';
import {beginFlip,flipMove,maskFlip} from '../../server/flip.mjs';
import {viewFor} from '../../server/table_view.mjs';

function sample(dice,size=4){
  const g=new Game({seed:33,rules:{gangReveal:size}});
  g.start();g.phase='REVEAL_CLAIM';g.current=1;g.revealStage='owner_hu';
  g.revealed=[3,3,7,8].slice(0,size);g.log.push({ev:'reveal_gang',seat:1,dice,tiles:g.revealed.slice(),slots:[100,101,102,103]});
  const room={game:g,round:{roundNo:1,scores:[0,0,0,0]},phase:'playing',privateTable:true,seats:[{},{},{},{}],actions:[{}]};
  assert.equal(beginFlip(room,1000),true);return room;
}

test('摇骰、回桌、取牌后才允许翻牌，三秒从亮牌面板就绪算起',()=>{
  const r=sample([3,5]);
  const p=r.pending;
  assert.equal(p.ready,4150);
  assert.equal(p.at,p.ready+3000);
  assert.equal(flipMove(r,1,'one',0,p.ready-1),false);
  assert.equal(flipMove(r,1,'one',0,p.ready),true);
});
test('开杠面板保密、逐张、全翻和认领顺序',()=>{
  const r=sample(),p=r.pending;
  for(let i=0;i<4;i++){
    const v=viewFor(r,i);
    assert.deepEqual(v.snapshot.revealed,Array(4).fill(null));
    assert.deepEqual(v.snapshot.log.at(-1).tiles,Array(4).fill(null));
    assert.deepEqual(v.choices,[]);
  }
  assert.equal(flipMove(r,1,'one',1,1419),false);
  assert.equal(flipMove(r,0,'all',0,1500),false);
  assert.equal(flipMove(r,1,'one',1,1500),true);
  assert.deepEqual(viewFor(r,0).snapshot.revealed,[null,3,null,null]);
  assert.equal(flipMove(r,1,'one',1,1600),false);
  assert.equal(p.at,4500);
  assert.ok(flipMove(r,1,'all',null,2000));
  assert.ok(p.done);assert.equal(p.at,4000);
  for(let i=0;i<4;i++){
    const view=viewFor(r,i);
    assert.ok(view.flip.done);
    assert.deepEqual(view.choices,[]);
    assert.deepEqual(view.snapshot.revealed,[3,3,7,8]);
  }
  assert.deepEqual(viewFor(r,2).snapshot.revealed,[3,3,7,8]);
  assert.equal(r.game.revealStage,'owner_hu');
  r.pending=null;assert.equal(beginFlip(r,3000),false);
});

test('三家每次催减 100ms，三秒无操作后每 500ms 一张',()=>{
  const r=sample(),p=r.pending;
  assert.equal(p.at-p.ready,3000);
  assert.equal(flipMove(r,1,'urge',null,1500),false);
  for(const seat of [0,2,3,0,3]){
    const before=p.at;assert.ok(flipMove(r,seat,'urge',null,1500));
    assert.equal(before-p.at,100);
  }
  assert.equal(p.at,3920);
  assert.ok(flipMove(r,1,'auto',null,p.at));assert.equal(p.at,4420);
  assert.equal(flipMove(r,3,'urge',null,4100),false);
  assert.ok(flipMove(r,1,'auto',null,p.at));assert.equal(p.at,4920);
  assert.ok(flipMove(r,1,'one',3,4550));assert.equal(p.at,7550);
  assert.equal(maskFlip(r,r.game.snapshot(),4550).remaining,3000);
  assert.ok(flipMove(r,1,'auto',null,p.at));assert.ok(p.done);
});

test('翻两张也须四家同步，最后一次翻牌后完整公示两秒',()=>{
  const r=sample(null,2);
  assert.ok(flipMove(r,1,'all',null,1450));
  for(let seat=0;seat<4;seat++){
    const v=viewFor(r,seat);
    assert.deepEqual(v.snapshot.revealed,[3,3]);
    assert.deepEqual(v.choices,[]);
    assert.ok(v.flip.done);
  }
  assert.equal(r.pending.at,3450);
  assert.equal(flipMove(r,3,'urge',null,1550),false);
});
test('机器人开杠逐张亮墩，自己、旁家和观战均公示两秒',()=>{
  const r=sample([3,4]);
  r.seats[1].bot=true;r.actions=[{}];r.pending=null;
  assert.ok(beginFlip(r,1000));
  const p=r.pending;
  assert.equal(p.auto,true);assert.equal(p.at,p.ready+500);
  for(let i=0;i<4;i++){
    const now=p.at;
    assert.ok(flipMove(r,1,'auto',null,now));
    for(const v of [viewFor(r,0),viewFor(r,1),viewFor(r,2,true)]){
      assert.equal(v.flip.owner,1);
      assert.equal(v.flip.open.filter(Boolean).length,i+1);
      assert.deepEqual(v.snapshot.revealed,r.game.revealed.map((t,j)=>j<=i?t:null));
      assert.deepEqual(v.choices,[]);
    }
    assert.equal(p.at-now,i===3?2000:500);
  }
});
