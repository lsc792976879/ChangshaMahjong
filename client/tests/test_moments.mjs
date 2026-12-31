import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {Game} from '../js/game.js';
import {countsFrom} from '../js/rules.js';
import {momentIcons,badges} from '../js/progression.js';
import {backgroundReview} from '../../server/moment_worker.mjs';
import {collectMoments,decisionMoments,nextRobHistory} from '../../server/moments.mjs';
import {viewFor} from '../../server/table_view.mjs';
import {archive} from '../../server/archive.mjs';

const users=['a','b','c','d'];
const round={users,roundNo:2};
function table(){
  const g=new Game({seed:5,rules:{dealHu:false,cap:16}});
  g.start();g._replay=true;
  g.log=[];
  for(const p of g.players)p.hand=countsFrom([]);
  return g;
}
function single(g,seat,tile){
  const p=g.players[seat];p.hand=countsFrom([tile]);
  p.melds=[0,1,2,3].map(n=>({type:'chi',tiles:[9+n,10+n,11+n]}));
}
function watch(g,discard,extra={}){
  const review=collectMoments();
  review.before(g,{a:{op:'discard',args:[discard]},manual:true,...extra});
  return review;
}
const finish=(review,g,wins=[])=>review.finish({log:wins,lastDrawn:g.lastDrawn},round)[0];

