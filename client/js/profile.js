import {ACHIEVEMENTS_VISIBLE,XP_STEP,hiddenAwards,careerRank} from './progression.js';
import {cartoonPortrait,portraitOrder,portraitPage,portraitInput,gameRequest,serverMode,loadHistory, reportData, playerCareer, summarize, setPortrait, playerLevel} from './store.js';

// 与战绩统计使用相同的胡牌、点炮口径。历史记录由新到旧排列。
export function profileSummary(records,seat=0){
  const stats=summarize(records,seat);
  const {big,small,loss,totalScore,types}=reportData(records,seat);
  let worst=stats.best,draws=0;
  for(const r of records){
    worst=Math.min(worst,r.scores[seat]);
    if(r.winners?.length===0)draws++;
  }
  const recent=records.slice(0,10).reverse().map(r=>r.scores[seat]);
  return {...stats,big,small,loss,totalScore,worst,draws,recent,
    favorites:types.filter(([,count])=>count>0).slice(0,3)};
}

function profileStats(article,stats){
  const {total,wins,selfDraw,big,small,loss,totalScore,best,worst,draws,recent,favorites}=stats;
  const pct=n=>total?Math.round(n*1000/total)/10+'%':'—';
  const signed=n=>n>0?'+'+n:String(n);
  const section=document.createElement('section');
  section.className='profile-report';
  const metrics=[['对局',total],['胡牌',wins],['流局',draws],['累计净分',totalScore],['单局最高',best],['单局最低',worst]];
  const rates=[['大胡',big],['小胡',small],['自摸',selfDraw],['点炮',loss]];
  section.innerHTML=`
    <div class="profile-overview">
      <div class="ratio" style="--rate:${total?pct(wins):'0%'}"><strong>${pct(wins)}</strong>胜率</div>
      <div class="metrics">${metrics.map(([label,n],i)=>{
        const value=i<3?String(n):total?signed(n):'—';
        return '<div><b class="'+(value.length>6?'long-score':'')+'">'+value+'</b>'+label+'</div>';
      }).join('')}</div>
    </div>
    <div class="profile-rates">${rates.map(([label,n])=>`
      <div><span>${label}</span><b>${n} 局</b><i><em style="width:${total?pct(n):'0%'}"></em></i><strong>${pct(n)}</strong></div>`).join('')}
    </div>
    <div class="profile-charts">
      <div class="profile-recent"><h3>${recent.length?'近 '+recent.length+' 局净分':'近期得分'}<b>${total?signed(recent.reduce((a,b)=>a+b,0)):''}</b></h3></div>
      <div class="profile-hands"><h3>常胡牌型</h3></div>
    </div>`;
  article.append(section);
  const chart=section.querySelector('.profile-recent');
  const hands=section.querySelector('.profile-hands');
  function empty(parent,text){
    const p=document.createElement('p');p.textContent=text;parent.append(p);
  }
  if(recent.length){
    const peak=Math.max(1,...recent.map(Math.abs));
    const bars=document.createElement('div');bars.className='score-bars';
    bars.setAttribute('role','img');
    bars.setAttribute('aria-label','逐局得分，从早到晚 '+recent.map(signed).join('，'));
    for(const n of recent){
      const bar=document.createElement('i');
      bar.className=n<0?'down':n===0?'even':'';
      bar.style.height=Math.max(3,Math.abs(n)*48/peak)+'%';
      bar.title=signed(n);
      bars.append(bar);
    }
    chart.append(bars);
  }else empty(chart,'暂无战绩');
  for(const [name,n] of favorites){
    const row=document.createElement('div');
    const type=document.createElement('span');type.textContent=name;
    const track=document.createElement('i'),fill=document.createElement('em');
    fill.style.width=(100*n/favorites[0][1])+'%';track.append(fill);
    const count=document.createElement('b');count.textContent=n+' 次';
    row.append(type,track,count);hands.append(row);
  }
  if(!favorites.length)empty(hands,'暂无胡牌记录');
}

