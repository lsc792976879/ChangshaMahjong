import {gameRequest,serverMode} from './store.js';
// 安卓单机走本机持久队列，不能导航到云大厅或借用网页账号发送。
const localFeedback=typeof location!=='undefined'&&location.hostname==='appassets.androidplatform.net';
function resumeLocalReports(){
  if(!document.hidden&&navigator.onLine!==false)window.MJPlayer?.syncFeedback?.();
}
if(typeof window!=='undefined'&&window.MJPlayer?.syncFeedback){
  window.addEventListener('online',resumeLocalReports);
  window.addEventListener('pageshow',resumeLocalReports);
  document.addEventListener('visibilitychange',resumeLocalReports);
  setInterval(resumeLocalReports,61000);
  resumeLocalReports();
}

// 一条反馈一个键，避免牌桌和大厅同时发送时覆盖其他待发内容。缓存不含登录凭证。
const feedbackSlot='mj.feedback.owner';
const feedbackPrefix=uid=>'mj.feedback.v1.'+uid+'.';
const feedbackSending=new Map();
let feedbackTimer,feedbackAccount;
function cachedOwner(){
  try{return localStorage.getItem(feedbackSlot);}catch{return null;}
}
function feedbackRetryLater(){
  clearTimeout(feedbackTimer);
  feedbackTimer=setTimeout(flushFeedback,61000);
}
function transmitFeedback(item,slot){
  if(feedbackSending.has(item.request))return feedbackSending.get(item.request);
  const task=(async()=>{
    if(item.feedbackOwner!==cachedOwner())throw Error('请切回提交反馈的账号');
    const result=await gameRequest({...item,t:'feedback'});
    if(!Number.isInteger(result.id))throw Error('未收到回执，请重试');
    if(slot)localStorage.removeItem(slot);
    return result.id;
  })().finally(()=>feedbackSending.delete(item.request));
  feedbackSending.set(item.request,task);
  return task;
}

export async function flushFeedback(){
  const uid=feedbackAccount;
  if(!uid||uid!==cachedOwner()||navigator.onLine===false)return;
  const prefix=feedbackPrefix(uid);
  try{
    for(const slot of Object.keys(localStorage)){
      if(!slot.startsWith(prefix))continue;
      let item;
      try{item=JSON.parse(localStorage.getItem(slot));}catch{continue;}
      if(item?.feedbackOwner!==uid||prefix+item.request!==slot)continue;
      try{await transmitFeedback(item,slot);}
      catch{feedbackRetryLater();break;}
    }
  }catch{/* 设备禁用存储时仍可正常进入大厅。 */}
}
export function startFeedbackSync(uid){
  if(!uid)return;
  feedbackAccount=String(uid);
  const native=window.MJPlayer;
  if(native?.feedbackAccount)native.feedbackAccount(native.name(),feedbackAccount);
  try{localStorage.setItem(feedbackSlot,feedbackAccount);}catch{return;}
  window.addEventListener('online',flushFeedback);
  window.addEventListener('pageshow',flushFeedback);
  document.addEventListener('visibilitychange',resumeFeedback);
  window.addEventListener('storage',feedbackStorage);
  void flushFeedback();
}
function resumeFeedback(){if(!document.hidden)void flushFeedback();}
function feedbackStorage(e){
  // 提交来自独立的牌桌 iframe 时，即使立即退出牌桌，大厅仍能接手。
  if(e.newValue&&e.key?.startsWith(feedbackPrefix(feedbackAccount)))feedbackRetryLater();
}

const clientVersion='0.5.155';
export const TABLE_ROOT=serverMode?'/table-v'+clientVersion.split('.').pop()+'/':'';

export function feedbackButton(getContext=()=>({page:'home'})){
  const b=document.createElement('button');
  b.type='button';b.className='feedback-entry';b.textContent='反馈';
  let active,draft;
  b.onclick=()=>{
    if(active?.open)return;
    active=openFeedback(getContext(),draft);
    draft=null;
  };
  b.closeForSettlement=()=>{
    if(!active?.open)return;
    draft=active.unsentDraft();
    active.close();
  };
  return b;
}

