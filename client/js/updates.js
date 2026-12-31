export const appCloud='https://47.116.162.71';
export function installedBuild(){
  if(typeof window==='undefined'||!window.MJPlayer)return undefined;
  const code=Number(window.MJPlayer.buildCode?.());
  return Number.isSafeInteger(code)&&code>0?code:0;
}
export function updateMode(policy,build){
  if(!Number.isSafeInteger(build)||!Number.isSafeInteger(policy?.latest)||policy.latest<=build||
     !Number.isSafeInteger(policy.minimum)||policy.minimum<0||policy.minimum>policy.latest)return 'none';
  return build<policy.minimum?'required':'optional';
}
export function updateHistory(policy,build){
  return (Array.isArray(policy?.history)?policy.history:[])
    .filter(e=>Number.isSafeInteger(e?.build)&&e.build>build&&e.build<=policy.latest&&Array.isArray(e.items))
    .sort((a,b)=>b.build-a.build);
}
export function updateMetrics({done=0,total=0,speed=0}){
  const bytes=n=>n>=1048576?(n/1048576).toFixed(2)+' MB':n>=1024?(n/1024).toFixed(1)+' KB':n+' B';
  const remaining=Math.max(0,total-done);
  const seconds=speed>0?Math.ceil(remaining/speed):0;
  return {
    percent:total>0?Math.min(100,Math.floor(100*done/total)):0,
    amount:bytes(done)+(total>0?' / '+bytes(total):''),
    speed:speed>0?bytes(speed)+'/s':'测速中…',
    eta:total>0&&seconds?(seconds<60?'约 '+seconds+' 秒':'约 '+Math.floor(seconds/60)+' 分 '+seconds%60+' 秒'):''
  };
}
export function supportsContent(policy,api){
  const base=api?.baseBuild?.();
  return Number.isSafeInteger(base)&&Number.isSafeInteger(policy?.hotBase)&&
    base>=policy.hotBase&&base<policy.latest&&typeof api.fetchContent==='function';
}
function nativeUpdater(dialog,code,hint,actions,download,api,hot=false){
  const el=(tag,parent,cls)=>{
    const node=document.createElement(tag);node.className=cls;parent.append(node);return node;
  };
  const box=document.createElement('section');box.className='update-meter';box.hidden=true;
  hint.before(box);
  const row=el('div',box,'update-row'),caption=el('strong',row,'update-caption'),pct=el('b',row,'update-percent');
  const bar=el('progress',box,'update-progress');bar.max=100;bar.setAttribute('aria-label','下载进度');
  const stats=el('div',box,'update-row'),amount=el('span',stats,'update-amount'),speed=el('strong',stats,'update-rate'),eta=el('span',stats,'update-eta');
  const later=actions.querySelector('button:not(.report-send)');
  const fallback=hot?el('button',actions,''):null;
  if(fallback){
    fallback.textContent='改用安装包';fallback.hidden=true;
    fallback.onclick=()=>{
      clearTimeout(timer);
      document.removeEventListener('visibilitychange',paint);
      fallback.remove();box.remove();
      if(later)later.textContent='稍后提醒';
      nativeUpdater(dialog,code,hint,actions,download,api);
    };
  }
  let timer,action='',auto=false,previous='';
  function paint(){
    if(!dialog.open)return;
    let data;
    try{data=JSON.parse(hot?api.contentStatus(code):api.updateStatus(code));}catch{data={};}
    const {state,allowed,message}=data;
    const live=['download','checking','staging','permission','installing','confirm','external'].includes(state);
    const metrics=updateMetrics(data);
    box.hidden=!state||state==='idle';
    caption.textContent=({download:data.total?'正在下载':'正在连接…',paused:'已暂停',checking:'正在校验安装包',error:'下载未完成',
      ready:'校验通过',permission:'等待安装授权',staging:'正在准备安装',confirm:'等待确认安装',installing:'等待系统安装',external:'等待系统安装',finished:'安装完成'})[state]||'';
    if(data.delta&&state==='download'&&data.total)caption.textContent='正在下载增量更新';
    if(data.delta&&state==='checking')caption.textContent='正在合并并校验安装包';
    if(hot)caption.textContent=({checking:'正在检查游戏文件',download:'正在更新游戏内容',ready:'更新已就绪',error:'更新未完成'})[state]||'';
    if(data.total){bar.value=metrics.percent;pct.textContent=metrics.percent+'%';}
    else{bar.removeAttribute('value');pct.textContent='';}
    bar.hidden=!data.total&&state!=='download';
    amount.textContent=data.done||data.total?metrics.amount:'';
    speed.textContent=state==='download'&&data.total?metrics.speed:'';
    eta.textContent=state==='download'?metrics.eta:'';
    hint.textContent=message||(state==='ready'&&!allowed?'首次更新需允许「长沙麻将」安装应用。':'');
    action=state==='download'?'pause':state==='ready'||state==='confirm'?'install':'get';
    download.disabled=['checking','permission','staging','installing','external','finished'].includes(state);
    download.textContent=({download:'暂停下载',paused:'继续下载',error:data.done?'继续下载':'重新下载',checking:'校验中',
      ready:allowed?(data.alternate?'换方式安装':'立即安装'):'去授权',permission:'等待授权',staging:'准备中',confirm:'确认安装',installing:'安装中',external:'安装中',finished:'已完成'})[state]||'立即更新';
    if(hot){
      hint.textContent=state==='error'?'保留当前版本，可重试下载。':state==='ready'?'重新加载游戏即可生效，无需安装。':'只下载有变化的文件';
      download.textContent=state==='ready'?'立即生效':state==='error'?'重试':'更新中…';
      download.disabled=state!=='ready'&&state!=='error';
      fallback.hidden=state!=='error';
      if(later)later.textContent=state==='ready'?'下次启动生效':state==='error'?'稍后提醒':'后台更新';
      clearTimeout(timer);
      if(live)timer=setTimeout(paint,300);
      return;
    }
    if(later)later.hidden=live;
    if(state==='download')auto=true;
    if(state==='error'||state==='paused')auto=false;
    const prompt=state==='confirm'||(state==='ready'&&allowed&&auto&&!message);
    if(prompt&&!document.hidden&&previous!==state){
      auto=false;api.installUpdate(code);
    }
    if(!document.hidden)previous=state;
    clearTimeout(timer);
    if(live||prompt)timer=setTimeout(paint,300);
  }
  download.onclick=()=>{
    if(hot){
      if(action==='install'){
        if(document.querySelector('iframe,#c')||window.app?.gameApp){hint.textContent='请先返回大厅';return;}
        api.applyContent(code);
      }else if(api.fetchContent(code))paint();
      return;
    }
    if(action==='pause'){api.pauseUpdate(code);auto=false;}
    else if(action==='install'){api.installUpdate(code);auto=false;}
    else{
      if(!api.downloadUpdate(code)){hint.textContent='请稍后重试';return;}
      auto=true;
    }
    download.disabled=true;clearTimeout(timer);timer=setTimeout(paint,150);
  };
  document.addEventListener('visibilitychange',paint);
  dialog.addEventListener('close',()=>{clearTimeout(timer);document.removeEventListener('visibilitychange',paint);});
  paint();
}
let visibleUpdate,checking,hotTimer;
function tableActive(){
  return !!(document.querySelector('iframe.online-table,#c')||window.app?.gameApp);
}
export function showUpdate(policy,manual=false){
  const nativeBuild=installedBuild();
  const installed=nativeBuild??(manual?webBuild():undefined),mode=updateMode(policy,installed);
  if(mode==='none')return;
  const required=mode==='required',code=policy.latest;
  if(visibleUpdate?.code===code&&visibleUpdate.required===required)return;
  if(tableActive()){
    if(required){clearTimeout(hotTimer);hotTimer=setTimeout(()=>showUpdate(policy),1500);}
    return;
  }
  const key='mj.updateLater.'+code;
  if(!required&&!manual){
    if(document.querySelector('iframe.online-table,dialog[open]'))return;
    try{if(Number(localStorage.getItem(key))>Date.now())return;}catch{}
  }
  const api=window.MJPlayer;
  let hot=supportsContent(policy,api);
  if(hot){
    clearTimeout(hotTimer);
    let info=JSON.parse(api.contentStatus(code));
    if(info.state==='idle'){
      hot=api.fetchContent(code);
      info=JSON.parse(api.contentStatus(code));
    }
    // Small optional changes download quietly. Show their notes once ready.
    if(hot&&!manual&&!required&&(info.state==='checking'||(info.state==='download'&&info.total<524288))){
      hotTimer=setTimeout(()=>showUpdate(policy),350);
      return;
    }
  }
  visibleUpdate?.dialog.close();
  const dialog=document.createElement('dialog');
  dialog.className='report-panel update-panel';
  visibleUpdate={dialog,code,required};
  const add=(parent,tag,text,cls)=>{
    const e=document.createElement(tag);e.textContent=text;
    if(cls)e.className=cls;
    parent.append(e);return e;
  };
  const title=required?'更新后继续游戏':hot?'游戏内容更新':'发现新版本';
  dialog.setAttribute('aria-label',title);
  const header=add(dialog,'header','');
  add(header,'strong',title);
  add(header,'small',(installed?'v0.5.'+installed+' → ':'')+'v0.5.'+code);
  if(required)add(dialog,'div',hot||nativeBuild===undefined?'本次更新涉及玩法，更新后即可继续。':'本次更新涉及玩法，安装新版后才能继续。','update-required');
  const notes=add(dialog,'section','','update-history');
  notes.setAttribute('aria-label','更新公告');notes.tabIndex=0;
  const changes=updateHistory(policy,installed);
  for(const entry of changes){
    add(notes,'h3','v0.5.'+entry.build);
    const list=add(notes,'ul','');
    for(const line of entry.items)add(list,'li',line);
  }
  if(!changes.length)add(notes,'p',policy.notes||'请下载新版长沙麻将。');
  const link=appCloud+'/changsha-'+code+'.apk';
  const hint=add(dialog,'output','');
  const actions=add(dialog,'footer','');
  if(!required){
    add(actions,'button','稍后提醒').onclick=()=>{
      try{localStorage.setItem(key,String(Date.now()+86400000));}catch{}
      dialog.close();
    };
  }
  const download=add(actions,'button','立即更新','report-send');
  const native=typeof api?.updateStatus==='function';
  if(nativeBuild===undefined){
    download.textContent='刷新更新';
    download.onclick=()=>{if(!tableActive())location.reload();};
  }else if(!native)download.onclick=async()=>{
    if(window.MJPlayer.downloadUpdate?.(code)){
      hint.textContent='下载完成后，请点击安装，再重新打开游戏。';
      return;
    }
    try{
      await navigator.clipboard.writeText(link);
      hint.textContent='下载链接已复制，请在浏览器中粘贴打开。';
    }catch{hint.textContent='请在浏览器打开 '+link;}
  };
  dialog.oncancel=e=>{if(required)e.preventDefault();};
  dialog.onclose=()=>{dialog.remove();if(visibleUpdate?.dialog===dialog)visibleUpdate=null;};
  document.body.append(dialog);dialog.showModal();
  if(native)nativeUpdater(dialog,code,hint,actions,download,api,hot);
}
function webBuild(){
  const meta=document.head?.querySelector('meta[name="mj-build"]')?.content;
  return Number(meta?.split('.').pop()||location.pathname?.match(/\/table-v(\d+)\//)?.[1]||0);
}
function versionPolicy(){
  if(checking)return checking;
  const url=location.hostname==='appassets.androidplatform.net'?appCloud+'/app-version.json':'/app-version.json';
  checking=fetch(url,{cache:'no-store',credentials:'omit',signal:AbortSignal.timeout(6500)})
    .then(async r=>{
      if(!r.ok)throw Error('version request');
      const p=await r.json();
      if(!Number.isSafeInteger(p?.latest)||!Number.isSafeInteger(p.minimum)||p.latest<1||
          p.minimum<0||p.minimum>p.latest)throw Error('invalid version');
      return p;
    }).finally(()=>{checking=null;});
  return checking;
}
export function checkUpdate(){
  if(installedBuild()===undefined||checking||document.hidden)return;
  return versionPolicy().then(policy=>showUpdate(policy)).catch(()=>{});
}
function updateNotice(message,current){
  const box=document.createElement('dialog');
  box.className='report-panel update-panel update-notice';
  box.setAttribute('aria-label','检测更新');
  const header=document.createElement('header'),title=document.createElement('strong'),version=document.createElement('small');
  title.textContent='检测更新';version.textContent=current?'当前 v0.5.'+current:'网页版';
  header.append(title,version);
  const result=document.createElement('p'),footer=document.createElement('footer'),close=document.createElement('button');
  result.textContent=message;close.textContent='知道了';close.className='report-send';
  close.onclick=()=>box.close();box.onclose=()=>box.remove();
  footer.append(close);box.append(header,result,footer);document.body.append(box);box.showModal();
  return box;
}
export function updateButton(panel,inRoom=false){
  let notice,check=0;
  const b=document.createElement('button');
  b.closeForSettlement=()=>{
    check++;
    if(notice?.open)notice.close();
  };
  b.type='button';b.className='update-entry';b.textContent='检测更新';
  b.onclick=async()=>{
    if(b.disabled)return;
    const ticket=++check;
    b.disabled=true;b.textContent='检测中…';
    const current=installedBuild()??webBuild();
    try{
      const policy=await versionPolicy();
      if(ticket!==check||!panel.open||!b.isConnected||visibleUpdate?.dialog.open)return;
      if(current>=policy.latest)notice=updateNotice('已是最新版本',current);
      else if(inRoom||tableActive())notice=updateNotice('发现新版本 v0.5.'+policy.latest+'，请返回首页后更新。',current);
      else showUpdate(policy,true);
    }catch{
      if(ticket===check&&panel.open&&b.isConnected)notice=updateNotice('检测失败，请检查网络后重试。',current);
    }finally{b.disabled=false;b.textContent='检测更新';}
  };
  return b;
}
export function watchUpdates(){
  if(installedBuild()===undefined)return;
  checkUpdate();
  document.addEventListener('visibilitychange',checkUpdate);
  setInterval(checkUpdate,300000);
}
