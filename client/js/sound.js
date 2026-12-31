import {showPackCenter} from './resourcePacks.js';
// CC0 samples, see assets/audio/button-sources.txt and kenney.txt.
let enabled=true,fxContext;
const sharedLevels=['effects','call','music','voice','denoise','enabled','gentle','showWall','tidyRiver','largeText','large_showWall','large_gentle','large_tidyRiver'];
function nativeLevel(name){
  return sharedLevels.includes(name)?globalThis.window?.MJPlayer?.level?.(name):undefined;
}
function storeLevel(name,value){
  if(sharedLevels.includes(name))globalThis.window?.MJPlayer?.saveLevel?.(name,Math.round(value*100));
}
export function audioLevel(name,initial=0){
  try{
    const saved=nativeLevel(name);
    if(saved>=0&&saved<=100)return saved/100;
    const v=localStorage.getItem('mj.audio.'+name);
    if(v!==null&&Number.isFinite(+v))return Math.max(0,Math.min(1,+v));
  }catch{}
  return initial;
}
export function saveLevel(name,value){
  storeLevel(name,value);
  try{localStorage.setItem('mj.audio.'+name,String(value));}catch{}
  if(name==='voice'&&phraseAudio)phraseAudio.volume=value;
  if(name==='music'&&document.querySelector('.mix-dock')){
    setBGM(value>0);
  }else if(name==='call'){
    if(talking)talking.volume=value;
    if(!value)resetCalls();
  }
}

