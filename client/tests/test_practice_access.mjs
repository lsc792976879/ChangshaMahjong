import assert from 'node:assert/strict';
import test from 'node:test';
import {Game} from '../js/game.js';
import {viewFor} from '../../server/table_view.mjs';
import {watchRoom} from '../../server/watch.mjs';
function makeRoom(){
  const game=new Game({seed:2026});game.start();
  const seats=[{bot:false,uid:'100'},...Array.from({length:3},()=>({bot:true}))];
  return {game,seats,privateTable:true,phase:'playing',round:{users:['100',null,null,null],roundNo:1,scores:[0,0,0,0]},actions:[]};
}
test('三机器人房间、单机与观战均隐藏他家暗手',()=>{
  const r=makeRoom(),v=viewFor(r,0);
  assert.equal(v.botPractice,false);
  assert.equal(v.snapshot.players[1].hand.slice(1).some(Boolean),false);
  assert.equal(v.snapshot.seed,0);
  const w=watchRoom(r,{id:'101',name:'旁观者'},{seat:0},()=>({}),()=>{}).table;
  assert.equal(w.botPractice,false);
  assert.equal(w.snapshot.players[1].hand.slice(1).some(Boolean),false);
  r.solo=true;assert.equal(viewFor(r,0).botPractice,false);
});
test('真人、掉线托管、离座后机器人接管都不开放练习',()=>{
  const r=makeRoom();
  for(const s of [{bot:false,uid:'101'},{bot:false,uid:'101',auto:true,online:false},{bot:true,uid:'101'},null]){
    r.seats[2]=s;
    const v=viewFor(r,0);
    assert.equal(v.botPractice,false);
    assert.equal(v.snapshot.players[1].hand.slice(1).some(Boolean),false);
  }
  r.seats[2]={bot:true};r.round.users[2]='101';
  assert.equal(viewFor(r,0).botPractice,false);
});

test('watcher avatars follow seat changes and revocations',async()=>{
  const {audience,revokeView}=await import('../../server/watch.mjs');
  const room=makeRoom();
  let updates=0;
  const watch=(id,seat,avatar,leave=false)=>watchRoom(room,{id,name:'guest'+id,avatar},{seat,leave},()=>({}),()=>updates++);
  watch('1',2,13);watch('2',2,0);
  assert.deepEqual(audience(room),[{name:'guest1',seat:2,avatar:13},{name:'guest2',seat:2,avatar:0}]);
  watch('1',2,13);assert.equal(updates,2);
  watch('1',2,14);assert.equal(updates,3);
  watch('1',3,14);revokeView(room,2);
  assert.deepEqual(audience(room),[{name:'guest1',seat:3,avatar:14}]);
  watch('1',3,14,true);assert.deepEqual(audience(room),[]);
});

test('旧版观战端避开禁观庄家，全部禁观时不返回牌局',async()=>{
  const {seatAudience,enterAudience}=await import('../../server/watch.mjs');
  const r=makeRoom(),user={id:'102',name:'观战者'};
  const info=()=>({}),notify=()=>{};
  r.phase='waiting';enterAudience(r,user,true,info,notify);
  r.game.dealer=1;r.seats[1].watch=false;
  r.phase='playing';seatAudience(r);
  const first=watchRoom(r,user,{waiting:true},info,notify);
  assert.equal(first.room.mySeat,0);
  assert.deepEqual(first.table.choices,[]);
  for(const s of r.seats)s.watch=false;
  seatAudience(r);
  assert.equal(r.watchers.size,0);
  const denied=watchRoom(r,user,{waiting:true},info,notify);
  assert.equal(denied.ok,false);assert.equal(denied.table,undefined);
});

test('禁观时只显示手牌数和公开副露，切换权限立刻刷新同一视角',async()=>{
  const {seatAudience,enterAudience,revokeView}=await import('../../server/watch.mjs');
  const r=makeRoom(),user={id:'102',name:'观战者'};
  const info=()=>({}),notify=()=>{};
  r.phase='waiting';enterAudience(r,user,true,info,notify,true);
  r.game.dealer=r.game.current=0;
  const p=r.game.players[0];
  p.hand=Array(27).fill(0);p.hand[8]=3;p.hand[12]=3;p.hand[19]=2;p.hand[24]=2;
  p.melds=[{type:'peng',tiles:[7,7,7],from:1}];
  p.ting=true;r.game.lastDrawn=8;r.game.dealExtra=12;
  r.game.log=['draw','bu_draw','sea_take'].map(ev=>({ev,seat:0,tile:8}));
  for(const s of r.seats)s.watch=false;
  r.phase='playing';seatAudience(r);
  const read=stamp=>watchRoom(r,user,{waiting:true,blankHands:true,stamp},info,notify);
  const a=read();
  assert.equal(a.room.mySeat,0);assert.ok(a.table.publicOnly);assert.equal(a.room.hiddenCount,10);
  const snap=a.table.snapshot;
  assert.equal(snap.lastDrawn,null);assert.equal(snap.dealExtra,null);
  assert.ok(snap.log.every(e=>e.tile===undefined));
  assert.deepEqual(snap.players[0].melds,p.melds);
  assert.equal(snap.players[0].ting,false);
  assert.equal(snap.players[0].hand[0],10);
  assert.ok(snap.players.every(s=>!s.hand.slice(1).some(Boolean)));
  assert.equal(read(a.stamp).table,undefined);
  r.seats[0].watch=true;
  const b=read(a.stamp);assert.deepEqual(b.table.snapshot.players[0].hand,p.hand);
  r.seats[0].watch=false;revokeView(r,0);
  const c=read(b.stamp);assert.equal(c.room.mySeat,0);assert.ok(c.table.publicOnly);
  assert.deepEqual(viewFor(r,0).snapshot.players[0].hand,p.hand);
});
