// Votes belong to the room, never to the replay, score or achievement stream.
export function voting(room){return room.dissolve?.status==='pending';}
export function stopVote(room,status,now=Date.now()){
  if(!voting(room))return false;
  const vote=room.dissolve;
  vote.status=status;
  if(status!=='accepted'){
    const elapsed=Math.max(0,now-vote.started);
    for(const key of ['at','ready']){
      if(room.pending?.[key]>vote.started)room.pending[key]+=elapsed;
    }
    if(room.round?.dealUntil>vote.started)room.round.dealUntil+=elapsed;
  }
  return true;
}
export function dissolveVote(room,seat,body,now=Date.now()){
  const fail=msg=>({ok:false,msg});
  const s=room.seats[seat];
  if(!room.privateTable||!s||s.bot||!Number.isInteger(seat))return fail('只有在座玩家可以投票');
  if(body.createdAt!==room.createdAt||body.roundNo!==(room.round?.roundNo??0))return fail('房间状态已改变');
  if(body.start===true){
    if(voting(room))return fail('已有解散申请');
    if(room.round?.extension?.status==='pending')return fail('请先完成加局投票');
    const yes=room.seats.flatMap((p,i)=>p&&(p.bot||i===seat)?[i]:[]);
    room.dissolve={owner:seat,started:now,until:now+60000,status:'pending',yes};
  }else{
    const v=room.dissolve;
    if(!voting(room)||body.until!==v.until||typeof body.agree!=='boolean')return fail('投票已结束');
    if(now>=v.until)stopVote(room,'timeout',now);
    else if(!body.agree)stopVote(room,v.owner===seat?'cancelled':'declined',now);
    else if(!v.yes.includes(seat))v.yes.push(seat);
  }
  if(voting(room)&&room.seats.every((p,i)=>!p||room.dissolve.yes.includes(i)))
    stopVote(room,'accepted',now);
  return {ok:true,dissolved:room.dissolve.status==='accepted'};
}
