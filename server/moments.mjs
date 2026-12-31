import {heldThreats,retainThreats} from './defense.mjs';
import {Game} from '../client/js/game.js';

// Review a completed hand on a separate table. No alternative draws or scores
// enter the actual game, the live action stream or the player's career.
function waits(g,p,removed){
  const hand=p.hand.slice(),out=[];
  hand[removed]--;
  for(let tile=0;tile<27;tile++){
    if(hand[tile]>=4)continue;
    hand[tile]++;
    if(g.canWinWith(p,hand))out.push(tile);
    hand[tile]--;
  }
  return out;
}
function visible(g,p){
  const counts=p.hand.slice();
  for(const q of g.players){
    for(const t of q.discards)counts[t]++;
    for(const m of q.melds)for(const t of m.tiles)counts[t]++;
  }
  return counts;
}
function liability(g,seat,threat){
  const {tile,to}=threat;
  const copy=Game.fromSnapshot(g.snapshot());
  copy._replay=true;
  const score=copy.players[seat].score;
  copy.discard(tile,seat);
  copy.doMultiWin(to);
  return {tile,to,loss:score-copy.players[seat].score};
}

export function decisionMoments(g,chosen){
  const seat=g.current,p=g.players[seat],out=[];
  if(g.phase!=='TURN'||g.isLocked(seat)||!p.hand[chosen])return out;
  const options=[];
  for(let tile=0;tile<27;tile++){
    if(!p.hand[tile])continue;
    const to=g.players.filter(q=>q!==p&&g.canClaimWin(q,tile,seat)).map(q=>q.seat);
    options.push({tile,to});
  }
  const threats=options.filter(t=>t.to.length);
  if(options.length>=4&&threats.length===options.length-1&&!threats.some(t=>t.tile===chosen)){
    const worst=threats.map(t=>liability(g,seat,t)).sort((a,b)=>b.loss-a.loss)[0];
    out.push({kind:'escape',chosen,...worst});
  }
  for(const threat of threats){
    if(threat.tile!==chosen&&threat.to.length===3)
      out.push({kind:'guard',...liability(g,seat,threat)});
  }

  // After a claim lastDrawn still refers to an earlier turn.
  const draw=g.log[g.lastTurnIndex()];
  if(!draw||!['draw','bu_draw'].includes(draw.ev)||draw.seat!==seat||draw.tile===chosen)return out;
  const old=waits(g,p,draw.tile);
  if(!old.length||old.includes(draw.tile))return out;
  const next=waits(g,p,chosen);
  if(!next.length){
    const threat=threats.find(t=>t.tile===draw.tile);
    if(threat?.to.some(i=>g.isBigHuWith(g.players[i],draw.tile)))
      out.push({kind:'retreat',chosen,...liability(g,seat,threat)});
  }else{
    const known=visible(g,p);
    const fresh=next.filter(t=>!old.includes(t)&&known[t]<4);
    if(fresh.length&&old.every(t=>known[t]===4))out.push({kind:'switch',old,fresh});
  }
  return out;
}

// Match-local only. Keep the last real robbing of a kong for each directed
// pair of accounts. A robbed supplement does not count.
export function nextRobHistory(r,log){
  const history=(r.robHistory||[]).slice();
  if(!r.humanOnly)return history;
  for(const w of log){
    if(w.ev!=='win'||!w.rob||!w.large)continue;
    const by=r.users[w.seat],from=r.users[w.from];
    if(!by||!from)continue;
    const prior=history.find(h=>h.by===by&&h.from===from);
    if(prior)history[history.indexOf(prior)]={by,from,no:r.roundNo};
    else history.push({by,from,no:r.roundNo});
  }
  return history;
}

export function collectMoments(){
  const seats=Array.from({length:4},()=>({saved:[],guards:[],retreats:[],switches:[]}));
  function add(seat,event){
    const list=seats[seat].saved;
    if(!list.some(m=>m.kind===event.kind))list.push(event);
  }
  function before(g,action){
    const {op,args}=action.a;
    if(op==='discard'&&action.manual&&!action.timeout){
      const seat=g.current,m=seats[seat];
      for(const item of decisionMoments(g,args[0])){
        if(item.kind==='guard')m.guards.push(item);
        else if(item.kind==='retreat')m.retreats.push(item);
        else if(item.kind==='switch')m.switches.push(item);
        else add(seat,item);
      }
    }
    if(g.phase==='REVEAL_CLAIM'&&g.revealStage==='owner_hu'&&
       g.revealed.length===4&&g.revealHits(g.players[g.current])===4)
      add(g.current,{kind:'fourHits',tiles:g.revealed.slice()});
    if(op==='seaTake'&&g.seaTile!=null&&g.players.every(p=>
      p.ting&&g.canWinWith(p,g.withTile(p,g.seaTile).hand)))
      seats[g.seaAsker()].sea=g.seaTile;
  }
  function after(g){
    for(const [seat,m] of seats.entries()){
      if(m.guards.length)m.guards=m.guards.filter(t=>g.players[seat].hand[t.tile]>0);
    }
  }
  function finish(g,r){
    const wins=g.log.filter(e=>e.ev==='win');
    if(!wins.length&&g.log.some(e=>e.ev==='liuju')){
      for(const [i,m] of seats.entries())if(m.guards.length)add(i,m.guards[0]);
    }
    for(const win of wins){
      const seat=win.seat,m=seats[seat];
      if(m.retreats.length)add(seat,m.retreats[0]);
      const tile=win.tile??win.sea_bird??g.lastDrawn;
      const change=m.switches.findLast(x=>x.fresh.includes(tile));
      if(change)add(seat,{kind:'switch',old:change.old,tile});
      if(m.sea!=null&&win.from==null&&win.sea_bird===m.sea)add(seat,{kind:'sea',tile:m.sea});
      if(win.rob&&win.large){
        const earlier=r.robHistory?.find(h=>h.by===r.users[win.from]&&h.from===r.users[seat]&&h.no<r.roundNo);
        if(earlier)add(seat,{kind:'revenge',other:win.from,no:earlier.no,tile:win.tile});
      }
    }
    return seats.map(m=>m.saved);
  }
  return {before,after,finish};
}

export function reviewMoments(room){
  const {game,round,actions}=room;
  const g=new Game({rules:game.rules,seed:round.seed,dealer:round.dealer});
  g._replay=true;
  g.replayingHistory=true;
  g.start({wallTiles:game.wall.tiles,rolls:game.rolls});
  const review=collectMoments();
  const shadow={round:{},seats:g.players,game:g};
  for(const action of structuredClone(actions)){
    const {op,args}=action.a;
    if(!Object.hasOwn(g,op)||typeof g[op]!=='function'||action.phase!==g.phase)throw Error('回放阶段不匹配');
    review.before(g,action);
    const kept=op==='discard'&&action.manual&&!action.timeout?heldThreats(g,g.current,args[0]):[];
    g[op](...args);
    retainThreats(shadow,action.seat,op,args,kept);
    review.after(g);
  }
  if(g.phase!=='SETTLE'||g.log.length!==game.log.length||g.rolls.length!==game.rolls.length||
    g.players.some((p,i)=>p.score+round.scores[i]!==game.players[i].score))throw Error('结算不一致');
  return {moments:review.finish(g,round),defense:shadow.round.heldThreats?.map(tiles=>tiles[0]??null)};
}