export function openFeedback(context={page:'home'},draft=null){
  const owner=localFeedback?window.MJPlayer?.name?.():cachedOwner();
  if(draft?.owner!==owner)draft=null;
  if(draft)context=draft.context;
  // Freeze the hand and action before the player starts typing.
  const captured={context:{...context},width:innerWidth,height:innerHeight,largeText:document.documentElement.classList.contains('large-text'),version:clientVersion};
  const dialog=document.createElement('dialog');
  dialog.className='report-panel';dialog.setAttribute('aria-label','问题反馈');
  const add=(parent,tag,text,cls)=>{
    const e=document.createElement(tag);e.textContent=text||'';
    if(cls)e.className=cls;
    if(tag==='button')e.type='button';
    parent.append(e);return e;
  };
  const top=add(dialog,'header');
  add(top,'strong','问题反馈');
  const ref=context.roundNo?'第 '+context.roundNo+' 局 · 第 '+context.step+' 步':context.page==='replay'?'对局回放':context.page==='sample'?'示例牌局':'';
  add(top,'small',[context.code?'房间 '+context.code:'',ref].filter(Boolean).join(' · '));
  const close=add(top,'button','×');close.setAttribute('aria-label','关闭反馈');
  close.onclick=()=>dialog.close();
  const group=add(dialog,'div',null,'report-kinds');
  let kind=draft?.kind||'bug',busy=false,retry;
  for(const [id,name] of [['bug','游戏异常'],['overlap','界面遮挡'],['audio','音频'],['ui','界面'],['other','其他']]){
    const b=add(group,'button',name);b.setAttribute('aria-pressed',String(kind===id));
    b.onclick=()=>{
      if(busy)return;
      kind=id;
      for(const item of group.children)item.setAttribute('aria-pressed',String(item===b));
    };
  }
  const input=add(dialog,'textarea');
  input.maxLength=500;input.placeholder='遇到了什么问题？当时做了什么操作？';
  input.setAttribute('aria-label','反馈内容');
  const foot=add(dialog,'footer'),status=add(foot,'output'),count=add(foot,'small','0 / 500');
  const send=add(foot,'button','提交反馈','report-send');
  send.disabled=true;
  input.oninput=()=>{
    count.textContent=input.value.length+' / 500';
    send.disabled=busy||!input.value.trim();
  };
  dialog.unsentDraft=()=>!busy&&input.value.trim()?{message:input.value,kind,owner,context:captured.context}:null;
  if(draft){input.value=draft.message;input.oninput();}
  status.setAttribute('aria-live','polite');
  dialog.onkeydown=e=>e.stopPropagation();
  dialog.onclose=()=>dialog.remove();
  send.onclick=async()=>{
    if(busy||!input.value.trim())return;
    const message=input.value.trim();
    const feedbackOwner=localFeedback?window.MJPlayer?.name?.():cachedOwner();
    if(!feedbackOwner||feedbackOwner!==owner){
      status.textContent='请重新登录原账号后提交';return;
    }
    if(!retry||retry.message!==message||retry.kind!==kind){
      const request=Array.from(crypto.getRandomValues(new Uint8Array(16)),n=>n.toString(16).padStart(2,'0')).join('');
      retry={...captured,kind,message,request,feedbackOwner,queued:true};
    }
    if(localFeedback){
      let saved=false;
      try{
        const {feedbackOwner:ignored,...item}=retry;
        saved=window.MJPlayer.saveFeedback(owner,JSON.stringify(item));
      }catch{}
      if(!saved){
        status.classList.add('report-error');
        status.textContent='本机保存失败，请检查存储空间后重试';
        return;
      }
      busy=true;input.readOnly=true;input.blur();count.hidden=true;
      for(const b of group.children)b.disabled=true;
      status.classList.remove('report-error');
      status.textContent='已存本机，联网后自动发送';
      send.textContent='完成';send.onclick=()=>dialog.close();
      resumeLocalReports();
      return;
    }
    let slot=feedbackPrefix(feedbackOwner)+retry.request;
    try{localStorage.setItem(slot,JSON.stringify(retry));}catch{slot=null;}
    busy=true;input.readOnly=true;count.hidden=true;
    for(const b of group.children)b.disabled=true;
    status.classList.remove('report-error');
    status.textContent=slot?'已存本机，联网后自动发送':'提交中…';
    send.disabled=!slot;
    if(slot){send.textContent='完成';send.onclick=()=>dialog.close();}
    try{
      const id=await transmitFeedback(retry,slot);
      status.textContent='已提交 · #'+id;
      send.disabled=false;send.textContent='完成';send.onclick=()=>dialog.close();
      input.blur();
    }catch(e){
      if(slot){
        status.textContent='已存本机，联网后自动发送';
        if(feedbackAccount)feedbackRetryLater();
        return;
      }
      status.classList.add('report-error');
      status.textContent='发送失败，本机也未能保存，请检查网络和存储空间';
      busy=false;input.readOnly=false;send.disabled=false;send.textContent='重试';
      for(const b of group.children)b.disabled=false;
    }
  };
  document.body.append(dialog);dialog.showModal();
  return dialog;
}
