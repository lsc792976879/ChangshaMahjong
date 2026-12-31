import {appCloud,updateMetrics} from './updates.js';

// 清单随客户端发布。下载的内容只作图片使用，不执行远端脚本或 HTML。
export const resourceCatalog=[
  {id:'mood',category:'表情包',name:'牌仔 · 动态版',detail:'8 款动态表情，替换牌仔页的静态效果',
   file:'mood-1.json',bytes:11146,hash:'123f5082d33add5ed74a67a5ec84d26f7d7791269c1b15e836d60015871e06d4'}
];
const packState=new Map(),packTasks=new Map();
let packDB;
function visiblePacks(){
  return globalThis.document?.querySelector?.('dialog[open] .packs-center:not([hidden])');
}

function packStore(mode,run){
  if(!packDB)packDB=new Promise((resolve,reject)=>{
    const req=indexedDB.open('mj-resource-packs',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('packs');
    req.onerror=()=>reject(req.error);
    req.onsuccess=()=>resolve(req.result);
  }).catch(e=>{packDB=null;throw e;});
  return packDB.then(db=>new Promise((resolve,reject)=>{
    const tx=db.transaction('packs',mode);
    const req=run(tx.objectStore('packs'));
    tx.oncomplete=()=>resolve(req.result);
    tx.onabort=()=>reject(tx.error);
  }));
}

export async function checkPack(pack,data){
  if(data.byteLength!==pack.bytes)throw Error('资源不完整，请重试');
  if(!globalThis.crypto?.subtle)throw Error('请通过安全连接下载');
  const digest=await crypto.subtle.digest('SHA-256',data);
  const hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
  if(hash!==pack.hash)throw Error('资源校验失败，请重试');
  const items=JSON.parse(new TextDecoder().decode(data));
  if(!Array.isArray(items)||items.length!==8||items.some(s=>typeof s!=='string'||!s.startsWith('<svg ')))
    throw Error('表情包格式错误');
  return items;
}

function applyPack(pack,record,items){
  const old=packState.get(pack.id);
  if(record){
    const urls=record.enabled?items.map(svg=>URL.createObjectURL(new Blob([svg],{type:'image/svg+xml'}))):[];
    packState.set(pack.id,{record,urls,items});
  }else packState.delete(pack.id);
  for(const url of old?.urls||[])URL.revokeObjectURL(url);
  document.querySelectorAll?.('img[data-mood]').forEach(img=>{
    img.src=moodImage(Number(img.dataset.mood));
  });
}
export function moodImage(i){
  return packState.get('mood')?.urls[i]||'assets/table/tile-mood-'+i+'.svg';
}
let packLoad;
export function restorePacks(){
  if(!packLoad)packLoad=Promise.all(resourceCatalog.map(async pack=>{
    const record=await packStore('readonly',s=>s.get(pack.id));
    if(record?.hash===pack.hash){
      const items=await checkPack(pack,record.data);
      applyPack(pack,record,items);
    }else if(packState.has(pack.id))applyPack(pack,null);
  })).catch(()=>{packLoad=null;});
  return packLoad;
}

// 等待页可以在牌桌 iframe 已预载后下载、停用或删除资源。
globalThis.window?.addEventListener?.('storage',async e=>{
  if(e.key!=='mj.pack.revision'||!packLoad)return;
  await packLoad;
  packLoad=null;
  await restorePacks();
  visiblePacks()?.paint?.();
});

export async function fetchPack(pack,signal,progress){
  const base=location.hostname==='appassets.androidplatform.net'?appCloud:'';
  const response=await fetch(base+'/assets/optional/'+pack.file,{
    credentials:'omit',redirect:'error',cache:'no-store',signal
  });
  if(!response.ok||!response.body)throw Error('暂时无法下载，请重试');
  const stream=response.body.getReader(),data=new Uint8Array(pack.bytes);
  let done=0;
  const start=performance.now();
  while(true){
    const chunk=await stream.read();
    if(chunk.done)break;
    if(done+chunk.value.length>pack.bytes){await stream.cancel();throw Error('资源大小异常');}
    data.set(chunk.value,done);done+=chunk.value.length;
    progress(updateMetrics({done,total:pack.bytes,speed:done*1000/Math.max(1,performance.now()-start)}));
  }
  const items=await checkPack(pack,data.subarray(0,done));
  return {items,record:{data,hash:pack.hash,enabled:true}};
}

// 只允许按需获取已知小表情。断网时继续用静态图，手动停用的包不自动启用。
let nextMoodFetch=0;
export async function autoFetchMood(){
  await restorePacks();
  const pack=resourceCatalog.find(p=>p.id==='mood');
  if(!pack||pack.bytes>65536||packState.has(pack.id)||packTasks.has(pack.id)||Date.now()<nextMoodFetch)return;
  nextMoodFetch=Date.now()+30000;
  await changePack(pack,'download',true);
}

async function changePack(pack,action,silent=false){
  if(packTasks.has(pack.id))return;
  const task={ctrl:new AbortController(),action};
  packTasks.set(pack.id,task);
  const refresh=()=>visiblePacks()?.paint?.();
  refresh();
  let timer;
  try{
    let next=packState.get(pack.id);
    if(action==='download'){
      timer=setTimeout(()=>task.ctrl.abort(),30000);
      next=await fetchPack(pack,task.ctrl.signal,metrics=>{task.metrics=metrics;refresh();});
      if(task.ctrl.signal.aborted)throw Error();
    }else if(action==='delete')next=null;
    else next={...next,record:{...next.record,enabled:!next.record.enabled}};
    task.saving=true;clearTimeout(timer);refresh();
    await packStore('readwrite',s=>next?s.put(next.record,pack.id):s.delete(pack.id));
    applyPack(pack,next?.record,next?.items);
    try{localStorage.setItem('mj.pack.revision',String(Date.now()));}catch{}
  }catch(e){
    const view=visiblePacks();
    if(!silent&&view&&!task.cancelled)view.error=task.saving?'保存失败，请检查可用空间':
      task.ctrl.signal.aborted?'下载超时，请重试':e instanceof TypeError?'下载失败，请检查网络':e.message;
  }finally{clearTimeout(timer);packTasks.delete(pack.id);refresh();}
}

export function showPackCenter(box){
  if(box.paint){box.paint();return;}
  box.innerHTML='<nav aria-label="资源分类"></nav><section></section><div class="pack-note" aria-live="polite"></div>';
  const tabs=box.querySelector('nav'),list=box.querySelector('section'),note=box.querySelector('.pack-note');
  let selected='表情包',confirm=false,loaded=false;
  const button=(where,label,fn,cls='')=>{
    const b=document.createElement('button');b.type='button';b.className=cls;
    b.textContent=label;b.onclick=fn;where.append(b);return b;
  };
  for(const category of ['表情包','角色包','语音包']){
    button(tabs,category,()=>{selected=category;box.error='';confirm=false;box.paint();});
  }
  box.paint=()=>{
    if(box.hidden||!box.isConnected)return;
    for(const tab of tabs.children)tab.setAttribute('aria-pressed',String(tab.textContent===selected));
    list.replaceChildren();note.textContent=box.error||'';
    if(!loaded){list.textContent='正在读取本地资源…';return;}
    if(selected==='语音包'){
      list.innerHTML='<article><i class="pack-audio"></i><div><strong>长沙话 · 女声</strong><small>报牌和动作语音</small></div><b>已内置</b></article>';
      return;
    }
    const packs=resourceCatalog.filter(p=>p.category===selected);
    if(!packs.length){
      list.innerHTML='<div class="pack-empty"><strong>暂无角色包</strong><small>角色立绘 · 头像 · 报牌语音</small></div>';
      return;
    }
    for(const pack of packs){
      const row=document.createElement('article'),value=packState.get(pack.id),task=packTasks.get(pack.id);
      const size=updateMetrics({done:pack.bytes}).amount;
      row.innerHTML='<img alt=""><div><strong></strong><small></small><small></small></div><aside></aside>';
      row.querySelector('img').src=moodImage(0);
      row.querySelector('strong').textContent=pack.name;
      const [description,status]=row.querySelectorAll('small'),actions=row.querySelector('aside');
      description.textContent=pack.detail;
      status.textContent=size+(value?(value.record.enabled?' · 已启用':' · 已停用'):'');
      const run=action=>{box.error='';confirm=false;changePack(pack,action);};
      if(task){
        if(task.saving)status.textContent='正在保存…';
        else{
          const m=task.metrics;
          status.textContent=m?m.percent+'% · '+m.amount+' · '+m.speed:'连接中…';
          const bar=document.createElement('progress');bar.max=100;bar.value=m?.percent||0;
          status.after(bar);
          button(actions,'取消',()=>{task.cancelled=true;task.ctrl.abort();});
        }
      }else if(!value)button(actions,'下载并启用',()=>run('download'),'pack-main');
      else if(confirm===pack.id){
        status.textContent='移除后可重新下载';
        button(actions,'确认移除',()=>run('delete'),'pack-main');
        button(actions,'取消',()=>{confirm=false;box.paint();});
      }else{
        button(actions,value.record.enabled?'停用':'启用',()=>run('toggle'),'pack-main');
        button(actions,'移除',()=>{confirm=pack.id;box.paint();});
      }
      list.append(row);
    }
  };
  box.paint();
  restorePacks().then(()=>{loaded=true;box.paint();});
}
