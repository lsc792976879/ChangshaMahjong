import assert from 'node:assert/strict';
import {advanceCareer,roundFacts,changesFor,badges} from '../client/js/progression.js';
import {rotateTable} from '../client/js/tableSession.js';
import {scatterRiver} from '../client/js/river3d.js';
const careers=Array.from({length:4},()=>({xp:0}));
export function checkProgress(g){
  const original=scatterRiver(g);
  for(let i=0;i<4;i++){
    const t=rotateTable(structuredClone(g.snapshot()),i);
    const river=scatterRiver(t,i);
    for(let seat=0;seat<4;seat++)assert.deepEqual(river.filter(p=>p.seat===seat).map(p=>p.tile),t.players[seat].discards);
    for(const [k,p] of river.entries()){
      const a=i*Math.PI/2;
      assert.ok(Math.abs(p.x*Math.cos(a)+p.z*Math.sin(a)-original[k].x)<1e-5);
      assert.ok(Math.abs(p.z*Math.cos(a)-p.x*Math.sin(a)-original[k].z)<1e-5);
    }
    const r={scores:t.players.map(p=>p.score),winners:t.log.filter(e=>e.ev==='win'),mySeat:i,log:t.log,
      actions:g.intents,dealer:t.dealer,originDealer:g.dealer,finalHand:g.players[i],wallTiles:g.wall.tiles,rules:g.rules};
    const before=careers[i],after=advanceCareer(before,r);
    assert.deepEqual(after,advanceCareer(before,{...r,facts:JSON.parse(JSON.stringify(roundFacts(r)))}));
    assert.equal(after.xp,before.xp+Math.max(0,r.scores[0]));
    const prev=badges(before);
    const now=badges(after);
    const changes=changesFor(before,after);
    assert.equal(new Set(changes.map(b=>b.id)).size,changes.length);
    for(const [j,b] of now.entries()){
      assert.ok(b.rank>=prev[j].rank);
      assert.equal(changes.some(c=>c.id===b.id&&c.unlocked),b.rank>prev[j].rank);
    }
    careers[i]=after;
  }
}