export function openPlayerCard(nick, avatar, seat, changeAvatar,peer=false) {
  const history = loadHistory().filter(r => !r.legacy && Array.isArray(r.scores) && Number.isFinite(r.scores[seat]) &&
    (peer ? r.mode==='online'&&r.names?.[seat]===nick : !seat || r.mode === 'solo' || (r.mode!=='online' && r.seed != null && Array.isArray(r.log) && r.players?.length === 4)));
  const stats = profileSummary(history,seat);
  const level=playerLevel();
  const card = document.createElement('dialog');
  card.className = 'player-card';
  card.setAttribute('aria-label','个人资料');
  card.innerHTML = `<article>
    <header><button class="dismiss" aria-label="关闭">×</button>
      ${changeAvatar?'<button type="button" class="portrait" aria-label="更换头像" aria-expanded="false"></button>':'<div class="portrait"></div>'}<h2></h2><small></small>
    </header>
  </article>`;
  profileStats(card.querySelector('article'),stats);
  const name=card.querySelector('h2');name.textContent=nick;
  if([...nick].length>6)name.className='long-nick';
  if(peer||seat)card.querySelector('small').textContent=peer?'联机牌友':'电脑牌友';
  if(!peer&&!seat){
    const small=card.querySelector('small');
    small.textContent='Lv. '+level.level;
    const meter=document.createElement('progress');
    meter.className='xp-meter';meter.max=XP_STEP;meter.value=level.progress;
    small.append(meter,level.progress+'/'+XP_STEP);
    const rank=document.createElement('span');
    rank.className='profile-rank';
    rank.textContent=careerRank(level.level).name;
    name.after(rank);
    if(ACHIEVEMENTS_VISIBLE){
      const trophy=document.createElement('span');
      trophy.className='profile-trophies';
      const count=hiddenAwards(playerCareer()).length;
      trophy.setAttribute('aria-label','已获奖杯 '+count+' 枚');
      trophy.textContent=String(count);
      small.after(trophy);
    }
  }
  const portrait=card.querySelector('.portrait');
  setPortrait(portrait,avatar);
  if (changeAvatar) {
    portrait.onclick=()=>{
      if(card.querySelector('.portrait-picker')){closePicker();return;}
      openPicker();
    };
  }
  function closePicker(){
    card.querySelector('.portrait-picker')?.remove();
    card.classList.remove('editing-avatar');
    portrait.setAttribute('aria-expanded','false');
    portrait.focus();
  }
  function openPicker(){
    card.classList.add('editing-avatar');
    portrait.setAttribute('aria-expanded','true');
    const picker = document.createElement('div');
    picker.className = 'portrait-picker';
    const select=value=>{
      changeAvatar(value);
      avatar=value;
      portrait.style.background='';
      setPortrait(portrait,value);
      closePicker();
    };
    const buttons=[];
    for (const i of portraitOrder) {
      const b = document.createElement('button');
      setPortrait(b,i);
      b.setAttribute('aria-label','选择头像 '+(i+1));
      b.setAttribute('aria-pressed',String(Number.isInteger(avatar)&&i===cartoonPortrait(avatar)));
      b.onclick = () => select(i);
      buttons.push(b);picker.append(b);
    }
    const more=document.createElement('button');
    more.className='portrait-more';portraitPage(buttons,more);picker.append(more);
    if(serverMode||window.MJPlayer?.setPortraitData){
      const upload=document.createElement('button');upload.textContent='上传头像';upload.className='avatar-upload';
      const input=portraitInput(async image=>{
        if(!serverMode){select(image);return;}
        for(const b of buttons)b.disabled=true;
        upload.disabled=true;upload.textContent='上传中…';
        try{
          const r=await gameRequest({t:'community',op:'avatar',image});
          select(r.avatar);
        }finally{upload.disabled=false;for(const b of buttons)b.disabled=false;}
      },msg=>upload.textContent=msg);
      upload.onclick=()=>input.click();picker.append(input,upload);
    }
    const back=document.createElement('button');
    back.textContent='返回资料';back.className='portrait-back';back.onclick=closePicker;
    picker.append(back);
    card.querySelector('article').append(picker);
    card.scrollTop=0;
  }
  card.oncancel=e=>{if(card.classList.contains('editing-avatar')){e.preventDefault();closePicker();}};
  card.onclick = e => { if(e.target===card || e.target.closest('.dismiss')) card.close(); };
  card.onclose = () => card.remove();
  document.body.append(card);
  card.showModal();
}

