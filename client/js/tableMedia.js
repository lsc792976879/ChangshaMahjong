import {gameConfirm,decorateChoice} from './sound.js';
import {moodImage,restorePacks,autoFetchMood} from './resourcePacks.js';
import {gameRequest,serverMode} from './store.js';
import {TILE_NAMES,announce,setClip} from './sound.js';

export const PHRASES=['快点咯，等得花儿都谢哒！','莫急，容我想一哈。','手气蛮好咧！','要得，要得！','冒得事，再来一盘。','这手牌有点味！','不好意思，久等哒。','谢谢你咯！'];
export const TABLE_PACKS=[
  ['ablobfoxbongo','快点咯'],['ablobfoxloading','我想想'],['ablobfoxhyperwhaaaat','这也能胡？'],['blobfoxsmug','拿捏了'],
  ['blobfoxcry','又是我'],['ablobfoxhyperthinking','不对劲'],['blobfoxcheer','漂亮！'],['blobfoxcrylaugh','笑死我了'],
  ['abunhdhappyhop','好手气'],['abunhdcry','放过我吧'],['bunhdpeek','偷看一眼'],['bunhdthink','碰不碰呢'],
  ['bunhdsmug','稳了'],['abunhdhop','再来一局'],['bunhdsleep','等睡着了'],['bunhdheart','谢谢老板']
].map(([file,caption])=>({src:'assets/stickers/'+file+'.png',caption}));
TABLE_PACKS.push(...['借点手气','让我算算','好险啊','我裂开了','这也行？','谢啦','包在我身上','再搓一圈'].map(
  (caption,i)=>({caption,get src(){return moodImage(i);}})));
