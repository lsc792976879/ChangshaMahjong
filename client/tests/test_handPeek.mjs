import {test} from 'node:test';
import assert from 'node:assert/strict';
import {roundFacts} from '../js/progression.js';
import {notePeekDiscard,handPeek,peekBlocks} from '../../server/handPeek.mjs';
import {viewFor} from '../../server/table_view.mjs';
import {Game} from '../js/game.js';

function table(){
  const game=new Game({seed:72,dealer:0});game.start();
  const users=['a','b','c','d'];
  const seats=users.map(uid=>({uid,token:uid,online:true,name:uid,bot:false}));
  const room={seats,game,phase:'playing',privateTable:true,actions:[],
    round:{id:'one',users},streams:new Map(users.map(u=>[u,u]))};
  const messages=[];
  const send=(seat,data,now=100)=>handPeek(room,seat,users[seat],{gameId:'one',...data},
    (to,m)=>messages.push({to,...m}),()=>{},now);
  return {room,game,send,messages};
}
test('看牌须锁牌且明确确认，只有本人同意瞬间的快照发给申请者，不能重复同意',()=>{
  const {game,room,send,messages}=table(),ask={to:1,confirmed:true};
  assert.ok(!send(0,ask).ok);
  game.log.push({ev:'reveal_gang',seat:0});
  assert.ok(!send(0,{to:1}).ok);
  assert.ok(!send(0,{...ask,to:0}).ok);
  assert.ok(send(0,ask).ok);
  assert.equal(messages.length,1);assert.equal(messages[0].to,'b');
  assert.equal(messages[0].tiles,undefined);
  const answer={reply:messages[0].id,accept:true};
  assert.ok(!send(2,answer).ok);
  game.players[1].hand.fill(0);game.players[1].hand[7]=2;
  assert.ok(send(1,answer,600).ok);
  game.players[1].hand[7]=1;
  assert.deepEqual(messages[1].tiles,[7,7]);assert.equal(messages[1].to,'a');
  assert.equal(messages[1].until,5600);
  assert.ok(!send(1,answer).ok);
  assert.equal(viewFor(room,0,true).peek,undefined);
  assert.equal(viewFor(room,0).snapshot.players[1].hand[7],0);
  assert.ok(viewFor(room,0).peek.warned);
  assert.equal(messages.length,2);
});
test('拒绝、过期、离线和跨局均不泄露牌面，本场免重复确认，本局禁杠补',()=>{
  const {game,room,send,messages}=table();
  game.log.push({ev:'reveal_gang',seat:0});
  assert.ok(send(0,{to:1,confirmed:true}).ok);
  assert.ok(send(1,{reply:messages[0].id,accept:false}).ok);
  assert.ok(send(0,{to:2},6100).ok);
  assert.ok(!send(2,{reply:messages.at(-1).id,accept:true},18101).ok);
  assert.ok(send(0,{to:1},19000).ok);
  room.seats[1].online=false;
  assert.ok(!send(1,{reply:messages.at(-1).id,accept:true},19100).ok);
  assert.ok(messages.every(m=>!m.tiles));
  for(const op of ['declare','doRevealClaim'])assert.ok(peekBlocks(room,0,{op,args:[0,'continue_gang']}));
  for(const op of ['win','discard'])assert.ok(!peekBlocks(room,0,{op}));
  game.phase='TURN';game.current=0;game.lastDrawn=0;game.players[0].hand[0]=4;
  game.gangTenpaiOk=()=>true;
  const blocked=viewFor(room,0).choices.filter(c=>c.blocked);
  assert.deepEqual(blocked.map(c=>c.kind),['kai_gang','bu']);
  room.round={id:'two',users:room.round.users,warned:room.round.warned};
  assert.ok(!send(0,{to:3}).ok);
  assert.ok(send(0,{gameId:'two',to:3}).ok);
});

test('心想事成以同意到出牌为准，限看牌人胡同一张牌，跨过 5 秒再点胡仍算',()=>{
  const play=(elapsed,extra=[])=>{
    const {game,room,send,messages}=table();
    game.log.push({ev:'reveal_gang',seat:0});
    send(0,{to:1,confirmed:true},100);
    send(1,{reply:messages[0].id,accept:true},3000);
    notePeekDiscard(room.round,1,0,3000+elapsed);
    const win={ev:'win',seat:0,from:1,tile:4};
    const log=[{ev:'discard',seat:1,tile:4},...extra,win];
    assert.ok(!room.round.peekDiscard?.[1]);
    return !!roundFacts({log,winners:[win],peekDiscard:room.round.peekDiscard?.[0]}).wish;
  };
  assert.ok(play(5000));assert.ok(!play(5001));assert.ok(!play(-1));
  assert.ok(!play(100,[{ev:'draw'},{ev:'discard',seat:1,tile:4}]));
});

test('摊牌吧：第四家杠牌结算结束才全桌公开，牌墙仍隐藏，四视角可重建且不重复',()=>{
  const {game,room,send}=table();
  for(const seat of [0,1,2,2])game.log.push({ev:'reveal_gang',seat});
  game.current=2;game.revealed=[];game.passReveal();
  assert.equal(game.showdown,false);
  game.log.push({ev:'reveal_gang',seat:3});game.current=3;
  game.phase='REVEAL_CLAIM';game.revealed=[1,2,3,4];
  assert.ok(viewFor(room,0).snapshot.players[1].hand.slice(1).every(n=>!n));
  assert.ok(!roundFacts({log:game.log}).showdown);
  game.passReveal();
  assert.ok(game.showdown);
  for(let i=0;i<4;i++){
    const v=viewFor(room,i);
    assert.equal(v.peek,undefined);
    assert.ok(v.snapshot.wall.piles.flat().every(n=>!n));
    assert.deepEqual(v.snapshot.players.map(p=>p.hand),game.players.map(p=>p.hand));
    assert.ok(Game.fromSnapshot(v.snapshot).showdown);
    assert.ok(roundFacts({log:v.snapshot.log,mySeat:i}).showdown);
    assert.ok(!send(i,{to:(i+1)%4,confirmed:true}).ok);
  }
  game.draw(1);
  assert.equal(game.log.filter(e=>e.ev==='showdown').length,1);
});