// Large print has its own display preferences. Switching back leaves the regular table untouched.
export function largePrint(){return audioLevel('largeText',0)>0;}
export function displayKey(key){return largePrint()?'large_'+key:key;}
export function displayOption(key){
  const large=largePrint();
  return audioLevel(large?'large_'+key:key,Number(large?key!=='showWall':key==='showWall'))>0;
}
function applyLargePrint(){
  const active=largePrint();
  if(typeof document==='undefined')return;
  document.documentElement?.classList.toggle('large-text',active);
  document.documentElement?.classList.toggle('gentle-motion',displayOption('gentle'));
  for(const b of document.querySelectorAll?.('.text-size-entry')||[]){
    b.setAttribute('aria-pressed',String(active));
    b.textContent='大字模式 · '+(active?'开':'关');
  }
}
export function largeTextButton(onChange){
  const b=document.createElement('button');
  b.type='button';b.className='text-size-entry';
  b.setAttribute('aria-pressed',String(largePrint()));
  b.textContent='大字模式 · '+(largePrint()?'开':'关');
  b.onclick=()=>{
    const enabled=!largePrint();
    if(enabled)saveLevel('large_showWall',0);
    saveLevel('largeText',Number(enabled));
    applyLargePrint();
    onChange?.();
  };
  return b;
}
applyLargePrint();
globalThis.window?.addEventListener?.('storage',e=>{
  if(['mj.audio.largeText','mj.audio.gentle','mj.audio.large_gentle'].includes(e.key)){
    applyLargePrint();
    for(const pages of document.querySelectorAll?.('.settings-pages')||[])pages.refreshDisplay?.();
  }
});
const fxFiles={button:'ui-D2',tile:'kenney-click-001'};
const fxGain={button:.115,tile:.26};
let buttonSeq=0,lastTap=-Infinity;
const fxData=new Map(),fxBuffers=new Map();
try{
  const saved=nativeLevel('enabled');
  enabled=saved>=0?saved>0:localStorage.getItem('mj-sound')!=='off';
}catch{}
export function soundEnabled(){return enabled;}
export function setSoundEnabled(on){
  enabled=!!on;
  storeLevel('enabled',Number(enabled));
  if(enabled&&!audioLevel('effects',1))saveLevel('effects',1);
  try{localStorage.setItem('mj-sound',on?'on':'off');}catch{}
  if(enabled){enableClicks();tableFx('tick');}
}
function warmFx(){
  if(typeof fetch!=='function')return;
  for(const name of new Set(Object.values(fxFiles))){
    if(fxData.has(name))continue;
    fxData.set(name,fetch('assets/audio/'+name+'.wav')
      .then(r=>{if(!r.ok)throw Error();return r.arrayBuffer();})
      .catch(()=>{fxData.delete(name);return null;}));
  }
}
function enableClicks(){
  if(!enabled)return;
  try{
    fxContext??=new (window.AudioContext||window.webkitAudioContext)();
    if(fxContext.state==='suspended')fxContext.resume().catch(()=>{});
    warmFx();
  }catch{}
}
export function tableFx(kind){
  if(!enabled||!fxContext)return;
  const ui=kind!=='tile'&&kind!=='impact',id=ui?'button':'tile';
  const ctx=fxContext,name=fxFiles[id],start=performance.now();
  if(ui&&start-lastTap<85)return;
  if(ui){lastTap=start;buttonSeq++;}
  const seq=buttonSeq;
  if(!fxData.has(name))return;
  if(!fxBuffers.has(name))fxBuffers.set(name,fxData.get(name).then(bytes=>{
    if(!bytes)throw Error();
    return ctx.decodeAudioData(bytes);
  }).catch(()=>{fxBuffers.delete(name);fxData.delete(name);return null;}));
  fxBuffers.get(name).then(buffer=>{
    if(!enabled||!buffer||(ui&&seq!==buttonSeq)||performance.now()-start>(ui?120:250))return;
    const src=ctx.createBufferSource(),gain=ctx.createGain();
    src.buffer=buffer;
    if(kind==='impact'){src.playbackRate.value=1.18;gain.gain.value=.16*audioLevel('effects',1);}
    else gain.gain.value=fxGain[id]*audioLevel('effects',1)*(kind==='tick'?.78:1);
    src.connect(gain);gain.connect(ctx.destination);src.start();
  }).catch(()=>{});
}
if(typeof document!=='undefined'&&document.addEventListener){
  if(enabled&&typeof window!=='undefined'&&window.location)warmFx();
  const control=e=>e.target?.closest?.('button:enabled,a.join-link,[role="button"]:not([aria-disabled="true"]),.qi');
  const pulses=new WeakMap();
  function pulse(el){
    if(!el?.animate)return;
    pulses.get(el)?.cancel();
    const reduced=document.documentElement?.classList?.contains?.('gentle-motion')||window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches;
    const frames=reduced?[{opacity:.76},{opacity:1}]:[
      {scale:'1',filter:'brightness(1)'},{scale:'.94',filter:'brightness(.91)',offset:.25},
      {scale:'1.025',filter:'brightness(1.12)',offset:.66},{scale:'1',filter:'brightness(1)'}];
    pulses.set(el,el.animate(frames,{duration:reduced?90:205,easing:'ease-out'}));
  }
  document.addEventListener('pointerdown',e=>{
    if(e.button!==0)return;
    enableClicks();
    pulse(control(e));
  },true);
  document.addEventListener('click',e=>{
    const el=control(e);
    if(!el)return;
    if(!e.detail)pulse(el);
    enableClicks();
    tableFx('click');
  },true);
  document.addEventListener('change',e=>{
    if(!e.target?.matches?.('input[type=checkbox],input[type=radio],select'))return;
    pulse(e.target.closest('label')||e.target);enableClicks();tableFx('tick');
  },true);
  const notice=message=>{
    const note=document.createElement('div');
    note.className='mj-notice';note.textContent=message;note.setAttribute('role','status');
    (document.querySelector('dialog[open]')||document.body).append(note);
    setTimeout(()=>note.remove(),3200);
  };
  window.addEventListener('mj-picker-unavailable',()=>notice('没有可用的相册，请检查图片应用'));
  window.addEventListener('storage',e=>{if(e.key==='mj-sound')enabled=e.newValue!=='off';});
}
const BGM_SRC='assets/audio/river.mp3';
const localClips=new Map();
let talking=null;
export function setClip(text,blob){
  if(localClips.has(text))URL.revokeObjectURL(localClips.get(text));
  if(blob)localClips.set(text,URL.createObjectURL(blob));
  else localClips.delete(text);
}
// ---- 背景音乐 ----
let bgm = null;
let kongDrums=null;
let bgmOn = false;
let musicFactor=1,musicTarget=1,fadeTimer;
function applyMusicGain(){
  const v=audioLevel('music',.19)*musicFactor;
  if(bgm)bgm.volume=v;
  if(kongDrums)kongDrums.volume=v;
}
export function kongMusic(play){
  if(!play){kongDrums?.pause();return;}
  if(!bgmOn||bgm?.paused||document.hidden)return;
  if(!kongDrums)kongDrums=new Audio('assets/audio/kong.mp3');
  if(!kongDrums.paused)return;
  kongDrums.currentTime=0;
  applyMusicGain();
  kongDrums.play()?.catch(()=>{});
}
export function duckMusic(active){
  const target=active ? .32 : 1;
  if(musicTarget===target)return;
  musicTarget=target;clearInterval(fadeTimer);
  if(!bgm||!bgmOn){musicFactor=target;return;}
  const from=musicFactor,start=performance.now();
  fadeTimer=setInterval(()=>{
    const t=Math.min(1,(performance.now()-start)/(active?150:600));
    musicFactor=from+(target-from)*t;
    applyMusicGain();
    if(t===1)clearInterval(fadeTimer);
  },30);
}

