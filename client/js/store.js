import {ACHIEVEMENTS_VISIBLE,matchXP,levelFor,advanceCareer,careerFrom,roundFacts,changesFor,trophyEvents,countsForAwards} from './progression.js';
export {matchXP};
// 网页读取服务端数据；本地接口保留给旧版离线入口和历史迁移。

const KEY_PROFILE = 'lixian.profile.v1';
function playerStorage(base){
  if(!globalThis.window?.MJPlayer||serverMode)return base;
  const nick=window.MJPlayer.name().normalize('NFKC').trim().toLowerCase();
  if(!nick)return base;
  // The first local player keeps any pre-upgrade history.
  if(!localStorage.getItem('mj.firstPlayer'))localStorage.setItem('mj.firstPlayer',nick);
  return localStorage.getItem('mj.firstPlayer')===nick?base:base+'.'+nick;
}
const KEY_HISTORY = 'lixian.history.v1';
const MAX_HISTORY = 60;

function safeGet(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw);
  } catch {
    return fallback;
  }
}

function safeSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export const SEAT_NAMES = ['你', '下家', '对家', '上家'];

export function loadProfile() {
  const p = safeGet(KEY_PROFILE, null) || {};
  const profile = {
    nick: p.nick || `长沙玩家${Math.floor(Math.random() * 9000 + 1000)}`,
    avatar: p.avatar ?? 13,
    wins: p.wins || 0,
    rounds: p.rounds || 0,
  };
  if (!p.nick || p.avatar == null) safeSet(KEY_PROFILE,profile);
  return profile;
}

export function saveProfile(profile) {
  safeSet(KEY_PROFILE, profile);
  if(serverMode&&serverData){
    const data={t:'community',op:'register',name:profile.nick,avatar:profile.avatar};
    profileQueue=profileQueue.catch(()=>{}).then(()=>gameRequest(data));
    profileQueue.catch(()=>window.dispatchEvent(new Event('profile-save-error')));
  }
}

// 牌谱和统计仍以单局为准。战绩列表只聚合摘要，不下载或改写回放。
export function groupSeries(records){
  const groups=[],known=new Map();
  for(const r of records){
    const mode=r.legacy?'legacy':r.practice&&r.practice!=='off'?'practice':r.mode||'solo';
    const key=r.seriesId&&mode+'-'+r.seriesId;
    let group=key?known.get(key):null;
    // 旧记录必须房号、顺序、座次和积分连续才合并，避免重复使用房间号时串场。
    if(!key&&r.code&&!r.legacy){
      const last=groups.at(-1),newer=last?.games.at(-1);
      if(newer&&!newer.seriesId&&last.mode===mode&&newer.code===r.code&&
         newer.roundNo===r.roundNo+1&&r.total?.length&&newer.total?.length===r.total.length&&
         r.total.every((v,i)=>v+newer.scores?.[i]===newer.total[i]&&r.names?.[i]===newer.names?.[i]))group=last;
    }
    if(!group){
      group={mode,games:[],latest:r,limit:r.limit??r.rules?.rounds,score:0};
      groups.push(group);
      if(key)known.set(key,group);
    }
    group.games.push(r);
    group.score+=r.scores?.[0]??0;
  }
  for(const group of groups)group.games.sort((a,b)=>a.roundNo-b.roundNo);
  return groups;
}

export function loadHistory() {
  if(serverMode)return serverData?.history||[];
  const list = safeGet(playerStorage(KEY_HISTORY), []);
  return Array.isArray(list) ? list : [];
}

export function saveHistory(list) {
  return safeSet(playerStorage(KEY_HISTORY), list.slice(0, MAX_HISTORY));
}

export function addRecord(record) {
  if(serverMode)return loadHistory();
  const list = loadHistory();
  if(record.matchId && list.some(r=>r.matchId===record.matchId))return list;
  const before=playerCareer();
  record.facts=roundFacts(record);
  const career=advanceCareer(before,record);
  list.unshift(record);
  if(!saveHistory(list))throw Error('本机存储不足，牌谱未保存');
  safeSet(playerStorage('mj.career.v2'),career);
  return list;
}

export function clearHistory() {
  saveHistory([]);
}