if(typeof window!=='undefined'&&globalThis.indexedDB)restorePacks();
export function emojiPack(index){
  if(index>=16&&index<24&&moodImage(index-16).startsWith('blob:'))return 'mood';
}
export function showEmoji(index,pack,seat,show){
  const sticker=TABLE_PACKS[index];
  if(!Number.isInteger(index)||!sticker)return;
  const mood=index>=16&&index<24?index-16:undefined;
  // 气泡的生命周期从收到消息时开始，下载完成只替换图片。
  show(sticker.caption,seat,sticker.src,mood);
  if(mood!==undefined&&pack==='mood')void autoFetchMood();
}
const albumPage=TABLE_PACKS.length/8;
const stickerTabs=[
  ['小狐狸',TABLE_PACKS[6].src],
  ['蹦蹦兔',TABLE_PACKS[15].src],
  ['牌仔',TABLE_PACKS[22].src],
  ['自定义','assets/table/sticker-album.svg']
];
let stickerPage=0;
const clips=[...PHRASES,...TILE_NAMES.slice(0,27),'吃','碰','补','杠','抢杠','中途四喜','胡了','自摸'];
let dbPromise;
function mediaStore(mode,run){
  dbPromise??=new Promise((resolve,reject)=>{
    const req=indexedDB.open('mj-media',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('assets');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  return dbPromise.then(db=>new Promise((resolve,reject)=>{
    const tx=db.transaction('assets',mode);
    const result=run(tx.objectStore('assets'));
    tx.oncomplete=()=>resolve(result?.result);
    tx.onabort=()=>reject(tx.error);
  }));
}
const stickers=new Map(),recorded=new Set();
const ready=mediaStore('readonly',s=>s.getAllKeys()).then(keys=>Promise.all(keys.map(async key=>{
  const data=await mediaStore('readonly',s=>s.get(key));
  if(key.startsWith('img:'))stickers.set(key,data);
  else if(data){recorded.add(key);setClip(key,data);}
}))).then(()=>true,()=>false);

async function thumbnail(file){
  if(!/^image\/(jpeg|png|webp|gif)$/i.test(file.type)||file.size>12*1024*1024)throw Error('请选择 12 MB 内的 JPG、PNG、WebP 或 GIF');
  let img;
  if(typeof createImageBitmap==='function')img=await createImageBitmap(file);
  else{
    const src=URL.createObjectURL(file);
    try{img=new Image();img.src=src;await img.decode();}
    finally{URL.revokeObjectURL(src);}
  }
  const canvas=document.createElement('canvas');
  const ratio=Math.min(1,160/Math.max(img.width,img.height));
  canvas.width=Math.max(1,Math.round(img.width*ratio));canvas.height=Math.max(1,Math.round(img.height*ratio));
  canvas.getContext('2d').drawImage(img,0,0,canvas.width,canvas.height);
  img.close?.();
  const value=canvas.toDataURL('image/webp',.8);
  if(value.length>60000)throw Error('缩略图过大，请换一张');
  return value;
}
function choose(accept,multiple,run,notice){
  const input=document.createElement('input');
  input.type='file';input.accept=accept;input.multiple=multiple;
  input.hidden=true;
  document.body.append(input);
  input.oncancel=()=>input.remove();
  input.onchange=async()=>{
    const files=[...input.files];
    input.remove();
    if(!files.length)return;
    try{
      if(!await ready&&!serverMode)throw Error('当前浏览器无法保存媒体');
      await run(files);
    }catch(err){notice(err.message||'文件读取失败');}
  };
  try{input.click();}catch{input.remove();notice('无法打开文件选择器，请在浏览器中打开游戏');}
}
export function showMedia(pop,kind,send,notice){
  let managing=false;
  const share=(op,extra={})=>gameRequest({t:'community',op,...extra});
  let container=pop;
  function btn(label,click,wide=false){
    const b=document.createElement('button');b.type='button';b.textContent=label;
    if(wide)b.className='wide';
    b.onclick=click;container.append(b);return b;
  }
  function header(title){
    pop.replaceChildren();
    const h=document.createElement('strong');h.textContent=title;
    pop.append(h);btn('×',()=>pop.classList.remove('show')).ariaLabel='关闭';
  }
  function voices(){
    header('快捷短句');
    container=document.createElement('div');
    container.className='phrase-list';
    pop.append(container);
    PHRASES.forEach((s,i)=>btn(s,()=>send('voice',i),true));
  }
  function manageAudio(){
    header('本地录音 · 仅自己可听');
    const sel=document.createElement('select');
    for(const text of clips)sel.add(new Option(text,text));
    pop.append(sel);
    const refreshSelection=decorateChoice(sel);
    function update(){sel.selectedOptions[0].textContent=sel.value+(recorded.has(sel.value)?' ✓':'');refreshSelection?.();}
    for(const opt of sel.options)if(recorded.has(opt.value))opt.textContent+=' ✓';
    btn('导入录音',()=>choose('audio/*',false,async ([f])=>{
      if(!f.type.startsWith('audio/')||f.size>2*1024*1024)throw Error('请选择 2 MB 内的音频');
      const key=sel.value,url=URL.createObjectURL(f);
      try{
        const test=new Audio(url);
        await new Promise((ok,no)=>{test.onloadedmetadata=ok;test.onerror=()=>no(Error('无法播放这种格式'));});
        if(!(test.duration>0&&test.duration<=12))throw Error('录音请控制在 12 秒以内');
      }finally{URL.revokeObjectURL(url);}
      await mediaStore('readwrite',s=>s.put(f,key));setClip(key,f);recorded.add(key);sel.value=key;update();notice('录音已保存');
    },notice));
    btn('试听',()=>announce(sel.value,{force:true,preview:true}));
    btn('恢复默认',async()=>{
      const key=sel.value;
      try{await mediaStore('readwrite',s=>s.delete(key));recorded.delete(key);setClip(key,null);sel.value=key;update();}
      catch{notice('无法删除录音');}
    });
    btn('返回',voices);
  }
  function gallery(){
    pop.replaceChildren();pop.scrollTop=0;
    const bar=document.createElement('div');bar.className='pack-tabs';pop.append(bar);container=bar;
    // 快捷语音、表情和下一轮操作复用同一块面板。只允许当前这次打开的页面提交异步回调。
    const active=()=>pop.children[0]===bar&&pop.classList.contains('show');
    stickerTabs.forEach(([name,src],i)=>{
      const tab=btn('',()=>{stickerPage=i;managing=false;gallery();});
      const icon=new Image();icon.alt='';icon.src=i===2?moodImage(6):src;icon.draggable=false;
      if(i===2)icon.setAttribute?.('data-mood','6');
      tab.append(icon);
      tab.setAttribute('aria-label',name);
      tab.setAttribute('aria-pressed',String(i===stickerPage));
    });
    btn('×',()=>pop.classList.remove('show')).ariaLabel='关闭';
    if(stickerPage<albumPage){
      const grid=document.createElement('div');grid.className='pack-grid';pop.append(grid);container=grid;
      const start=stickerPage*8;
      for(let i=start;i<start+8;i++){
        const {src,caption}=TABLE_PACKS[i],b=btn('',()=>send('emoji',i));
        const img=new Image();img.src=src;img.alt='';
        if(i>=16)img.setAttribute?.('data-mood',String(i-16));
        b.title=caption;b.setAttribute('aria-label',caption);b.append(img,document.createTextNode(caption));
      }
      return;
    }
    const tools=document.createElement('div');tools.className='pack-tools';pop.append(tools);container=tools;
    const upload=btn(serverMode?'相册 · 公开上传':'＋ 相册',()=>choose('image/jpeg,image/png,image/webp,image/gif',true,async files=>{
      if(!active()||upload.disabled)return;
      upload.disabled=true;
      try{
        let n=0;
        for(const f of files){
          upload.textContent=(serverMode?'上传中 ':'导入中 ')+(++n)+' / '+files.length;
          if(serverMode){await share('shareSticker',{image:await thumbnail(f)});continue;}
          if(stickers.size>=24)throw Error('最多保存 24 张表情');
          const data=await thumbnail(f),key='img:'+Date.now()+'-'+Math.random();
          await mediaStore('readwrite',s=>s.put(data,key));stickers.set(key,data);
        }
      }finally{if(active()){managing=false;gallery();}}
    },notice));
    upload.className='album-add';
    const manage=btn(managing?'完成':'管理',()=>{managing=!managing;gallery();});
    manage.className='album-edit';manage.setAttribute('aria-pressed',String(managing));
    const grid=document.createElement('div');grid.className='pack-grid';pop.append(grid);container=grid;
    const tip=document.createElement('small');
    tip.setAttribute('role','status');
    tip.textContent=serverMode?'正在加载公共表情…':stickers.size?'本机表情':'从相册添加第一张表情';
    grid.append(tip);
    let busy=false;
    if(serverMode)share('stickers').then(({items})=>{
      if(!active())return;
      tip.textContent=managing?(items.some(i=>i.mine)?'我上传的表情':'还没有上传表情'):
        (items.length?'公共表情 · 所有玩家可见':'暂无公共表情 · 上传后所有玩家可见');
      let anchor=tip;
      for(const item of items){
        if(managing&&!item.mine)continue;
        const b=btn('',async()=>{
          if(busy||!active())return;
          busy=true;
          b.setAttribute('aria-busy','true');
          try{
            if(managing){
              if(!await gameConfirm('删除这张公共表情？')||!active())return;
              await share('deleteSticker',{url:item.url});
              if(active())gallery();
              return;
            }
            if(!/^\/media\/[a-f0-9]{32}$/.test(item.url))throw Error('表情已移除');
            send('sticker',0,item.url);
          }catch(e){if(active())notice(e.message);}
          finally{busy=false;b.setAttribute('aria-busy','false');}
        });
        if(managing){b.dataset.tool='remove';b.setAttribute('aria-label','删除我的公共表情');}
        const img=new Image();img.src=item.url;img.alt=item.mine?'我上传的表情':'公共表情';img.loading='lazy';b.append(img);
        anchor.after(b);anchor=b;
      }
    }).catch(()=>{
      if(!active())return;
      tip.textContent='加载失败 ';
      const retry=document.createElement('button');retry.textContent='重试';retry.onclick=gallery;tip.append(retry);
    });
    if(stickers.size&&serverMode){
      const local=document.createElement('small');local.textContent=managing?'本机表情 · 选择后可公开':'本机表情';grid.append(local);
    }
    for(const [key,data] of stickers){
      const el=btn('',async()=>{
        if(!active()||busy)return;
        if(!managing)return send('sticker',0,data);
        if(serverMode&&await gameConfirm('将此表情分享到公共表情库？','公开分享')){
          try{if(active()){await share('shareSticker',{image:data});if(active())gallery();}}catch(e){notice(e.message);}return;
        }
        if(serverMode)return;
        if(!await gameConfirm('删除本机表情？')||!active())return;
        try{await mediaStore('readwrite',s=>s.delete(key));stickers.delete(key);if(active())gallery();}
        catch{notice('无法删除表情');}
      });
      if(managing){
        el.dataset.tool=serverMode?'publish':'remove';
        el.setAttribute('aria-label',serverMode?'公开分享此表情':'删除本机表情');
      }
      const img=new Image();img.src=data;img.alt='相册表情';el.append(img);
    }
  }
  pop.classList.add('show');pop.dataset.kind=kind;
  if(kind==='voice')voices();else gallery();
}
