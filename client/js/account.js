import {deviceProof,saveDeviceProof,browserDevice,portraitPage,portraitOrder,localPhoto,gameRequest,flushProfile,accountKey,portraitInput,setPortrait,serverMode,saveProfile,loadProfile} from './store.js';

import {feedbackButton} from './feedback.js';
import {updateButton} from './updates.js';
import {settingsPages,volumeControls,volumeSlider} from './sound.js';
export function openVolumeSettings(room){
  const dialog=document.createElement('dialog');
  dialog.className='club-dialog account-panel volume-only';
  dialog.setAttribute('aria-label','设置');
  const header=document.createElement('header'),title=document.createElement('strong'),close=document.createElement('button');
  title.textContent='设置';close.type='button';close.textContent='关闭';
  header.append(title,updateButton(dialog,!!room),feedbackButton(()=>({page:room?'waiting':'home',code:room?.code})),close);
  const panel=document.createElement('section'),audio=document.createElement('div'),content=document.createElement('div');
  panel.className='home-volumes';volumeControls(panel);
  const game=room?document.createElement('div'):null;
  if(game){
    game.className='match-options';
    const label=document.createElement('strong');
    label.textContent='房间 '+room.code;
    game.append(label);
  }
  audio.append(panel);content.append(settingsPages(audio,{game}));dialog.append(header,content);
  const members=document.createElement('section');
  members.className='home-volumes';
  let last;
  dialog.updateSeats=next=>{
    const seats=next.seats.map((s,i)=>(!next.observing&&i===next.mySeat)||s?.bot?null:s);
    const key=JSON.stringify(seats.map(s=>s&&[s.uid,s.name]));
    if(last===key)return;
    last=key;members.replaceChildren();
    if(!seats.some(Boolean)){members.remove();return;}
    const title=document.createElement('h3');title.textContent='同桌语音';members.append(title);
    seats.forEach((s,i)=>{
      if(s)volumeSlider(members,s.name,'peer.'+(s.uid||next.code+'.'+i),1);
    });
    panel.after(members);
  };
  if(room)dialog.updateSeats(room);
  close.onclick=()=>dialog.close();
  dialog.onclose=()=>dialog.remove();
  document.body.append(dialog);dialog.showModal();
  return dialog;
}
export async function accountRequest(data){
  const result=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({t:'auth',browser:browserDevice(),key:accountKey(),...data}),signal:AbortSignal.timeout(18000)});
  const reply=await result.json();
  if(!reply.ok)throw Error(reply.msg||'请求失败');
  if(!data.t||data.t==='auth')saveDeviceProof(reply);
  return reply;
}

