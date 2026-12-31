import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Game} from '../js/game.js';
import {archive} from '../../server/archive.mjs';
import {echoTier,advanceCareer,badges,roundFacts,hiddenAwards,isTableBadge,trophyShelf,trophySlots} from '../js/progression.js';

test('成长档位公开，隐藏目标达成后才出现，累计成就不进结算亮点',()=>{
  const fresh=trophyShelf({xp:0});
  for(const id of ['level','points','early','big','best','flush','jiangWin','pairs','allTriples','closedWin']){
    assert.ok(fresh.some(b=>b.id===id&&!b.rank));
    assert.equal(isTableBadge(id),false);
    assert.equal(isTableBadge(id,true),false);
  }
  assert.ok(!fresh.some(b=>b.id==='rally'));
  assert.ok(trophyShelf({xp:0,rally:1}).some(b=>b.id==='rally'));
  assert.equal(isTableBadge('rally',true),true);
  assert.equal(isTableBadge('small',true),false);
  assert.deepEqual(hiddenAwards({rally:1,level:2,points:1,small:1}),['rally']);
  assert.deepEqual(fresh.find(b=>b.id==='big').steps,[3,10,30,100]);
  assert.deepEqual(fresh.find(b=>b.id==='pairs').steps,[1,10,30,100]);
  assert.deepEqual(fresh.find(b=>b.id==='luxuryPairs').steps,[1,3,5]);
  const luxury=n=>badges({xp:0,luxuryPairs:n}).find(b=>b.id==='luxuryPairs');
  assert.equal(luxury(4).goal,5);
  assert.equal(luxury(4).done,false);
  assert.equal(luxury(5).done,true);
  assert.equal(luxury(6).value,6);
  assert.equal(luxury(6).rank,3);
});

test('同局多张开杠胡分番型各计一次，按实际大小胡结算并只累计正分',()=>{
  const w={seat:0,from:null,large:true,bigs:['将一色','杠上花','大对胡','杠上花']};
  let c=advanceCareer({xp:0},{scores:[128],winners:[w,w]});
  assert.equal(c.points,128);
  for(const id of ['big','allTriples','kongFlower','jiangWin'])assert.equal(c[id],1);
  const small={...w,large:false,bigs:['清一色']};
  c=advanceCareer(c,{scores:[2],winners:[small],facts:{flush:1}});
  assert.equal(c.small,1);assert.equal(c.big,1);assert.ok(!c.flush);
  c=advanceCareer(c,{scores:[-256],winners:[{...w,seat:2}]});
  c=advanceCareer(c,{scores:[64],winners:[w],humanOnly:false});
  assert.equal(c.points,130);assert.equal(c.big,1);
  assert.equal(badges(c).find(b=>b.id==='level').value,2);
  assert.deepEqual(roundFacts({winners:[w],mode:'solo'}),{});
});

