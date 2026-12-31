import {Worker,isMainThread,parentPort} from 'node:worker_threads';
import {reviewMoments} from './moments.mjs';

// One bounded background queue for the whole server. No turn waits for a job.
if(!isMainThread && parentPort){
  parentPort.on('message',({id,input})=>{
    try{parentPort.postMessage({id,result:reviewMoments(input)});}
    catch(e){parentPort.postMessage({id,error:e.message});}
  });
  parentPort.postMessage({ready:true});
}
let worker;
const jobs=new Map();
// The worker processes reviews serially. Limit a running review, not its queue wait.
const reviewLimit=3500;
function deadline(w,ms){
  return setTimeout(()=>stop(w,Error('复盘超时')),ms);
}
function start(){
  const w=new Worker(new URL(import.meta.url));
  w.on('message',({ready,id,result,error})=>{
    if(w!==worker)return;
    if(ready){
      w.reviewReady=true;
      for(const job of jobs.values()){
        clearTimeout(job.timer);
        job.timer=deadline(w,reviewLimit);
        break;
      }
      return;
    }
    const job=jobs.get(id);
    if(!job)return;
    clearTimeout(job.timer);jobs.delete(id);
    if(!jobs.size)w.unref();
    else jobs.values().next().value.timer=deadline(w,reviewLimit);
    if(error)job.reject(Error(error));else job.resolve(result);
  });
  w.on('error',e=>stop(w,e));
  w.on('exit',()=>stop(w,Error('复盘线程已退出')));
  return w;
}
function stop(w,error){
  if(w!==worker)return;
  worker=null;
  for(const job of jobs.values()){clearTimeout(job.timer);job.reject(error);}
  jobs.clear();
  w.terminate().catch(()=>{});
}
export function backgroundReview({game,round,actions}){
  return new Promise((resolve,reject)=>{
    const {id,seed,dealer,scores,users,roundNo,robHistory}=round;
    if(!id||!round.humanOnly||jobs.size>=16||jobs.has(id))return reject(Error('跳过重复或超量复盘'));
    const w=worker??=start();
    const input={round:{seed,dealer,scores,users,roundNo,robHistory},
      game:{rules:game.rules,wall:{tiles:game.wall.tiles},rolls:game.rolls,
        log:{length:game.log.length},players:game.players.map(({score})=>({score}))},
      actions:actions.map(({phase,seat,a,manual,timeout})=>({phase,seat,a,manual,timeout}))};
    w.ref();
    try{w.postMessage({id,input});}
    catch(e){if(!jobs.size)w.unref();throw e;}
    // 首个任务单独限制线程启动时间。后续任务出队时再开始计时。
    const timer=jobs.size ? null : deadline(w,w.reviewReady?reviewLimit:10000);
    jobs.set(id,{resolve,reject,timer});
  });
}