test('唯一生路按不同牌种计，只有一种安全，锁牌、托管、超时、两条生路排除',()=>{
  const g=table();g.players[0].hand=countsFrom([1,4,7,15,15]);
  single(g,1,1);single(g,2,4);single(g,3,7);
  const before=JSON.stringify(g.snapshot());
  const [escape]=decisionMoments(g,15);
  assert.equal(escape.kind,'escape');assert.equal(escape.chosen,15);
  assert.ok(escape.loss>0&&escape.loss<=16);
  assert.equal(JSON.stringify(g.snapshot()),before);
  assert.deepEqual(decisionMoments(g,4),[]);
  for(const extra of [{timeout:true},{manual:false}])assert.deepEqual(finish(watch(g,15,extra),g),[]);
  g.locked=0;assert.deepEqual(decisionMoments(g,15),[]);g.locked=null;
  g.players[0].hand[18]=1;assert.deepEqual(decisionMoments(g,15),[]);
  g.players[0].hand=countsFrom([1,4,15,15,15]);assert.deepEqual(decisionMoments(g,15),[]);
});
test('一夫当关只算三家同时可接炮、一直留住且荒庄，按真实鸟和封顶模拟三响',()=>{
  const g=table();g.players[0].hand=countsFrom([1,5,6,7,8]);
  for(const i of [1,2,3])single(g,i,1);
  const review=watch(g,5),draw=[{ev:'liuju'}];
  assert.equal(finish(review,g,draw)[0].kind,'guard');
  const trial=Game.fromSnapshot(g.snapshot());trial._replay=true;
  trial.discard(1);trial.doMultiWin([1,2,3]);
  assert.equal(finish(review,g,draw)[0].loss,-trial.players[0].score);
  assert.deepEqual(finish(watch(g,5),g,[{ev:'win',seat:2}]),[]);
  const dropped=watch(g,5);g.players[0].hand[1]=0;dropped.after(g);g.players[0].hand[1]=1;
  assert.deepEqual(finish(dropped,g,draw),[]);
  single(g,3,22);assert.deepEqual(finish(watch(g,5),g,draw),[]);
});
test('壮士断腕要先听，摸来大炮、退听、随后自己胡，吃碰后的旧摸牌不算',()=>{
  const g=table();single(g,1,26);
  g.players[0].hand=countsFrom([0,1,2,3,4,5,9,10,11,18,19,20,13,26]);
  g.log=[{ev:'draw',seat:0,tile:26}];g.lastDrawn=26;
  const win=[{ev:'win',seat:0,from:1,tile:13}];
  assert.equal(finish(watch(g,0),g,win)[0].kind,'retreat');
  assert.deepEqual(finish(watch(g,0),g,[{ev:'liuju'}]),[]);
  assert.deepEqual(finish(watch(g,26),g,win),[]);
  g.log.push({ev:'claim',seat:0,kind:'peng'});
  assert.deepEqual(finish(watch(g,0),g,win),[]);
});
test('乾坤大挪移只看当时可见张，不读对手暗手；最终胡在新听口',()=>{
  const g=table();single(g,0,1);g.players[0].hand[4]=1;
  g.log=[{ev:'draw',seat:0,tile:4}];g.lastDrawn=4;
  const win=[{ev:'win',seat:0,from:1,tile:4}];
  g.players[1].discards=[1,1];g.players[2].hand[1]=1;
  assert.deepEqual(finish(watch(g,1),g,win),[]);
  g.players[2].hand[1]=0;g.players[2].discards=[1];
  assert.equal(finish(watch(g,1),g,win)[0].kind,'switch');
  assert.deepEqual(finish(watch(g,1),g,[{...win[0],tile:7}]),[]);
});
test('天选之人按实际四张独立判定，重复牌也算，两张或有一张不能胡都不算',()=>{
  const g=table();single(g,0,1);
  g.players[0].melds=[4,7,10,13].map(t=>({type:'peng',tiles:[t,t,t]}));
  g.phase='REVEAL_CLAIM';g.revealStage='owner_hu';
  const check=tiles=>{
    const r=collectMoments();g.revealed=tiles;
    r.before(g,{a:{op:'doRevealOwnerWin',args:[1]}});
    return finish(r,g);
  };
  assert.equal(check([1,16,16,22])[0].kind,'fourHits');
  assert.deepEqual(check([1,16]),[]);assert.deepEqual(check([1,16,17,22]),[]);
});
test('冤家路窄认账号和抢杠方向，抢补、换人及新场不算',()=>{
  const w={ev:'win',rob:true,large:true,seat:1,from:0};
  const r={...round,humanOnly:true,roundNo:1};
  const earlier=nextRobHistory(r,[w]),win={...w,seat:0,from:1};
  const check=(history,accounts=users)=>collectMoments().finish({log:[win]},{...round,users:accounts,robHistory:history})[0];
  assert.equal(check(earlier)[0].kind,'revenge');
  assert.deepEqual(check(earlier,['a','c','b','d']),[]);
  assert.deepEqual(check(nextRobHistory(r,[win])),[]);
  assert.deepEqual(check(nextRobHistory(r,[{...w,large:false}])),[]);
  assert.deepEqual(check([]),[]);
});
test('众里寻他千百度要四家同听且自己海底自摸，三家或海底炮不算',()=>{
  const g=table();g.phase='SEA';g.seaOrder=[0,1,2,3];g.seaTile=1;
  for(const p of g.players){
    const pair=[4,7,13,22][p.seat];
    p.hand=countsFrom([0,2,9,10,11,18,19,20,24,25,26,pair,pair]);
  }
  g.refreshTing();
  const check=from=>{
    const r=collectMoments();r.before(g,{a:{op:'seaTake',args:[]}});
    return finish(r,g,[{ev:'win',seat:0,from,sea_bird:1}]);
  };
  assert.equal(check(null)[0].kind,'sea');assert.deepEqual(check(2),[]);
  g.players[3].hand=countsFrom([0,0,0,3,3,3,7,7,7,11,11,11,22]);
  g.refreshTing();assert.deepEqual(check(null),[]);
});
test('七种亮点有独立图标，不进入奖杯，不向在打的牌桌和观战者下发',()=>{
  const events=['escape','retreat','guard','switch','fourHits','revenge','sea'].map(kind=>({kind,chosen:1,old:[2],tile:3,to:[1],other:2,no:1,loss:16}));
  const icons=momentIcons(events,0,String);
  assert.equal(new Set(icons.map(i=>i.icon)).size,7);
  assert.ok(icons.every(i=>!badges({xp:0}).some(b=>b.title===i.title)));
  const game=table(),room={game,phase:'playing',actions:[],seats:users.map(uid=>({uid})),round:{users,id:'a',humanOnly:true,moments:[events]}};
  assert.equal(viewFor(room,0).moments,undefined);
  room.phase='settle';assert.equal(viewFor(room,0,true).moments,undefined);
  assert.equal(viewFor(room,0).moments[0].length,7);
});
test('复盘失败不影响四人结算、重复保存、下一局和记分',async()=>{
  const db=archive(mkdtempSync(join(tmpdir(),'mj-moments-')));
  const seats=users.map(uid=>({uid,name:uid}));
  for(let n=1;n<=2;n++){
    const game=table();
    game.phase='SETTLE';game.log=[{ev:'liuju'}];
    game.players[0].score=8;game.players[1].score=-8;
    const r={id:'r'+n,users,roundNo:n,dealer:0,seed:5,scores:[0,0,0,0]};
    const room={game,seats,phase:'settle',round:r,code:'0000',actions:n===1?[{phase:'SEA',a:{op:'seaTake',args:[]}}]:[]};
    db.checkpoint(room);
    if(n===1)await assert.rejects(backgroundReview(room),/回放阶段不匹配/);
    db.checkpoint(room);
    assert.deepEqual(r.moments,[[],[],[],[]]);
    for(const uid of users)assert.equal(db.access(uid,{t:'history'}).history.length,n);
  }
  assert.equal(db.access(users[0],{t:'history'}).career.xp,16);
});
