import test from 'node:test';
import assert from 'node:assert/strict';
import {updateMetrics,supportsContent,showUpdate} from '../js/updates.js';
test('安装器未完成时保留已校验文件，换方式前必须再次点击',()=>{
  let state='download',installs=0,paint;
  const elements=[];
  const createElement=tag=>{
    const e={tag,children:[],append(child){this.children.push(child)},showModal(){this.open=true},
      querySelector(){return this.children[0]},setAttribute(){},before(){},addEventListener(){},remove(){}};
    elements.push(e);return e;
  };
  globalThis.document={createElement,body:createElement('body'),querySelector:()=>null,
    addEventListener(name,cb){if(name==='visibilitychange')paint=cb}};
  globalThis.window={MJPlayer:{buildCode:()=>142,
    updateStatus:()=>JSON.stringify({state,done:10,total:10,allowed:true,alternate:state==='ready',
      message:state==='ready'?'系统未确认安装完成，可换一种方式安装':''}),
    installUpdate(code){assert.equal(code,143);installs++;},downloadUpdate(){assert.fail('不应重新下载')}
  }};
  try{
    showUpdate({latest:143,minimum:139,hotBase:143});
    const button=elements.find(el=>el.className==='report-send');
    state='external';paint();
    assert.equal(button.disabled,true);
    state='ready';paint();paint();
    assert.equal(button.disabled,false);
    assert.equal(button.textContent,'换方式安装');
    assert.equal(installs,0);
    button.onclick();assert.equal(installs,1);
    elements.find(el=>el.tag==='dialog').open=false;
    elements.find(el=>el.tag==='dialog').onclose();
  }finally{delete globalThis.window;delete globalThis.document;}
});
test('跨版热更取决于安装的基础包，原生功能升级仍需安装',()=>{
  const api={baseBuild:()=>128,buildCode:()=>130,fetchContent(){}};
  assert.equal(supportsContent({latest:132,hotBase:128},api),true);
  assert.equal(supportsContent({latest:132,hotBase:129},api),false);
  assert.equal(supportsContent({latest:132},api),false);
  assert.equal(supportsContent({latest:132,hotBase:128},{buildCode:()=>127}),false);
});
test('牌桌打开期间不打断对局或切换资源',()=>{
  globalThis.window={MJPlayer:{buildCode:()=>128,baseBuild:()=>128,fetchContent(){assert.fail('不在牌局内更新')}}};
  globalThis.document={querySelector:()=>({})};
  try{showUpdate({latest:129,hotBase:128,minimum:128});}
  finally{delete globalThis.window;delete globalThis.document;}
});
test('下载进度按收到的字节计算，慢速下载显示剩余分钟',()=>{
  const kb=1024;
  assert.deepEqual(updateMetrics({total:16*kb*kb,done:4*kb*kb,speed:128*kb}),{
    amount:'4.00 MB / 16.00 MB',percent:25,speed:'128.0 KB/s',eta:'约 1 分 36 秒'
  });
  assert.equal(updateMetrics({total:1000000,done:999999,speed:100000}).percent,99);
  assert.equal(updateMetrics({total:1000000,done:999999,speed:100000}).eta,'约 1 秒');
});
test('下载前和断网时不虚报剩余时间，结束显示百分之百',()=>{
  assert.equal(updateMetrics({}).eta,'');
  assert.equal(updateMetrics({total:1000,done:455,speed:0}).eta,'');
  assert.equal(updateMetrics({total:1024,done:1024}).percent,100);
  assert.equal(updateMetrics({total:1024,done:1024,speed:512}).eta,'');
});
