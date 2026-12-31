import {viewFor} from './table_view.mjs';
export function audience(room){
  return [...(room.watchers?.values()||[])].map(({name,seat,avatar,host})=>({name,seat,avatar,...(host?{host:true}:{})}));
}
export const MAX_WATCHERS=32;
export function audienceHost(room){
  return Array.from(room.watchers?.values()||[]).find(v=>v.host);
}
export function keepHost(room){
  if(room.seats.some(s=>s?.host)||audienceHost(room))return;
  const next=room.seats.find(s=>s?.online&&!s.bot)||room.seats.find(s=>s&&!s.bot)||room.watchers?.values().next().value;
  if(next)next.host=true;
}
export function enterAudience(room,user,host,seatView,broadcast,blankHands=false){
  room.watchers??=new Map();
  room.watchers.set(user.id,{name:user.name,avatar:user.avatar,seat:null,last:Date.now(),host,blankHands});
  keepHost(room);
  broadcast(room);
  return {ok:true,room:{...seatView(room),observing:true,manage:!!room.watchers.get(user.id)?.host}};
}
function firstVisibleSeat(room){
  const dealer=room.game.dealer;
  return room.seats[dealer]&&room.seats[dealer].watch!==false?dealer:
    room.seats.findIndex(s=>s&&s.watch!==false);
}
// Resolve the waiting audience before the first table snapshot is sent to anyone.
export function seatAudience(room){
  if(!room.watchers?.size)return;
  const seat=firstVisibleSeat(room);
  for(const [id,viewer] of room.watchers){
    if(viewer.blankHands)viewer.seat=room.game.dealer;
    else if(seat<0)room.watchers.delete(id);
    else viewer.seat=seat;
  }
}
export function watchRoom(room,user,body,seatView,broadcast,now=Date.now()){
  const fail=msg=>({ok:false,msg});
  if(!room?.privateTable||room.solo||!user?.id)return fail('无法观战');
  if(body.createdAt!==undefined&&body.createdAt!==room.createdAt)return fail('房间已结束');
  const viewers=room.watchers??=new Map();
  const prev=viewers.get(user.id);
  const waiting=room.phase==='waiting'&&body.waiting===true;
  if(body.leave||(!waiting&&room.phase!=='playing')){
    if(viewers.delete(user.id)){keepHost(room);broadcast(room);}
    return body.leave?{ok:true}:fail('本局已结束');
  }
  if(room.seats.some(s=>s?.uid===user.id))return fail('在座玩家不能观战');
  if(!prev&&viewers.size>=MAX_WATCHERS)return fail('观战已满');
  if(waiting){
    if(!prev)return fail('已离开观战区');
    prev.last=now;
    return {ok:true,room:{...seatView(room),mySeat:null,observing:true,manage:!!prev.host}};
  }
  // Clients predating blank faces must still fall back to a visible seat.
  const blankHands=body.blankHands===true;
  const allow=i=>room.seats[i]&&(blankHands||room.seats[i].watch!==false);
  let seat=Number.isInteger(body.seat)?body.seat:prev?.seat??room.game.dealer;
  if(!allow(seat))seat=firstVisibleSeat(room);
  if(seat<0)return fail('暂时无人允许观战');
  viewers.set(user.id,{name:user.name,avatar:user.avatar,seat,last:now,host:prev?.host,blankHands});
  if(!prev||prev.seat!==seat||prev.name!==user.name||prev.avatar!==user.avatar)broadcast(room);
  const f=room.pending?.kind==='FLIP'?room.pending:null;
  const stamp=[room.round.roundNo,seat,room.seats[seat].watch===false?1:0,room.actions.length,f?.open.join(''),f?.urges].join(':');
  const info={...seatView(room),mySeat:seat,observing:true};
  if(room.seats[seat].watch===false&&!room.game.showdown)
    info.hiddenCount=room.game.players[seat].hand.reduce((n,t)=>n+t,0);
  if(prev&&stamp===body.stamp)return {ok:true,room:info,stamp};
  const view=viewFor(room,seat,true);
  return {ok:true,room:info,table:view,stamp};
}
export function revokeView(room,seat){
  for(const [id,w] of room.watchers||[])if(w.seat===seat&&!w.blankHands)room.watchers.delete(id);
}
