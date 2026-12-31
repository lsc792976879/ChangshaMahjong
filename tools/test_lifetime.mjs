// 独立回环服务器，测试时不使用玩家的真实房间和日志目录。
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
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
    const timeout=setTimeout(()=>ctrl.abort(),5000);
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
try{
  await once(proc.stdout,'data',{signal:AbortSignal.timeout(7000)});
  const wait=ms=>new Promise(resolve=>setTimeout(resolve,ms));
  const room=await post('create',null,{name:'lifetime',cfg:{seats:4}});
  assert.ok(room.ok);
  const st=await stream(room.token);await st.read('room');
  await post('add_bot',room.token);
  st.close();
  const t=Date.now();
  await wait(30000);
  await restart();
  assert.ok((await post('table',room.token)).ok);
  console.log('restart preserved waiting room');
  await wait(Math.max(0,t+298000-Date.now()));
  assert.ok((await post('table',room.token)).ok);
  await wait(6000);
  assert.equal((await post('table',room.token)).ok,false);
  await restart();
  assert.equal((await post('table',room.token)).ok,false);
  console.log('TTL_OK',Date.now()-t);
}finally{proc.kill();}
