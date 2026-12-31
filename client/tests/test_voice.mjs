import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
const code=readFileSync(new URL('../js/micProcessor.js',import.meta.url),'utf8');
for(const sampleRate of [44100,48000])test('麦克风分帧、静音门限和拖尾 '+sampleRate,()=>{
  let mic;
  const frames=[];
  class Processor{port={postMessage:value=>frames.push(value.slice())}}
  runInNewContext(code,{AudioWorkletProcessor:Processor,sampleRate,registerProcessor(_,C){mic=new C();}});
  function input(value,ms){
    let remaining=sampleRate*ms/1000;
    while(remaining>0){
      mic.process([[new Float32Array(Math.min(128,remaining)).fill(value)]]);
      remaining-=128;
    }
  }
  input(.0001,200);assert.equal(frames.length,0);
  input(.2,1000);assert.equal(frames.length,25);
  assert.equal(frames[0].length,480);
  input(0,600);assert.equal(frames.length,33);
  assert.ok(frames.at(-1).every(x=>x===255));
  mic.port.onmessage({data:false});input(0,80);assert.equal(frames.length,35);
});

test('每人音量与主音量相乘，静音单人不影响其他人，切后台关麦',async()=>{
  const {audioPanel}=await import('../js/audioPanel.js');
  const all=[],events={},saved=new Map(),played=[];
  const element=tag=>{
    const el={tag,children:[],append(child){this.children.push(child)},replaceChildren(){this.children=[]},setAttribute(k,v){this[k]=v},classList:{add(){},remove(){},toggle(){},contains(){return false}},showModal(){this.open=true},close(){this.open=false},
      get textContent(){return (this.text??'')+this.children.map(child=>child.textContent??child).join('')},
      set textContent(value){this.text=value;this.children=[]}
    };
    all.push(el);return el;
  };
  const globals=new Map();
  function stub(k,v){globals.set(k,Object.getOwnPropertyDescriptor(globalThis,k));Object.defineProperty(globalThis,k,{configurable:true,value:v});}
  let ws,stopped=false,constraints;
  try{
    stub('document',{body:element('body'),querySelector(){return null},createElement:element,addEventListener:(k,v)=>events[k]=v});
    let layoutChanges=0;
    stub('window',{addEventListener(){},dispatchEvent:e=>{if(e.type==='mj-wall-change')layoutChanges++}});
    stub('location',{protocol:'https:',host:'localhost'});
    stub('localStorage',{getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)});
    stub('WebSocket',class{constructor(){ws=this} close(){}});
    const filter=()=>({frequency:{},connect(x){return x}});
    stub('AudioContext',class{
      state='running';currentTime=1;audioWorklet={addModule:async()=>{}};
      createBiquadFilter=filter;createMediaStreamSource=filter;
      createGain(){return {gain:{},connect(){},disconnect(){}}}
      createBuffer(){return {getChannelData:()=>new Float32Array(480)}}
      createBufferSource(){return {connect(node){this.g=node},start(){played.push(this.g.gain.value)}}}
      async suspend(){}
    });
    stub('AudioWorkletNode',class{port={postMessage(){}};connect(){}disconnect(){}});
    const track={stop(){stopped=true}};
    stub('navigator',{mediaDevices:{getUserMedia:async opts=>{constraints=opts;return {getAudioTracks:()=>[track],getTracks:()=>[track]}}}});
    const panel=audioPanel();
    const gear=all.find(e=>e.className==='settings-gear'),settings=all.find(e=>e.className==='mix-panel');
    gear.onclick();assert.equal(settings.open,true);
    const sidebar=all.find(e=>e.className==='settings-menu');
    assert.deepEqual(sidebar.children.map(b=>b.textContent),['对局设置','画面设置','音频设置','下载中心']);
    assert.equal(sidebar.children[0]['aria-pressed'],'true');
    sidebar.children[2].onclick();assert.equal(sidebar.children[2]['aria-pressed'],'true');
    panel.closeForSettlement();panel.closeForSettlement();
    assert.equal(settings.open,false);
    gear.onclick();assert.equal(settings.open,true);
    assert.equal(sidebar.children[0]['aria-pressed'],'true');
    settings.close();
    const [label,mode]=document.body.children.find(n=>n.className==='table-layout').children;
    const wall=label.children[0];
    assert.equal(wall.checked,true);
    assert.equal(mode.textContent,'牌河 · 散落');
    assert.equal(mode['aria-label'],mode.textContent);
    assert.equal(mode.children.at(-1).textContent,'散落');
    panel.obstruction(true);assert.match(label.className,/wall-pulse/);
    wall.checked=false;wall.onchange();
    panel.obstruction(true);assert.doesNotMatch(label.className,/wall-pulse/);
    assert.equal(saved.get('mj.audio.showWall'),'0');
    mode.onclick();assert.equal(mode.textContent,'牌河 · 整齐');
    assert.equal(mode['aria-label'],mode.textContent);
    assert.equal(mode.children.at(-1).textContent,'整齐');
    assert.equal(saved.get('mj.audio.tidyRiver'),'1');
    assert.equal(layoutChanges,2);
    panel.seats({mySeat:2,seats:[{uid:'10',online:true,name:'甲'},{uid:'11',online:true,name:'乙'},{uid:'12',name:'我'},{bot:true}]});
    panel.start('local');ws.onmessage({data:'ready'});events.pointerdown();
    const set=(key,n)=>{
      const field=all.find(x=>x.tag==='label'&&x.children[0].textContent===key).children[1];
      field.value=n;field.oninput();
    };
    const packet=i=>ws.onmessage({data:new Uint8Array([i,...new Array(480).fill(255)]).buffer});
    set('语音音量',50);set('甲',40);set('乙',0);
    packet(0);packet(1);packet(2);packet(3);
    assert.deepEqual(played,[.2]);
    set('乙',80);packet(1);assert.deepEqual(played,[.2,.4]);
    const bubble=element('aside');
    for(const i of [2,3,4])panel.peerVolume(bubble,i);
    assert.equal(bubble.children.length,0);
    panel.peerVolume(bubble,0);
    const [,slider,out]=bubble.children[0].children;
    assert.equal(+slider.value,40);
    slider.value=10;slider.oninput();packet(0);assert.equal(played.at(-1),.05);
    assert.equal(saved.get('mj.audio.peer.10'),'0.1');
    assert.equal(saved.get('mj.audio.peer.11'),'0.8');
    assert.equal(out.textContent,'10%');
    slider.value=0;slider.oninput();packet(0);assert.equal(played.length,3);
    assert.equal(out.textContent,'静音');
    set('甲',65);
    const reopened=element('aside');panel.peerVolume(reopened,0);
    assert.equal(+reopened.children[0].children[1].value,65);
    panel.seats({mySeat:2,seats:[{uid:'99',online:true,name:'丙'},{uid:'11',online:true,name:'乙'},{uid:'12',name:'我'},{bot:true}]});
    slider.value=5;slider.oninput();
    assert.equal(slider.disabled,true);assert.ok(!saved.has('mj.audio.peer.99'));
    await all.find(e=>e.textContent==='开启麦克风').onclick();
    assert.ok(constraints.audio.echoCancellation&&constraints.audio.noiseSuppression);
    document.hidden=true;events.visibilitychange();assert.ok(stopped);
    const calls=[];window.MJPlayer={call:v=>calls.push(v)};
    stopped=false;document.hidden=false;events.visibilitychange();
    ws.onmessage({data:'ready'});
    await all.find(e=>e.textContent==='开启麦克风').onclick();
    document.hidden=true;events.visibilitychange();
    assert.equal(stopped,false);packet(1);assert.equal(played.at(-1),.4);
    await all.find(e=>e.textContent==='关闭麦克风').onclick();
    assert.deepEqual(calls,[true,false]);assert.ok(stopped);
    document.hidden=false;
    const quick=all.find(e=>e.className==='room-mic');
    assert.ok(!quick.textContent);
    const replaced=ws;
    ws.onclose({code:4009});
    assert.equal(quick.disabled,false);
    assert.equal(quick['aria-label'],'重新连接语音');
    events.visibilitychange();
    assert.equal(ws,replaced,'不与另一台设备自动争抢连接');
    await quick.onclick();
    assert.notEqual(ws,replaced);
    replaced.onmessage({data:'ready'});
    assert.equal(quick['aria-label'],'语音连接中');
    ws.onmessage({data:'ready'});
    assert.equal(quick['aria-label'],'开启麦克风','重连不自动打开麦克风');
    ws.onclose({code:1006});
    assert.equal(quick['aria-label'],'重新连接语音');
    await quick.onclick();
    ws.onmessage({data:'ready'});
    assert.equal(quick['aria-label'],'开启麦克风');
    const waitingButton=element('button');
    const waiting={token:'watch:1234:1000000000000',button:waitingButton,room:{observing:true,mySeat:0,seats:[{name:'甲',uid:'10',online:true}]}};
    panel.waitingSeat(waiting);
    ws.onmessage({data:'ready'});
    await waitingButton.onclick();
    const inRoom=ws;
    panel.enterTable(true);panel.start(waiting.token);
    assert.equal(ws,inRoom);
    assert.equal(quick['aria-pressed'],'true');
    ws.onclose({code:1006});events.visibilitychange();
    assert.notEqual(ws,inRoom);
    ws.onmessage({data:'ready'});
    assert.equal(quick['aria-pressed'],'true');
    ws.onclose({code:1006});await quick.onclick();
    events.visibilitychange();ws.onmessage({data:'ready'});
    assert.equal(quick['aria-pressed'],'false');
    await quick.onclick();ws.onclose({code:4009});
    assert.equal(quick['aria-pressed'],'false');
    audioPanel();
    const [copy,river]=all.filter(e=>e.className==='table-layout').at(-1).children;
    assert.equal(copy.children[0].checked,false);assert.equal(river.textContent,'牌河 · 整齐');
  }finally{
    for(const [key,value] of globals)if(value)Object.defineProperty(globalThis,key,value);else delete globalThis[key];
  }
});

