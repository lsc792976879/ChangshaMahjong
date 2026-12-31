import {setPortrait} from './store.js';
import {decorateChoice,callsPending} from './sound.js';
// 翻牌与观战只负责显示。牌面、等待时间、座位权限均由服务端给出。
export function roundPanel({tileImg,request,follow,fx,animating=()=>false}){
  const dock=document.createElement('div');dock.id='audience';
  const layer=document.createElement('div');layer.id='gang-peek';layer.hidden=true;
  document.body.append(dock,layer);
  const make=(tag,txt)=>{const el=document.createElement(tag);if(txt)el.textContent=txt;return el;};
  const btn=(label,fn)=>{const b=make('button',label);b.onclick=fn;return b;};
  let identity='',timer,stamp='',again=0,settingsOpen=false;
  const updateExtension=extensionBar(dock,request);
  let latest;
  function seats(room,solo=false){
    latest=room;
    const {seats,mySeat,watchers=[],observing}=room;
    const signature=JSON.stringify([solo,seats,watchers,mySeat,observing,room.hiddenCount,settingsOpen,room.phase]);
    if(signature===stamp)return updateExtension(room);
    stamp=signature;dock.replaceChildren();
    if(solo)return updateExtension(room);
    // 服务端的座位是绝对座次，画面中的 0 始终是当前视角。
    for(let i=0;i<4;i++){
      const anchor=document.querySelector('#seat'+i+' .pava');
      if(!anchor)continue;
      anchor.querySelector('.watch-badge')?.remove();
      const group=watchers.filter(w=>w.seat===(mySeat+i)%4);
      if(!group.length)continue;
      const badge=make('span');
      badge.className='watch-badge';
      badge.title=group.map(w=>w.name).join('、')+' 正在观战';
      const face=make('span');
      if(group[0].avatar!=null)setPortrait(face,group[0].avatar);
      else face.textContent=Array.from(group[0].name)[0];
      const eye=make('small',group.length>1?String(group.length):'');
      badge.append(face,eye);
      anchor.append(badge);
    }
    const users=seats.filter(s=>s?.online&&!s.bot).length;
    const header=btn((users+watchers.length)+' 人在线 · '+watchers.length+' 观战 '+(observing?(settingsOpen?'▴':'▾'):'⚙'),()=>{
      settingsOpen=!settingsOpen;seatsUpdate();
    });
    const seatsUpdate=()=>{stamp='';refreshSeats(latest);};
    dock.append(header);
    updateExtension(room);
    if(observing){
      const selector=make('select');selector.setAttribute('aria-label','观战视角');
      seats.forEach((s,i)=>{
        const label=i===mySeat&&room.hiddenCount!=null?'隐藏 '+room.hiddenCount+' 张':s.watch===false?'公开牌':'';
        const o=make('option',(label?label+' · ':'')+s.name);
        o.value=i;o.selected=i===mySeat;selector.append(o);
      });
      selector.onchange=()=>follow(+selector.value);dock.append(selector);decorateChoice(selector);
      const trigger=selector.nextElementSibling?.querySelector('button');
      if(trigger)trigger.style.cssText='white-space:nowrap;max-width:39vw;overflow:hidden;text-overflow:ellipsis';
    }

    if(settingsOpen&&!observing){
      const allow=seats[mySeat].watch!==false;
      const toggle=btn('允许观战　'+(allow?'开':'关'),()=>request('permission',{allow:!allow}));
      toggle.setAttribute('aria-pressed',String(allow));dock.append(toggle);
    }
    if(watchers.length&&settingsOpen){
      const list=make('div');list.className='who-watches';
      for(const w of watchers)list.append(make('small',w.name+' → '+seats[w.seat].name));
      dock.append(list);
    }
  }
  const refreshSeats=seats;
  function clear(){
    clearTimeout(timer);identity='';layer.hidden=true;layer.replaceChildren();
  }
  function show(view,room){
    const f=view.flip;
    if(!f){clear();return;}
    const owner=room.mySeat===f.owner&&!room.observing;
    const key=[view.roundNo,f.seq,room.mySeat].join('.');
    if(key!==identity){
      clear();identity=key;again=0;
      const panel=make('section'),row=make('div'),foot=make('footer'),status=make('small');
      row.className='gang-cards';
      panel.append(make('b','开杠亮墩 · '+room.seats[f.owner].name),row,foot);
      const act=(move,index)=>request('flip',{seq:f.seq,roundNo:view.roundNo,move,index});
      f.open.forEach((_,i)=>{
        const card=btn('',()=>{if(owner)act('one',i);});
        card.setAttribute('aria-label','翻第 '+(i+1)+' 张');card.disabled=!owner;row.append(card);
      });
      foot.append(status);
      if(owner)foot.append(btn('全翻',()=>act('all')));
      else if(!room.observing)foot.append(btn('催牌',()=>act('urge')));
      layer.append(panel);
      layer.onclick=e=>{
        if(e.target.closest('button')||room.observing)return;
        if(!owner){act('urge');return;}
        const now=performance.now();
        if(again&&now-again<370){act('all');again=0;}else again=now;
      };
      // Never obscure the return to the table and the pickup. Rejoins do not replay the wait.
      const deadline=performance.now()+f.ready+350;
      const reveal=()=>{
        if(key!==identity)return;
        if((callsPending()||animating())&&performance.now()<deadline){timer=setTimeout(reveal,32);return;}
        layer.hidden=false;
      };
      if(f.ready>0)timer=setTimeout(reveal,f.ready);
      else reveal();
    }
    const cards=layer.querySelectorAll('.gang-cards button');
    f.open.forEach((isOpen,i)=>{
      if(!isOpen||cards[i].classList.contains('shown'))return;
      const card=cards[i];card.disabled=true;card.classList.add('shown');
      card.innerHTML=tileImg(view.snapshot.revealed[i]);fx('tile');
    });
    const action=layer.querySelector('footer button');
    if(f.done){clearTimeout(timer);layer.hidden=false;}
    if(action)action.disabled=f.done||(!owner&&f.auto);
    layer.querySelector('small').textContent=f.done?'亮牌完成':f.auto?'自动翻牌':owner?'双击空白全翻':'等待翻牌';
  }
  return {seats,show,clear};
}

