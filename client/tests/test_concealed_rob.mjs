import test from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../js/game.js';
import {countsFrom} from '../js/rules.js';
import {replayAt,describeStep} from '../js/tableSession.js';
import {winTypeText} from '../js/logic3d.js';
import {reportData} from '../js/store.js';
import {choicesFor} from '../../server/table_view.mjs';

const eight=16;
// 第 11 局截图的关键条件。庄家摸第四张八筒，旁家五筒做将、六七筒搭子。
// 其余摸打用固定的合法牌墙模拟。旧版抢补时鸟为七万、五万。
function setup(){
  const wall=Array(108).fill(null);
  const hands=[
    [1,2,3,4,6,7,9,10,11,12,18,19,20],
    [12,12,12,7,7,7,5,5,5,13,13,14,15],
    [16,16,16,5,9,9,13,14,19,20,21,23,23],
    [0,1,2,3,4,6,10,11,18,19,22,24,25]
  ];
  hands.forEach((h,s)=>h.forEach((t,i)=>wall[4*i+s]=t));
  wall.splice(52,7,8,8,8,8,eight,6,4);
  const counts=countsFrom(wall.filter(x=>x!==null));
  const rest=counts.flatMap((n,t)=>Array(4-n).fill(t));
  wall.splice(59,rest.length,...rest);
  assert.deepEqual(countsFrom(wall),Array(27).fill(4));
  const g=new Game({dealer:2,seed:45,rules:{dealFour:false,dealHu:false,birds:2}});
  g.start({wallTiles:wall,rolls:[{kind:'bonus',values:[0,1]}]});
  for(let n=0;n<4;n++){g.discard(8);g.passClaims();}
  assert.equal(g.current,2);
  assert.ok(g.canClaimWin(g.players[1],eight,2));
  assert.ok(g.available(2).includes('an_gang:16'));
  return g;
}

test('八筒中途四喜后暗补，不能被抢，不退碰，吃浑只结一次',()=>{
  const g=setup();
  g.declare('an_gang',eight);
  assert.deepEqual(g.players.map(p=>p.score),[-4,-4,16,-8]);
  assert.equal(g.players[2].hand[eight],4);
  assert.deepEqual(g.players[2].melds,[]);
  g.declare('bu',eight);
  const before=g.wall.remaining();
  for(const state of [g,Game.fromSnapshot(g.snapshot())]){
    assert.deepEqual(state.robbers(),[]);
    const snap=state.snapshot();
    assert.throws(()=>state.resolveRobbing(1),/不能抢/);
    assert.deepEqual(state.snapshot(),snap);
    state.resolveRobbing(null);
    assert.equal(state.phase,'TURN');
    assert.equal(state.current,2);
    assert.equal(state.wall.remaining(),before-1);
    assert.deepEqual(state.players[2].melds,[{type:'bu',concealed:true,tiles:[16,16,16,16]}]);
    assert.deepEqual(state.players.map(p=>p.score),[-4,-4,16,-8]);
    assert.equal(state.log.at(-1).ev,'bu_draw');
    assert.equal(state.log.filter(e=>e.ev==='an_gang').length,1);
    assert.ok(!state.log.some(e=>['rob','win'].includes(e.ev)));
    assert.deepEqual(choicesFor({game:state,phase:'playing'},1),[]);
  }
});

test('未报四喜的暗补、暗杠也不被抢。暗杠仍要摇骰、亮四张和认领',()=>{
  for(const kind of ['bu','kai_gang']){
    const g=setup();
    g.fixedRolls=null;
    g.players[2].hand=countsFrom([16,16,16,16,0,1,2,3,4,5,6,7,8,1]);
    assert.ok(g.available(2).includes(kind+':16'));
    g.declare(kind,eight);
    assert.deepEqual(g.robbers(),[]);
    assert.throws(()=>g.resolveRobbing(1),/不能抢/);
    g.resolveRobbing(null);
    if(kind==='bu')assert.equal(g.log.at(-1).ev,'bu_draw');
    else{
      assert.equal(g.phase,'REVEAL_CLAIM');
      assert.equal(g.revealed.length,4);
      assert.equal(g.revealDice.length,2);
    }
  }
});

test('老牌谱仍可按原分数回放，抢补小胡不显示或统计成抢杠胡',()=>{
  const g=setup();
  g.declare('an_gang',eight);
  g.declare('bu',eight);
  const rec={version:2,seed:g.seed,dealer:g.dealer,rules:g.rules,wallTiles:g.wall.tiles,rolls:g.rolls,
    actions:[...g.intents,{op:'resolveRobbing',args:[1]}],total:[-4,0,12,-8]};
  const past=replayAt(rec,rec.actions.length);
  assert.deepEqual(past.players.map(p=>p.score),rec.total);
  const w=past.log.at(-1);
  assert.deepEqual(w.birds,[6,4]);
  assert.equal(w.tile,eight);
  assert.equal(winTypeText(w),'抢补小胡');
  assert.equal(winTypeText({...w,large:true}),'抢杠胡');
  assert.match(describeStep(rec,rec.actions.length),/抢补小胡/);
  const report=reportData([{winners:[w],scores:rec.total}],1);
  assert.equal(report.small,1);
  assert.equal(new Map(report.types).get('抢杠胡'),0);
});
