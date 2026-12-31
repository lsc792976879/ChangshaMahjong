import {randomUUID} from 'node:crypto';

// Pending prompts and private hand snapshots never enter room checkpoints.
const pending=new WeakMap();
export function cancelPeek(room,seat){
  const r=room.round;
  if(r&&pending.has(r))pending.set(r,pending.get(r).filter(q=>q.from!==seat&&q.to!==seat));
}
export function handPeek(room,seat,uid,body,send,save,now=Date.now()){
  const r=room.round, seats=room.seats;
  const fail=msg=>({ok:false,msg});
  const online=i=>Number.isInteger(i)&&seats[i]?.online&&!seats[i].bot&&seats[i].uid&&
    seats[i].uid===r.users[i]&&room.streams.has(seats[i].token);
  if(!room.privateTable||room.solo||room.phase!=='playing'||!r||r.id!==body.gameId||
     !online(seat)||uid!==seats[seat].uid)return fail('本局已结束或座位已断开');
  if(room.game.showdown)return fail('全桌已经摊牌');
  const list=(pending.get(r)||[]).filter(q=>q.until>now&&online(q.from)&&online(q.to));
  pending.set(r,list);
  const emit=(i,data)=>send(room.streams.get(seats[i].token),{gameId:r.id,...data});
  if(body.reply!==undefined){
    const q=list.find(q=>q.id===body.reply&&q.to===seat);
    if(!q||!room.game.isLocked(q.from))return fail('看牌申请已失效');
    list.splice(list.indexOf(q),1);
    if(body.accept===true){
      const tiles=room.game.players[seat].hand.flatMap((n,t)=>Array(n).fill(t));
      (r.peekWindows??={})[q.from]={seat,at:now};
      save(room);
      emit(q.from,{kind:'show',name:seats[seat].name,tiles,until:now+5000});
    }else emit(q.from,{kind:'deny',name:seats[seat].name});
    return {ok:true};
  }
  const to=body.to;
  if(!room.game.isLocked(seat))return fail('开杠锁牌后才能申请');
  if(!online(to)||seat===to||uid===seats[to].uid)return fail('只能向在线的其他玩家申请');
  if(!r.warned?.includes(uid)&&body.confirmed!==true)return fail('请先确认看牌限制');
  if(list.some(q=>q.from===seat||q.to===to))return fail('还有申请等待处理');
  if(now-(r.peeked?.[seat]??-Infinity)<5000)return fail('请稍后再申请');
  if(!r.warned?.includes(uid))(r.warned??=[]).push(uid);
  (r.peeked??={})[seat]=now;
  save(room);
  const q={from:seat,to,id:randomUUID(),until:now+12000};
  list.push(q);
  emit(to,{kind:'ask',name:seats[seat].name,id:q.id,until:q.until});
  return {ok:true};
}
export function peekBlocks(room,seat,it){
  return room.round?.peeked?.[seat]!=null && (it.op==='declare'||
    (['doClaim','doRevealClaim'].includes(it.op)&&['gang','continue_gang','bu'].includes(it.args?.[1])));
}

export function notePeekDiscard(round,seat,index,now=Date.now()){
  if(!round.peekWindows)return;
  for(const [viewer,w] of Object.entries(round.peekWindows)){
    const elapsed=now-w.at;
    if(elapsed>5000){delete round.peekWindows[viewer];continue;}
    if(seat===w.seat&&elapsed>=0)(round.peekDiscard??={})[viewer]={index,elapsed};
  }
}
