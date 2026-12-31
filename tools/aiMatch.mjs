import { Worker, isMainThread, parentPort, workerData } from 'node:worker_threads';
import { readFileSync, writeFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { Game, DEFAULT_RULES } from '../client/js/game.js';
import { Rng } from '../client/js/rules.js';
import assert from 'node:assert/strict';
import {decompose,shares} from './aiVariance.mjs';
import {auditTurn,counters} from './aiAudit.mjs';
import * as basicBot from './basicBot.mjs';
const source=new URL('../client/js/',import.meta.url);
const args=isMainThread?process.argv:workerData.args;
const files=[args[6]||new URL('ai-versions/0.5.153.js',import.meta.url),args[7]||new URL('bots.js',source)];
const code=files.map(f=>readFileSync(f,'utf8'));
const hashes=code.map(c=>createHash('sha256').update(c).digest('hex'));
const rules={...DEFAULT_RULES,dealFour:true,dealHu:true,gangSmall:true,rounds:16};
const mode=args[4]||'mixed',size=mode==='close'?2:3,factorial=['close','luck','varied'].includes(mode),multi=['styles','varied'].includes(mode),basic=['basic','luck'].includes(mode),audit=mode==='audit';
assert(['mixed','styles','basic','audit','close','luck','varied'].includes(mode));
const names=mode==='varied'?['new.score','new.fast','new.big']:audit?['control']:basic?['old','new','basic']:multi?['old.score','new.score','new.fast','new.big']:['old','new'];
const fields=['win','lossByDiscard','points','positive','big','selfDraw'];
const seats=[0,1,2,3];
function permutations(a){
  return a.length?a.flatMap((n,i)=>permutations(a.filter(x=>x!==n)).map(rest=>[n,...rest])):[[]];
}
const tables=factorial?Array.from({length:size**4},(_,i)=>seats.map(s=>Math.floor(i/size**s)%size)):audit?[[0,0,0,0]]:basic?permutations(seats).flatMap(row=>[0,1,2].map(repeat=>row.map(i=>i===3?repeat:i))).filter((a,i,all)=>all.findIndex(b=>a.join()===b.join())===i):multi?permutations(seats):[3,5,6,9,10,12].map(mask=>seats.map(s=>(mask>>s)&1));
const bots=[],decisions=counters(),records=[];
function play(seed,ids,initial){
  const rng=new Rng(seed^9876);
  Math.random=()=>rng.next();
  const g=new Game({seed,dealer:seed%4,rules});
  const ai=ids.map(i=>basic&&i===2?basicBot:bots[mode==='varied'?1:+!!i]);
  g.policies=ids.map((id,s)=>ai[s]===basicBot?null:ai[s].POLICIES[(basic||mode==='close')?'score':multi?names[id].split('.')[1]:['score','fast','big','score'][(s+Math.floor(seed/4))%4]]);
  g.start();
  const key=JSON.stringify([g.wall.tiles,g.players.map(p=>p.hand),g.rolls,g.dealer,g.dealExtra]);
  initial.key??=key;
  assert.equal(key,initial.key);
  for(let i=0;g.phase!=='SETTLE';i++){
    if(i>=500)throw Error('loop '+seed);
    if(g.phase==='TURN'){if(audit)auditTurn(g,bots[0],bots[1],decisions);else ai[g.current].playBotTurn(g);}
    else if(g.phase==='CLAIM'||g.phase==='REVEAL_CLAIM'){
      const reveal=g.phase==='REVEAL_CLAIM';
      const cs=reveal?g.revealClaimers():g.claimers();
      const hu=cs.filter(c=>c.kind==='hu');
      let c=hu[0];
      if(!c){
        const picks=new Set();
        for(const s of new Set(cs.map(a=>a.seat))){
          const pick=ai[s].botClaim(g,s,cs.filter(a=>a.seat===s));
          if(reveal)g.respond(s,pick,'bot');
          if(pick)picks.add(pick);
        }
        c=cs.find(a=>picks.has(a));
      }
      if(reveal){
        if(!c)g.passReveal();
        else if(c.kind==='hu'&&c.seat!==g.current)g.doRevealWin(hu);
        else g.doRevealClaim(c.seat,c.kind,c.tile,c.tiles??null);
      }else if(!c)g.passClaims();
      else if(hu.length>1)g.doMultiWin([...new Set(hu.map(a=>a.seat))]);
      else g.doClaim(c.seat,c.kind,c.tiles??null);
    }else if(g.phase==='ROBBING')g.resolveRobbing(g.robbers()[0]??null);
    else if(g.phase==='SEA'){
      if(g.seaAvailable(g.seaAsker()).includes('sea_take'))g.seaTake();
      else g.seaPass();
    }else throw Error('phase '+g.phase);
  }
  assert.equal(g.players.reduce((v,p)=>v+p.score,0),0);
  const wins=g.log.filter(e=>e.ev==='win');
  return g.players.map(({seat,score})=>{
    const w=wins.find(e=>e.seat===seat);
    return [+!!w,+wins.some(e=>e.from===seat),score,+(score>0),+!!(w&&(w.large??w.bigs.length)),+!!(w&&w.from==null)];
  });
}
const zeros=()=>names.map(()=>fields.map(()=>0));
const total=()=>({values:zeros(),ss:zeros(),draws:0,changed:0});
const denom=tables.length*4/names.length;
if(!isMainThread){
  assert.deepEqual(hashes,workerData.hashes);
  for(const c of code)bots.push(await import('data:text/javascript;base64,'+Buffer.from(c.replaceAll("from './","from '"+source.href)).toString('base64')));
  const res=total();
  for(let seed=workerData.first;seed<workerData.end;seed++){
    const initial={},sum=zeros(),outcomes=new Set(),matrix=[];
    for(const ids of tables){
      const rows=play(seed,ids,initial);
      if(factorial)matrix.push({ids,values:rows});
      outcomes.add(JSON.stringify(rows));
      if(!rows.some(r=>r[0]))res.draws++;
      rows.forEach((r,i)=>r.forEach((v,j)=>sum[ids[i]][j]+=v));
    }
    if(factorial)records.push(decompose(matrix,size));
    if(outcomes.size>1)res.changed++;
    sum.forEach((r,i)=>r.forEach((v,j)=>{
      res.values[i][j]+=v;
      res.ss[i][j]+=(v-sum[0][j])**2;
    }));
  }
  parentPort.postMessage({...res,mode,denom,decisions,records,played:(workerData.end-workerData.first)*tables.length});
}else{
  const n=Number(process.argv[2]||1024),first=Number(process.argv[3]||930000);
  assert(Number.isSafeInteger(n)&&n>1&&Number.isSafeInteger(first)&&first>=0&&first+n<=2**32);
  const pool=Math.min(n,8),res=total();
  for(let i=0;i<names.length;i++)for(const seat of seats){
    assert.equal(tables.filter(row=>row[seat]===i).length,denom/4);
  }
  const start=Date.now();
  await Promise.all(Array.from({length:pool},(_,i)=>new Promise((resolve,reject)=>{
    const w=new Worker(new URL(import.meta.url),{workerData:{args,first:first+Math.floor(n*i/pool),end:first+Math.floor(n*(i+1)/pool),hashes}});
    w.on('error',reject);
    w.on('message',part=>{
      records.push(...part.records);
      assert.equal(part.mode,mode);
      for(const k of Object.keys(decisions))decisions[k]+=part.decisions[k];
      assert.equal(part.denom,denom);
      assert.equal(part.played,tables.length*(Math.floor(n*(i+1)/pool)-Math.floor(n*i/pool)));
      for(const k of ['draws','changed'])res[k]+=part[k];
      for(const k of ['values','ss'])part[k].forEach((r,a)=>r.forEach((v,b)=>res[k][a][b]+=v));
      resolve();
    });
  })));
  assert(res.values.reduce((s,row)=>s+row[0],0)>=n*tables.length-res.draws);
  assert.equal(res.values.reduce((s,row)=>s+row[2],0),0);
  const models={};
  names.forEach((name,i)=>{
    const stats=models[name]={};
    fields.forEach((field,j)=>{
      const count=res.values[i][j],diff=count-res.values[0][j],delta=diff/(n*denom);
      const h=1.96*Math.sqrt(Math.max(0,res.ss[i][j]-diff**2/n)/(n*(n-1)))/denom;
      stats[field]={count,mean:count/(n*denom),delta,ci95:[delta-h,delta+h]};
    });
  });
  if(audit)console.log(decisions);
  if(factorial){assert.equal(records.length,n);console.log(shares(records,size));}
  const report={mode,...(factorial?{variance:shares(records,size)}:{}),...(audit?{decisions}:{}),n,first,games:n*tables.length,perModel:n*denom,draws:res.draws,changedSeeds:res.changed,hashes,rules,models,seconds:(Date.now()-start)/1000};
  if(process.argv[5])writeFileSync(process.argv[5],JSON.stringify(report,null,2)+'\n');
  console.log(mode,report.games,report.seconds,'s');
  console.table(Object.fromEntries(names.map(k=>[k,Object.fromEntries(fields.map(f=>[f,+models[k][f].mean.toFixed(6)]))])));
}