// 操作栏在横屏下只有定位锚点，实际按钮会跨行；按每个按钮的可见位置避让。
export function actionCeiling(left,right){
  let limit=innerHeight*.76;
  for(const b of document.querySelectorAll('#actbar button[data-kind]')){
    const r=b.getBoundingClientRect();
    if(r.width&&r.left<right+6&&r.right>left-6)limit=Math.min(limit,r.top-(b.dataset.weight?31:9));
  }
  return limit;
}
let peerOpen;
export function refitPeerBubble(){peerOpen?.place();}
export function closePeerBubble(){peerOpen?.close();}
export function peerBubble(anchor,nick,avatar,online,interact,muted,seat,addVoice,replies){
  const toggle=peerOpen?.anchor===anchor;
  closePeerBubble();
  if(toggle)return;
  const box=document.createElement('aside');
  box.className='peer-pop';
  box.setAttribute('aria-label','牌友资料');
  const add=(parent,tag,text)=>{
    const node=document.createElement(tag);node.textContent=text;parent.append(node);return node;
  };
  const row=add(box,'header','');
  setPortrait(add(row,'span',''),avatar);
  const info=add(row,'div','');
  add(info,'strong',nick);
  let games=0,wins=0;
  for(const r of loadHistory()){
    if(r.legacy||!r.names||r.mode!==(online?'online':'solo'))continue;
    const i=r.names.indexOf(nick);
    if(i<=0)continue;
    games++;
    if(r.winners?.some(w=>w.seat===i))wins++;
  }
  add(info,'small',games?'同桌 '+games+' 局 · 胜率 '+Math.round(wins*100/games)+'%':'暂无同桌记录');
  let replyTimer;
  const close=()=>{
    clearTimeout(replyTimer);
    box.remove();peerOpen=null;
    document.removeEventListener('pointerdown',outside,true);
    window.removeEventListener('resize',close);
    document.removeEventListener('keydown',key);
  };
  const key=e=>{if(e.key==='Escape')close();};
  const outside=e=>{if(!anchor.contains(e.target)&&!box.contains(e.target))close();};
  // 只在主动查看刚刚互动的牌友时给回礼入口，不弹窗、不自动发送。
  const gift=replies?.get(seat);
  let reply;
  if(online&&interact&&gift&&!muted.has(seat)&&gift.until>performance.now()){
    const left=gift.until-performance.now();
    reply=add(row,'button','');
    reply.className='gesture-reply';
    reply.title='回礼 · '+GESTURES[gift.index];reply.setAttribute('aria-label',reply.title);
    const icon=add(reply,'img','');
    icon.src='assets/table/gesture'+gift.index+'.svg';icon.alt='';
    reply.onclick=()=>{
      if(muted.has(seat)||gift.until<=performance.now()){reply.remove();return;}
      close();interact(gift.index);
    };
    replyTimer=setTimeout(()=>reply.remove(),left);
  }
  const dismiss=add(row,'button','×');dismiss.setAttribute('aria-label','收起资料');dismiss.onclick=close;
  addVoice?.(box);
  if(interact){
    const nav=add(box,'nav','');
    GESTURES.forEach((label,i)=>{
      const b=add(nav,'button',''),img=add(b,'img','');
      img.src='assets/table/gesture'+i+'.svg';img.alt='';
      b.title=label;b.setAttribute('aria-label',label);add(b,'span',label);
      b.onclick=()=>{close();interact(i);};
    });
    if(online){
      const quiet=add(box,'button','');
      const refresh=()=>{quiet.textContent=muted.has(seat)?'恢复此人互动':'本局屏蔽此人互动';};
      quiet.onclick=()=>{
        if(muted.has(seat))muted.delete(seat);
        else {muted.add(seat);replies?.delete(seat);reply?.remove();}
        refresh();
      };
      refresh();
    }
  }
  document.body.append(box);
  const a=anchor.getBoundingClientRect(),right=a.left<innerWidth/2;
  const left=Math.max(6,Math.min(innerWidth-box.offsetWidth-6,right?a.right+10:a.left-box.offsetWidth-10));
  box.style.left=left+'px';
  const place=()=>{
    const bottom=actionCeiling(left,left+box.offsetWidth);
    const clipped=bottom<box.scrollHeight+8;
    box.style.maxHeight=Math.max(0,bottom-6)+'px';
    box.style.overflowY=clipped?'auto':'';
    const top=Math.max(6,Math.min(bottom-box.offsetHeight,a.top+(a.height-box.offsetHeight)/2));
    box.style.top=top+'px';
    box.style.setProperty('--arrow',Math.max(14,Math.min(box.offsetHeight-14,a.top+a.height/2-top))+'px');
  };
  place();
  box.classList.toggle('point-right',!right);
  peerOpen={anchor,close,place};
  document.addEventListener('pointerdown',outside,true);
  window.addEventListener('resize',close);
  document.addEventListener('keydown',key);
}
export const GESTURES=['递茶','浇水','打拳','送花','请嗦粉','点赞'];