test('一炮双响自动收藏一次，展示第二赢家胡张，收藏跨重启、分玩家、保留原牌谱',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mj-picks-'));
  let db=archive(dir);
  function settle(id,bot=false){
    const g=new Game({seed:122,dealer:0});g.start();
    g.phase='SETTLE';
    const users=['a','b','c',bot?null:'d'];
    const seats=users.map(uid=>({uid,bot:!uid,name:uid||'bot'}));
    g.players.forEach((p,i)=>p.score=[-16,8,8,0][i]);
    g.log=[1,2].map(seat=>({ev:'win',seat,from:0,large:true,bigs:['大对胡'],tile:3,took:seat===1}));
    const room={code:'0042',phase:'settle',actions:[],game:g,seats,
      round:{roundNo:1,users,id,scores:[0,0,0,0],dealer:0,seed:122}};
    db.checkpoint(room);db.checkpoint(room);
  }
  settle('one');
  const history=uid=>db.access(uid,{t:'history'}).history;
  const [a]=history('a');
  assert.equal(a.highlighted,true);
  const manual=()=>db.access('a',{t:'history',manualOnly:true}).history[0];
  assert.equal(manual().highlighted,false);
  assert.deepEqual(manual().awardIds,a.awardIds);
  assert.equal(history('a')[0].highlighted,true);
  for(const id of ['shotgun','double'])assert.ok(a.awardIds.includes(id));
  assert.equal(a.scores[0],-16);
  assert.equal(history('b')[0].endHand.extra,null);
  assert.equal(history('c')[0].endHand.extra,3);
  assert.ok(history('c')[0].awardIds.includes('allTriples'));
  const save=(ts,saved,uid='a')=>db.access(uid,{t:'pickReplay',ts,saved}).ok;
  assert.ok(!save(a.ts,true,'nonplayer'));assert.ok(!save(a.ts,'false'));
  assert.ok(save(a.ts,true));assert.equal(history('a').length,1);
  assert.equal(manual().highlighted,true);
  assert.ok(save(a.ts,false));
  assert.equal(manual().highlighted,false);
  db=archive(dir);
  assert.equal(history('a')[0].highlighted,false);
  assert.ok(db.access('a',{t:'record',ts:a.ts}).record);
  settle('two',true);
  const bot=history('a').find(r=>r.matchId==='two');
  assert.equal(bot.highlighted,false);assert.deepEqual(bot.awardIds,[]);
  assert.ok(save(bot.ts,true));
  assert.deepEqual(archive(dir).access('a',{t:'history'}).history.filter(h=>h.highlighted).map(r=>r.matchId),['two']);
});
test('十格只展示已经获得的不同隐藏奖杯，第十一种追加，同种复现不占位',()=>{
  const all=badges({xp:0}).filter(b=>b.secret).slice(0,12);
  const career={xp:0},earned={};
  assert.deepEqual(trophySlots(trophyShelf(career)),Array(10).fill(null));
  for(const [i,{id}] of all.entries()){
    career[id]=3;earned[id]={ts:500-i};
    const slots=trophySlots(trophyShelf(career),earned);
    assert.equal(slots.length,Math.max(10,i+1));
    assert.equal(slots.filter(Boolean).length,i+1);
    assert.equal(slots[0].id,id);
    assert.equal(slots[i].id,all[0].id);
  }
  assert.deepEqual(hiddenAwards({seaWin:1,doubleLuxury:1,luxuryPairs:1,small:1}),['doubleLuxury']);
});
test('嘉豪只解锁一个隐藏奖杯，豪华七小对照常累计，旧进度保留',()=>{
  const record={humanOnly:true,scores:[32],winners:[{seat:0,large:true,bigs:['七小对','豪华七小对','嘉豪']}]};
  const find=c=>trophyShelf(c).find(b=>b.id==='doubleLuxury');
  assert.equal(find({xp:0}),undefined);
  assert.equal(find(advanceCareer({xp:0},{...record,hasBots:true})),undefined);
  assert.equal(find({xp:0,doubleLuxury:3}).rank,1);
  assert.ok(hiddenAwards(roundFacts(record)).includes('doubleLuxury'));
  const c=advanceCareer(advanceCareer({xp:0},record),record);
  assert.equal(c.luxuryPairs,2);
  assert.equal(c.doubleLuxury,1);
  assert.ok(find(c).secret&&find(c).done&&find(c).quote);
});
test('生涯累计局数、赢分、大小胡、点炮分别计算，荒庄仅计对局，机器人不计',()=>{
  let c={xp:0};
  const add=(score,winners,other={})=>{c=advanceCareer(c,{scores:[score],winners,...other});};
  const small={seat:0,from:1,large:false,bigs:[]};
  add(2,[small]);add(4,[small]);add(48,[{seat:0,large:true,bigs:['门清','清一色']}]);
  add(-32,[{seat:2,from:0},{seat:3,from:0}]);add(0,[]);
  add(5,[small],{humanOnly:false});add(-8,[{seat:1,from:0}],{practice:'any'});
  assert.equal(c.handsPlayed,5);assert.equal(c.points,54);assert.equal(c.huCount,3);
  assert.equal(c.small,2);assert.equal(c.big,1);assert.equal(c.fireCount,1);
  assert.equal(c.flush,1);assert.equal(c.closedWin,1);
});

