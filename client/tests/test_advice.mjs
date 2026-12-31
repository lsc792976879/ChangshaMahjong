import test from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../js/game.js';
import {POLICIES,pickDiscard} from '../js/bots.js';
import {advice,styles,adviceRunner} from '../js/advice.js';
import {countsFrom} from '../js/rules.js';
import {rotateTable} from '../js/tableSession.js';

function game(seed=17){
  const g=new Game({seed,rules:{dealHu:false},dealer:0});g.start();return g;
}
test('出牌后终止推荐，迟到的结果不能覆盖下一手，吃牌映射回原始选项',t=>{
  const workers=[];
  const previous=globalThis.Worker;
  t.after(()=>{if(previous)globalThis.Worker=previous;else delete globalThis.Worker;});
  globalThis.Worker=class {
    constructor(){workers.push(this);}
    postMessage(data){this.data=structuredClone(data);}
    terminate(){this.stopped=true;}
  };
  const runner=adviceRunner(),g=game(),results=[];
  runner.run(g,'fast',true,[],r=>results.push(r));
  runner.cancel();
  assert.equal(workers[0].stopped,true);
  const options=[[1,2,3],[2,4,3]].map(tiles=>({kind:'chi',tiles,op:'claim',onClick(){}}));
  runner.run(g,'big',false,[{kind:'chi',options,choose(){}}],r=>results.push(r));
  workers[0].onmessage({data:[{kind:'discard'}]});
  assert.equal(results.length,0);
  assert.deepEqual(workers[1].data.items[0].options[1].tiles,options[1].tiles);
  workers[1].onmessage({data:[{kind:'chi',index:0,option:1,group:[{option:1},{option:0}]}]});
  assert.equal(results[0][0].choice,options[1]);
  assert.equal(results[0][0].group[1].choice,options[0]);
});
function verify(a){
  assert.ok(a.length>0&&a.length<=4);
  assert.equal(a.reduce((sum,x)=>sum+x.percent,0),100);
  assert.ok(a.every(x=>Number.isInteger(x.percent)&&x.percent>0));
  assert.ok(a.slice(1).every(x=>x.percent<a[0].percent));
}
test('三种风格推荐跟随训练模型，不修改牌局、不读取他人暗牌',()=>{
  const decisions=new Set();
  for(let n=1;n<=24;n++){
    const g=game(n),before=g.snapshot();
    const hand=new Set();
    for(const style of Object.keys(styles)){
      const a=advice(g,style,true,[]);verify(a);
      assert.equal(new Set(a.map(x=>x.tile)).size,a.length);
      assert.ok(a.every(x=>g.players[0].hand[x.tile]>0));
      assert.deepEqual(before,g.snapshot());
      const copy=Game.fromSnapshot(before);copy.policies=[POLICIES[style]];
      assert.equal(a[0].tile,pickDiscard(copy,0));hand.add(a[0].tile);
      for(const p of copy.players.slice(1))p.hand.fill(0);
      assert.deepEqual(advice(copy,style,true,[]),a);
    }
    decisions.add(hand.size);
  }
  assert.ok(decisions.size>1);
});
test('可胡优先，已锁定只推摸牌，禁用的杠补无权重',()=>{
  const g=game();g.locked=0;g.lastDrawn=8;
  const items=[{kind:'kai_gang',tile:8,blocked:true},{kind:'bu',tile:8,blocked:true}];
  g.players[0].hand=countsFrom([0,0,0,1,2,3,4,5,6,7,8,8,8,8]);
  const only=advice(g,'big',true,items);verify(only);assert.equal(only.length,1);assert.equal(only[0].tile,8);
  const win=advice(g,'score',true,[...items,{kind:'hu'},{kind:'pass'}]);verify(win);
  assert.equal(win[0].kind,'hu');assert.ok(!win.some(x=>x.index<2));
  assert.deepEqual(advice(g,'score',false,[]),[]);
});
test('多个吃法显示一个入口，代打保留原动作和服务器绝对座次',()=>{
  const base=game();base.phase='CLAIM';base.lastDiscarder=1;base.lastDiscard=4;
  base.players[2].hand=countsFrom([2,3,5,6,9,12,13,15,18,20,21,23,24]);
  const g=rotateTable(base.snapshot(),2);
  const options=[[2,3,4],[3,5,4],[5,6,4]].map(tiles=>({kind:'chi',tiles,op:'doClaim',args:[2,'chi',tiles]}));
  const a=advice(g,'fast',false,[{kind:'chi',options},{kind:'pass'}]);verify(a);
  const chi=a.find(c=>c.kind==='chi');
  assert.equal(chi.group.length,3);verify(chi.group);
  assert.ok(options.includes(chi.choice));assert.equal(chi.choice.args[0],2);
});