// Keep historical IDs stable, including those saved in replays.
export const portraitOrder=Object.freeze(Array.from({length:19},(_,i)=>i+13));
export function cartoonPortrait(index){
  // 旧资料与牌谱里的 0～12 保持原始编号，只在展示层映射到卡通头像。
  if(!Number.isInteger(index)||index<0||index>=32)return 13;
  return index<13?16+index:index;
}
export function portraitPage(buttons,more){
  let page=0;
  const show=()=>{
    buttons.forEach((b,i)=>{b.hidden=Math.floor(i/16)!==page;});
    more.textContent=page?'‹ 上一页':'更多头像 ›';
  };
  more.onclick=()=>{page=1-page;show();};show();
}
export function localPhoto(data){
  return typeof data==='string'&&data.length<=60000&&/^data:image\/(?:png|webp);base64,[a-zA-Z0-9+/]+=*$/.test(data);
}
// 同一房间的头像在座位、语音和结算反复出现。复用请求，迟到的图片不能覆盖新座位。
const portraitLoads=new Map(),portraitTargets=new WeakMap();
function remotePortrait(el,url){
  let item=portraitLoads.get(url);
  if(!item||item.retryAt<=Date.now()){
    const img=new Image();
    img.decoding='async';
    item={img,targets:new Set(),ready:false,retryAt:Infinity};
    portraitLoads.set(url,item);
    if(portraitLoads.size>64)portraitLoads.delete(portraitLoads.keys().next().value);
    img.onload=()=>{
      item.ready=true;
      for(const target of item.targets)if(portraitTargets.get(target)===item)
        target.style.background='#f6ebd6 url("'+url+'") center / cover no-repeat';
      item.targets.clear();
    };
    img.onerror=()=>{item.targets.clear();item.retryAt=Date.now()+15000;};
    img.src=url;
  }
  portraitTargets.set(el,item);
  if(!item.ready&&item.retryAt===Infinity)item.targets.add(el);
  el.style.background='#f6ebd6 url("'+(item.ready?url:'assets/table/bear-122.webp')+'") center / cover no-repeat';
}
export function setPortrait(el,index) {
  portraitTargets.get(el)?.targets.delete(el);
  portraitTargets.delete(el);
  if(localPhoto(index)){
    el.style.background='#f6ebd6 url("'+index+'") center / cover no-repeat';return;
  }
  if(typeof index==='string'&&/^\/media\/[a-f0-9]{32}$/.test(index)){
    return remotePortrait(el,index);
  }
  index=cartoonPortrait(index);
  if (index >= 13 && index <= 15) {
    const [file,zoom] = [['bear-122.webp',117],['panda-122.webp',134],['doodle-cat.svg',105]][index-13];
    el.style.background = '#f6ebd6 url("assets/table/'+file+'") center 55% / '+zoom+'% no-repeat';
    return;
  }
  const i=index-16;
  el.style.backgroundImage='var(--friend-art,url("assets/table/friends-122.webp"))';
  el.style.backgroundSize = '400% 400%';
  el.style.backgroundPosition = (i % 4)*100/3 + '% ' + Math.floor(i/4)*100/3 + '%';
}

export function summarize(history, seat = 0) {
  const total = history.length;
  let wins = 0;
  let selfDraw = 0;
  let best = total ? -Infinity : 0;
  const fan = {};
  for (const rec of history) {
    const me = rec.scores?.[seat] ?? 0;
    best = Math.max(best, me);
    for (const r of rec.winners || []) {
      if (r.seat === seat) {
        wins += 1;
        if (r.from == null) selfDraw += 1;
        for (const b of r.bigs || []) fan[b] = (fan[b] || 0) + 1;
        break;
      }
    }
  }
  return { total, wins, selfDraw, best, fan };
}

function isBigWin(win){return win?.large??!!win?.bigs?.length;}
export function earnedAwards(){return serverMode?serverData?.earned||{}:{};}
export function playerCareer(){
  if(serverMode)return serverData?.career??careerFrom(loadHistory());
  return safeGet(playerStorage('mj.career.v2'),null)??careerFrom(loadHistory());
}
export function playerLevel(){return levelFor(playerCareer().xp);}
export function roundReward(before,r){
  if(!r||r.legacy||r.practice&&r.practice!=='off')return null;
  const after=advanceCareer(before,r);
  const changes=changesFor(before,after);
  const events=countsForAwards(r)?trophyEvents(before,r.facts??roundFacts(r),changes):{first:[],repeated:[]};
  return {gain:matchXP(r),...levelFor(after.xp),changes,...events};
}
export function historyReward(history,id){
  const i=history.findIndex(r=>r.matchId===id);
  return i<0?null:roundReward(careerFrom(history.slice(i+1)),history[i]);
}
export function reportData(records,seat=0){
  let big=0,small=0,loss=0,totalScore=0;
  const types=new Map(['小胡','门清','七小对','豪华七小对','嘉豪','大对胡','清一色','将一色','全求人','杠上花','海底','抢杠胡','杠上炮'].map(k=>[k,0]));
  const trend=[];
  for(const r of records.slice().reverse()){
    const wins=r.winners||[],me=wins.find(w=>w.seat===seat);
    if(wins.some(w=>w.from===seat))loss++;
    if(me){
      const names=new Set(me.bigs||[]);
      if(isBigWin(me))big++;else{small++;names.add('小胡');}
      if(me.rob&&isBigWin(me))names.add('抢杠胡');
      if(me.kongDiscard)names.add('杠上炮');
      for(const k of names)types.set(k,(types.get(k)||0)+1);
    }
    totalScore+=r.scores?.[seat]||0;trend.push(totalScore);
  }
  return {small,big,loss,totalScore,trend,types:[...types].sort((a,b)=>b[1]-a[1])};
}

