// 独立回环服务器，测试时不使用玩家的真实房间和日志目录。
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Game} from '../client/js/game.js';
import {replayAt,rotateTable} from '../client/js/tableSession.js';
import {pickDiscard} from '../client/js/bots.js';
const port=18000+Math.floor(Math.random()*16000);
const root='http://127.0.0.1:'+port;
const logs=mkdtempSync(join(tmpdir(),'mj-sim-'));
const launch=()=>spawn(process.execPath,['--experimental-sqlite','server/mj_server.mjs','--host','127.0.0.1','--port',String(port),'--udp','0','--logs',logs],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let proc=launch();
async function restart(){
  const exited=once(proc,'exit');proc.kill();await exited;
  proc=launch();await once(proc.stdout,'data',{signal:AbortSignal.timeout(7000)});
}
const post=async(t,token,extra={})=>(await fetch(root+'/api',{method:'POST',body:JSON.stringify({t,token,...extra}),signal:AbortSignal.timeout(6000)})).json();
async function stream(token){
  const ctrl=new AbortController(),res=await fetch(root+'/events?view=3d&token='+encodeURIComponent(token),{signal:ctrl.signal});
  const reader=res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer='';
  return {close:()=>ctrl.abort(),async read(type){
    const timeout=setTimeout(()=>ctrl.abort(),42000);
    try{
      for(;;){
        const n=buffer.indexOf('\n\n');
        if(n<0){const {value,done}=await reader.read();assert.ok(!done);buffer+=value;continue;}
        const frame=buffer.slice(0,n);buffer=buffer.slice(n+2);
        if(!frame.startsWith('data:'))continue;
        const msg=JSON.parse(frame.slice(5));
        if(msg.t===type)return msg;
      }
    }finally{clearTimeout(timeout);}
  }};
}
async function resumeAndDiscard(token,first){
  const restored=await stream(token);
  try{
    const v=await restored.read('table');
    assert.equal(v.seq,first.seq);
    assert.deepEqual(v.snapshot.log,first.snapshot.log);
    assert.deepEqual(v.choices,first.choices);
    const a={op:'discard',args:[pickDiscard(Game.fromSnapshot(v.snapshot),0)]};
    const reply=await post('act',token,{seq:v.seq,roundNo:1,a});
    assert.ok(reply.ok,reply.msg);
  }finally{restored.close();}
}
try{
  await once(proc.stdout,'data',{signal:AbortSignal.timeout(7000)});

  const user=await post('community',null,{op:'account',name:'超时测试'});
  const solo=await post('create',null,{key:user.key,solo:true,view:'3d',cfg:{seats:4}});
  const stream1=await stream(solo.token);
  const first=await stream1.read('table');
  assert.ok(first.choices.some(c=>c.op==='discard'));
  // 模拟切后台后连接被系统关闭，等待时间同时超过断线托管和出牌超时。
  const background=await post('create',null,{key:user.key,solo:true,view:'3d',cfg:{seats:4}});
  const stream2=await stream(background.token);
  const paused=await stream2.read('table');
  assert.ok(paused.choices.some(c=>c.op==='discard'));
  stream2.close();
  const room=await post('create',null,{key:user.key,view:'3d',cfg:{seats:4}});
  const online=await stream(room.token);
  for(let i=0;i<3;i++)assert.ok((await post('add_bot',room.token)).ok);
  assert.ok((await post('ready',room.token,{ready:true})).ok);
  const table=await online.read('table');
  assert.ok(table.choices.some(c=>c.op==='discard'));
  const t=Date.now();
  assert.equal((await online.read('idleMove')).op,'warning');
  const move=await online.read('idleMove');
  assert.ok(Date.now()-t>=33000);
  assert.ok(['discard','win'].includes(move.op));
  online.close();
  stream1.close();
  await resumeAndDiscard(background.token,paused);
  await restart();
  await resumeAndDiscard(solo.token,first);
  console.log('IDLE_OK online timeout, solo unchanged and playable after disconnect or restart',Date.now()-t);
}finally{proc.kill();}