export function setBGM(on) {
  bgmOn = !!on && audioLevel('music',.19)>0;
  if (!bgmOn) {
    kongMusic(false);
    try { bgm && bgm.pause(); } catch (e) { /* ignore */ }
    return;
  }
  if (!bgm) {
    try {
      bgm = new Audio(BGM_SRC);
      bgm.loop = true;
      bgm.volume = audioLevel('music',.19)*musicFactor;
      bgm.preload = 'auto';
    } catch (e) { bgm = null; return; }
  }
  if (bgmOn) {
    applyMusicGain();
    if(!bgm.paused)return;
    const p = bgm.play();
    if (p && p.catch) p.catch(() => {});
  } else {
    bgm.pause();
  }
}

export function bgmState() { return bgmOn; }

// ---- 语音播报（游戏内只用豆包音频，个人录音限手动试听） ----
const NUMS = ['一', '二', '三', '四', '五', '六', '七', '八', '九'];
export const TILE_NAMES = (() => {
  const out = [];
  for (let i = 0; i < 9; i++) out.push(NUMS[i] + '万');
  for (let i = 0; i < 9; i++) out.push(NUMS[i] + '筒');
  for (let i = 0; i < 9; i++) out.push(NUMS[i] + '条');
  out.push('红中', '发财', '白板', '东', '南', '西', '北');
  return out;
})();

const callNames=[...TILE_NAMES.slice(0,27),'吃','碰','杠','补','不要','胡了','自摸'];
export function callSource(text){
  if(text==='胡哒'||text==='抢杠')return 'assets/audio/calls/cs/hu-da.mp3';
  const id=callNames.indexOf(text);
  return id<0?null:'assets/audio/calls/cs/'+id+'.mp3';
}
export function callAction(e){
  if(e.ev==='win')return e.from!=null?'胡哒':'自摸';
  if(e.ev==='an_gang')return '胡哒'; // 中途四喜结算抓鸟，无开杠取墩
  if(e.ev==='continue_gang')return '杠';
  if(['declare','claim','reveal_claim'].includes(e.ev))
    return ({chi:'吃',peng:'碰',bu:'补',gang:'杠',kai_gang:'杠'})[e.kind];
}
// One snapshot can contain several discards and claims. Never coalesce them,
// even when two consecutive players discard identical tiles.
const callQueue=[];
let callWatchdog,previewing=false;
export function callsPending(){
  return !!(talking&&!previewing)||callQueue.length>0;
}
export function resetCalls(){
  callQueue.length=0;
  clearTimeout(callWatchdog);
  const clip=talking;
  talking=null;previewing=false;
  clip?.pause();
}
if(typeof document!=='undefined'){
  document.addEventListener?.('visibilitychange',()=>{if(document.hidden)resetCalls();});
  globalThis.window?.addEventListener?.('pagehide',resetCalls);
}
function playNextCall(){
  if(talking||!callQueue.length)return;
  const entry=callQueue.shift();
  const {text,src,preview}=entry;
  const volume=audioLevel('call',.55);
  if(document.hidden||(!preview&&!volume))return resetCalls();
  let clip;
  const finish=()=>{
    if(talking!==clip)return;
    clearTimeout(callWatchdog);
    talking=null;previewing=false;
    playNextCall();
  };
  const fail=()=>{
    if(talking!==clip)return;
    if(!preview&&!entry.retried){
      entry.retried=true;
      callQueue.unshift(entry);
    }
    clip.pause();
    finish();
  };
  try{
    clip=new Audio(src);
    talking=clip;previewing=preview;
    clip.volume=volume||.6;
    if(text==='杠'&&!src.startsWith('blob:')){
      clip.preservesPitch=false;
      clip.playbackRate=1.03;
    }
    clip.onended=finish;
    clip.onerror=fail;
    // Only time out a stalled decoder. Never cut off a clip that is playing.
    let position=0;
    const checkProgress=()=>{
      if(talking!==clip)return;
      if(clip.ended)return finish();
      if(!(clip.currentTime>position))return fail();
      position=clip.currentTime;
      callWatchdog=setTimeout(checkProgress,3000);
    };
    callWatchdog=setTimeout(checkProgress,3000);
    clip.play()?.catch(fail);
  }catch{
    if(clip)fail();
    else queueMicrotask(playNextCall);
  }
}
export function announce(text,{preview=false}={}){
  if(document.hidden||(!preview&&!audioLevel('call',.55)))return;
  const src=(preview&&localClips.get(text))||callSource(text);
  if(!src)return;
  if(previewing)resetCalls();
  if(preview&&talking)return;
  callQueue.push({text,src,preview});
  playNextCall();
}
let phraseAudio;
export function playPhrase(index,line){
  const level=audioLevel('voice',.85);
  if(!level||document.hidden||!Number.isInteger(index)||index<0||index>7)return;
  phraseAudio?.pause();
  const clip=phraseAudio=new Audio('assets/audio/quick/'+index+'.mp3');
  clip.volume=level;
  // 保留文字气泡，不使用系统朗读补音。
  clip.play().catch(()=>{});
}

