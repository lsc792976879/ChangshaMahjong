import test from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../js/game.js';
import {discardPreview,confirmedThrow} from '../js/handPick.js';
import {scatterRiver} from '../js/river3d.js';

test('出牌预览不改牌局，确认后四个方向的有墙、无墙及散牌落点一致',()=>{
  for(let seed=1;seed<=12;seed++){
    const g=new Game({dealer:0,seed,rules:{dealHu:false}});
    g.start();
    const tile=g.players[0].hand.findIndex(n=>n>0);
    const before=g.snapshot();
    const pending={index:g.log.length,tile};
    const preview=discardPreview(g,tile);
    assert.ok(preview);
    assert.deepEqual(g.snapshot(),before);
    assert.equal(confirmedThrow(pending,g),false);
    g.discard(tile);
    assert.ok(confirmedThrow(pending,g));
    assert.equal(confirmedThrow({...pending,tile:(tile+1)%27},g),false);
    assert.equal(discardPreview(g,tile),null);
    for(let view=0;view<4;view++)for(const [tidy,wall] of [[true,true],[true,false],[false,true]])
      assert.deepEqual(scatterRiver(preview,view,tidy,wall),scatterRiver(g,view,tidy,wall));
  }
});
test('锁牌后不得预览换张，非本人回合和空手牌不显示出牌',()=>{
  const game={phase:'TURN',players:[{hand:[1,1,0],discards:[]}],log:[],lastDrawn:1,isLocked:()=>true,current:0};
  assert.equal(discardPreview(game,0),null);
  assert.ok(discardPreview(game,1));
  assert.equal(discardPreview(game,2),null);
  assert.equal(discardPreview({...game,current:2},1),null);
});