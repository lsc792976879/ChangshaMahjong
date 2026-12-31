// 长沙麻将 · 联机（房间码 + 断线重连 + 局域网自动发现）
// 依赖：server/mj_server.mjs（node:http + SSE + UDP 发现）。页面来自服务器本身时自动用同源地址。
import {displayBlessing} from './fortune.js';
import {protectTableBack} from './tableBack.js';
import {TABLE_ROOT} from './feedback.js';
import {installedBuild,showUpdate} from './updates.js';
import {setBGM} from './sound.js';
import {openVolumeSettings} from './account.js';
import {clubDrawer,roomLink,clubCall} from './community.js';
import {checkLogin,setPortrait,syncHistory} from './store.js';
import { Game } from './game.js';
import { openGame } from './ui.js';
import { capOf } from './rules.js';

const LS = {
  get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 隐私模式 */ } },
};

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}

async function probeServer(url) {
  try {
    const ctrl = new AbortController();
    const tm = setTimeout(() => ctrl.abort(), 1200);
    const res = await fetch(url.replace(/\/$/, '') + '/api', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
      body: '{"t":"sync"}',
      signal: ctrl.signal,
    });
    clearTimeout(tm);
    return res.ok;
  } catch { return false; }
}

/** 打开联机界面；shell 用来返回大厅 */
export function openNet(shell, screen,solo=null) {
  const sessionKey=solo?'mj_solo_'+solo:'mj_net';
  const saved = LS.get(sessionKey, {});
  const state = {
    server: location.protocol.startsWith('http') ? location.origin : '',
    name: (shell.profile && shell.profile.nick) || saved.name || '玩家',
    code: '',
    token: saved.token || '',
    seat: null,
    room: null,
    ui: null,
    roundNo: 0,
    lastSeq: 0,
    status: '',
    finding: false,
  };
  let net = null;
  let releaseBack=null;
  let voteBox=null,voteClock=null;
  function clearVote(){
    clearInterval(voteClock);
    voteBox?.close();voteBox?.remove();voteBox=null;
  }
  function showVote(confirming=false){
    const room=state.room,v=room?.dissolve;
    if(watcher||!state.token||!room||room.mySeat==null)return;
    const pending=v?.status==='pending';
    if(!pending&&!confirming){
      if(voteBox?.dataset.until){
        clearVote();
        shell.toast(v?.status==='timeout'?'解散超时，投票未通过':v?.status==='declined'?'有人不同意，房间保留':'解散申请已取消');
      }else if(voteBox&&voteBox.dataset.round!==String(room.roundNo))clearVote();
      return;
    }
    clearVote();
    const box=voteBox=el('dialog','club-dialog dissolve-vote');
    box.dataset.round=String(room.roundNo);
    if(pending)box.dataset.until=String(v.until);
    const head=el('header'),title=el('strong','',pending?'解散投票':'申请解散房间');
    const clock=el('b');
    head.append(title,clock);
    const body=el('section'),prompt=el('p','',room.phase==='playing'?'全票通过后，本局作废，已结算战绩保留。':'全票通过后解散房间，已结算战绩保留。');
    const members=el('div','vote-members');
    room.seats.forEach((s,i)=>{
      if(!s)return;
      const yes=s.bot||(pending?v.yes.includes(i):i===room.mySeat);
      const name=el('span','',(i===room.mySeat?'我':s.name)+(pending&&i===v.owner?' · 发起人':''));
      const line=el('div',yes?'approved':'');
      line.append(name,el('b','',s.bot?'机器人 · 同意':yes?(pending?'已同意':'发起人'):s.online?'待确认':'离线待确认'));
      members.append(line);
    });
    const hint=el('small','','60 秒内未全票同意，房间保留。');
    body.append(prompt,members,hint);
    const foot=el('footer'),mine=pending&&v.owner===room.mySeat;
    const no=el('button','',pending?(mine?'撤回申请':'不同意'):'取消');
    const ok=el('button','primary',pending?'同意':'确认申请');
    const submit=async data=>{
      if(no.disabled||box!==voteBox)return;
      no.disabled=ok.disabled=true;
      const token=state.token;
      try{
        const result=await post('dissolve',{createdAt:room.createdAt,roundNo:room.roundNo,...data});
        if(token!==state.token)return;
        if(result.dissolved){backHome('房间已解散');return;}
        if(!result.ok)throw Error(result.msg);
        if(box===voteBox)await resync();
      }catch(e){
        if(box!==voteBox)return;
        hint.textContent=e.message||'网络异常，请重试';
        no.disabled=ok.disabled=false;
      }
    };
    no.onclick=()=>pending?submit({until:v.until,agree:false}):clearVote();
    ok.onclick=()=>submit(pending?{until:v.until,agree:true}:{start:true});
    foot.append(no);
    if(!pending||!v.yes.includes(room.mySeat))foot.append(ok);
    box.append(head,body,foot);
    box.oncancel=e=>{e.preventDefault();if(!pending&&!no.disabled)clearVote();};
    document.body.append(box);box.showModal();
    if(pending){
      const deadline=Date.now()+v.remaining;
      const tick=()=>{clock.textContent=Math.max(0,Math.ceil((deadline-Date.now())/1000))+' 秒';};
      tick();voteClock=setInterval(tick,500);
    }
  }

  const save = () => LS.set(sessionKey, { server: state.server, name: state.name, token: state.token });

  const post = async (t, extra = {}) => {
    if (!state.server) throw new Error('还没找到服务器');
    const key=state.server===location.origin?localStorage.getItem('mj.club'):undefined;
    const res = await fetch(state.server.replace(/\/$/, '') + '/api', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'ngrok-skip-browser-warning': 'true' },
      body: JSON.stringify({ t, token: state.token, ...extra, appBuild:installedBuild(), key }),
      signal:AbortSignal.timeout(9000),
    });
    const result=await res.json();
    checkLogin(result,key);
    if(result.update)showUpdate(result.update);
    return result;
  };

  async function detectServer() {
    if (location.protocol.startsWith('http')) { state.server = location.origin; return true; }
    const builtIn = String(window.MJ_DEFAULT_SERVER || '').trim().replace(/\/+$/, '');
    if (builtIn) {
      if (await probeServer(builtIn)) { state.server = builtIn; save(); return true; }
    }
    const savedServer = (saved.server || '').replace(/\/$/, '');
    if (savedServer && await probeServer(savedServer)) { state.server = savedServer; return true; }
    try {
      if (window.MJAndroid && typeof window.MJAndroid.discoverServer === 'function') {
        const u = String(window.MJAndroid.discoverServer() || '').trim();
        if (u) {
          const url = u.replace(/\/$/, '');
          if (await probeServer(url)) { state.server = url; save(); return true; }
        }
      }
    } catch { /* 忽略桥接异常 */ }
    return false;
  }

  async function refreshServer() {
    if (state.finding) return !!state.server;
    state.finding = true;
    state.status = '';
    drawConnect();
    try {
      const ok = await detectServer();
      if (!ok) { state.server = ''; state.status = '没有找到局域网服务器'; }
      return ok;
    } finally {
      state.finding = false;
      drawConnect();
    }
  }

  function normalizeServerUrl(raw) {
    const txt = String(raw || '').trim();
    const m = txt.match(/https?:\/\/[^\s"'<>]+/i);
    if (!m) return '';
    try {
      const u = new URL(m[0]);
      if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
      return u.origin;
    } catch { return ''; }
  }

  async function useInviteFromClipboard() {
    let text = '';
    try {
      if (window.MJAndroid && typeof window.MJAndroid.getClipboard === 'function') {
        text = String(window.MJAndroid.getClipboard() || '');
      }
    } catch { /* 忽略桥接异常 */ }
    if (!text) {
      try {
        if (navigator.clipboard && navigator.clipboard.readText) text = await navigator.clipboard.readText();
      } catch { /* 浏览器可能拒绝剪贴板权限 */ }
    }
    const url = normalizeServerUrl(text);
    if (!url) {
      state.status = '剪贴板里没有找到邀请链接（需要 http/https 地址）';
      drawConnect();
      return;
    }
    state.status = '正在连接邀请链接…';
    drawConnect();
    if (await probeServer(url)) {
      state.server = url;
      state.status = `已连接服务器：${url}`;
      save();
      drawConnect();
    } else {
      state.status = `连接失败：${url}（穿透链接可能已过期）`;
      drawConnect();
    }
  }

  // ---------------------------------------------------------------- 视图
  const query=new URLSearchParams(location.search);
  const invitation=query.get('room');
  const invitedAt=query.get('invitedAt');
  let lobbyTick=null,roomAudio=null;
  function drawConnect() {
    clearTimeout(lobbyTick);
    screen.replaceChildren();
    shell.header(screen,'联机大厅',()=>{close();shell.view='lobby';shell.render();});
    const settings=el('button','mini settings-gear');
    settings.setAttribute('aria-label','设置');
    settings.onclick=()=>{roomAudio=openVolumeSettings();};
    screen.querySelector('.lobby-head').append(settings);
    const actions=el('div','club-tools');
    const create=el('button','act primary','＋ 创建房间');
    const code=el('input','nick');code.placeholder='四位房间码';code.maxLength=4;code.inputMode='numeric';
    code.value=state.code||invitation||'';code.oninput=()=>state.code=code.value;
    const join=el('button','mini','加入房间');
    join.onclick=()=>doJoin(code.value.trim());
    code.onkeydown=e=>{if(e.key==='Enter')join.click();};
    const refresh=el('button','room-refresh');
    refresh.setAttribute('aria-label','刷新房间');refresh.title='刷新房间';
    actions.append(create,code,join);
    const friends=el('button','club-tab');
    friends.append(el('span','','好友 · 群组'));
    friends.onclick=()=>clubDrawer(shell,{join:doJoin,create:setupInvite});
    const notice=el('div','club-status',state.status);
    const list=el('div','room-grid');
    const rooms=el('section','room-list');
    rooms.setAttribute('aria-label','房间列表');
    rooms.append(refresh,list);
    screen.append(actions,notice,rooms,friends);
    if(!state.server){
      const retry=el('button','mini','重新连接');retry.onclick=refreshServer;
      rooms.replaceChildren(retry);return;
    }
    create.onclick=()=>doCreate();
    const waiting=!!state.token;
    if(waiting){refresh.disabled=create.disabled=join.disabled=true;notice.textContent='恢复牌局中…';return;}
    let serial=0,prev=null;
    async function reload(){
      const n=++serial;
      clearTimeout(lobbyTick);
      if(!list.isConnected)return;
      try{
        const res=await post('rooms');
        if(!list.isConnected||n!==serial)return;
        if(!res.ok)throw Error('房间列表不可用');
        if(!state.status)notice.textContent=invitation?'收到邀请 · '+invitation:'';
        const stamp=JSON.stringify(res.rooms);
        if(stamp!==prev){
          prev=stamp;list.replaceChildren();
          if(!res.rooms.length){
            const blank=el('div','room-empty');
            const face=el('img','');
            face.src='assets/stickers/bunhdheart.png';face.alt='';
            blank.append(face,el('span','','房间列表为空，开个房间邀请大家吧'));
            list.append(blank);
          }
          for(const r of res.rooms){
            const row=el('button','room-card'),pic=el('span','person-pic');setPortrait(pic,r.avatar);
            const playing=r.phase==='playing';
            const info=el('div','person-name',r.host+' 的牌桌');
            info.append(el('small','',r.code+' · '+(r.rounds?r.rounds+'局':'不限局')+' · 底分 '+(r.base??1)+' · '+(r.birds??2)+'鸟'));
            row.append(pic,info,el('b','',playing?(r.people+r.watching)+' 人在线 · '+r.watching+' 观战':r.count+'/4'),el('span','room-enter',playing?'进行中 ›':r.count>=4?'已满 · 可观战 ›':'加入房间 ›'));
            row.onclick=()=>doJoin(r.code);list.append(row);
          }
        }
      }catch(e){
        if(!list.isConnected||n!==serial)return;
        if(list.querySelector('.room-empty')){list.replaceChildren();prev=null;}
        notice.textContent=e.message;
      }
      if(list.isConnected&&n===serial)lobbyTick=setTimeout(reload,4000);
    }
    refresh.onclick=()=>{refresh.animate?.([{transform:'rotate(0)'},{transform:'rotate(360deg)'}],360);state.status='';reload();};reload();
  }

  let waitingFrame=null,waitingOverlay=null,seatMenu=null,ruleBox=null;
  function openRoomRules(room){
    if(ruleBox?.open)return;
    closeSeatMenu();
    const {rules,hidden,rulesVersion=0}=room.cfg;
    const draft={...rules,privateRoom:!!hidden,
      cap:!rules.cap?'none':rules.cap===capOf('big2',rules.mode,rules.base)?'big2':'full'};
    const box=ruleBox=el('dialog','club-dialog room-rules-editor');
    box.setAttribute('aria-label','玩法设置');
    const foot=el('div','rule-editor-actions'),cancel=el('button','mini','取消'),saveRules=el('button','primary','保存');
    const msg=el('span','rule-status');
    msg.setAttribute('role','status');
    foot.append(msg,cancel,saveRules);
    box.append(el('strong','','玩法设置'),shell.ruleSheet(draft,true),foot);
    cancel.onclick=()=>box.close();
    box.onclose=()=>{box.remove();if(ruleBox===box)ruleBox=null;};
    saveRules.onclick=async()=>{
      saveRules.disabled=cancel.disabled=true;
      try{
        const result=await post('roomRules',{code:room.code,createdAt:room.createdAt,version:rulesVersion,cfg:roomConfig(draft)});
        if(!result.ok){msg.textContent=result.msg;return;}
        box.close();
        if(watcher)watcher.refresh();else await resync();
      }catch(e){msg.textContent='保存失败，请重试';}
      finally{saveRules.disabled=cancel.disabled=false;}
    };
    document.body.append(box);
    box.showModal();
  }
  function closeSeatMenu(){
    if(!seatMenu)return;
    seatMenu.anchor.setAttribute('aria-expanded','false');
    seatMenu.box.remove();seatMenu=null;
  }
  function showSeatOptions(i,host,room,anchor,line){
    const same=seatMenu?.seat===i;
    closeSeatMenu();
    if(same)return;
    const box=el('aside','peer-pop seat-options');
    seatMenu={box,seat:i,host,anchor};
    anchor.setAttribute('aria-expanded','true');
    box.setAttribute('aria-label','空座位');
    const invite=el('button','primary invite-seat','邀请好友');
    const bot=el('button','add-bot-seat','添加机器人');
    invite.disabled=bot.disabled=!host;
    if(!host)box.append(el('small','','仅房主可操作'));
    invite.onclick=()=>{
      closeSeatMenu();
      clubDrawer(shell,{room:{code:room.code,token:state.token}});
    };
    bot.onclick=()=>{closeSeatMenu();waitingRequest('add_bot',{seat:i});};
    box.append(invite,bot);line.append(box);
  }
  async function waitingRequest(t,data){
    const before=state.room;
    if(state.ui||before?.phase!=='waiting')return;
    if(watcher){
      const w=watcher;
      if(!before.manage||!['add_bot','remove_bot'].includes(t))return;
      try{
        const result=await post('audienceBot',{code:w.code,createdAt:w.createdAt,op:t,...data});
        if(!result.ok)shell.toast(result.msg);
      }catch(e){shell.toast(e.message);}
      if(watcher===w)w.refresh();
      return;
    }
    try{
      const result=await post(t,data);
      if(state.ui||state.room?.phase!=='waiting')return;
      if(!result.ok){shell.toast(result.msg);await resync();}
      else if(before===state.room&&result.room){state.room=result.room;drawRoom();}
    }catch(e){shell.toast(e.message);await resync();}
  }
  function drawRoom() {
    const room=state.room;
    if(!room||state.ui||solo)return;
    if(room.phase!=='waiting'){
      ruleBox?.close();closeSeatMenu();document.querySelector('.invite-drawer')?.close();return;
    }
    if(!waitingFrame?.isConnected){
      waitingFrame=el('iframe','online-table');
      waitingFrame.allow="microphone 'self'";
      waitingFrame.title='联机牌桌';
      waitingFrame.dealerView=(4-state.seat)%4;
      waitingOverlay=el('section','table-wait');
      waitingOverlay.onpointerdown=e=>{
        if(seatMenu&&!seatMenu.box.contains(e.target)&&e.target!==seatMenu.anchor)closeSeatMenu();
      };
      waitingOverlay.onkeydown=e=>{if(e.key==='Escape')closeSeatMenu();};
      screen.replaceChildren(waitingFrame,waitingOverlay);
      waitingFrame.src=TABLE_ROOT+'game3d.html?online=1&waiting=1';
    }
    const panel=waitingOverlay;
    panel.replaceChildren();
    const observing=!!watcher;
    const mine=room.seats[state.seat],host=observing?room.manage:mine?.host;
    const readyVersion=room.cfg?.readyVersion??0;
    if(waitingFrame.readyVersion!=null&&waitingFrame.readyVersion!==readyVersion&&!observing)
      shell.toast('玩法已调整，请重新准备');
    waitingFrame.readyVersion=readyVersion;
    const direction=(4-(state.seat??0))%4;
    if(waitingFrame.dealerView!==direction){
      waitingFrame.dealerView=direction;
      waitingFrame.setWaitingDealer?.(direction);
    }
    if(seatMenu&&(room.seats[seatMenu.seat]||seatMenu.host!==host))closeSeatMenu();
    const ready=room.seats.filter(s=>s?.ready).length;
    const head=el('header','waiting-head');
    const back=el('button','mini','← 离开');
    back.onclick=observing?watcher.leave:doLeave;
    const code=el('div','waiting-code',room.cfg?.hidden?'私密房间':'房间');
    code.append(el('strong','',room.code));
    const volumes=el('button','mini wait-audio settings-gear');
    volumes.setAttribute('aria-label','设置');
    volumes.onclick=()=>{
      roomAudio=openVolumeSettings(state.room);
      if(!observing){
        const btn=el('button','','申请解散房间');
        btn.onclick=()=>{roomAudio.close();showVote(true);};
        roomAudio.querySelector('.match-options').append(btn);
      }
    };
    if(roomAudio?.open)roomAudio.updateSeats(room);
    head.append(back,volumes);
    const button=el('button','room-mic');
    const listen=el('button','room-mic room-listen');
    listen.type='button';listen.setAttribute('aria-label','房间语音');
    button.type='button';button.disabled=true;
    button.setAttribute('aria-label','语音连接中');
    head.append(code);
    waitingFrame.voiceSeat={button,listen,room,token:roomVoiceToken(),notify:message=>shell.toast(message)};
    waitingFrame.syncVoiceSeat?.();
    const audience=el(observing?'div':'button','wait-audience');
    const viewers=room.watchers||[];
    const label=el('span','', '观战区 · '+viewers.length);
    audience.append(label);
    const faces=el('span','audience-faces');
    for(const user of viewers.slice(0,3)){
      const face=el('span','');face.title=user.name;
      setPortrait(face,user.avatar);faces.append(face);
    }
    if(viewers.length)audience.append(faces);
    if(observing)audience.append(el('small','',host?'房主 · 观战中':'观战中'));
    else{
      audience.setAttribute('aria-label','让座并进入观战区');
      audience.append(el('small','','让座 ›'));
      audience.onclick=standUp;
    }
    const menu=el('div','waiting-menu');
    const sound=el('div','waiting-sound');
    sound.append(listen,button);
    menu.append(audience,sound);
    if(host){
      const edit=el('button','mini edit-rules','玩法设置');
      edit.onclick=()=>openRoomRules(room);
      menu.append(edit);
    }else ruleBox?.close();
    panel.append(head,menu);

    const rules=room.cfg?.rules||{};
    const summary=el('div','waiting-rules');
    const rounds=rules.rounds??16;
    for(const text of [rounds?rounds+' 局':'不限局','底分 '+(rules.base??1),'抓 '+(rules.birds??2)+' 鸟',
        rules.mode==='add'?'加算':'乘算',rules.cap?rules.cap+' 分封顶':'不封顶','杠翻 '+(rules.gangReveal??4)+' 张']){
      summary.append(el('span','',text));
    }
    panel.append(summary);
    if(!solo&&(host||!observing&&!room.cfg?.hidden)){
      const tools=el('div','waiting-share');
      const copy=el('button','mini room-copy','复制链接'),share=el('button','mini on room-share','分享到其他应用');
      const url=roomLink(room.code,true,room.createdAt);
      let manual,copyReset;
      copy.onclick=async()=>{
        try{
          await navigator.clipboard.writeText(url);
          copy.textContent='已复制';copy.classList.add('copied');
          clearTimeout(copyReset);
          copyReset=setTimeout(()=>{copy.textContent='复制链接';copy.classList.remove('copied');},1800);
        }
        catch{
          if(!manual){manual=el('input','nick');manual.readOnly=true;manual.value=url;share.replaceWith(manual);manual.onblur=()=>{manual.replaceWith(share);manual=null;};}
          manual.select();
        }
      };
      share.onclick=async()=>{
        if(typeof window.MJPlayer?.shareRoom==='function'&&room.createdAt&&installedBuild()>=122){
          window.MJPlayer.shareRoom(String(room.code),String(room.createdAt));return;
        }
        if(navigator.share){
          try{await navigator.share({title:'长沙麻将',text:'来打长沙麻将，房间 '+room.code,url});return;}
          catch(e){if(e.name==='AbortError')return;}
        }
        await copy.onclick();
        if(!manual)shell.toast('已复制，去聊天粘贴');
      };
      tools.append(copy);
      tools.append(share);panel.append(tools);
    }
    const seatList=el('div','waiting-seats');
    room.seats.forEach((s,i)=>{
      const pos=(i-(state.seat??0)+4)%4;
      const line=el('div','waiting-seat at-'+pos);
      if(!s){
        const add=el('button','seat-plus','＋');
        add.setAttribute('aria-label',['下方','右侧','对面','左侧'][pos]+'空座位');
        line.append(add);
        let menu=add;
        if(observing){
          add.onclick=()=>takeSeat(i);
          if(!host){line.append(el('span','waiting-state','入座'));seatList.append(line);return;}
          menu=el('button','seat-manage','管理');line.append(menu);
        }
        menu.setAttribute('aria-expanded',String(seatMenu?.seat===i));
        menu.onclick=()=>showSeatOptions(i,host,room,menu,line);
        if(seatMenu?.seat===i){seatMenu.anchor=menu;line.append(seatMenu.box);}
      }else{
        const offline=s.online===false&&!s.bot;
        const portrait=el('span','waiting-portrait'+(offline?' offline':''));
        setPortrait(portrait,s.avatar);
        if(s.host)portrait.append(el('small','','房主'));
        if(host&&s.bot){
          const remove=el('button','seat-remove','×');
          remove.setAttribute('aria-label','移除'+s.name);
          remove.onclick=()=>waitingRequest('remove_bot',{seat:i});
          portrait.append(remove);
        }
        const name=el('strong','',s.name);name.title=s.name;
        const status=el('span','waiting-state'+(s.ready?' ready':''),
          (s.bot?'机器人 · ':'')+(s.ready?'已准备':'未准备'));
        if(offline)status.style.visibility='hidden';
        line.append(portrait,name,status);
      }
      seatList.append(line);
    });
    const actions=el('div','waiting-actions');
    if(observing){
      actions.append(el('span','waiting-count',room.seats.includes(null)?'点 ＋ 入座':'等待开局'));
      panel.append(seatList,actions);
      return;
    }
    const bReady=el('button',mine?.ready?'mini':'act primary',mine?.ready?'取消准备':'准备');
    bReady.onclick=async()=>{
      if(bReady.disabled)return;
      bReady.disabled=true;
      try{await waitingRequest('ready',{ready:!mine?.ready,version:readyVersion});}
      finally{bReady.disabled=false;}
    };
    actions.append(el('span','waiting-count','已准备 '+ready+' / '+room.seats.length),bReady);
    panel.append(seatList,actions);
    if(state.status){shell.toast(state.status);state.status='';}
  }

  // ---------------------------------------------------------------- 对局
  function buildGame(round) {
    const g = new Game({ rules: round.rules, seed: round.seed, dealer: round.dealer });
    g._replay = true;
    try { g.start(); } finally { g._replay = false; }
    if (round.roundNo) g.roundNo = round.roundNo;
    g.replayingHistory=true;
    for (const it of round.actions || []) {
      g._replay = true;
      try { g[it.a.op](...(it.a.args || [])); } catch (e) { /* 跳过坏 intent */ }
      g._replay = false;
    }
    g.replayingHistory=false;
    return g;
  }

  function startGame(round) {
    if (state.ui) { try { state.ui.exit(); } catch { /* ignore */ } state.ui = null; }
    const seat = state.seat;
    const g = buildGame(round);
    screen.innerHTML = '';
    const gameShell = {
      settings: { speed: (shell.settings && shell.settings.speed != null) ? shell.settings.speed : 2, sound: !shell.settings || shell.settings.sound !== false },
      saveSettings() {
        try {
          if (shell.settings) {
            shell.settings.speed = this.settings.speed;
            shell.settings.sound = this.settings.sound;
          }
        } catch { /* ignore */ }
      },
      showLobby() { doLeave(); },
      startRound() {},
      onRoundEnd() {},
    };
    state.ui = openGame(gameShell, screen, {
      rules: round.rules,
      seed: round.seed,
      dealer: round.dealer,
      roundNo: round.roundNo,
      game: g,
      remote: {
        seat,
        send: (it) => {
          post('act', { a: it }).then((res) => {
            if (res && res.ok === false && state.ui && state.ui.cancelWaiting) state.ui.cancelWaiting(res.msg || '操作失败');
          }).catch((e) => { if (state.ui && state.ui.cancelWaiting) state.ui.cancelWaiting('网络错误：' + e.message); });
        },
      },
    });
    state.lastSeq = (round.actions || []).length;
  }

  // ---------------------------------------------------------------- 事件
  let watcher=null,joining=false,creating=false,changingSeat=false;
  function roomVoiceToken(){
    if(solo)return null;
    return watcher?'watch:'+watcher.code+':'+watcher.createdAt:state.token;
  }
  async function standUp(){
    if(changingSeat||!state.token||state.room?.phase!=='waiting')return;
    changingSeat=true;
    const token=state.token;
    try{
      const r=await post('standUp',{blankHands:true});
      if(!r.ok){shell.toast(r.msg);return;}
      if(state.token!==token||!screen.isConnected)return;
      if(waitingFrame){waitingFrame.voiceSeat=null;waitingFrame.syncVoiceSeat?.();}
      net?.close();net=null;closeSeatMenu();
      state.token='';state.seat=null;save();
      roomAudio?.close();roomAudio=null;
      observe(r.room.code,r);
    }catch(e){shell.toast(e.message);await resync();}
    finally{changingSeat=false;}
  }
  async function takeSeat(i){
    const w=watcher;
    if(changingSeat||!w||state.room?.phase!=='waiting')return;
    changingSeat=true;clearTimeout(w.timer);w.version++;
    closeSeatMenu();
    try{
      const res=await post('join',{code:w.code,invitedAt:w.createdAt,takeSeat:i});
      if(watcher!==w)return;
      if(!res.ok){shell.toast(res.msg);return;}
      watcher=null;state.token=res.token;state.seat=res.seat;state.room=res.room;
      save();connect();drawRoom();
    }catch(e){shell.toast(e.message);}
    finally{
      changingSeat=false;
      if(watcher===w)w.refresh();
    }
  }
  function observe(code,initial){
    if(state.token||watcher)return;
    if(!/^\d{4}$/.test(code)){state.status='请填写四位房间码';drawConnect();return;}
    clearTimeout(lobbyTick);
    const w=watcher={code,version:0,createdAt:initial.room.createdAt};
    releaseBack??=protectTableBack();
    if(!waitingFrame)screen.replaceChildren(el('div','dim','正在进入观战席…'));
    const leave=msg=>{
      if(watcher!==w)return;
      watcher=null;clearTimeout(w.timer);
      close();
      state.room=null;state.seat=null;
      post('watch',{code,createdAt:w.createdAt,leave:true}).catch(()=>{});
      state.status=msg||'';drawConnect();
    };
    w.leave=()=>leave('');
    w.refresh=async (seat,first)=>{
      const version=++w.version;clearTimeout(w.timer);
      try{
        const r=first??await post('watch',{code,createdAt:w.createdAt,waiting:true,blankHands:true,seat,stamp:w.stamp});
        if(watcher!==w||version!==w.version)return;
        if(!r.ok)return leave(r.msg);
        w.stamp=r.stamp;state.room=r.room;state.seat=r.room.mySeat;
        const waiting=r.room.phase==='waiting';
        if(waiting){
          const key=JSON.stringify(r.room);
          if(key!==w.lastRoom){w.lastRoom=key;drawRoom();}
        }else if(r.table)tableView(r.table);
        else state.ui?.client?.room(r.room);
        w.timer=setTimeout(()=>w.refresh(),waiting?1000:460);
      }catch{if(version===w.version)leave('观战已断开');}
    };
    w.refresh(undefined,initial);
  }
  function tableView(view){
    if(!view||!state.room||state.seat==null)return;
    ruleBox?.close();
    if(state.ui?.frame && (view.roundNo<state.roundNo || (view.roundNo===state.roundNo&&view.seq<state.lastSeq)))return;
    state.roundNo=view.roundNo;state.lastSeq=view.seq;
    if(!state.ui?.frame){
      document.querySelector('.invite-drawer')?.close();
      roomAudio?.close();roomAudio=null;
      setBGM(false);
      closeSeatMenu();
      const frame=waitingFrame||el('iframe','online-table');
      frame.watchMode=!!watcher;
      frame.allow=solo?"microphone 'none'":"microphone 'self'";
      frame.title=watcher?'观战牌桌':'联机牌桌';
      const ui={frame,view,exit:()=>frame.remove()};
      state.ui=ui;
      frame.mountTable=(client)=>{
        ui.client=client;
        client.update(ui.view,state.room);
        return {
          resync,leave:watcher?watcher.leave:doLeave,dissolve:()=>showVote(true),
          voiceToken:roomVoiceToken(),
          follow:seat=>watcher?.refresh(seat),
          async request(t,extra){
            try{
              const res=await post(t,extra);
              if(t==='pray'&&res.prayCooldown)return res;
              if(!res.ok)throw Error(res.msg);
              return res;
            }catch(err){if(t!=='flip')client.notice(err.message);if(t==='act'||t==='next')await resync();}
          }
        };
      };
      if(waitingFrame){
        waitingOverlay.remove();waitingOverlay=null;waitingFrame=null;
        frame.beginMatch?.();
      }else{
        screen.replaceChildren(frame);
        frame.src=TABLE_ROOT+'game3d.html?online=1'+(watcher?'&watch=1':'')+(solo?'&solo='+encodeURIComponent(solo):'');
      }
    }else{
      state.ui.view=view;
      const ui=state.ui;
      clearTimeout(ui.updateTimer);
      if(!ui.client)return;
      ui.client.update(view,state.room);
    }
  }
  async function resync() {
    try {
      const res = await post('table');
      if (!res || res.ok === false || !state.token) return;
      state.seat = res.room ? res.room.mySeat : state.seat;
      state.room = res.room;
      showVote();
      if (res.table) tableView(res.table);
      else if (state.room && state.room.phase === 'waiting') drawRoom();
    } catch { /* 等 SSE 重连 */ }
  }

  function connect() {
    if (!state.token) return;
    releaseBack??=protectTableBack();
    if (net) { net.close(); net = null; }
    const ctrl = new AbortController();
    let retry = null, failures=0;
    const close = () => { ctrl.abort(); if (retry) { clearTimeout(retry); retry = null; } };
    net = { close };
    const url = state.server.replace(/\/$/, '') + '/events?view=3d';
    const roomToken=state.token,playerKey=localStorage.getItem('mj.club');
    const polling=location.protocol==='https:';
    const pollOnce=async initial=>{
      const request=new AbortController();
      const stop=()=>request.abort();
      ctrl.signal.addEventListener('abort',stop,{once:true});
      const deadline=setTimeout(stop,24000);
      try{
      const response=await fetch('/api',{method:'POST',signal:request.signal,
        headers:{'Content-Type':'application/json'},
        body:JSON.stringify({t:'poll',appBuild:installedBuild(),key:playerKey,token:roomToken,initial})});
      const page=await response.json();
      checkLogin(page,playerKey);
      if(page.update){
        // The server has already declined this build. Keep the saved seat token
        // and remove the stalled table before applying a mandatory update.
        close();window.MJPlayer?.call?.(false);
        shell.view='lobby';shell.render();showUpdate(page.update);return;
      }
      if(!page.ok)throw Error(page.msg);
      for(const event of page.events)if(!ctrl.signal.aborted)onMsg(event);
      }finally{clearTimeout(deadline);ctrl.signal.removeEventListener('abort',stop);}
    };
    const onMsg = (m) => {
      failures=0;
      if(m.t==='dissolved'){backHome('房间已解散');return;}
      if (m.t === 'room') {
        state.room = {createdAt:m.createdAt??state.room?.createdAt, watchers:m.watchers, extension:m.extension, extensionAwards:m.extensionAwards, continuation:m.continuation, repeats:m.repeats, code: m.code, phase: m.phase, seats: m.seats, cfg: m.cfg, roundNo: m.roundNo, mySeat: m.mySeat };
        if (m.mySeat != null) state.seat = m.mySeat;
        state.room.dissolve=m.dissolve;
        state.room.prayCooldown=m.prayCooldown;
        showVote();
        if (!state.ui&&!solo) drawRoom();
        else state.ui?.client?.room(state.room);
      } else if(m.t==='table'){
        tableView(m);
      } else if(m.t==='highlights'){
        const v=state.ui?.view;
        if(v?.ended&&v.humanOnly&&v.gameId===m.gameId){
          v.moments=m.moments;v.defense=m.defense;
          state.ui.client?.highlights?.(m);
        }
      } else if(m.t==='blessing'){
        displayBlessing(m);
      } else if(m.t==='idleMove'){
        state.ui?.client?.notice(m.op==='warning'?'5 秒后 AI 将代打一次':m.op==='win'?'超时，AI 已代胡':'超时，AI 已代打一次');
      } else if(m.t==='handPeek'){
        state.ui?.client?.handPeek(m);
      } else if(m.t==='social'){
        state.ui?.client?.social(m);
      } else if (m.t === 'round') {
        state.roundNo = m.roundNo;
        startGame(m);
      } else if (m.t === 'act') {
        if (!state.ui) return;
        if (m.seq != null) {
          if (m.seq <= state.lastSeq) return;
          if (m.seq > state.lastSeq + 1) { resync(); return; }
          state.lastSeq = m.seq;
        }
        state.ui.applyRemote(m.a);
      }
    };
    const run = async () => {
      try {
        if(polling){
          await pollOnce(true);
          while(!ctrl.signal.aborted)await pollOnce(false);
          return;
        }
        const res = await fetch(url, {
          headers: { 'ngrok-skip-browser-warning': 'true','x-room':roomToken,'x-player':playerKey },
          signal: ctrl.signal,
        });
        if (!res.ok || !res.body) throw new Error('stream ' + res.status);
        const reader = res.body.getReader();
        const dec = new TextDecoder();
        let buf = '';
        while (true) {
          const watchdog=setTimeout(()=>reader.cancel().catch(()=>{}),26000);
          let part;
          try{part=await reader.read();}finally{clearTimeout(watchdog);}
          if(ctrl.signal.aborted)return;
          const {value,done}=part;
          if (done) break;
          buf += dec.decode(value, { stream: true });
          let idx;
          while ((idx = buf.indexOf('\n\n')) >= 0) {
            const frame = buf.slice(0, idx);
            buf = buf.slice(idx + 2);
            let data = '';
            for (const line of frame.split('\n')) {
              const l = line.replace(/\r$/, '');
              if (l.startsWith('data:')) data += l.slice(5).trim();
            }
            if (!data) continue;
            let m;
            try { m = JSON.parse(data); } catch { continue; }
            onMsg(m);
          }
        }
      } catch { /* 断线后重连 */ }
      if (ctrl.signal.aborted) return;
      state.ui?.client?.notice('连接中断，正在重连…',true);
      retry = setTimeout(async () => {
        if(ctrl.signal.aborted)return;
        try{
          const r=await post('table');
          if(ctrl.signal.aborted)return;
          if(r.ok===false){
            if(voteBox){backHome('房间已结束');return;}
            close();state.status=r.msg||'房间已结束';state.room=null;state.ui=null;
            state.token='';save();drawConnect();return;
          }
        }catch{/* 仍不可达时由流连接继续重试 */}
        if(!ctrl.signal.aborted)run();
      },Math.min(8000,1000*2**failures++));
    };
    run();
  }

  async function ensureServer() {
    if (state.server) return true;
    return refreshServer();
  }

  function setupInvite(target){
    return doCreate(target);
  }
  function roomConfig(s={}) {
    const mode = s.mode || 'mul';
    const base = s.base || 1;
    const rules = {
      seats: 4,
      birds: s.birds ?? 2,
      gangReveal: s.gangReveal ?? 4,
      mode,
      cap: capOf(s.cap, mode, base),
      base,
      yaoJiang: s.yaoJiang === true,
      selfDrawOnly: s.selfDrawOnly === true,
      dealHu: s.dealHu !== false,
      gangSmall: s.gangSmall !== false,
      rounds:s.rounds??16,
    };
    return {seats:4,rules,hidden:!!s.privateRoom};
  }
  async function doCreate(target) {
    if(creating||joining||watcher||state.token)return;
    creating=true;
    clearTimeout(lobbyTick);
    screen.replaceChildren(el('div','dim','正在建房…'));
    try {
      if (!(await ensureServer())) { state.status = '没找到服务器'; drawConnect(); return; }
      const cfg=roomConfig(solo?shell.settings:undefined);
      const res = await post('create', {reuseRules:!solo,openingDice:true,solo:!!solo,practice:solo,view:'3d',name: state.name,avatar:shell.profile.avatar,cfg });
      if (!res.ok) { state.status = res.msg; drawConnect(); return; }
      state.status='';state.token = res.token; state.seat = res.seat; state.room = res.room; state.ui = null; save();
      connect();
      if(!solo)drawRoom();
      if(target?.to){
        try{await clubCall(shell.profile,'invite',{...target.to,code:res.room.code,token:res.token});shell.toast('邀请已发送');}
        catch(e){shell.toast('房间已建好，邀请失败 · '+e.message);}
      }
    } catch (e) { state.status = '连不上服务器：' + e.message; drawConnect(); }
    finally{creating=false;}
  }

  async function doJoin(code,stamp) {
    if(creating||joining||watcher||state.token)return;
    if (!/^[0-9]{4}$/.test(code || '')) { state.status = '房间码是 4 位数字'; drawConnect(); return; }
    joining=true;
    try {
      if (!(await ensureServer())) { state.status = '没找到服务器'; drawConnect(); return; }
      state.status = '正在加入…';
      const res = await post('join', { code, invitedAt:stamp, autoWatch:true, blankHands:true, name:state.name,avatar:shell.profile.avatar, token:state.token });
      if (!res.ok) { state.status = res.msg; drawConnect(); return; }
      if(res.room?.observing){
        if(!screen.isConnected){post('watch',{code,leave:true}).catch(()=>{});return;}
        state.status='';observe(code,res);return;
      }
      state.status='';state.token = res.token; state.seat = res.seat; state.room = res.room; save();
      connect();
      if(res.table)tableView(res.table);
      else if (!res.round)drawRoom();
    } catch (e) { state.status = '连不上服务器：' + e.message; drawConnect(); }
    finally { joining=false; }
  }

  async function doLeave() {
    try {await post('leave');}catch{state.ui?.client?.notice('暂时无法离开，请等待重连');return;}
    backHome();
  }
  function backHome(message){
    state.token = ''; state.room = null; state.seat = null; save();
    close();
    window.MJPlayer?.call?.(false);
    history.replaceState(null,'',location.pathname);
    shell.view = 'lobby';
    shell.render();
    if(message)shell.toast(message);
    setBGM(!document.hidden);
    const home=shell.root.firstElementChild;
    syncHistory().then(()=>{
      if(home?.isConnected&&shell.view==='lobby')shell.refreshLevel?.();
    }).catch(()=>shell.toast('战绩暂未刷新'));
  }

  function close() {
    releaseBack?.();releaseBack=null;
    ruleBox?.close();
    clearVote();
    if(watcher){
      const {code,timer,createdAt}=watcher;
      watcher=null;clearTimeout(timer);
      post('watch',{code,createdAt,leave:true}).catch(()=>{});
    }
    closeSeatMenu();
    if(waitingFrame){waitingFrame.voiceSeat=null;waitingFrame.syncVoiceSeat?.();}
    waitingFrame?.remove();waitingFrame=null;
    waitingOverlay?.remove();waitingOverlay=null;
    roomAudio?.close();roomAudio=null;
    clearTimeout(lobbyTick);
    if (net) { net.close(); net = null; }
    if (state.ui) { try { state.ui.exit(); } catch { /* ignore */ } state.ui = null; }
  }

  async function tryResume() {
    if (!state.token) return;
    try {
      const res = await post('table');
      if (!res || res.ok === false) { state.token = ''; save(); drawConnect(); return; }
      state.seat = res.room ? res.room.mySeat : state.seat;
      state.room = res.room || null;
      connect();
      if (res.table) tableView(res.table);
      else if (state.room) drawRoom();
    } catch { state.status = '服务器不可达'; drawConnect(); const retry=el('button','mini','重试');retry.onclick=tryResume;screen.append(retry); }
  }

  // ---------------------------------------------------------------- 启动
  if(solo){
    history.replaceState(null,'',location.pathname+'#solo='+encodeURIComponent(solo));
    screen.replaceChildren(el('div','dim','正在入座…'));
    if(state.token)tryResume().then(()=>{if(!state.token&&screen.isConnected)doCreate();});
    else doCreate();
    return {close,state};
  }
  if(invitedAt!==null){
    history.replaceState(null,'',location.pathname+'#net');
    if(!/^\d{4}$/.test(invitation)||!/^\d{13}$/.test(invitedAt)){
      state.status='邀请链接无效';drawConnect();
    }else{
      screen.replaceChildren(el('div','dim','正在进入房间 '+invitation+'…'));
      (async()=>{
        if(state.token){
          await tryResume();
          if(state.token){
            if(state.room&&state.room.code!==invitation)shell.toast('已在其他房间，请先离开再打开邀请');
            return;
          }
          if(!screen.isConnected)return;
          clearTimeout(lobbyTick);
          screen.replaceChildren(el('div','dim','正在进入房间 '+invitation+'…'));
        }
        await doJoin(invitation,Number(invitedAt));
      })();
    }
    return {close,state};
  }
  drawConnect();
  if(shell.pendingInvite&&!state.token){const t=shell.pendingInvite;shell.pendingInvite=null;setupInvite(t);return {close,state};}
  shell.pendingInvite=null;
  (async () => {
    const ok = await refreshServer();
    if (ok && state.token && screen.isConnected) tryResume();
  })();

  return { close, state };
}