export function announceTile(t) {
  if (t == null || t < 0 || t >= TILE_NAMES.length) return;
  announce(TILE_NAMES[t]);
}

function addVolumeNode(parent,tag,text){
  const el=document.createElement(tag);
  if(text)el.textContent=text;
  parent.append(el);return el;
}
export function volumeSlider(parent,title,key,def,fn){
    const line=addVolumeNode(parent,'label'),name=addVolumeNode(line,'span',title);
    const field=addVolumeNode(line,'input'),out=addVolumeNode(line,'output');
    field.type='range';field.min=0;field.max=100;field.value=Math.round(audioLevel(key,def)*100);
    const show=()=>out.textContent=field.value+'%';
    field.oninput=()=>{show();saveLevel(key,+field.value/100);fn?.(+field.value/100);};
    show();return {name,field,sync(){field.value=Math.round(audioLevel(key,def)*100);show();}};
  }

// 共用同一层导航，保留音频控件实例，切页不重建房间语音。
export function settingsPages(audio,{game,account,onDisplay}={}){
  const pages=document.createElement('div');pages.className='settings-pages';
  const nav=addVolumeNode(pages,'nav');nav.className='settings-menu';nav.setAttribute('aria-label','设置分类');
  const content=addVolumeNode(pages,'div');content.className='settings-content';
  const display=document.createElement('section');display.className='display-options';
  const downloads=document.createElement('div');downloads.className='packs-center';
  const entries=[];
  function entry(name,cls,view){
    const button=addVolumeNode(nav,'button',name);
    button.type='button';button.className=cls;
    button.onclick=()=>pages.select(view);
    view.setAttribute('aria-label',name);
    content.append(view);entries.push({button,view});
  }
  if(game)entry('对局设置','match-entry',game);
  entry('画面设置','visual-entry',display);
  entry('音频设置','sound-entry',audio);
  entry('下载中心','packs-entry',downloads);
  if(account)entry('账号设置','account-entry',account);
  pages.select=(target=entries[0].view)=>{
    for(const {button,view} of entries){
      button.setAttribute('aria-pressed',String(view===target));
      view.hidden=view!==target;
    }
    content.scrollTop=0;
    if(target===downloads)showPackCenter(downloads);
  };
  display.append(largeTextButton(()=>{paint();onDisplay?.();}));
  const gentle=addVolumeNode(display,'button');gentle.type='button';
  function paint(){
    const reduced=displayOption('gentle');
    document.documentElement?.classList.toggle('gentle-motion',reduced);
    gentle.setAttribute('aria-pressed',String(reduced));
    gentle.textContent='弱化互动动画 · '+(reduced?'开':'关');
  }
  gentle.onclick=()=>{saveLevel(displayKey('gentle'),Number(!displayOption('gentle')));paint();};
  pages.refreshDisplay=()=>{paint();onDisplay?.();};
  paint();pages.select();
  return pages;
}

