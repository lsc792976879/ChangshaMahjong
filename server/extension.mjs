// The last playable hand is the deadline. Never reopen a settled match.
export function extensionView(room){
  const r=room.round;
  if(!room.privateTable||!r||room.phase!=='playing')return null;
  if(r.extension)return r.extension;
  const rounds=room.cfg.rules?.rounds??16;
  if(!rounds||rounds!==r.roundNo)return null;
  return {status:'offer',roundNo:r.roundNo,extra:room.cfg.initialRounds??rounds};
}
export function endExtension(room,status){
  const v=room.round?.extension;
  if(v?.status!=='pending')return false;
  v.status=status;
  return true;
}
export function extendMatch(room,seat,body,now=Date.now()){
  const v=extensionView(room),player=room.seats[seat];
  const fail=msg=>({ok:false,msg});
  if(!v||!player||player.bot||v.roundNo!==body.roundNo)return fail('加局时间已过');
  const humans=room.seats.map((s,i)=>s&&!s.bot?i:-1).filter(i=>i>=0);
  const apply=body.apply===true;
  if(v.status==='offer'){
    if(!apply||![4,8,16].includes(v.extra))return fail('无法申请延长');
    room.round.extension={...v,status:'pending',proposer:seat,yes:[seat],
      count:humans.length,until:now+30000};
  }else{
    // Concurrent applicants join the first vote without changing its deadline.
    if(apply&&v.status==='accepted'&&v.yes.includes(seat))return {ok:true};
    if(v.status!=='pending'||(!apply&&(v.until!==body.until||typeof body.agree!=='boolean')))return fail('投票已结束');
    if(now>=v.until)endExtension(room,'timeout');
    else if(!apply&&!body.agree){
      if(v.yes.includes(seat))return fail('已同意延长，不能撤回');
      endExtension(room,'declined');
    }else if(!v.yes.includes(seat))v.yes.push(seat);
  }
  const vote=room.round.extension;
  if(vote.status==='pending'&&humans.length===vote.count&&humans.every(i=>vote.yes.includes(i))){
    vote.status='accepted';
    const rules=room.cfg.rules??={};
    const previous=rules.rounds??16,initial=room.cfg.initialRounds??=previous;
    rules.rounds=previous+vote.extra;
    const r=room.round;
    // Freeze scores when the last vote arrives, including any points already paid this hand.
    if(initial>0&&previous<4*initial&&rules.rounds>=4*initial&&humans.length===4&&
      r.humanMatch!==false&&!r.practice&&r.users?.length===4&&new Set(r.users).size===4&&
      r.users.every((uid,i)=>uid&&room.seats[i]?.uid===uid&&!room.seats[i].bot)){
      r.extensionGrants=room.game.players.map(p=>p.score>=0?['stay']:['ganben']);
    }
    // Preserve an already archived hand. Only a live final hand needs its cap changed.
    if(room.phase==='playing')room.round.rules.rounds=room.game.rules.rounds=rules.rounds;
  }
  return {ok:true};
}
