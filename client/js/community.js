import {gameConfirm} from './sound.js';
import {setPortrait} from './store.js';

function elementC(tag,cl,text){
  const el=document.createElement(tag);el.className=cl;
  if(text!=null)el.textContent=text;return el;
}
function buttonC(title,fn,style='mini'){
  const b=elementC('button',style,title);
  b.onclick=async()=>{if(b.disabled)return;b.disabled=true;try{await fn();}catch(e){communityToast(e.message);}finally{b.disabled=false;}};
  return b;
}
function communityToast(text){
  const el=elementC('div','club-toast',text);
  (document.querySelector('dialog[open]')||document.body).append(el);setTimeout(()=>el.remove(),2600);
}
const clubKey='mj.club';
let registering;
export async function clubCall(profile,op,extra={}){
  async function request(body){
    const r=await fetch('/api',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({t:'community',...body}),signal:AbortSignal.timeout(9000)});
    return r.json();
  }
  const register=async()=>{
    const r=await request({op:'register',key:localStorage.getItem(clubKey),name:profile.nick,avatar:profile.avatar});
    if(!r.ok)throw Error(r.msg);
    localStorage.setItem(clubKey,r.key);return r;
  };
  if(!localStorage.getItem(clubKey)||op==='register'){
    registering??=register().finally(()=>registering=null);
    const user=await registering;if(op==='register')return user;
  }
  const r=await request({op,key:localStorage.getItem(clubKey),...extra});
  if(!r.ok){if(r.expired)localStorage.removeItem(clubKey);throw Error(r.msg||'请求失败');}
  return r;
}
let inviteOrigin;
if(typeof location!=='undefined'&&location.protocol==='http:'){
  fetch('/health').then(r=>r.json()).then(data=>{inviteOrigin=data.publicUrl||data.lan?.[0];}).catch(()=>{});
}
export function roomLink(code,external=false,createdAt){
  if(external&&/^\d{4}$/.test(code)&&/^\d{13}$/.test(createdAt)){
    return new URL('/join/'+code+'/'+createdAt,inviteOrigin||location.href||location.origin).href;
  }
  return new URL('index.html?room='+encodeURIComponent(code)+'#net',external&&inviteOrigin?inviteOrigin:location.href||location.origin).href;
}
function personC(item,sub){
  const line=elementC('div','person-row');
  const pic=elementC('span','person-pic');
  if(item.avatar!=null)setPortrait(pic,item.avatar);else pic.textContent='群';
  const text=elementC('div','person-name',item.name);
  text.append(elementC('small','',sub));line.append(pic,text);return line;
}
export function openClub(shell,screen,groupPage,drawer){
  const profile=shell.profile;
  const go=view=>{if(drawer)return drawer.show(groupPage);shell.view=view;shell.render();};
  const kind=groupPage?'群组':'好友';
  if(!drawer)shell.header(screen,kind,()=>go('lobby'));
  const head=elementC('div','club-tools');
  const id=elementC('b','club-id','正在连接');
  const input=elementC('input','nick');input.inputMode=groupPage?'numeric':'text';input.maxLength=groupPage?6:12;
  input.placeholder=groupPage?'六位群号':'好友昵称';
  head.append(id,input,buttonC(groupPage?'加入群':'加好友',async()=>{
    const v=input.value.trim();if(!v)throw Error(groupPage?'请输入群号':'请输入昵称');
    if(groupPage&&!/^\d{6}$/.test(v))throw Error('请输入六位群号');
    await clubCall(profile,groupPage?'joinGroup':'request',groupPage?{group:v}:{nickname:v});
    input.value='';communityToast(groupPage?'已加入':'申请已发送');await refresh();
  },'act primary'));
  if(groupPage)head.append(buttonC('创建群',()=>{
    const d=elementC('dialog','club-dialog'),field=elementC('input','nick');field.maxLength=18;field.placeholder='群名称';
    d.append(elementC('h3','','创建麻将群'),field,buttonC('创建',async()=>{
      await clubCall(profile,'createGroup',{name:field.value});d.close();await refresh();
    },'act primary'),buttonC('取消',()=>d.close()));
    d.onclose=()=>d.remove();document.body.append(d);d.showModal();
  }));
  if(!drawer)head.append(buttonC(groupPage?'我的好友':'我的群组',()=>go(groupPage?'friends':'groups')));
  const split=elementC('div','club-split'),list=elementC('div','club-list'),chat=elementC('div','club-chat');
  chat.append(elementC('div','blank',groupPage?'选择群组查看邀请':'选择好友查看邀请'));
  split.append(list,chat);screen.append(head,split);
  let target,history,version='',lastList='',dialogId=0;
  const address=item=>groupPage?{group:item.id}:{peer:item.id};
  function paintMessages(msgs){
    msgs=msgs.filter(m=>m.roomCode);
    const stamp=JSON.stringify(msgs);
    if(stamp===version)return;version=stamp;
    const bottom=history.scrollHeight-history.clientHeight-history.scrollTop<50;
    history.replaceChildren();
    if(!msgs.length)history.append(elementC('div','blank','暂无对局邀请'));
    for(const m of msgs){
      const row=elementC('div','club-msg'+(m.from===id.dataset.id?' mine':''));
      const icon=elementC('span','msg-icon');setPortrait(icon,m.avatar);
      row.append(icon,elementC('small','',m.name+' · '+new Date(m.time).toLocaleTimeString('zh-CN',{hour:'2-digit',minute:'2-digit'})));
      const bubble=elementC('div','msg-text',m.text);
      if(m.roomStatus)bubble.append(elementC('small','join-link',m.roomStatus));
      else if(m.roomCode){
        const link=elementC('a','join-link','进入房间 →');link.href=roomLink(m.roomCode);
        if(drawer?.join)link.onclick=e=>{e.preventDefault();drawer.close();drawer.join(m.roomCode);};
        if(!drawer?.room)bubble.append(link);
      }
      row.append(bubble);history.append(row);
    }
    if(bottom)history.scrollTop=history.scrollHeight;
  }
  async function read(){
    if(!target)return;
    const n=dialogId;
    const data=await clubCall(profile,'read',address(target));
    if(n===dialogId&&screen.isConnected)paintMessages(data.messages);
  }
  async function open(item){
    target=item;dialogId++;version='';chat.replaceChildren();split.classList.add('talking');
    const heading=elementC('div','chat-head');
    heading.append(buttonC('‹',()=>{target=null;dialogId++;split.classList.remove('talking');chat.replaceChildren();}),
      elementC('b','',groupPage?item.name+' · '+item.id:item.name),buttonC(groupPage?'退出群':'删除好友',async()=>{
        if(!await gameConfirm(groupPage?'确定退出此群？':'确定删除这位好友？'))return;
        await clubCall(profile,groupPage?'leaveGroup':'remove',address(item));go(shell.view);
      }));
    history=elementC('div','message-list');
    chat.append(heading,history);await read();
  }
  async function refresh(){
    const data=await clubCall(profile,'list');if(!screen.isConnected)return;
    id.textContent=profile.nick;id.dataset.id=data.id;
    const stamp=JSON.stringify(data);if(stamp===lastList)return;lastList=stamp;
    list.replaceChildren();
    if(!groupPage)for(const p of data.requests){
      const row=personC(p,'好友申请');
      for(const op of ['accept','decline'])row.append(buttonC(op==='accept'?'同意':'忽略',async()=>{
        await clubCall(profile,op,{peer:p.id});await refresh();
      }));
      list.append(row);
    }
    const entries=groupPage?data.groups:data.friends;
    if(target&&!entries.some(p=>p.id===target.id)){target=null;dialogId++;chat.replaceChildren();split.classList.remove('talking');}
    for(const p of entries){
      const row=personC(p,groupPage?p.count+' 人 · '+p.id:(p.online?'在线':'离线'));
      row.append(buttonC('记录',()=>open(p)));
      if(drawer)row.append(buttonC('邀请',async()=>{
        if(!drawer.room){drawer.close();drawer.create({name:p.name,to:address(p)});return;}
        await clubCall(profile,'invite',{...drawer.room,...address(p)});
        await open(p);communityToast('邀请已发送');
      },'mini on'));
      list.append(row);
    }
    if(!list.childElementCount)list.append(elementC('div','blank','暂无'+kind));
  }
  async function poll(){
    if(!screen.isConnected)return;
    try{if(!document.hidden){await refresh();await read();}}
    catch(e){id.textContent=e.message;}
    if(screen.isConnected)setTimeout(poll,3000);
  }
  clubCall(profile,'register').catch(()=>{}).finally(poll);
}

export function clubDrawer(shell,options={}){
  const parent=elementC('dialog','club-dialog invite-drawer');
  document.body.append(parent);
  const close=()=>parent.close();
  parent.onclose=()=>parent.remove();
  parent.onclick=e=>{if(e.target===parent&&(e.clientX<parent.getBoundingClientRect().left))close();};
  const show=group=>{
    const header=elementC('div','drawer-tabs'),page=elementC('section','drawer-body');
    header.append(buttonC('好友',()=>show(false),group?'mini':'mini on'),
      buttonC('群组',()=>show(true),group?'mini on':'mini'),buttonC('×',close));
    parent.replaceChildren(header,page);
    openClub(shell,page,group,{...options,close,show});
  };
  show(false);parent.showModal();
}