export function volumeControls(game,onVoice){
  const heading=addVolumeNode(game,'h3','游戏声音');
  const credit=addVolumeNode(heading,'small','游戏语音由豆包 AI 合成');
  credit.setAttribute('style','margin-left:1em;font-weight:400;font-size:.74em');
  const effects=volumeSlider(game,'游戏音效','effects',1,v=>{if(!!v!==soundEnabled())setSoundEnabled(!!v);});
  if(!soundEnabled()){effects.field.value=0;effects.field.nextSibling.textContent='0%';}
  volumeSlider(game,'报牌','call',.55).field.onchange=e=>{
    if(+e.target.value)announce('一万',{preview:true});
  };
  const row=addVolumeNode(game,'div');
  row.setAttribute('style','display:flex;align-items:center;gap:8px;margin:4px 0;font-size:13px');
  addVolumeNode(row,'span','长沙话 · 女声');
  const demo=addVolumeNode(row,'button','试听');
  demo.type='button';demo.setAttribute('style','padding:5px 8px;font-size:13px;min-width:0');
  demo.onclick=()=>announce('五筒',{force:true,preview:true});
  volumeSlider(game,'背景音乐','music',.19);
  effects.field.onchange=()=>{enableClicks();tableFx('click');};
  return volumeSlider(game,'语音音量','voice',.85,onVoice);
}

export function decorateChoice(sel){
  if(!sel.parentElement)return;
  const root=document.createElement('div'),trigger=document.createElement('button'),menu=document.createElement('div');
  root.className='mj-choice';menu.className='mj-options';menu.hidden=true;
  trigger.type='button';trigger.setAttribute('aria-haspopup','listbox');menu.setAttribute('role','listbox');
  const refresh=()=>{
    trigger.textContent=(sel.selectedOptions[0]?.textContent||'请选择')+'  ▾';
    trigger.setAttribute('aria-expanded',String(!menu.hidden));
  };
  sel.hidden=true;sel.style.display='none';sel.after(root);root.append(trigger,menu);
  const close=()=>{menu.hidden=true;refresh();};
  trigger.onclick=()=>{
    if(!menu.hidden)return close();
    menu.replaceChildren();
    for(const option of sel.options){
      const b=document.createElement('button');b.type='button';b.textContent=option.textContent;
      b.setAttribute('role','option');b.disabled=option.disabled;
      b.setAttribute('aria-selected',String(option.selected));
      b.onclick=()=>{sel.selectedIndex=option.index;close();trigger.focus({preventScroll:true});sel.dispatchEvent(new Event('change',{bubbles:true}));};
      menu.append(b);
    }
    menu.hidden=false;refresh();
    menu.querySelector('[aria-selected=true]')?.focus({preventScroll:true});
    menu.scrollIntoView({block:'nearest'});
  };
  root.onfocusout=e=>{if(!root.contains(e.relatedTarget))close();};
  root.onkeydown=e=>{if(e.key==='Escape'&&!menu.hidden){e.preventDefault();e.stopPropagation();close();trigger.focus();}};
  refresh();return refresh;
}
export function gameConfirm(message,yes='确定',no='取消',title=''){
  return new Promise(resolve=>{
    const d=document.createElement('dialog');d.className='mj-confirm';
    if(title){
      const head=document.createElement('strong');head.textContent=title;d.append(head);
      d.setAttribute('aria-label',title);
    }
    const h=document.createElement('p');h.textContent=message;d.append(h);
    for(const [label,v] of [[no,'no'],[yes,'yes']]){
      const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=()=>d.close(v);d.append(b);
    }
    d.onclose=()=>{d.remove();resolve(d.returnValue==='yes');};
    document.body.append(d);d.showModal();
  });
}
