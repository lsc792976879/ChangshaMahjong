import {test} from 'node:test';
import assert from 'node:assert/strict';
import {protectTableBack} from '../js/tableBack.js';

function table(t,native=false){
  const window=new EventTarget();
  if(native)window.MJPlayer={};
  const stack=[{url:'/game3d.html'}];
  const history=window.history={
    get state(){return stack.at(-1)?.state},
    pushState(state,_,url){stack.push({state,url})},
    back(){queueMicrotask(()=>{stack.pop();window.dispatchEvent(new Event('popstate'))})}
  };
  const document={querySelectorAll:()=>[],querySelector:()=>null};
  const location={href:stack[0].url,hash:'',replace(url){stack.splice(-1,1,{url})}};
  const globals={window,history,document,location};
  const old=Object.getOwnPropertyDescriptors(globalThis);
  Object.assign(globalThis,globals);
  t.after(()=>{
    for(const k of Object.keys(globals)){
      if(old[k])Object.defineProperty(globalThis,k,old[k]);else delete globalThis[k];
    }
  });
  return {stack,document,location,history,back:()=>window.dispatchEvent(new Event('mj-table-back',{cancelable:true}))};
}

test('网页连续返回只保留一个保护记录，确认离桌之后没有旧牌桌地址',async t=>{
  const {stack,location,history}=table(t);
  const release=protectTableBack();
  for(let i=0;i<6;i++){
    history.back();
    await Promise.resolve();
    assert.equal(stack.length,2);
    assert.equal(history.state.mjTable,true);
  }
  release(()=>location.replace('/index.html'));
  await Promise.resolve();
  assert.deepEqual(stack,[{url:'/index.html'}]);
});

test('安卓返回不代投解散票，确认离桌后恢复系统返回',t=>{
  const {stack,document,back,location}=table(t,true);
  const vote=new EventTarget();
  vote.open=true;
  vote.addEventListener('cancel',e=>e.preventDefault());
  vote.close=()=>{vote.open=false};
  document.querySelectorAll=()=>[vote];
  const release=protectTableBack();
  assert.equal(back(),false);
  assert.equal(vote.open,true);
  assert.equal(stack.length,1);
  release(()=>location.replace('/index.html'));
  assert.deepEqual(stack,[{url:'/index.html'}]);
  assert.equal(back(),true);
});