export const serverMode=typeof location!=='undefined'&&location.hostname!=='appassets.androidplatform.net'&&/^https?:$/.test(location.protocol);
let serverData=null,profileQueue=Promise.resolve();
// A per-browser installation label, never a credential or a hardware fingerprint.
export function browserDevice(){
  if(!serverMode||globalThis.window?.MJPlayer||!globalThis.crypto?.getRandomValues)return;
  try{
    const slot='mj.browser.v1';
    let id=localStorage.getItem(slot);
    if(!/^[0-9a-f]{32}$/.test(id)){
      id=Array.from(crypto.getRandomValues(new Uint8Array(16)),v=>v.toString(16).padStart(2,'0')).join('');
      localStorage.setItem(slot,id);
    }
    return id;
  }catch{return undefined;}
}
// 仅在用户点击登录时提交本机授权。此凭证不能用于牌桌 API。
const grantSlot=name=>'mj.grant.'+name.normalize('NFKC').trim().toLowerCase();
export function deviceProof(name){return name&&localStorage.getItem(grantSlot(name));}
export function saveDeviceProof(reply){
  if(reply?.name&&reply.deviceGrant)localStorage.setItem(grantSlot(reply.name),reply.deviceGrant);
}
export function accountKey(){return localStorage.getItem('mj.club');}
export function checkLogin(reply,key){
  if(reply?.expired&&key&&key===accountKey()&&serverMode)
    window.dispatchEvent(new Event('mj-login-expired'));
}
export async function gameRequest(data){
  const key=accountKey();
  const request={method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...data,key}),signal:AbortSignal.timeout(10000)};
  let body,res;
  try{
    res=await fetch('/api',request);
    body=await res.json();
  }catch(error){
    throw Object.assign(Error('服务器暂时无法连接'),{cause:error,transient:!res||res.status>=500||res.ok});
  }
  if(res.status>=500)throw Object.assign(Error('服务器暂时不可用'),{transient:true});
  checkLogin(body,key);
  if(!body.ok)throw Object.assign(Error(body.msg||'无法读取服务器数据'),{expired:body.expired});
  return body;
}
let historySeq=0,historyApplied=0;
export async function syncHistory(){
  if(!serverMode)return;
  const seq=++historySeq;
  const result=await gameRequest({t:'history',manualOnly:!ACHIEVEMENTS_VISIBLE});
  if(seq>historyApplied){serverData=result;historyApplied=seq;}
  return result.history;
}
export async function connectAccount(){
  if(!serverMode)return loadProfile();
  const fallback=loadProfile();
  const user=await gameRequest({t:'community',op:'account',rememberDevice:true,browser:browserDevice(),name:fallback.nick,avatar:fallback.avatar});
  saveDeviceProof(user);
  localStorage.setItem('mj.club',user.key);
  const profile={nick:user.name,avatar:user.avatar,id:user.id};
  safeSet(KEY_PROFILE,profile);
  const old=safeGet(KEY_HISTORY,[]);
  if(location.hostname==='127.0.0.1'&&Array.isArray(old)&&old.length&&!safeGet('mj.migrated',false)){
    for(const {ts,scores,names,winners,roundNo,log} of old){
      await gameRequest({t:'legacy',records:[{ts,scores,names,winners,roundNo,log}]});
    }
    safeSet('mj.migrated',true);
  }
  await syncHistory();
  return profile;
}
export async function pickReplay(rec,saved){
  if(serverMode){
    const result=await gameRequest({t:'pickReplay',ts:rec.ts,saved});
    if(result.saved!==saved)throw Error('收藏未保存，请重试');
    const current=loadHistory().find(r=>r.ts===rec.ts);
    if(current)current.highlighted=saved;
  }else{
    const history=loadHistory(),entry=history.find(r=>r.ts===rec.ts);
    if(!entry)throw Error('未找到这局牌谱');
    entry.highlighted=saved;
    if(!saveHistory(history))throw Error('本机空间不足');
  }
  rec.highlighted=saved;
}
export async function readRecord(ts){
  if(!serverMode)return loadHistory().find(r=>r.ts===Number(ts));
  return (await gameRequest({t:'record',ts:Number(ts)})).record;
}
export async function flushProfile(){await profileQueue;}


export function portraitInput(onPick,onError){
  const input=document.createElement('input');
  input.hidden=true;input.type='file';input.accept='image/jpeg,image/png,image/webp,image/gif';
  input.onchange=async()=>{
    const file=input.files[0];if(!file)return;
    const src=URL.createObjectURL(file);
    try{
      if(file.size>12*1024*1024||!/^image\/(jpeg|png|webp|gif)$/.test(file.type))throw Error('请选择 12 MB 内的图片');
      const img=new Image();img.src=src;await img.decode();
      const size=Math.min(img.width,img.height),c=document.createElement('canvas');
      c.width=c.height=192;
      c.getContext('2d').drawImage(img,(img.width-size)/2,(img.height-size)/2,size,size,0,0,192,192);
      const data=c.toDataURL('image/webp',.82);
      if(data.length>60000)throw Error('头像过大，请换一张');
      await onPick(data);
    }catch(e){onError(e.message||'图片读取失败');}
    finally{URL.revokeObjectURL(src);input.value='';}
  };
  return input;
}
