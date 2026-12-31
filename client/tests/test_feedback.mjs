import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {feedbackQueue} from '../../server/feedback.mjs';
import {versionGate,validateRelease,releaseFor,release} from '../../server/app_version.mjs';
import {updateMode,updateHistory} from '../js/updates.js';
import {largeTextButton,displayOption,saveLevel,displayKey} from '../js/sound.js';

test('大字模式独立记忆，切换还原牌桌，默认隐藏牌墙和取牌',()=>{
 const map=new Map();
 globalThis.localStorage={getItem:k=>map.get(k)??null,setItem:(k,v)=>map.set(k,v)};
 globalThis.document={createElement:()=>({setAttribute(){}})};
 try{
   saveLevel('showWall',1);
   const b=largeTextButton();
   b.onclick();
   assert.equal(displayOption('showWall'),false);
   assert.equal(displayOption('gentle'),true);
   assert.equal(displayOption('tidyRiver'),true);
   saveLevel(displayKey('showWall'),1);
   assert.equal(displayOption('showWall'),true);
   b.onclick();
   assert.equal(displayOption('showWall'),true);
   assert.equal(displayOption('tidyRiver'),false);
   assert.equal(displayOption('gentle'),false);
   b.onclick();
   assert.equal(displayOption('showWall'),false);
 }finally{delete globalThis.document;delete globalThis.localStorage;}
});
test('反馈保留打开时的局号与步数，校验参与者，重复提交与巡检不重复处理',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mj-feedback-'));
 const round={id:'g1',roundNo:2,users:['a']};
 const room={round,seats:[{uid:'a'},{bot:true}],actions:[1,2],solo:true};
 const rooms=new Map([['1234',room]]);
 const records={feedbackRef:(uid,id)=>uid==='a'&&id==='g1'?{gameId:id,steps:12,roundNo:2}:null};
 const q=feedbackQueue(dir,{rooms,records});
 try{
  const b={kind:'ui',message:'反馈',request:'client-request-one',context:{page:'table',code:'1234',gameId:'g1',roundNo:9,step:1}};
  assert.equal(q.submit('b',b).ok,false);
  assert.equal(q.submit('',b).ok,false);
  assert.equal(q.submit('a',{...b,message:'嘿'.repeat(501)}).ok,false);
  const r=q.submit('a',b);
  assert.ok(r.ok);assert.deepEqual(q.submit('a',b),r);
  const [t]=q.list();
  assert.equal(t.context.roundNo,2);assert.equal(t.context.step,1);assert.equal(t.context.bots,1);
  assert.equal(t.uid,undefined);
  const claim=q.mark(t.id,t.updated,'working','已领取');
  assert.throws(()=>q.mark(t.id,t.updated,'closed','过期'));
  q.mark(t.id,claim.updated,'review','待审核');
  assert.equal(q.list().length,0);
  assert.equal(q.list('review').length,1);
  assert.deepEqual(room.actions,[1,2]);
  rooms.clear();
  assert.ok(q.submit('a',{...b,request:'another-valid-request'}).ok);
  assert.equal(q.list()[0].context.gameId,'g1');
 }finally{q.close();rmSync(dir,{recursive:true});}
});
test('缓存反馈重发按账号去重，管理员工单优先且客户端不能冒充',()=>{
 const dir=mkdtempSync(join(tmpdir(),'mj-pending-'));
 const q=feedbackQueue(dir,{rooms:new Map(),records:{feedbackRef:()=>null}});
 try{
  const cached={kind:'bug',request:'pending-client-1',message:'网络断开',queued:true,
    feedbackOwner:'a',context:{page:'table',code:'2357',gameId:'gone',roundNo:7},admin:true};
  assert.equal(q.submit('846334',cached).ok,false);
  const ticket=q.submit('a',cached);
  assert.ok(ticket.ok);assert.deepEqual(q.submit('a',cached),ticket);
  const priority=q.submit('846334',{...cached,feedbackOwner:'846334',admin:false});
  assert.ok(priority.ok);
  const pending=q.list('pending');
  assert.deepEqual(pending.map(t=>[t.id,t.admin]),[[priority.id,true],[ticket.id,false]]);
  assert.deepEqual(pending[1].context,{page:'unverified',reportedCode:'2357',reportedRound:7});
  const local={...cached,request:'pending-client-3',context:{page:'offline',localId:'local-1798699600000',roundNo:5,step:31,gameId:'fake'}};
  const saved=q.submit('a',local);
  assert.equal(saved.ok,true);
  assert.deepEqual(q.submit('a',local),saved);
  assert.deepEqual(q.list().find(t=>t.id===saved.id).context,
    {page:'offline',localId:local.context.localId,reportedRound:5,step:31});
  assert.equal(pending[0].uid,undefined);
  assert.deepEqual(q.list('all').map(t=>t.id),[ticket.id,priority.id,saved.id]);
 }finally{q.close();rmSync(dir,{recursive:true});}
});
test('更新分级与联机拦截，允许网页及已兼容的客户端',()=>{
 const p={latest:110,minimum:109};
 assert.equal(updateMode(p,0),'required');
 assert.equal(updateMode(p,109),'optional');
 assert.equal(updateMode(p,110),'none');
 assert.equal(updateMode(p,undefined),'none');
 assert.equal(versionGate({t:'act'},'Android ChangshaMJ/108',p).ok,false);
 assert.equal(versionGate({t:'create',appBuild:0},'',p).ok,false);
 assert.equal(versionGate({t:'create'},'',p),undefined);
 assert.equal(versionGate({t:'create'},'ChangshaMJ/109',p),undefined);
 assert.equal(versionGate({t:'leave'},'ChangshaMJ/108',p),undefined);
});

test('公告只列出跨过的所有版本，兼容旧版纯文本和强制更新',()=>{
  const policy={...release,minimum:110};
  for(const version of [109,110,111,release.latest]){
    const reply=releaseFor('ChangshaMJ/'+version,policy);
    const expected=policy.history.filter(e=>e.build>version);
    assert.deepEqual(reply.history,expected);
    assert.deepEqual(updateHistory(policy,version),expected);
    for(const e of expected)for(const line of e.items)assert.ok(reply.notes.includes(line));
    assert.equal(reply.notes.includes('【v0.5.'+version+'】'),false);
  }
  assert.deepEqual(releaseFor('',policy).history,policy.history);
  const gate=versionGate({t:'create'},'ChangshaMJ/109',policy);
  assert.deepEqual(gate.update.history,policy.history.filter(e=>e.build>109));
  assert.throws(()=>validateRelease({...policy,history:policy.history.slice(1)}));
  assert.throws(()=>validateRelease({...policy,history:policy.history.map(e=>({...e,items:['   ']}))}));
  assert.throws(()=>validateRelease({...policy,history:[...policy.history].reverse()}));
});
