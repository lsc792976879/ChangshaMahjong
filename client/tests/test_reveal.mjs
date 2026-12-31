// 起手胡亮牌不重复：六六顺 + 大四喜 重叠时，亮出的整手牌里每张牌数量必须等于手牌
import { Game } from '../js/game.js';
import { dealHuTypes, openingPick, countsFrom } from '../js/rules.js';
import { remainingOf } from '../js/logic3d.js';
import { replayAt } from '../js/tableSession.js';
import { viewFor } from '../../server/table_view.mjs';
import { test } from 'node:test';
import assert from 'node:assert/strict';

function build(handArr) {
  const g = new Game({ seed: 1, dealer: 0 });
  g.start();
  const p = g.players[0];
  p.hand = new Array(27).fill(0);
  handArr.forEach((t) => { p.hand[t] += 1; });
  return { g, p };
}

// 4×2筒(10) + 3×5万(4) + 3×8条(25) + 4×3筒(11) —— 六六顺 + 大四喜 都成立
const { g, p } = build([10, 10, 10, 10, 4, 4, 4, 25, 25, 25, 11, 11, 11, 11]);
const types = dealHuTypes(p.hand);
const tiles = g.revealTiles(p, types);

const cnt = new Array(27).fill(0);
for (const t of tiles) cnt[t] += 1;

const expect = new Array(27).fill(0);
for (let t = 0; t < 27; t++) expect[t] = p.hand[t];

const ok = tiles.length === 14 && JSON.stringify(cnt) === JSON.stringify(expect);
if (!ok) {
  console.error('FAIL types=' + JSON.stringify(types) + ' tiles=' + JSON.stringify(tiles));
  console.error('counts=' + JSON.stringify(cnt));
  process.exit(1);
}
console.log('REVEAL_OK types=' + JSON.stringify(types) + ' tiles=14 no-dup');

test('庄家起手亮牌，九条被碰后碰回七万，四个视角和回放都只显示三张七万',()=>{
  const game=new Game({seed:42,dealer:1,rules:{dealFour:true}});
  const hands=[[1,2,4,6,12,12,14,15,16,22,22,26,26],[1,1,3,3,6,6,18,18,19,19,21,23,24,26]];
  const rest=game.shuffled();
  for(const t of hands.flat())rest.splice(rest.indexOf(t),1);
  const wallTiles=Array.from({length:53},(_,slot)=>hands[openingPick(slot,1).seat]?.shift()??rest.shift()).concat(rest);
  assert.deepEqual(countsFrom(wallTiles),Array(27).fill(4));
  game.start({wallTiles});
  const dealer=game.players[1];
  const original=dealer.reveal.tiles.slice();
  game.discard(26);game.doClaim(0,'peng');game.discard(6);game.doClaim(1,'peng');
  assert.deepEqual(dealer.reveal.tiles,game.revealTiles(dealer));
  game.discard(24);
  assert.deepEqual(dealer.reveal.tiles,game.revealTiles(dealer));
  assert.deepEqual(game.log.find(e=>e.ev==='reveal'&&e.seat===1).tiles,original);
  assert.equal(remainingOf(game,0,6),1);
  const room={phase:'playing',game,seats:game.players,round:{roundNo:1},actions:game.intents};
  for(let i=0;i<4;i++){
    const {snapshot}=viewFor(room,i);
    const d=snapshot.players[1];
    assert.deepEqual(d.reveal.tiles,game.revealTiles(dealer));
    assert.equal([...d.reveal.tiles,...d.melds[0].tiles].filter(t=>t===6).length,3);
  }
  const record={version:2,rules:game.rules,seed:42,dealer:1,wallTiles,actions:game.intents,rolls:game.rolls};
  const replay=replayAt(record,4);
  assert.deepEqual(replay.players[1].reveal.tiles,game.revealTiles(replay.players[1]));
});

test('普通吃碰补及杠后亮张被吃碰杠，公开手牌只保留没有移入副露的张数',()=>{
  for(const fromGang of [false,true]){
    for(const kind of ['chi','peng','gang',...(fromGang?[]:['bu'])]){
      const {g,p}=build([4,5,6,6,6,9,10,11,12,13,14,16,16]);
      p.reveal={tiles:g.revealTiles(p),until:'nextDraw'};
      const tiles=kind==='chi'?[4,5,6]:null;
      if(fromGang){
        g.current=3;g.revealed=[6];g.phase='REVEAL';
        g.doRevealClaim(0,kind,6,tiles);
      }else{
        g.lastDiscarder=3;g.lastDiscard=6;g.players[3].discards.push(6);g.phase='CLAIM';
        g.doClaim(0,kind,tiles);
      }
      assert.deepEqual(p.reveal.tiles,g.revealTiles(p),kind);
    }
  }
});

test('中途四喜后补张，移走四张亮牌但不公开其余暗手',()=>{
  const {g,p}=build([6,6,6,6,9,10,11,12,13,14,15,16,17,18]);
  p.anGang=[];
  g.declare('an_gang',6);
  assert.deepEqual(p.reveal.tiles,[6,6,6,6]);
  g.declare('bu',6);
  assert.deepEqual(p.reveal.tiles,[]);
  g.resolveRobbing();
  assert.equal(p.reveal,null);
});
