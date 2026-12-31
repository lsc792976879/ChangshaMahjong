// Two independent accounts on an isolated loopback gateway, including a real 60s timeout.
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {setTimeout as sleep} from 'node:timers/promises';
const port=42000+Math.floor(Math.random()*5000);
const dir=mkdtempSync(join(tmpdir(),'mj-vote-'));
let proc;
async function launch(){
 proc=spawn(process.execPath,['--experimental-sqlite','server/mj_server.mjs','--host','127.0.0.1',
   '--port',String(port),'--web',String(port+1),'--udp','0','--logs',dir],{windowsHide:true,stdio:['ignore','pipe','inherit']});
 await once(proc.stdout,'data',{signal:AbortSignal.timeout(7000)});
 await sleep(240);
}
async function post(user,t,extra={}){
 const r=await fetch('http://127.0.0.1:'+(port+1)+'/api',{method:'POST',headers:{'Content-Type':'application/json','X-Forwarded-Proto':'https'},
   body:JSON.stringify({t,...user,...extra}),signal:AbortSignal.timeout(16000)});
 return r.json();
}
try{
 await launch();
 const a={key:(await post({},'auth',{op:'signup',name:'测试一'})).key};
 const b={key:(await post({},'auth',{op:'signup',name:'测试二'})).key};
 const host=await post(a,'create',{view:'3d',cfg:{seats:4}});
 a.token=host.token;
 const {code,createdAt}=host.room;
 b.token=(await post(b,'join',{code})).token;
 const table=u=>post(u,'table');
 const open=(u,roundNo=1)=>post(u,'dissolve',{createdAt,start:true,roundNo});
 const answer=(u,until,agree,roundNo=1)=>post(u,'dissolve',{createdAt,until,agree,roundNo});
 for(const u of [a,b])assert.ok((await post(u,'poll',{initial:true})).ok);
 assert.ok((await open(b,0)).ok);
 const wait=(await table(a)).room.dissolve;
 assert.equal((await post(a,'ready',{ready:true})).ok,false);
 assert.ok((await answer(a,wait.until,false,0)).ok);
 for(let i=0;i<2;i++)assert.ok((await post(a,'add_bot')).ok);
 for(const u of [b,a])assert.ok((await post(u,'ready',{ready:true})).ok);
 const before=(await table(a)).table;
 const discard={seq:before.seq,roundNo:1,a:{op:'discard',args:[before.snapshot.players[0].hand.findIndex(Boolean)]}};
 assert.ok((await open(b)).ok);
 const v=(await table(a)).room.dissolve;
 assert.deepEqual(v.yes,[1,2,3]);
 assert.equal((await post(a,'act',discard)).ok,false);
 assert.equal((await answer({...a,token:b.token},v.until,true)).ok,false);
 const exit=once(proc,'exit');proc.kill();await exit;await launch();
 for(const u of [a,b])assert.ok((await post(u,'poll',{initial:true})).ok);
 assert.equal((await table(a)).room.dissolve.until,v.until);
 if(process.argv.includes('--timeout')){
   while(Date.now()<v.until+1300){
     await post(a,'poll');
     if((await table(a)).room.dissolve.status==='timeout')break;
   }
   assert.equal((await table(a)).room.dissolve.status,'timeout');
   console.log('TIMEOUT_OK',Date.now()-v.started);
 }else assert.ok((await answer(a,v.until,false)).ok);
 assert.equal((await table(a)).table.seq,before.seq);
 assert.ok((await post(a,'act',discard)).ok);
 assert.ok((await open(a)).ok);
 const last=(await table(b)).room.dissolve;
 assert.equal((await answer(b,v.until,true)).ok,false);
 assert.ok((await answer(b,last.until,true)).dissolved);
 for(const u of [a,b]){
   assert.equal((await table(u)).ok,false);
   assert.equal((await post(u,'resumeList')).list.length,0);
   assert.equal((await post(u,'history')).history.length,0);
 }
 console.log('VOTE_RESUME_NO_SCORE_OK');
}finally{proc?.kill();}
