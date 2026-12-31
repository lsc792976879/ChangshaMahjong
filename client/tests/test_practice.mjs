import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../js/game.js';
import { HU_TYPES, practiceWall, waitTilesOf, tenpaiNow } from '../js/logic3d.js';
import { countsFrom, dealHuTypes } from '../js/rules.js';

for (const type of HU_TYPES) test('听牌练习 '+type, () => {
  for (let seed=1; seed<=100; seed++) {
    const g=new Game({seed,dealer:1,rules:{yaoJiang:seed%2===0}});
    const wallTiles=practiceWall(g,type);
    assert.deepEqual(countsFrom(wallTiles),Array(27).fill(4));
    g.start({wallTiles});
    for (const p of g.players) {
      assert.deepEqual(p.dealHu,dealHuTypes(p.hand));
      if(p.reveal) assert.deepEqual(countsFrom(p.reveal.tiles),p.hand);
    }
    const me=g.players[0];
    assert.ok(tenpaiNow(g,me));
    assert.ok(waitTilesOf(g).some(({tile})=>
      type==='any'||g.bigHuTypes(g.withTile(me,tile)).includes(type==='门前清'?'门清':type)));
    assert.deepEqual(g.wall.tiles,g.wall.piles.flat());
    assert.equal(g.wall.remaining(),55);
  }
});
