import test from 'node:test';
import assert from 'node:assert/strict';
import {statSync} from 'node:fs';
import {Game} from '../js/game.js';
import {rotateTable} from '../js/tableSession.js';
import {meldColumns} from '../js/chiPicker.js';
import {callAction} from '../js/sound.js';
import {viewFor} from '../../server/table_view.mjs';

function start(){
  const g=new Game({seed:122,dealer:0,rules:{birds:4}});
  g.start();return g;
}
test('起手胡在确认和四鸟动画期间冻结动作，四家按各自座位显示同一组骰子',()=>{
  const game=start(),event=game.log.find(e=>e.ev==='deal_hu');
  assert.equal(event.dice.length,4);
  const room={game,actions:[],phase:'playing',round:{roundNo:1,scores:[0,0,0,0]},seats:[{},{},{},{}]};
  for(const rolling of [false,true]){
    room.pending={kind:'OPENING',at:Date.now()+2000,index:0,owner:event.seat,rolling};
    for(let s=0;s<4;s++){
      const v=viewFor(room,s);
      assert.deepEqual(v.choices,[]);
      assert.equal(v.opening.rolling,rolling);
      const e=rotateTable(v.snapshot,s).log.find(e=>e.ev==='deal_hu');
      assert.equal(e.seat,(event.seat-s+4)%4);
      assert.deepEqual(e.dice,event.dice);
    }
  }
  room.pending=null;
  assert.ok(viewFor(room,0).choices.some(c=>c.kind==='discard'));
});
test('四张暗补在转座和快照后顶牌朝下，明杠上层朝上',()=>{
  const g=start(),h=g.players[0].hand;h.fill(0);h[5]=4;
  g.declare('bu',5);
  assert.deepEqual(meldColumns(rotateTable(g.snapshot(),3).players[1].melds[0]),[[5],[5,-1],[5]]);
  assert.deepEqual(meldColumns({type:'gang',tiles:[5,5,5,5]}),[[5],[5,5],[5]]);
});
test('抓鸟只移动真实牌墩，墙底和海底补牌不重复移牌',()=>{
  const g=start();
  while(g.wall.remaining()>1)g.wall.drawFront();
  const birds=g.drawBirds(4);
  assert.equal(g.birdSlots.length,1);
  assert.equal(birds.length,4);assert.equal(new Set(birds).size,1);
  assert.deepEqual(g.drawBirds(4,9),[9,9,9,9]);assert.deepEqual(g.birdSlots,[]);
});
test('四种人声均备齐牌面和吃碰杠补，区分点炮、自摸与杠上花',()=>{
  for(const pack of ['cs','cnf','cnm','bj'])for(let i=0;i<34;i++)
    assert.ok(statSync(new URL('../assets/audio/calls/'+pack+'/'+i+'.mp3',import.meta.url)).size>200);
  for(const [kind,line] of Object.entries({chi:'吃',peng:'碰',gang:'杠',bu:'补',kai_gang:'杠'}))
    assert.equal(callAction({ev:kind==='kai_gang'?'declare':'claim',kind}),line);
  assert.equal(callAction({ev:'win',from:0,rob:true}),'胡哒');
  assert.equal(callAction({ev:'win',from:null}),'自摸');
  assert.equal(callAction({ev:'win',from:null,bigs:['杠上花']}),'自摸');
});

test('四个开墙方向随局保存，遮住随机种子时不同视角仍认同一个缺口',()=>{
  for(let side=0;side<4;side++){
    const game=new Game({seed:128+side});game.start();
    const room={game,actions:[],phase:'playing',round:{roundNo:1,scores:[0,0,0,0]},seats:[{},{},{},{}]};
    for(let i=0;i<4;i++){
      const snap=viewFor(room,i).snapshot;
      assert.equal(snap.seed,0);
      assert.equal(rotateTable(snap,i).wallSide,side);
    }
  }
});
test('八句快捷语音文件均有内容',()=>{
  for(let i=0;i<8;i++)assert.ok(statSync(new URL('../assets/audio/quick/'+i+'.mp3',import.meta.url)).size>5000);
});