test('回响形态必须用刚翻出的四张牌之一实际续杠',()=>{
  const first={ev:'reveal_gang',seat:0,tiles:[0,7,7,16]},again={ev:'continue_gang',seat:0,tile:16};
  const facts=(...log)=>roundFacts({log});
  assert.equal(facts(first,again,first,again).echo,1);
  assert.ok(hiddenAwards(facts(first,{...again,tile:0},first)).includes('echo'));
  for(const log of [
    [first],[first,first],[first,{ev:'draw',seat:0},first],
    [first,{ev:'bu_draw',seat:0},again],[first,{ev:'reveal_discard',seat:0},again],
    [first,{...again,tile:9}],[first,{...again,seat:1}],[{...first,seat:1},again],
    [first,{ev:'reveal_claim',seat:1,kind:'gang',tile:16},first],
    [{...first,tiles:[0,16]},again],[first,{ev:'rob',seat:2,from:0}],
    [first,{ev:'reveal_gang',seat:0,tiles:[0,1,2,3]},again]
  ])assert.ok(!facts(...log,first).echo,JSON.stringify(log));
  assert.ok(!roundFacts({log:[first,again,first],humanOnly:false}).echo);
  assert.ok(!advanceCareer(advanceCareer({xp:0},{log:[first]}),{log:[again]}).echo);
});

test('实际续杠结算转为本人视角，只有开杠者获得回响形态并自动收藏',()=>{
  const db=archive(mkdtempSync(join(tmpdir(),'mj-echo-')));
  const g=new Game({seed:11,dealer:0});g.start();
  const actor=2,p=g.players[actor];
  p.hand=Array(27).fill(0);
  for(const t of [8,8,8,8,16,16,16,0,1,2,3,4,5,19])p.hand[t]++;
  p.melds=[];g.phase='TURN';g.current=actor;g.lastDrawn=8;
  g.wall.revealFromBack=()=>p.melds.length===1?[9,10,11,16]:[12,13,14,15];
  g.declare('kai_gang',8);
  if(g.phase==='ROBBING')g.resolveRobbing(null);
  assert.equal(g.log.filter(e=>e.ev==='reveal_gang').length,1);
  assert.ok(g.revealClaims().some(c=>c.kind==='continue_gang'&&c.seat===actor&&c.tile===16));
  g.doRevealClaim(actor,'continue_gang',16);
  assert.equal(g.log.filter(e=>e.ev==='reveal_gang').length,2);
  const users=['a','b','c','d'];
  const room={code:'0033',game:g,phase:'settle',actions:[],seats:users.map(uid=>({uid,name:uid})),
    round:{roundNo:1,users,id:'echo-test',scores:[0,0,0,0],dealer:0,seed:11}};
  db.checkpoint(room);
  for(const [i,uid] of users.entries()){
    const data=db.access(uid,{t:'history'});
    assert.equal(!!data.career.echo,i===actor);
    assert.equal(data.history[0].awardIds.includes('echo'),i===actor);
    if(i===actor)assert.equal(data.history[0].highlighted,true);
  }
});