// Keep the same button across vote broadcasts so rapid votes can animate independently.
export function extensionBar(parent,request){
  let current;
  function create(room){
    const button=document.createElement('button'),label=document.createElement('span');
    const progress=document.createElement('small'),track=document.createElement('span');
    const fill=document.createElement('i'),count=document.createElement('span');
    button.type='button';
    button.className='extension-bar';
    button.setAttribute('aria-live','polite');
    track.append(fill);progress.append(track,count);button.append(label,progress);
    const seat=room.mySeat,round=room.extension.roundNo;
    const state={seat,round,button,update};
    const seen=new Set(room.extension.yes);
    let vote,sending=false,finished=false;
    function wave(delay=0){
      const ring=document.createElement('i');
      ring.className='extend-wave';
      ring.style.animationDelay=delay+'ms';
      ring.onanimationend=()=>ring.remove();
      button.append(ring);
      setTimeout(()=>ring.remove(),delay+1100);
    }
    function paint(){
      const agreed=sending||vote.yes?.includes(seat);
      const total=vote.count??room.seats?.filter(s=>s&&!s.bot).length??1;
      const n=vote.yes?.length??0;
      label.textContent=agreed?'已同意延长':vote.status==='offer'?'申请延长':'同意延长';
      button.disabled=!!agreed;
      button.dataset.state=agreed?'agreed':vote.status;
      progress.hidden=vote.status==='offer'&&!sending;
      count.textContent=n+'/'+total;
      fill.style.width=(100*n/total)+'%';
    }
    button.onclick=async()=>{
      if(current!==state||button.disabled||finished)return;
      sending=true;
      paint();
      wave();
      let ok=false;
      try{
        const reply=await request('extend',{roundNo:round,apply:true});
        ok=reply?.ok;
      }finally{
        if(!ok&&current===state&&!finished){
          sending=false;
          paint();
        }
      }
    };
    function update(next){
      if(finished)return;
      vote=next.extension;
      if(button.parentNode!==parent)parent.append(button);
      let delay=0;
      for(const i of vote.yes??[]){
        if(seen.has(i))continue;
        seen.add(i);
        if(i===seat&&sending)continue;
        wave(delay);delay+=145;
      }
      paint();
      if(vote.status==='offer'||vote.status==='pending')return;
      finished=true;
      button.disabled=true;
      if(vote.status==='accepted'){
        setTimeout(()=>{label.textContent='已延长至'+next.cfg.rules.rounds+'局';},1000);
      }else{
        button.dataset.state='closed';
        label.textContent='未延长';
      }
      setTimeout(()=>button.remove(),3200);
    }
    return state;
  }
  return room=>{
    const v=room?.extension;
    if(!v||room.observing||room.phase!=='playing'){
      current?.button.remove();current=null;return;
    }
    if(current?.round!==v.roundNo||current.seat!==room.mySeat){
      current?.button.remove();
      current=create(room);
    }
    current.update(room);
  };
}
