import {maskFlip} from './flip.mjs';
import {openingTiles} from '../client/js/rules.js';
// 只把本座可执行的动作发送给 3D 界面，重连后仍按服务端等待集合判断。
export function choicesFor(room, seat) {
  const p=room.pending, g=room.game;
  const blocked=room.round?.peeked?.[seat]!=null;
  const act=(kind,op,args=[],tile,tiles)=>({kind,op,args,tile,tiles,
    ...(blocked&&['kai_gang','gang','continue_gang','bu'].includes(kind)?{blocked:true}:{})});
  if(!g || room.phase!=='playing')return [];
  if(p?.kind==='FLIP'||p?.kind==='OPENING'||p?.kind==='CLAIM_DELAY')return [];
  if(!p) {
    if(g.phase!=='TURN'||g.current!==seat)return [];
    const choices=g.available(seat,blocked).map(value=>{
      const [kind,id]=value.split(':');
      if(kind==='hu')return act(kind,'win',[seat]);
      if(kind==='discard')return act(kind,'discard');
      return act(kind,'declare',[kind,+id,seat],+id);
    });
    if(choices.some(c=>c.kind==='hu')&&g.selfDrawTurn(seat))choices.push(act('pass','passSelf',[seat]));
    return choices;
  }
  if(p.waiting&&!p.waiting.has(seat))return [];
  if(p.kind==='SEA')return p.asker===seat?[act('sea','seaTake'),act('pass','seaPass')]:[];
  if(p.kind==='ROBBING')return [act('hu','resolveRobbing',[seat]),act('pass','resolveRobbing',[null])];
  if(p.kind==='REVEAL_OTHER')return [act('hu','doRevealWin'),act('pass','revealNextStage')];
  if(p.kind==='REVEAL_OWNER')return p.owner===seat?[
    act('hu','doRevealOwnerWin',[p.tile],p.tile),
    ...p.allowedContinue.map(c=>act(c.kind,'doRevealClaim',[seat,c.kind,c.tile,null],c.tile)),
    act('pass','revealNextStage')]:[];
  const reveal=p.kind==='REVEAL_CLAIMS';
  return [...(p.optsBySeat.get(seat)||[]).map(c=>act(c.kind,reveal?'doRevealClaim':'doClaim',
    reveal?[seat,c.kind,c.tile,c.tiles||null]:[seat,c.kind,c.tiles||null],c.tile,c.tiles)),
    act('pass',reveal?'passReveal':'passClaims')];
}

export function viewFor(room,seat,observing=false){
  const botPractice=false;
  const snap=room.game.snapshot(), ended=room.phase==='settle';
  // A public camera keeps its position, but no player is the owner of its private data.
  const publicOnly=observing&&!ended&&room.seats[seat]?.watch===false;
  const owner=publicOnly?null:seat;
  if(!ended){
    snap.seaTile=null;
    snap.seed=0;
    snap.wall.piles=snap.wall.piles.map(()=>[0,0]);
    for(const p of snap.players)if(p.seat!==owner){
      const n=p.hand.reduce((a,b)=>a+b,0);
      if(!botPractice&&!room.game.showdown){p.hand=Array(27).fill(0);p.hand[0]=n;}
      delete p._style;delete p.anGang;p.ting=false;
    }
    if(snap.dealer!==owner)snap.dealExtra=null;
    if(snap.current!==owner)snap.lastDrawn=null;
    for(const event of snap.log){
      if(event.ev==='start')delete event.seed;
      if(event.ev==='sea_start')delete event.tile;
      if(['draw','bu_draw','sea_take'].includes(event.ev)&&event.seat!==owner)delete event.tile;
    }
  }
  const flip=maskFlip(room,snap);
  const previous=!!(!observing&&!ended&&room.round.previousId&&room.round.users?.[seat]&&
    room.round.users[seat]===room.seats[seat]?.uid);
  const dealMs=!observing&&!ended&&!room.actions.length?Math.max(0,(room.round.dealUntil||0)-Date.now()):0;
  return {...(publicOnly&&!room.game.showdown?{publicOnly:true}:{}),previous,dealMs,
    dealTiles:dealMs?openingTiles(room.game,seat):undefined,
    moments:ended&&!observing&&room.round.humanOnly?room.round.moments:undefined,
    repeats:ended&&!observing?room.round.repeats:undefined,defense:ended&&!observing?room.round.defense:undefined,humanOnly:ended&&!observing&&room.round.humanOnly===true,gameId:observing?undefined:room.round.id,peek:!room.game.showdown&&!observing&&!ended&&!room.solo&&room.game.isLocked(seat)?{
    gameId:room.round.id,warned:!!room.round.warned?.includes(room.seats[seat]?.uid)}:undefined,
    lows:ended?room.round.lows:undefined,matchId:ended&&!observing?room.round.id:undefined,
    reward:ended&&!observing?room.round.rewards?.[seat]:undefined,snapshot:snap,botPractice,flip,
    opening:room.pending?.kind==='OPENING'?{owner:room.pending.owner,rolling:room.pending.rolling,
      index:room.pending.index,ms:Math.max(0,room.pending.at-Date.now())}:undefined,choices:observing?[]:choicesFor(room,seat),seq:room.actions.length,roundNo:room.round.roundNo,
    scores:room.round.scores,rolls:ended?room.game.rolls:undefined,actions:ended?room.actions:undefined,ended};
}