test('接力只认同一链的成功杠，第三棒被抢仍保留前两棒，独立二连不叠加',()=>{
  const flip=(seat,tile)=>({ev:'reveal_gang',seat,tiles:[tile,7,8,9]});
  const take=(seat,tile)=>({ev:'reveal_claim',seat,tile,kind:'gang'});
  const self=(seat,tile)=>({ev:'continue_gang',seat,tile});
  const levels=log=>[0,1,2,3].map(i=>echoTier(log,i));
  const two=[flip(2,0),{ev:'reveal_discard',seat:2},take(0,0),{ev:'reveal_small',seat:0},flip(0,5)];
  assert.deepEqual(levels(two),[1,0,1,0]);
  assert.deepEqual(levels([...two,take(1,5),{ev:'rob',seat:3,from:1}]),[1,0,1,0]);
  assert.deepEqual(levels([...two,{ev:'draw',seat:0},...two]),[1,0,1,0]);
  assert.deepEqual(levels([...two,self(0,5),{ev:'reveal_discard',seat:0},flip(0,6)]),[2,0,2,0]);
  assert.deepEqual(levels([...two,take(1,5),flip(1,6),take(3,6),flip(3,4)]),[2,2,2,2]);
  assert.deepEqual(levels([flip(2,1),self(2,1),flip(2,2),self(2,2),flip(2,3)]),[0,0,2,0]);
  for(const bad of [take(1,3),take(2,0),self(1,0),{...take(1,0),kind:'peng'}])
    assert.deepEqual(levels([flip(2,0),bad,flip(bad.seat,5)]),[0,0,0,0]);
  let c={xp:0};
  for(const [level,best] of [[1,1],[1,1],[2,2],[1,2]]){
    c=advanceCareer(c,{facts:{echo:level},scores:[0]});
    assert.equal(c.echo,best);
    const slots=trophySlots(trophyShelf(c)).filter(Boolean);
    assert.equal(slots.length,1);
    assert.equal(slots[0].gilded,best===2);
    assert.equal(slots[0].title,'回响形态');
    assert.equal(slots[0].quote,best===2?'开回响形态了，开回响形态了，开回响形态了':'开回响形态了，开回响形态了');
  }
});

test('实际三家依次接杠，首家和接力者同获镀金及回放，未参与者不获奖',()=>{
  const db=archive(mkdtempSync(join(tmpdir(),'mj-relay-')));
  const users=['a','b','c','d'];
  const run=(n,id)=>{
    const g=new Game({seed:11,dealer:0});g.start();
    const seats=[2,0,3],tiles=[8,16,25];
    seats.forEach((seat,i)=>{
      const p=g.players[seat];p.hand=Array(27).fill(0);p.melds=[];
      const t=tiles[i];
      for(const x of [t,t,t,0,1,2,3,4,5,9,10,11,19])p.hand[x]++;
      if(!i)p.hand[t]++;
    });
    g.phase='TURN';g.current=2;g.lastDrawn=8;
    const flips=[[16,17,18,20],[25,21,22,23],[6,7,12,13]];
    g.wall.revealFromBack=()=>flips.shift();
    g.declare('kai_gang',8);if(g.phase==='ROBBING')g.resolveRobbing(null);
    for(let i=1;i<n;i++){
      const actor=seats[i],t=tiles[i];
      assert.ok(g.revealClaims().some(c=>c.kind==='gang'&&c.seat===actor&&c.tile===t));
      g.doRevealClaim(actor,'gang',t);
      g.resolveRobbing(null);
    }
    const room={code:'0033',game:g,phase:'settle',actions:[],seats:users.map(uid=>({uid,name:uid})),
      round:{roundNo:id,users,id:'relay-'+id,scores:[0,0,0,0],dealer:0,seed:11}};
    db.checkpoint(room);
    return room.round;
  };
  run(2,1);
  const promoted=run(3,2);
  assert.ok(promoted.repeats[2].includes('echo'));
  assert.ok(promoted.rewards[3].changes.some(b=>b.id==='echo'&&b.gilded));
  run(2,3);
  for(const [i,uid] of users.entries()){
    const data=db.access(uid,{t:'history'});
    const gold=data.history.find(h=>h.matchId==='relay-2');
    assert.equal(data.career.echo||0,i===1?0:2);
    assert.equal(gold.awardIds.filter(id=>id==='echo').length,i===1?0:1);
    if(i!==1){
      assert.equal(gold.highlighted,true);
      assert.equal(data.earned.echo.replayTs,gold.ts);
      assert.equal(data.earned.echo.ts,data.history.find(h=>h.matchId===(i===3?'relay-2':'relay-1')).ts);
    }
  }
});
