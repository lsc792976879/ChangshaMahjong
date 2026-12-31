// node tools/trainBots.mjs [训练种子数] [评测种子数]。同一牌墙让每个策略轮流坐满四席。
import {Worker,isMainThread,parentPort} from 'node:worker_threads';
import {writeFileSync} from 'node:fs';
import {Game} from '../client/js/game.js';
import {Rng} from '../client/js/rules.js';
import {playBotTurn,botClaim,CLAIM_ORDER} from '../client/js/bots.js';
const start={fast:[.6,.04,-2,.1,.2,.23,3,.3],big:[.9,1.6,13,6,4,.09,1,2.6],score:[1,1,14,2,2,.15,2,1]};
const baseline=[1,.18,5,0,0,.13,2,0];
function play(seed,policies){
  const g=new Game({seed,dealer:seed%4});
  g.policies=policies;g._replay=true;g.start();
  for(let step=0;step<400;step++){
    if(g.phase==='SETTLE'){
      if(g.players.reduce((n,p)=>n+p.score,0)!==0)throw Error('score '+seed);
      return g.players.map(p=>{
        const w=g.log.find(e=>e.ev==='win'&&e.seat===p.seat);
        return [p.score,+!!w,+!!(w&&(w.large??w.bigs.length)),+g.log.some(e=>e.ev==='win'&&e.from===p.seat),p.melds.length];
      });
    }
    if(g.phase==='TURN')playBotTurn(g);
    else if(g.phase==='CLAIM'){
      const cs=g.claimers(),hu=cs.filter(c=>c.kind==='hu');
      if(hu.length){g.doMultiWin(hu.map(c=>c.seat));continue;}
      const opts=[...new Set(cs.map(c=>c.seat))].map(i=>botClaim(g,i)).filter(Boolean);
      const c=opts.sort((a,b)=>CLAIM_ORDER[a.kind]-CLAIM_ORDER[b.kind]||
        (a.seat-g.lastDiscarder+4)%4-(b.seat-g.lastDiscarder+4)%4)[0];
      if(c)g.doClaim(c.seat,c.kind,c.tiles);else g.passClaims();
    }else if(g.phase==='ROBBING')g.resolveRobbing(g.robbers()[0]??null);
    else if(g.phase==='REVEAL_CLAIM'){
      const t=g.revealOwnerHuTile(),hus=g.revealOtherHus(),c=g.revealClaims()[0];
      if(t!=null)g.doRevealOwnerWin(t);
      else if(hus.length)g.doRevealWin(hus);
      else if(c)g.doRevealClaim(c.seat,c.kind,c.tile,c.tiles);
      else g.passReveal();
    }else if(g.phase==='SEA'){
      if(g.seaAvailable(g.seaAsker())?.includes('sea_take'))g.seaTake();else g.seaPass();
    }else throw Error(g.phase);
  }
  throw Error('loop '+seed);
}
function score({first,n,models}){
  const sums=models.map(()=>[0,0,0,0,0]);
  for(let seed=first;seed<first+n;seed++)for(let k=0;k<4;k++){
    const results=play(seed,models.map((_,i)=>models[(i+k)%4]));
    results.forEach((row,i)=>row.forEach((v,j)=>sums[(i+k)%4][j]+=v));
  }
  return sums;
}
if(!isMainThread)parentPort.on('message',x=>parentPort.postMessage(score(x)));
else{
  const pool=Array.from({length:8},()=>new Worker(new URL(import.meta.url)));
  const rng=new Rng(764521),train=Number(process.argv[2]||384),valid=Number(process.argv[3]||4096);
  const model=structuredClone(start),history=[];
  async function run(tasks){
    const out=[];
    let next=0;
    await Promise.all(pool.map(async w=>{
      while(next<tasks.length){
        const j=next++;
        out[j]=await new Promise(resolve=>{w.once('message',resolve);w.postMessage(tasks[j]);});
      }
    }));
    return out;
  }
  const clamp=(v,a,b)=>Math.min(b,Math.max(a,v));
  for(let gen=0;gen<3;gen++){
    const tasks=[];
    for(const key of Object.keys(model)){
      const limits={fast:[.12,-4,2],big:[3,9,22],score:[3,0,26]}[key];
      const lo=[.05,key==='big'?.8:0,limits[1],0,0,.01,1,0],hi=[2.2,limits[0],limits[2],9,7,.35,5,6];
      for(let i=0;i<8;i++){
        const change=[.8,.7,5,3,2.5,.12,2,3];
        const candidate=model[key].map((v,j)=>{
          const a=clamp(v+(i?2*rng.next()-1:0)*change[j]*.75**gen,lo[j],hi[j]);
          return j===6?Math.round(a):+a.toFixed(3);
        });
        tasks.push({key,first:320000+gen*1000,n:train,models:[candidate,model.fast,model.big,model.score]});
      }
    }
    const scores=await run(tasks);
    for(const key of Object.keys(model)){
      const rows=tasks.map((t,i)=>{
        const [net,win,big]=scores[i][0];
        const value=key==='fast'?win*100+net*.15:key==='big'?big*100+net*.2:net;
        return {key:t.key,weights:t.models[0],value,counts:scores[i][0]};
      }).filter(x=>x.key===key).sort((a,b)=>b.value-a.value);
      history.push({gen,key,rows});
      model[key]=rows[0].weights.map((_,i)=>+((rows[0].weights[i]*2+rows[1].weights[i]+rows[2].weights[i])/4).toFixed(i===6?0:3));
    }
    console.log('generation',gen+1,JSON.stringify(model));
  }
  const val=await run(Array.from({length:8},(_,i)=>({first:840000+i*valid/8,n:valid/8,models:[model.fast,model.big,model.score,baseline]})));
  const results=val[0].map((a,i)=>a.map((_,j)=>val.reduce((n,v)=>n+v[i][j],0)));
  const summary={trainingGames:train*4*24*3,evaluationGames:valid*4,model,baseline,results};
  writeFileSync('release/bot-training.json',JSON.stringify({...summary,history},null,2));
  console.log(JSON.stringify(summary));
  for(const w of pool)await w.terminate();
}