const nickId=name=>name.normalize('NFKC').trim().toLowerCase();
const slot=name=>'mj.player.'+nickId(name);
function activatePlayer(key){
  if(key===accountKey())return;
  for(const k of Object.keys(localStorage)){
    if(k==='mj_net'||k.startsWith('mj_solo_')||k==='lixian.profile.v1')localStorage.removeItem(k);
  }
  localStorage.setItem('mj.club',key);
}
let portraitRevision=0;
async function cacheCloudPortrait(native,nick,url,rev){
  try{
    const response=await fetch(url,{signal:AbortSignal.timeout(9000)});
    if(!response.ok)return;
    const blob=await response.blob();
    if(blob.size>45000)return;
    const reader=new FileReader();
    reader.onload=()=>{
      if(rev===portraitRevision&&native.name()===nick&&!native.portraitPending()&&localPhoto(reader.result))
        native.setPortraitData(nick,reader.result,false);
    };
    reader.readAsDataURL(blob);
  }catch{/* Offline cache is optional. */}
}
export function rememberPlayer(profile,edited=false){
  const key=accountKey();
  if(key&&serverMode){
    localStorage.setItem(slot(profile.nick),key);
    localStorage.setItem('mj.display.'+nickId(profile.nick),profile.nick);
  }
  const avatar=Number.isInteger(profile.avatar)?profile.avatar:13;
  const native=window.MJPlayer,rev=++portraitRevision;
  if(serverMode&&!edited&&native?.portraitPending?.()&&native.name()===profile.nick)return;
  native?.select(profile.nick,avatar);
  if(native?.setPortraitData){
    if(!serverMode&&edited)native.setPortraitData(profile.nick,localPhoto(profile.avatar)?profile.avatar:'',true);
    if(serverMode&&edited)native.setPortraitData(profile.nick,'',false);
    if(serverMode&&!native.portraitPending()){
      if(Number.isInteger(profile.avatar))native.setPortraitData(profile.nick,'',false);
      else if(/^\/media\/[a-f0-9]{32}$/.test(profile.avatar))cacheCloudPortrait(native,profile.nick,profile.avatar,rev);
    }
  }
  if(!serverMode&&window.MJPlayer){
    localStorage.setItem(slot(profile.nick),profile.nick);
    localStorage.setItem('mj.portrait.'+nickId(profile.nick),String(avatar));
    if(!localStorage.getItem('mj.firstPlayer'))localStorage.setItem('mj.firstPlayer',nickId(profile.nick));
  }
}
async function choosePlayer(name,avatar,image,explicit=false){
  const proof=explicit&&deviceProof(name);
  if(proof){
    const me=await accountRequest({op:'reenter',name,proof,key:null});
    activatePlayer(me.key);
    rememberPlayer({nick:me.name,avatar:me.avatar});
    return;
  }
  const key=localStorage.getItem(slot(name));
  if(key){
    const me=await accountRequest({op:'status',key});
    if(nickId(me.name)!==nickId(name))throw Error('昵称已变化，请使用换机码');
    activatePlayer(key);return;
  }
  const me=await accountRequest({op:'signup',name,avatar,image});
  localStorage.setItem(slot(me.name),me.key);
  activatePlayer(me.key);
  rememberPlayer({nick:me.name,avatar:me.avatar});
}
export async function appPlayer(){
  const native=window.MJPlayer;
  const name=native?.name();
  if(!name)return;
  const active=accountKey();
  if(active){
    const me=await accountRequest({op:'status'});
    localStorage.setItem(slot(me.name),active);
    if(nickId(me.name)!==nickId(name))await choosePlayer(name,native.avatar());
  }else await choosePlayer(name,native.avatar());
  if(native.name()===name&&native.portraitPending?.()){
    const image=native.portraitData(),avatar=native.avatar();
    try{
      await gameRequest(localPhoto(image)?{t:'community',op:'avatar',image}:
        {t:'community',op:'register',name,avatar});
    }catch{return false;}
    if(native.name()===name&&native.avatar()===avatar&&native.portraitData()===image)
      native.setPortraitData(name,image,false);
  }
}
export function offlinePlayer(){
  const name=window.MJPlayer?.name();
  if(!name)return false;
  const old=loadProfile();
  const cached=window.MJPlayer.portraitData?.();
  const avatar=localPhoto(cached)?cached:window.MJPlayer.avatar();
  if(old.nick!==name||old.avatar!==avatar)saveProfile({nick:name,avatar});
  return true;
}

