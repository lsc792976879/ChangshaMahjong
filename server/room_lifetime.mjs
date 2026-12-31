export const EMPTY_LIMIT=300000;
export function updateLifetime(room,now=Date.now()){
  const occupied=room.seats.some(s=>s&&!s.bot&&s.online)||(room.phase==='waiting'&&!!room.watchers?.size);
  const before=room.emptySince;
  if(occupied)delete room.emptySince;
  else room.emptySince??=now;
  // 未打完的单机牌局可从存档继续，主动离桌仍走 removeRoom。
  const paused=room.solo&&room.phase==='playing';
  return {changed:room.emptySince!==before,expired:!paused&&!occupied&&now-room.emptySince>=EMPTY_LIMIT};
}
export function removeRoom(room,rooms,tokens,records){
  if(rooms.get(room.code)!==room)return;
  records.remove(room.code);
  rooms.delete(room.code);
  clearTimeout(room.timer);clearTimeout(room.idleWarning);
  room.timer=null;
  for(const s of room.seats)if(s){
    clearTimeout(s.offlineTimer);
    if(tokens.get(s.token)?.code===room.code)tokens.delete(s.token);
  }
  const streams=[...room.streams.values()];
  room.streams.clear();room.watchers?.clear();
  for(const stream of streams)stream.end();
}