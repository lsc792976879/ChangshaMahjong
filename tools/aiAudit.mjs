import {remainingOf} from '../client/js/logic3d.js';
export function auditTurn(g,old,next,r){
  const s=g.current,move=old.botDecision(g,s);
  if(move.op==='discard'){
    r.discards++;
    const p=g.players[s],tiles=p.hand.flatMap((n,t)=>n?[t]:[]);
    const left=Array.from({length:27},(_,t)=>remainingOf(g,s,t));
    const risk=next.publicDiscardRisk(g,s,tiles,left,next.drawnTile(g,s));
    const a=move.args[0],b=next.pickDiscard(g,s);
    if(tiles.some(t=>risk[t]>0))r.signal++;
    if(risk[a]>0)r.oldRisk++;
    if(a!==b){
      r.switched++;
      // 等双方选完后才由引擎验炮，结果不传给任何模型。
      const hit=t=>g.players.some(q=>q!==p&&g.canClaimWin(q,t,s));
      const x=hit(a),y=hit(b);
      if(x&&!y)r.saved++;
      if(!x&&y)r.added++;
      if(x&&y)r.both++;
    }
  }
  return g[move.op](...move.args);
}
export function counters(){return {discards:0,signal:0,oldRisk:0,switched:0,saved:0,added:0,both:0};}