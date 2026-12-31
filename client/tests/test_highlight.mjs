import test from 'node:test';
import assert from 'node:assert/strict';
import {handHighlights,badges,roundFacts} from '../js/progression.js';
import {viewFor} from '../../server/table_view.mjs';
import {Game} from '../js/game.js';

const chi={type:'chi'};
test('只保留三种局内亮点，三吃四吃互斥，可同时扣住炮张',()=>{
  const seen=new Map();
  for(let n=0;n<=4;n++){
    for(const defensive of [false,true]){
      const items=handHighlights(0,Array(n).fill(chi),defensive?'一万':null);
      const expected=defensive?['按兵不动']:[];
      if(n>=3)expected.push(n===3?'好胃口':'大胃王');
      assert.deepEqual(items.map(i=>i.title),expected);
      for(const {title,icon} of items)seen.set(title,icon);
    }
  }
  assert.equal(new Set(seen.values()).size,3);
  assert.ok(!badges({xp:0}).some(b=>seen.has(b.title)));
});
test('碰、杠和不够三次的吃不额外生成本局图标',()=>{
  for(const type of ['peng','gang','bu']){
    assert.deepEqual(handHighlights(2,[chi,chi,{type},{type}]),[]);
    assert.equal(handHighlights(2,[chi,chi,chi,{type}])[0].icon,'bowl');
  }
});
test('观战者不可获取上局，局内不提前展示亮点',()=>{
  const game=new Game({seed:12});game.start();
  const users=['a','b','c','d'];
  const room={game,phase:'settle',actions:[],seats:users.map(uid=>({uid})),round:{users,id:'abc',humanOnly:true,previousId:'x'}};
  assert.equal(viewFor(room,2).humanOnly,true);
  assert.equal(viewFor(room,2,true).humanOnly,false);
  assert.equal(viewFor(room,2).previous,false);
  room.phase='playing';
  assert.equal(viewFor(room,2).humanOnly,false);
  assert.equal(viewFor(room,2).previous,true);
  assert.equal(viewFor(room,2,true).previous,false);
  room.seats[2]={uid:'other'};
  assert.equal(viewFor(room,2).previous,false);
});
test('吃牌只算上家，换视角后按相对座位判断',()=>{
  for(let seat=0;seat<4;seat++){
    const melds=Array.from({length:4},()=>({type:'chi',from:(seat+3)%4}));
    assert.equal(handHighlights(seat,melds)[0].icon,'feast');
    melds[0].from=(seat+1)%4;
    assert.equal(handHighlights(seat,melds)[0].icon,'bowl');
  }
});

test('原荒庄奖杯保留 draw 标识，改名都别胡了，和按兵不动独立',()=>{
  const draw=badges({xp:0,draw:1}).find(b=>b.id==='draw');
  assert.equal(draw.title,'都别胡了');
  assert.ok(draw.done);
  assert.deepEqual(handHighlights(0,[]),[]);
  const hand={humanOnly:true,log:[{ev:'deal_hu',seat:1},{ev:'liuju',reason:'sea'}],winners:[]};
  assert.equal(roundFacts(hand).draw,1);
  assert.ok(!roundFacts({...hand,winners:[{seat:2,from:3}]}).draw);
  assert.deepEqual(handHighlights(0,[],'二筒').map(b=>b.title),['按兵不动']);
});