export function openAccount(profile,loginOnly=false,page='home'){
  const box=document.createElement('dialog');
  box.className='club-dialog account-panel';
  const node=(tag,text)=>{const e=document.createElement(tag);e.textContent=text||'';return e;};
  const row=node('header'),title=node('strong','我的账号'),content=node('div'),status=node('output');
  let busy=false;
  const button=(text,fn,main=false)=>{
    const b=node('button',text);b.type='button';if(main)b.className='primary';
    b.onclick=async()=>{
      if(busy)return;
      busy=true;b.disabled=true;status.textContent='';
      try{await fn();}catch(e){status.textContent=e.message||'连接失败';}
      finally{b.disabled=false;busy=false;}
    };return b;
  };
  row.append(title);
  if(!loginOnly){
    const close=button('×',()=>box.close());
    close.setAttribute('aria-label','关闭设置');
    row.append(updateButton(box),feedbackButton(()=>({page})),close);
  }
  else box.oncancel=e=>e.preventDefault();
  box.append(row,content,status);box.onclose=()=>box.remove();document.body.append(box);box.showModal();
  const secure=location.protocol==='https:'||location.hostname==='127.0.0.1'||location.hostname==='localhost';
  const show=(heading,...items)=>{
    title.textContent=heading;content.replaceChildren(...items);
    if(!loginOnly&&heading!=='设置')content.append(button('返回',main));
  };
  const field=(label,type='text',complete='off')=>{
    const f=node('input');f.className='nick';f.placeholder=label;f.setAttribute('aria-label',label);
    f.type=type;f.autocomplete=complete;f.maxLength=128;return f;
  };
  const change=me=>{
    activatePlayer(me.key);
    rememberPlayer({nick:me.name,avatar:me.avatar});
    location.reload();
  };
  let lastNick=window.MJPlayer?.name?.()||profile?.nick||'';
  if(!lastNick&&serverMode&&accountKey()){
    const old=Object.keys(localStorage).find(k=>k.startsWith('mj.player.')&&localStorage.getItem(k)===accountKey());
    if(old)lastNick=localStorage.getItem('mj.display.'+old.slice(10))||old.slice(10);
  }
  function playerForm(){
    const switching=!loginOnly;
    const nick=field(switching?'输入用户名':'输入昵称');
    nick.maxLength=10;
    if(switching)nick.value=profile.nick;
    let avatar=13,image;
    const picker=node('section'),preview=node('span');
    picker.className='signup-picks';preview.className='signup-preview';setPortrait(preview,avatar);
    const file=portraitInput(data=>{image=data;preview.style.background='url("'+data+'") center / cover';},msg=>status.textContent=msg);
    const upload=button('上传头像',()=>file.click());
    upload.className='portrait-import';
    const buttons=[],more=button('',()=>{});
    for(const i of portraitOrder){
      const b=button('',()=>{image=null;avatar=i;preview.style.background='';setPortrait(preview,i);});
      b.setAttribute('aria-label','头像 '+(i+1));setPortrait(b,i);buttons.push(b);picker.append(b);
    }
    const top=node('div');top.className='signup-top';top.append(preview,nick);
    const done=button(switching?'确认切换':'进入游戏',async()=>{
      let name=nick.value.trim();
      if(!nickId(name)||/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(name))throw Error('请填写昵称');
      if(switching&&nickId(name)===nickId(profile.nick)){box.close();return;}
      if(!serverMode){
        if(switching){
          name=localStorage.getItem(slot(name))||name;
          const preset=window.MJPlayer?.savedPortrait?.(name);
          avatar=preset>=0?preset:Number(localStorage.getItem('mj.portrait.'+nickId(name))??13);
        }
        const next={nick:name,avatar:!switching&&image?image:avatar};
        saveProfile(next);
        rememberPlayer(next,!switching);
        if(!switching&&image){location.href='/profile';return;}
      }else{
        await choosePlayer(name,avatar,image,true);
        if(!deviceProof(name)||window.MJPlayer?.name()!==name)window.MJPlayer?.select(name,avatar);
      }
      location.reload();
    },true);
    nick.onkeydown=e=>{if(e.key==='Enter'&&!e.isComposing)done.click();};
    portraitPage(buttons,more);
    const line=node('div');line.className='signup-actions';line.append(more);
    if(serverMode||window.MJPlayer?.setPortraitData)line.append(file,upload);
    const options=[line];
    if(switching)show('切换用户',nick,done);
    else show('选择头像和昵称',top,picker,...options,done);
    const recent=Object.keys(localStorage).filter(k=>k.startsWith('mj.player.')).map(k=>serverMode?(localStorage.getItem('mj.display.'+k.slice(10))||k.slice(10)):localStorage.getItem(k));
    if(recent.length){
      const list=node('div');list.className='recent-players';
      for(const name of recent){
        list.append(button(name,()=>{
          nick.value=name;
          const saved=Number(localStorage.getItem('mj.portrait.'+nickId(name)));
          if(!serverMode&&Number.isInteger(saved)){avatar=saved;preview.style.background='';setPortrait(preview,avatar);}
        }));
      }
      content.append(list);
    }
    if(serverMode)content.append(button('已有账号登录',()=>{lastNick=nick.value.trim()||lastNick;login();}));
    else if(window.MJPlayer?.buildCode?.()>=122)content.append(button('已有账号登录',()=>{location.href='/web-account';}));
  }
  function login(){
    const nick=field('已注册的昵称','text','username');
    nick.value=lastNick;nick.maxLength=12;
    const code=field('4 位一次性登录码','text','one-time-code');
    code.inputMode='numeric';code.maxLength=4;
    const submit=button('使用登录码',async()=>{
      const name=nick.value.trim();
      if(!name)throw Error('请填写昵称');
      if(!/^\d{4}$/.test(code.value))throw Error('请输入 4 位数字');
      change(await accountRequest({op:'redeem',name,code:code.value}));
    },true);
    code.onkeydown=e=>{if(e.key==='Enter')submit.click();};
    show('使用已有账号',node('small','新设备首次登录，请在已登录设备的「设置」中生成登录码。'),nick,code,submit,
      button('旧版账号登录',legacy));
    if(loginOnly)content.append(button('创建新玩家',playerForm));
  }
  function legacy(){
    const id=field('六位玩家编号','text','username'),pw=field('原账号密码','password','current-password');
    id.inputMode='numeric';id.maxLength=6;
    const submit=button('登录',async()=>change(await accountRequest({op:'login',id:id.value.trim(),password:pw.value})),true);
    pw.onkeydown=e=>{if(e.key==='Enter')submit.click();};
    show('旧版账号登录',id,pw,submit,button('使用登录码',login));
  }
  async function showCode(){
    const {code,name}=await accountRequest({op:'code',rememberDevice:true});
    show('在新设备登录',node('b',name),node('code',code),node('small','5 分钟内有效，仅用一次。只授权自己的设备，登录后本机下线，之后可直接切回。'));
  }
  async function main(){
    await flushProfile();
    const levels=node('section');levels.className='home-volumes';
    volumeControls(levels);
    const userRow=node('div');userRow.className='account-current';
    userRow.append(node('b',profile.nick),button('切换用户',playerForm,true));
    const account=node('div');account.className='account-options';account.append(userRow);
    if(!serverMode&&window.MJPlayer?.buildCode?.()>=122)
      account.append(button('生成一次性登录码',()=>{location.href='/web-login';}));
    if(serverMode&&secure)account.append(button('生成一次性登录码',showCode));
    show('设置',settingsPages(levels,{account}));
    if(!serverMode)return;
    const extras=[];
    let list;
    try{({list}=await accountRequest({t:'resumeList'}));}
    catch{account.append(node('small','暂时无法读取未结束的对局'));return;}
    if(!levels.isConnected)return;
    for(const r of list){
      const mode=r.solo?(r.practice||'off'):null;
      const name=(r.solo?(r.practice?'听牌练习':'单机'):'房间 '+r.code)+' · '+(r.round?'第 '+r.round+' 局':'等待中');
      extras.push(button('返回'+name,async()=>{
        const {token}=await accountRequest({t:'resumeSeat',code:r.code});
        localStorage.setItem(mode?'mj_solo_'+mode:'mj_net',JSON.stringify({token,server:location.origin}));
        location.replace('index.html#'+(mode?'solo='+encodeURIComponent(mode):'net'));location.reload();
      }));
    }
    if(location.hostname==='127.0.0.1'){
      const state=await fetch('/health').then(r=>r.json()).catch(()=>({}));
      if(state.publicUrl){
        const link=field('公网入口');link.readOnly=true;link.value=state.publicUrl+'/';
        extras.push(node('hr'),link,button('复制公网地址',async()=>{await navigator.clipboard.writeText(link.value);status.textContent='已复制';}));
      }else extras.push(node('small','公网暂未连接'));
    }
    if(levels.isConnected)account.append(...extras);
  }
  if(loginOnly&&serverMode&&lastNick&&deviceProof(lastNick)){
    show('在本机登录',node('b',lastNick),node('small','登录后，另一台设备将下线。'),
      button('登录本机',async()=>{
        await choosePlayer(lastNick,null,null,true);
        location.reload();
      },true),button('使用登录码',login),button('切换用户',playerForm));
  }
  else if(page==='web-account'&&serverMode)login();
  else if(loginOnly&&serverMode&&lastNick&&accountKey()){login();}
  else if(loginOnly){playerForm();if(typeof loginOnly==='string'&&loginOnly!=='new')status.textContent=loginOnly;}
  else if(page==='web-login'&&secure&&serverMode&&window.MJPlayer){
    show('正在生成登录码');
    showCode().catch(e=>status.textContent=e.message);
  }else main().catch(e=>status.textContent=e.message);
}
