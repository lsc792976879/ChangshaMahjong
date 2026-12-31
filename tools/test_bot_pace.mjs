// Exercise actual table timers on a loopback server with isolated test games.
import {spawn} from 'node:child_process';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
import {BOT_TURN_MS} from '../client/js/bots.js';

assert.equal(BOT_TURN_MS,1500);
const port=34000+Math.floor(Math.random()*8000);
const proc=spawn(process.execPath,['--experimental-sqlite','server/mj_server.mjs',
 '--port',String(port),'--udp','0','--host','127.0.0.1','--logs',mkdtempSync(join(tmpdir(),'mj-pace-'))],
 {windowsHide:true,stdio:['ignore','pipe','inherit']});
const post=async(t,token,extra={})=>{
 const r=await (await fetch('http://127.0.0.1:'+port+'/api',{method:'POST',
   body:JSON.stringify({t,token,...extra}),signal:AbortSignal.timeout(5000)})).json();
 assert.ok(r.ok,r.msg);return r;
};
try{
 await once(proc.stdout,'data',{signal:AbortSignal.timeout(8000)});
 const {key}=await post('community',null,{op:'account',name:'出牌计时测试'});
 const cases=new Map();
 for(let i=0;i<60&&cases.size<3;i++){
   const {token}=await post('create',null,{key,solo:true,view:'3d',cfg:{seats:4}});
   const {table:v}=await post('table',token);
   const hand=v.snapshot.players[0].hand;
   const tile=hand[3]?3:hand.findIndex(Boolean);
   const start=performance.now();
   await post('act',token,{a:{op:'discard',args:[tile]},seq:v.seq,roundNo:1});
   const {table:next}=await post('table',token);
   const last=next.snapshot.log.at(-1);
   const kind=last.ev==='draw'?'draw':last.ev==='claim'?last.kind:null;
   if(!['draw','chi','peng'].includes(kind)||next.snapshot.phase!=='TURN'||cases.has(kind))continue;
   const seat=next.snapshot.current;
   assert.notEqual(seat,0);
   assert.ok(performance.now()-start<800,'human discard delayed');
   cases.set(kind,(async()=>{
     await sleep(1190);
     let state=(await post('table',token)).table;
     assert.equal(state.seq,next.seq,'premature bot action after '+kind);
     while(state.seq===next.seq&&performance.now()-start<3200){
       await sleep(15);state=(await post('table',token)).table;
     }
     const elapsed=Math.round(performance.now()-start);
     assert.ok(elapsed>=1490&&elapsed<3200,kind+' '+elapsed);
     assert.ok(state.snapshot.log.slice(next.snapshot.log.length).some(e=>e.ev==='discard'&&e.seat===seat),
       'expected a bot discard after '+kind);
     console.log(kind,elapsed+' ms');
   })());
 }
 await Promise.all(cases.values());
 assert.ok(cases.has('draw')&&(cases.has('chi')||cases.has('peng')));
}finally{proc.kill();}
