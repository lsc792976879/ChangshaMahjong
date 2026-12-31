// 开杠者放弃胡、预选续杠时，先等其他三家的胡牌决定。
// 预选和响应一起存入 pending，重连、超时和正常提交走相同的裁决。
export function otherWinWindow(g,automatic,continuation=null){
  const hus=g.revealOtherHus(),botWins=[],waiting=new Set();
  for(const h of hus){
    if(automatic(h.seat)){
      botWins.push(h);
      g.respond(h.seat,{...h,kind:'hu'},'bot');
    }else waiting.add(h.seat);
  }
  return {kind:'REVEAL_OTHER',hus,botWins,waiting,decisions:new Map(),continuation};
}

export function resolveOtherWins(p){
  const wins=p.botWins.slice();
  for(const v of p.decisions.values())if(v)wins.push(v);
  if(wins.length)return [null,'doRevealWin',[wins]];
  const c=p.continuation;
  if(c)return [c.seat,'doRevealClaim',[c.seat,'continue_gang',c.tile,null]];
  return [null,'revealNextStage',[]];
}

// 翻牌仅控制公开时刻，不改变引擎的取牌顺序、随机数或认领优先级。
export function beginFlip(room,now=Date.now()){
  const g=room.game;
  if(!room.privateTable||g.phase!=='REVEAL_CLAIM'||g.revealStage!=='owner_hu'||!g.revealed.length)return false;
  const action=room.actions.at(-1);
  if(!action||action.flip)return false;
  const owner=g.current,robot=room.seats[owner].bot;
  // Lid 320 + roll/camera 2100 + pause 80 + pickup 600 + margin.
  const ready=now+(g.log.at(-1)?.dice?.length?3150:420);
  action.flip={owner,events:[]};
  room.pending={kind:'FLIP',owner,ready,at:ready+(robot?500:3000),open:g.revealed.map(()=>false),auto:robot,seq:room.actions.length};
  return true;
}
export function flipMove(room,seat,move,index,now=Date.now()){
  const p=room.pending;
  if(p?.kind!=='FLIP'||p.done||now<p.ready)return false;
  const robot=move==='auto';
  if(move==='urge'){
    if(seat===p.owner||p.auto||p.at<=now)return false;
    p.at=Math.max(now,p.at-100);
    p.urges=(p.urges||0)+1;
    return true;
  }
  if(seat!==p.owner||!['all','one','auto'].includes(move))return false;
  if(robot)index=p.open.indexOf(false);
  if(move==='all')p.open.fill(true);
  else{
    if(!Number.isInteger(index)||p.open[index]!==false)return false;
    p.open[index]=true;
  }
  room.actions.at(-1).flip.events.push({move,index,after:now-p.ready,urges:p.urges||0});
  p.auto=robot;
  p.done=p.open.every(Boolean);
  p.at=now+(p.done?2000:robot?500:3000);
  return true;
}
export function maskFlip(room,snapshot,now=Date.now()){
  const p=room.pending;
  if(p?.kind!=='FLIP')return null;
  const e=snapshot.log.findLast(e=>e.ev==='reveal_gang');
  snapshot.revealed=snapshot.revealed.map((t,i)=>p.open[i]?t:null);
  if(e)e.tiles=snapshot.revealed.slice();
  snapshot.seed=0;
  snapshot.wall.piles=snapshot.wall.piles.map(()=>[0,0]);
  return {owner:p.owner,open:p.open,ready:Math.max(0,p.ready-now),remaining:Math.max(0,p.at-now),
    auto:p.auto,done:!!p.done,urges:p.urges||0,seq:p.seq};
}
