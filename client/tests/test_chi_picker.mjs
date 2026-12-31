import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groupChiChoices,closeChiPicker} from '../js/chiPicker.js';
import {chiOptions} from '../js/game.js';
import {choicesFor} from '../../server/table_view.mjs';

test('吃六万只显示一个入口，取消后可重新选择，提交保持服务端参数',()=>{
  let panel;
  globalThis.document={body:{appendChild(el){panel=el}},createElement:()=>({
    children:[],style:{},setAttribute(){},appendChild(el){this.children.push(el)},showModal(){},remove(){panel=null}
  })};
  const hand=Array(27).fill(0);
  for(const t of [3,4,6,7])hand[t]=1;
  const opts=chiOptions(hand,5).map(tiles=>({kind:'chi',tiles}));
  const room={phase:'playing',game:{},pending:{kind:'CLAIM',optsBySeat:new Map([[1,opts]])}};
  const choices=choicesFor(room,1), sent=[];
  const actions=groupChiChoices(choices,c=>sent.push(c));
  assert.deepEqual(actions.map(a=>a.choice.kind),['chi','pass']);
  actions[0].onClick();
  assert.equal(panel.children[0].textContent,'吃法');
  assert.equal(panel.children[1].children.length,3);
  panel.children[2].onclick();
  assert.equal(sent.length,0);
  actions[0].onClick();
  const mid=panel.children[1].children[1];
  assert.deepEqual(mid.children.map(i=>i.alt),['5万','6万','7万']);
  mid.onclick();mid.onclick();
  assert.deepEqual(sent.map(c=>c.args),[[1,'chi',[4,6,5]]]);
  actions[0].onClick();
  const stale=panel.children[1].children[0];
  closeChiPicker();stale.onclick();
  assert.equal(sent.length,1);
  room.pending.kind='REVEAL_CLAIMS';
  room.pending.optsBySeat.set(1,[{...opts[0],tile:5}]);
  const reveal=groupChiChoices(choicesFor(room,1),c=>sent.push(c));
  reveal[0].onClick();
  assert.equal(panel,null);
  assert.equal(sent.length,2);
  assert.equal(sent[1].op,'doRevealClaim');
  assert.deepEqual(sent[1].args,[1,'chi',5,[3,4,5]]);
  delete globalThis.document;
});

test('唯一吃法点吃即提交，重复选项不弹窗，碰和过仍能单独选',()=>{
  const c={kind:'chi',tiles:[3,4,5],op:'doClaim',args:[1,'chi',[3,4,5]]};
  for(const choices of [[c],[c,c,{...c,tiles:[4,3,5]}]]){
    const sent=[];
    const buttons=groupChiChoices([{kind:'peng'},...choices,{kind:'pass'}],x=>sent.push(x));
    assert.deepEqual(buttons.map(b=>b.choice.kind),['peng','chi','pass']);
    assert.deepEqual(sent,[]);
    buttons[1].onClick();
    assert.deepEqual(sent,[c]);
  }
});

import {meldColumns} from '../js/chiPicker.js';
test('吃入牌居中，四张杠占三列，原始动作不改序',()=>{
  const tiles=Object.freeze([3,4,5]);
  assert.deepEqual(meldColumns({type:'chi',tiles}),[[3],[5],[4]]);
  assert.deepEqual(meldColumns({type:'chi',tiles:[6,7,5]}),[[6],[5],[7]]);
  assert.deepEqual(meldColumns({type:'gang',tiles:[5,5,5,5]}),[[5],[5,5],[5]]);
});
