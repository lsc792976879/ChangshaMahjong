import {displayKey,displayOption,settingsPages,audioLevel,saveLevel,setBGM,duckMusic,volumeControls,volumeSlider} from './sound.js';
import {feedbackButton} from './feedback.js';
import {updateButton} from './updates.js';
import {accountKey} from './store.js';

const pcm=Float32Array.from({length:256},(_,i)=>{
  const u=255-i;
  return ((u&128)?-1:1)*((((u&15)*8+132)<<((u>>4)&7))-132)/32768;
});

export function audioPanel({onExit,exitText,feedbackContext,onDissolve,waiting=false}={}){
  function add(parent,tag,label,cls){
    const el=document.createElement(tag);
    if(label)el.textContent=label;
    if(cls)el.className=cls;
    parent.append(el);return el;
  }
  const dock=add(document.body,'div',null,'mix-dock');
  const gear=add(dock,'button',null,'settings-gear');
  const listen=add(dock,'button',null,'room-mic room-listen'),mute=add(dock,'button',null,'room-mic');
  let listening=true,heard=false,restoreMusic;
  let waitingSeat=null,footerAction;
  gear.setAttribute('aria-label','设置');
  mute.hidden=true;
  const panel=add(document.body,'dialog',null,'mix-panel');
  panel.setAttribute('aria-label','对局设置');
  const top=add(panel,'header');
  add(top,'strong','设置');
  const feedback=feedbackButton(feedbackContext),update=updateButton(panel,true);
  let settingsGeneration=0;
  top.append(update,feedback);
  const close=add(top,'button','×');close.setAttribute('aria-label','关闭设置');
  close.onclick=()=>panel.close();
  const settling=()=>document.body.classList.contains('finishing')||document.querySelector('#settle.show');
  const match=document.createElement('div');match.className='match-options';
  const controls=add(match,'div',null,'display-options');
  const wallChoice=add(controls,'button'),riverChoice=add(controls,'button');
  const recap=add(match,'details',null,'settings-recap');recap.hidden=true;
  const body=document.createElement('div');body.className='mix-body';
  const pages=settingsPages(body,{game:match,onDisplay:()=>{
    toggle.checked=displayOption('showWall');
    tidy=displayOption('tidyRiver');
    updateMode();obstruction(false);
    window.dispatchEvent(new Event('mj-wall-change'));
  }});
  panel.append(pages);
  gear.onclick=()=>{if(!settling()){pages.select();panel.showModal();}};
  if(onExit||onDissolve){
    const footer=add(match,'footer');
    if(onDissolve){
      const dissolve=footerAction=add(footer,'button','申请解散房间');
      dissolve.onclick=()=>{panel.close();onDissolve();};
    }else{
      const leave=add(footer,'button',exitText);
      leave.onclick=()=>{panel.close();onExit();};
    }
  }
  const game=add(body,'section');
  const chat=add(body,'section'),head=add(chat,'div',null,'mix-head');
  add(head,'h3','房间语音');
  const state=add(head,'small','仅联机对局可用');
  const sharedNote=add(chat,'small','房间语音与观战席互通');
  const actions=add(chat,'div',null,'mix-actions'),mic=add(actions,'button','开启麦克风'),noise=add(actions,'button');
  const status=add(chat,'small');
  const people=add(chat,'div');
  let room,token,voiceKey,ctx,socket,retry,ready=false,stream,capture,loaded,requestId=0,signature='',pending=false;
  let handshake,connectionError='',replaced=false,recoverTimer,recoverUntil=0;
  let audience=[];
  let denoise=audioLevel('denoise',1)>0;
  const tracks=new Map();
  const master=volumeControls(game,updateGains);
  const layout=add(document.body,'div',null,'table-layout');
  if(waiting)dock.hidden=layout.hidden=true;
  const warning=add(layout,'label',null,'wall-warning');
  const toggle=add(warning,'input');
  toggle.type='checkbox';
  toggle.checked=displayOption('showWall');
  const caption=add(warning,'span','显示牌墙');
  function obstruction(blocked){
    wallChoice.textContent='显示牌墙 · '+(toggle.checked?'开':'关');
    wallChoice.setAttribute('aria-pressed',String(toggle.checked));
    const pulse=blocked&&toggle.checked;
    caption.textContent=pulse?'遮挡 · 点此隐藏':'显示牌墙';
    toggle.setAttribute('aria-label',caption.textContent);
    warning.className=pulse?'wall-warning wall-pulse':'wall-warning';
  }
  wallChoice.onclick=()=>{toggle.checked=!toggle.checked;toggle.onchange();};
  riverChoice.onclick=()=>mode.onclick();
  obstruction(false);
  toggle.onchange=()=>{
    obstruction(false);
    saveLevel(displayKey('showWall'),Number(toggle.checked));
    window.dispatchEvent(new Event('mj-wall-change'));
  };
  const mode=add(layout,'button',null,'river-toggle');
  mode.type='button';
  add(mode,'span','牌河 · ');
  const modeLabel=add(mode,'span');
  let tidy=displayOption('tidyRiver');
  function updateMode(){
    modeLabel.textContent=tidy?'整齐':'散落';
    riverChoice.textContent='牌河 · '+modeLabel.textContent;
    mode.setAttribute('aria-label','牌河 · '+modeLabel.textContent);
    mode.setAttribute('aria-pressed',String(tidy));
  }
  updateMode();
  mode.onclick=()=>{
    tidy=!tidy;updateMode();
    saveLevel(displayKey('tidyRiver'),Number(tidy));
    window.dispatchEvent(new Event('mj-wall-change'));
  };
  function updateGains(){
    for(const t of tracks.values())if(t.gain)t.gain.gain.value=listening?+master.field.value/100*(+t.field.value/100):0;
  }
  function isLive(){return !!stream||!!nativeId&&background;}
  function refresh(){
    const live=isLive();
    mic.textContent=pending?'取消开麦':live?'关闭麦克风':'开启麦克风';
    mic.classList.toggle('live',live);
    mute.hidden=listen.hidden=!token;
    duckMusic(live||heard);
    for(const b of [listen,waitingSeat?.listen]){
      if(!b)continue;
      b.setAttribute('aria-pressed',String(listening));
      b.setAttribute('aria-label',listening?'关闭收听并关麦':'收听房间语音');
      b.classList.toggle('mic-on',listening);
    }
    const retryable=disconnected||!!connectionError;
    const label=live?'关闭麦克风':disconnected?'加入语音':connectionError?'重新连接语音':pending?'取消开麦':ready?'开启麦克风':'语音连接中';
    for(const button of [mute,waitingSeat?.button]){
      if(!button)continue;
      button.disabled=!retryable&&!ready&&!pending&&!live;
      button.classList.toggle('mic-on',live);
      button.classList.toggle('mic-busy',pending||button.disabled||!!recoverUntil);
      button.classList.toggle('mic-retry',retryable);
      button.setAttribute('aria-label',label);
      button.setAttribute('aria-pressed',String(live));
    }
    noise.textContent='降噪 '+(denoise?'开':'关');
    noise.setAttribute('aria-pressed',String(denoise));
    mic.disabled=!ready&&!pending&&!live;
    actions.hidden=!token;
    sharedNote.hidden=!token;
    if(recoverUntil){state.textContent='正在恢复语音';return;}
    if(disconnected){
      mic.disabled=false;mic.textContent='加入语音';state.textContent='已退出语音';return;
    }
    if(connectionError){
      mic.disabled=false;
      mic.textContent='重新连接';state.textContent=connectionError;return;
    }
    if(token)state.textContent=ready?(live?(nativeId?'通话中 · '+route:'已开麦'):'已连接'):'连接中…';
  }
  function unlock(){
    if(audioLevel('music',.19))setBGM(true);
    if(!token)return;
    try{
      ctx??=new AudioContext({latencyHint:'interactive'});
      if(ctx.state==='suspended'||ctx.state==='interrupted')ctx.resume().catch(()=>{});
    }catch{status.textContent='设备不支持实时语音';}
  }
  document.addEventListener('pointerdown',unlock,true);
  document.addEventListener('keydown',unlock,true);
  const waitingDoc=waiting?window.frameElement?.ownerDocument:null;
  waitingDoc?.addEventListener('pointerdown',unlock,true);
  const stopWaiting=()=>waitingDoc?.removeEventListener('pointerdown',unlock,true);
  window.addEventListener('pagehide',stopWaiting);
  window.addEventListener('storage',e=>{
    if(!waiting||!token)return;
    if(e.key==='mj.audio.music')setBGM(!document.hidden);
    if(e.key==='mj.audio.voice')master.sync();
    for(const [i,t] of tracks){
      if(e.key==='mj.audio.peer.'+(t.uid||room.code+'.'+i))t.sync();
    }
    updateGains();
  });
  let speaker,background=false,disconnected=false,nativeId='',nativeTimer,route='系统默认';
  function sender(){
    let last=performance.now(),credit=4;
    return data=>{
      if(!ready||!audible()||socket?.readyState!==1||socket.bufferedAmount>=2400)return;
      const now=performance.now();
      credit=Math.min(4,credit+(now-last)/40);last=now;
      if(credit<1)return;
      credit--;socket.send(data);
    };
  }
  let sendNative;
  function voiceError(reason){
    stopMic();status.textContent=reason;
    if(waiting)return waitingSeat?.notify(reason);
    if(!settling()&&!document.hidden&&!panel.open&&!document.querySelector('dialog[open]')){pages.select(body);panel.showModal();}
  }
  function nativeMessage(e){
    if(!nativeId||typeof e.data!=='string'||e.source!=null)return;
    const prefix='mj-voice:'+nativeId+':';
    if(!e.data.startsWith(prefix))return;
    const payload=e.data.slice(prefix.length);
    if(payload==='ping'){window.MJPlayer.voiceAck(nativeId);return;}
    if(payload.startsWith('error:'))return voiceError(payload.slice(6));
    if(payload.startsWith('route:')){route=payload.slice(6);refresh();return;}
    if(payload==='ready'){
      clearTimeout(nativeTimer);
      pending=false;background=true;
      if(speaker)speaker.gain.value=0;
      status.textContent='后台仍可通话';refresh();return;
    }
    if(background&&payload.startsWith('frame:')&&payload.length===646){
      const data=atob(payload.slice(6));
      if(data.length===480)sendNative(Uint8Array.from(data,c=>c.charCodeAt(0)));
    }
  }
  function beginNative(){
    if(!ready||!listening)return;
    route='系统默认';pending=true;status.textContent='';refresh();
    sendNative=sender();
    nativeId=Array.from(crypto.getRandomValues(new Uint8Array(16)),x=>x.toString(16).padStart(2,'0')).join('');
    window.__mjCallId=nativeId;
    try{
      window.parent.addEventListener('message',nativeMessage);
      nativeTimer=setTimeout(()=>voiceError('原生语音未启动，请重新开麦'),25000);
      window.MJPlayer.beginVoice(nativeId,denoise);
    }catch{voiceError('无法启动原生通话');}
  }
  const audible=()=>!document.hidden||background;
  // Device AGC can pump up the fan noise between sentences.
  const constraints=()=>({channelCount:1,echoCancellation:true,noiseSuppression:denoise,autoGainControl:!denoise});
  function stopMic(){
    clearTimeout(recoverTimer);recoverUntil=0;
    if(nativeId){
      const ended=nativeId;
      clearTimeout(nativeTimer);nativeId='';delete window.__mjCallId;
      window.parent.removeEventListener('message',nativeMessage);
      window.MJPlayer.endVoice(ended);
      if(speaker)speaker.gain.value=1;
    }else if(background)window.MJPlayer.call(false);
    background=false;
    if(status.textContent==='后台仍可通话')status.textContent='';
    requestId++;pending=false;
    if(capture){
      try{speaker?.disconnect(capture);}catch{}
      capture.port.onmessage=null;capture.disconnect();capture=null;
    }
    stream?.getTracks().forEach(t=>t.stop());stream=null;refresh();
  }
  listen.onclick=()=>{
    listening=!listening;
    if(!listening){
      clearTimeout(restoreMusic);heard=false;
      stopMic();
    }else unlock();
    updateGains();refresh();
  };
  mute.onclick=async()=>{
    const generation=settingsGeneration;
    await mic.onclick();
    if(generation!==settingsGeneration||settling())return;
    if(ready&&!isLive()&&!pending&&status.textContent&&!panel.open){
      if(waiting)waitingSeat?.notify(status.textContent);
      else {pages.select(body);panel.showModal();}
    }
  };
  noise.onclick=()=>{
    denoise=!denoise;saveLevel('denoise',Number(denoise));
    if(nativeId)window.MJPlayer.setVoiceNoise(nativeId,denoise);
    if(capture)capture.port.postMessage(denoise);
    stream?.getAudioTracks()[0]?.applyConstraints(constraints())
      .catch(()=>status.textContent='设备降噪切换失败，请重新开麦');
    refresh();
  };
  mic.onclick=async()=>{
    if(!token)return;
    if(pending||isLive()){stopMic();return;}
    if(!listening)listen.onclick();
    if(disconnected||connectionError){
      disconnected=false;replaced=false;clearTimeout(retry);connect();return;
    }
    unlock();
    if(typeof window.MJPlayer?.beginVoice==='function')return beginNative();
    if(!ctx?.audioWorklet||!navigator.mediaDevices?.getUserMedia){status.textContent='请使用新版浏览器或新版安卓客户端';return;}
    const id=++requestId;pending=true;status.textContent='';refresh();
    let source;
    try{
      source=await navigator.mediaDevices.getUserMedia({audio:constraints()});
      if(id!==requestId){source.getTracks().forEach(t=>t.stop());return;}
      stream=source;
      stream.getAudioTracks()[0].onended=()=>{if(id===requestId)stopMic();};
      loaded??=ctx.audioWorklet.addModule('js/micProcessor.js').catch(e=>{loaded=null;throw e;});
      await loaded;
      if(id!==requestId)return;
      const low=ctx.createBiquadFilter();low.type='lowpass';low.frequency.value=5000;
      const high=ctx.createBiquadFilter();high.type='highpass';high.frequency.value=140;
      capture=new AudioWorkletNode(ctx,'room-mic',{numberOfInputs:2,channelCount:1,channelCountMode:'explicit'});
      playback().connect(capture,0,1);
      capture.port.postMessage(denoise);
      // Drop stale frames after a main-thread stall instead of bursting through
      // the relay's packet budget and getting disconnected.
      const send=sender();
      capture.port.onmessage=e=>send(e.data);
      ctx.createMediaStreamSource(stream).connect(high).connect(low).connect(capture).connect(ctx.destination);
      if(typeof window.MJPlayer?.call==='function'){
        window.MJPlayer.call(true);background=true;
        status.textContent='后台仍可通话';
      }
      pending=false;refresh();
    }catch(e){
      if(id!==requestId)return;
      stopMic();status.textContent=({
        NotAllowedError:'未获麦克风权限，请在系统设置中允许',
        NotReadableError:'麦克风被占用或无法读取，请关闭其他通话后重试',
        NotFoundError:'没有检测到麦克风，请检查设备连接'
      })[e.name]||'麦克风不可用，请检查设备后重试';
    }
  };
  function playback(){
    if(!speaker){speaker=ctx.createGain();speaker.connect(ctx.destination);}
    return speaker;
  }
  function receive(bytes){
    const t=tracks.get(bytes[0]);
    if(!t||bytes.length!==481||!audible()||!listening)return;
    if(+master.field.value&&+t.field.value&&bytes.subarray(1).some(b=>Math.abs(pcm[b])>.012)){
      heard=true;duckMusic(true);clearTimeout(restoreMusic);
      restoreMusic=setTimeout(()=>{heard=false;duckMusic(isLive());},780);
    }
    if(!t.timer)t.name.classList.add('speaking');
    clearTimeout(t.timer);
    t.timer=setTimeout(()=>{t.timer=null;t.name.classList.remove('speaking');},260);
    if(nativeId&&background){
      const percent=Math.round(+master.field.value*(+t.field.value/100));
      window.MJPlayer.voiceFrame(nativeId,bytes[0],btoa(String.fromCharCode(...bytes.subarray(1))),percent);
      return;
    }
    if(ctx?.state!=='running'||!+t.field.value||!+master.field.value)return;
    if(!t.gain){t.gain=ctx.createGain();t.gain.connect(playback());updateGains();}
    const now=ctx.currentTime;
    if(t.next>now+.24)return;
    const buffer=ctx.createBuffer(1,480,12000),samples=buffer.getChannelData(0);
    for(let i=0;i<480;i++)samples[i]=pcm[bytes[i+1]];
    const src=ctx.createBufferSource();src.buffer=buffer;src.connect(t.gain);
    const at=t.next>=now?t.next:now+.065;
    src.start(at);t.next=at+.04;
  }
  function failed(ws,message,taken=false,revoked=false){
    if(socket!==ws)return;
    clearTimeout(handshake);clearTimeout(retry);
    socket=null;ready=false;connectionError=message;replaced=taken;
    const wasOpen=isLive()||pending;
    // Keep an already-open capture for a brief transport outage only. Sender
    // drops all frames until the same membership has authenticated again.
    if(isLive()&&!taken&&!revoked&&!disconnected&&audible()){
      if(!recoverUntil){
        recoverUntil=Date.now()+12000;
        recoverTimer=setTimeout(()=>{stopMic();status.textContent='语音中断，请重新开麦';},12000);
      }
      refresh();
    }else stopMic();
    if(ws&&ws.readyState<2)ws.close();
    if(wasOpen&&!recoverUntil)status.textContent='语音中断，重连后请手动开麦';
    // Never fight another device for the same seat.
    if(!taken&&audible())retry=setTimeout(connect,recoverUntil?700:3000);
  }
  function connect(){
    if(!token||disconnected||replaced||!audible()||socket)return;
    clearTimeout(retry);connectionError='';refresh();
    if(ctx?.state==='suspended'||ctx?.state==='interrupted')ctx.resume().catch(()=>{});
    let ws;
    try{ws=socket=new WebSocket('wss://'+location.host+'/voice');}
    catch{return failed(socket,'无法连接语音');}
    handshake=setTimeout(()=>failed(ws,'语音连接超时'),6000);
    ws.binaryType='arraybuffer';
    ws.onopen=()=>{
      if(ws!==socket)return;
      const watch=/^watch:(\d{4}):(\d+)$/.exec(token);
      if(voiceKey!==accountKey()){disconnected=true;pause();refresh();return;}
      try{ws.send(JSON.stringify({key:voiceKey,shared:true,...(watch?
        {watch:{code:watch[1],createdAt:Number(watch[2])}}:{token})}));}
      catch{failed(ws,'语音验证失败');}
    };
    ws.onmessage=e=>{
      if(socket!==ws)return;
      if(e.data==='ready'){
        if(recoverUntil&&Date.now()>=recoverUntil)stopMic();
        clearTimeout(recoverTimer);recoverUntil=0;
        clearTimeout(handshake);ready=true;status.textContent='';refresh();
      }else if(ready&&typeof e.data==='string'){
        let roster;
        try{roster=JSON.parse(e.data).listeners;}catch{return;}
        if(!Array.isArray(roster)||roster.length>32)return;
        audience=roster.filter(v=>Array.isArray(v)&&Number.isInteger(v[0])&&v[0]>=4&&v[0]<36&&typeof v[1]==='string');
        syncPeople();
      }
      else if(ready&&e.data instanceof ArrayBuffer)receive(new Uint8Array(e.data));
    };
    ws.onclose=e=>{
      failed(ws,e.code===4009?'其他设备已连接':e.code===4003?'房间连接中断':'语音已断开',e.code===4009,e.code===4003);
    };
  }
  function pause(){
    clearTimeout(restoreMusic);heard=false;
    clearTimeout(handshake);clearTimeout(retry);ready=false;stopMic();
    const ws=socket;socket=null;ws?.close();
    ctx?.suspend().catch(()=>{});
    if(document.hidden)setBGM(false);
  }
  const resume=()=>{if(ctx&&token&&!disconnected)unlock();connect();if(!waiting&&audioLevel('music',.19))setBGM(true);};
  function nativeAction(kind){
    if(kind==='mj-leave-call'){disconnected=true;pause();refresh();if(!waiting&&!document.hidden&&audioLevel('music',.19))setBGM(true);}
    if(kind==='mj-mute-call'){stopMic();if(document.hidden)pause();}
  }
  for(const name of ['mj-leave-call','mj-mute-call'])window.addEventListener(name,()=>nativeAction(name));
  window.addEventListener('message',e=>{
    if(e.source===window.parent&&e.origin===location.origin)nativeAction(e.data);
  });
  document.addEventListener('visibilitychange',()=>{
    if(!document.hidden)return resume();
    if(!background)return pause();
    setBGM(false);
    if(ctx?.state==='suspended')ctx.resume().catch(()=>{});
  });
  if(!document.hidden&&globalThis.Audio)setBGM(true);
  window.addEventListener('pagehide',()=>{pause();setBGM(false);});
  window.addEventListener('pageshow',connect);
  window.addEventListener('online',connect);
  function syncPeople(){
    if(!room)return;
    const self=room.observing?null:room.mySeat;
    const id=JSON.stringify([self,room.seats.map(s=>[s?.uid,s?.name,s?.bot,s?.online]),audience]);
    if(signature===id)return;
    signature=id;
    for(const t of tracks.values()){clearTimeout(t.timer);t.gain?.disconnect();}
    people.replaceChildren();tracks.clear();
    room.seats.forEach((s,i)=>{
      if(!s||s.bot||i===self)return;
      const row=volumeSlider(people,s.name+(s.online?'':' · 离线'),'peer.'+(s.uid||room.code+'.'+i),1,updateGains);
      row.uid=s.uid;tracks.set(i,row);
    });
    for(const [i,name] of audience){
      const row=volumeSlider(people,name+' · 观战','peer.watch.'+name,1,updateGains);
      tracks.set(i,row);
    }
    if(!tracks.size&&token)add(people,'small','暂无其他真人玩家');
  }
  refresh();
  return {
    obstruction,
    closeForSettlement(){
      settingsGeneration++;
      feedback.closeForSettlement();
      update.closeForSettlement();
      if(panel.open)panel.close();
    },
    waitingSeat(next){
      if(waitingSeat){waitingSeat.button.onclick=null;if(waitingSeat.listen)waitingSeat.listen.onclick=null;}
      waitingSeat=next;
      if(!next){
        token=null;pause();signature='';audience=[];connectionError='';disconnected=replaced=false;
        return;
      }
      next.button.onclick=mute.onclick;
      if(next.listen)next.listen.onclick=listen.onclick;
      this.seats(next.room);
      this.start(next.token);
      refresh();
    },
    enterTable(observing){
      stopWaiting();
      if(waitingSeat){waitingSeat.button.onclick=null;if(waitingSeat.listen)waitingSeat.listen.onclick=null;}
      waitingSeat=null;waiting=false;dock.hidden=layout.hidden=false;
      if(observing&&footerAction){
        footerAction.textContent='退出观战';
        footerAction.onclick=()=>{panel.close();onExit();};
      }
      if(!document.hidden&&globalThis.Audio)setBGM(true);
    },
    peerVolume(box,index){
      const peer=tracks.get(index);
      if(!token||!peer)return;
      const label=add(box,'label',null,'peer-volume');
      add(label,'span','语音音量');
      const slider=add(label,'input');
      slider.type='range';slider.min=0;slider.max=100;slider.value=peer.field.value;
      slider.setAttribute('aria-label',room.seats[index].name+'的语音音量');
      const out=add(label,'output');
      const paint=()=>{out.textContent=+slider.value?slider.value+'%':'静音';};
      paint();
      slider.oninput=()=>{
        // Seat refreshes rebuild the mixer. Never send an old bubble's value to a replacement player.
        const current=tracks.get(index);
        if(!current||current.uid!==peer.uid){
          slider.disabled=true;return;
        }
        current.field.value=slider.value;
        current.field.oninput();
        paint();
      };
    },
    summary(number,lines){
      recap.hidden=false;recap.replaceChildren();
      add(recap,'summary','最近一局 · 第 '+number+' 局');
      for(const line of lines)add(recap,'div',line);
    },
    start(seatToken){
      if(!seatToken||location.protocol!=='https:')return;
      if(token===seatToken&&voiceKey===accountKey())return;
      if(token){pause();audience=[];syncPeople();disconnected=replaced=false;}
      token=seatToken;voiceKey=accountKey();refresh();connect();
    },
    seats(next){
      room=next;syncPeople();
    }
  };
}