test('持续底噪不常开，底噪上的说话声能重新打开，安静环境保留轻声',()=>{
  const frames=[];let mic;
  class Processor{port={postMessage:value=>frames.push(value.slice())}}
  runInNewContext(code,{AudioWorkletProcessor:Processor,sampleRate:12000,registerProcessor(_,C){mic=new C();}});
  let seed=24;
  const sample=(noise,voice)=>mic.process([[Float32Array.from({length:480},(_,i)=>{
    seed=(Math.imul(seed,1664525)+1013904223)>>>0;
    return (seed/4294967296-.5)*noise+voice*Math.sin(2*Math.PI*i/60);
  })]]);
  for(let i=0;i<50;i++)sample(.032,0);
  const count=frames.length;
  assert.ok(count<18);
  for(let i=0;i<25;i++)sample(.032,0);
  assert.equal(frames.length,count);
  for(let i=0;i<10;i++)sample(.032,.04);
  assert.equal(frames.length,count+10);
  for(let i=0;i<25;i++)sample(.0002,0);
  const quiet=frames.length;
  for(let i=0;i<12;i++)sample(.0002,.004);
  assert.equal(frames.length,quiet+12);
});


test('延迟 80ms 的外放回声被抑制，同时说话仍传输本地语音',()=>{
  const frames=[];let mic;
  class Processor{port={postMessage:value=>frames.push(value.slice())}}
  runInNewContext(code,{AudioWorkletProcessor:Processor,sampleRate:12000,registerProcessor(_,C){mic=new C();}});
  let seed=51;
  const frame=()=>Float32Array.from({length:480},()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296-.5)*.5);
  const packets=Array.from({length:12},frame);
  for(let i=0;i<10;i++)mic.process([[i<2?new Float32Array(480):packets[i-2].map(x=>x*.6)],[packets[i]]]);
  assert.equal(frames.length,0);
  const voice=frame();
  mic.process([[voice.map((v,i)=>v+.6*packets[8][i])],[packets[10]]]);
  assert.equal(frames.length,1);
  assert.ok(frames[0].some(s=>s!==255));
});
