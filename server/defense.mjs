// Private round state only. Never send a live danger signal to any player.
export function isolated(p,t){
  if(p.hand[t]!==1||p.melds.some(m=>m.type==='peng'&&m.tiles[0]===t))return false;
  const first=Math.floor(t/9)*9;
  for(let i=Math.max(first,t-2);i<=Math.min(first+8,t+2);i++){
    if(i!==t&&p.hand[i])return false;
  }
  return true;
}
export function heldThreats(g,seat,discard){
  const p=g.players[seat],tiles=[];
  if(g.isLocked(seat))return tiles;
  for(let t=0;t<27;t++){
    if(t===discard||!isolated(p,t))continue;
    if(g.players.some(q=>q!==p&&g.canClaimWin(q,t,seat)))tiles.push(t);
  }
  return tiles;
}
export function retainThreats(room,seat,op,args,added=[]){
  const r=room.round;
  if(!r.heldThreats&&!added.length)return;
  const kept=r.heldThreats??=room.seats.map(()=>[]);
  for(const [i,tiles] of kept.entries()){
    if(i===seat)for(const t of added)if(!tiles.includes(t))tiles.push(t);
    kept[i]=tiles.filter(t=>!(op==='discard'&&seat===i&&args[0]===t)&&isolated(room.game.players[i],t));
  }
}
