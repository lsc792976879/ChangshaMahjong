import {test} from 'node:test';
import assert from 'node:assert/strict';
import {Game} from '../js/game.js';
import {countsFrom} from '../js/rules.js';
import {badges,levelFor,roundFacts,careerFrom,changesFor} from '../js/progression.js';
import {historyReward,roundReward} from '../js/store.js';
const win={seat:0,from:null,large:true};
function record(scores,extra={}){return {scores,winners:[win],...extra};}
const ready=()=>countsFrom([1,2,9,10,11,18,19,20,13,13]);
function game(){
  const g=new Game({seed:42,dealer:0,rules:{birds:0,dealHu:false}});
  g.start();return g;
}
function asRecord(g){
  return record([64],{winners:g.log.filter(e=>e.ev==='win'),log:g.log,actions:g.intents});
}
test('净赢分实时结算，负分不倒扣，128 升级，练习和导入不计',()=>{
  const h=[record([64],{matchId:'b'}),record([-18],{winners:[]}),record([64],{matchId:'a'}),
    record([200],{practice:'any'}),record([127],{legacy:true})];
  const c=careerFrom(h);
  assert.deepEqual(levelFor(c.xp),{level:2,xp:128,progress:0});
  assert.equal(c.big,2);assert.equal(c.best,64);
  assert.equal(historyReward(h,'b').changes.find(b=>b.id==='level').unlocked,true);
  assert.equal(historyReward(h,'a').progress,64);
  assert.equal(roundReward({xp:0},h[3]),null);
  assert.deepEqual(roundReward(c,record([-20],{winners:[]})).changes.map(b=>b.id),['handsPlayed']);
  assert.equal(badges(c).length,63);
  assert.equal(levelFor(389).level,4);
});
test('起手胡逐项累计，独赢独输必须为有限局数最后一局、其他三家严格反向',()=>{
  const r=record([3],{log:[0,0,1].map(seat=>({ev:'deal_hu',seat})),total:[-6,1,2,3],roundNo:16,rules:{rounds:16}});
  assert.equal(roundFacts(r).early,2);
  assert.ok(roundFacts(r).onlyLoss);
  assert.ok(roundFacts({...r,total:[9,-3,-2,-4]}).onlyWin);
  for(const opt of [{roundNo:15},{rules:{rounds:0}},{fullMatch:false},{total:[-4,0,1,3]}])assert.ok(!roundFacts({...r,...opt}).onlyLoss);
  const prior=careerFrom([r]);
  assert.deepEqual(changesFor(prior,careerFrom([r,r])).map(b=>b.id),['level','big','early','handsPlayed','huCount','points']);
});
test('普通一炮双响、三响与杠上多家点炮分别统计，仅计放炮者',()=>{
  const f=(n,kongDiscard=false,from=0)=>roundFacts({winners:[1,2,3].slice(0,n).map(seat=>({seat,from,kongDiscard}))});
  assert.ok(f(2).double&&!f(2).triple);
  assert.ok(f(3).triple&&!f(3).double);
  assert.ok(f(2,true).scatter&&!f(2,true).double);
  assert.ok(!f(2,false,3).double);
});
test('真实杠上花判定张数，重复牌也算，单张不触发',()=>{
  for(const tiles of [[0],[0,0],[0,3]]){
    const g=game(),p=g.players[0];
    p.hand=ready();p.melds=[{type:'kai_gang',tiles:[26,26,26,26]}];
    g.phase='REVEAL_CLAIM';g.revealed=tiles;
    g.doRevealOwnerWin(0);
    assert.equal(g.intents[0].hits,tiles.length);
    assert.equal(!!roundFacts(asRecord(g)).bloom,tiles.length>1);
  }
});
test('能杠选补后立即自摸，之后再摸不触发',()=>{
  const g=game(),p=g.players[0];
  p.hand=ready();p.hand[26]=4;
  g.wall.drawBack=()=>0;g.declare('bu',26);g.resolveRobbing(null);
  assert.ok(g.available(0).includes('hu'));g.win(0);
  const r=asRecord(g);assert.ok(roundFacts(r).supplement);
  r.actions[0].couldGang=false;assert.ok(!roundFacts(r).supplement);
  r.actions[0].couldGang=true;r.log.splice(-1,0,{ev:'draw',seat:0});assert.ok(!roundFacts(r).supplement);
});
test('主动过胡后自摸，排除超时、普通过牌和他家决策',()=>{
  for(const source of ['player','timeout']){
    const g=game(),p=g.players[0];
    p.hand=ready();p.melds=[{type:'peng',tiles:[26,26,26]}];
    g.lastDiscard=0;g.lastDiscarder=3;g.phase='CLAIM';g.respond(0,null,source);
    g.wall.drawFront=()=>0;g.passClaims();g.win(0);
    const r=asRecord(g);assert.equal(!!roundFacts(r).pass,source==='player');
    r.mySeat=2;assert.ok(!roundFacts(r).pass);
    r.mySeat=0;r.actions[0].responses[0].passedHu=false;assert.ok(!roundFacts(r).pass);
  }
});
import {shapeFacts,scoreLows} from '../js/progression.js';

test('六种九牌只看起手：庄家算第14张，闲家不算首次摸牌；荒庄可有起手收益',()=>{
  const wallTiles=Array.from({length:108},(_,i)=>Math.floor(i/4));
  for(const [i,t] of [0,8,9,17,18].entries())wallTiles[i*4+2]=t;
  wallTiles[52]=26;
  const r={dealer:0,mySeat:2,wallTiles,winners:[],scores:[12,-4,-4,-4],log:[{ev:'deal_hu',seat:0},{ev:'liuju'}]};
  assert.ok(roundFacts(r).six&&roundFacts(r).draw);
  r.dealer=1;wallTiles[53]=26;assert.ok(!roundFacts(r).six);
  wallTiles[50]=26;assert.ok(roundFacts(r).six);
  r.practice='any';assert.deepEqual(roundFacts(r),{});
});
test('牌型枚举兼顾副露、七对和多种拆法，不能跨花色拼顺子',()=>{
  const check=(tiles,melds=[],w=null)=>shapeFacts(countsFrom(tiles),melds,w);
  const twins=check([0,0,1,1,2,2,3,3,4,4,5,5,7,7]);
  assert.ok(twins.pairs&&twins.twice&&twins.flush&&!twins.twin);
  assert.ok(check([0,1,2,0,1,2,9,10,11,12,13,14,22,22]).twin);
  assert.ok(check([0,1,2,3,4,5,6,7,8,10,10],[{type:'peng',tiles:[13,13,13]}]).straight);
  const outside=check([0,1,2,9,10,11,18,19,20,24,25,26,8,8]);
  assert.ok(outside.rainbow&&outside.outside);
  const terms=check([0,0,0,9,9,9,18,18,18,8,8,8,26,26]);
  assert.ok(terms.triplet&&terms.fourDark&&terms.terminals&&terms.allTriples&&!terms.outside);
  const greens=check([19,19,19,20,20,20,21,21,21,23,23,23,25,25]);
  assert.ok(greens.green&&greens.simple);
  assert.ok(!check([0,1,2,3,4,5,7,8,9,10,11,12,13,13]).straight);
  const gates=[0,0,0,1,2,3,4,4,5,6,7,8,8,8];
  assert.ok(check(gates,[],4).pureGates);
  assert.ok(check(gates,[],2).gates&&!check(gates,[],2).pureGates);
});
test('逆风翻盘累计最低分，海底、天地和、绝处逢生区分摸牌方式',()=>{
  const r=record([30,-10,-10,-10],{total:[12,-4,-3,-5],roundNo:8,rules:{rounds:8}});
  assert.ok(roundFacts(r).comeback);
  assert.ok(!roundFacts({...r,roundNo:7}).comeback);
  const won={...win,ev:'win'};
  assert.ok(roundFacts({...r,dealer:0,log:[won]}).heaven);
  assert.ok(roundFacts({...r,dealer:1,log:[{ev:'draw',seat:0},won]}).earth);
  assert.ok(roundFacts({...r,log:[{ev:'sea_take',seat:0},won]}).sea);
  const wallTiles=Array(108).fill(0);wallTiles[106]=8;
  const bu={...r,wallTiles,log:[{ev:'bu_draw',tile:8,seat:0,slots:[106]},won]};
  assert.ok(roundFacts(bu).lastBu);wallTiles[70]=8;assert.ok(!roundFacts(bu).lastBu);
});

test('逆风翻盘按整场四家的逐笔最低分判定，严格大于半数，转正不必第一',()=>{
  const a=scoreLows([0,0,0,0],[{ev:'deal_hu',seat:1,pay:{0:21,2:21,3:21}},{ev:'win',seat:0,pay:{1:26}}]);
  assert.deepEqual(a,[-21,0,-21,-21]);
  const b=scoreLows([5,37,-21,-21],[{ev:'win',seat:1,pay:{2:3}}],a);
  assert.deepEqual(b,[-21,0,-24,-21]);
  const r=record([0,3,-3,0],{total:[5,40,-24,-21],roundNo:16,rules:{rounds:16},lows:b});
  assert.ok(roundFacts(r).comeback);
  for(const patch of [{lows:[-20]},{lows:[0]},{total:[0,40,-20,-20]},{roundNo:15},{rules:{rounds:0}}])
    assert.ok(!roundFacts({...r,...patch}).comeback);
});

test('祈福窗口允许接炮或下张自摸，摸完打出或第二次摸牌就失效',()=>{
  const prayer={at:1,logIndex:1};
  const draw={ev:'draw',seat:0},discard={ev:'discard',seat:0};
  function luck(events,from=null){
    const w={ev:'win',seat:0,from};
    return !!roundFacts({prayers:[prayer],log:[discard,...events,w],winners:[w]}).fortune;
  }
  assert.ok(luck([{ev:'discard',seat:2}],2));
  assert.ok(luck([draw]));assert.ok(luck([{ev:'bu_draw',seat:0}]));
  assert.ok(!luck([draw,discard],1));assert.ok(!luck([draw,draw]));
  assert.ok(!roundFacts({winners:[win],log:[{ev:'win',seat:0}]}).fortune);
});
test('上碰下自摸只奖励碰牌者，截碰、摸后出牌、其他人自摸都不算',()=>{
  const events=[{ev:'claim',kind:'peng',seat:0},{ev:'discard',seat:0},{ev:'draw',seat:1}];
  function peng(seq,seat=1,from=null){
    const w={ev:'win',seat,from};
    return !!roundFacts({log:[...seq,w],winners:[w]}).nextDraw;
  }
  assert.ok(peng(events));
  assert.ok(!peng(events,2));assert.ok(!peng(events,1,0));
  assert.ok(!peng([...events,{ev:'discard',seat:1}]));
  assert.ok(!peng([events[0],events[1],{ev:'claim',kind:'peng',seat:3},events[2]]));
});
test('抢杠双方独立首次解锁，抢补、杠上炮和旁观者不解锁',()=>{
  const rob=(seat,from,large=true,rob=true)=>({scores:[0],winners:[{seat,from,large,rob,kongDiscard:!rob}]});
  for(const [r,key] of [[rob(0,2),'robWin'],[rob(3,0),'robLoss'],[rob(2,3)],[rob(0,2,false)],[rob(1,0,true,false)]]){
    const facts=roundFacts(r);
    assert.equal(!!facts.robWin,key==='robWin');
    assert.equal(!!facts.robLoss,key==='robLoss');
    assert.ok(!changesFor(careerFrom([r]),careerFrom([r,r])).some(b=>b.id===key));
  }
});
test('散射炮首次双响或三响均可获得，单独的双响三响仍可收集',()=>{
  const fire=n=>({scores:[-64],winners:[1,2,3].slice(0,n).map(seat=>({seat,from:0}))});
  for(const n of [2,3]){
    const changes=roundReward({xp:0},fire(n)).changes;
    const shot=changes.find(b=>b.id==='shotgun');
    assert.equal(shot.title,'散射炮');
    assert.equal(shot.quote,'<随机混乱的词句>');
    assert.ok(shot.unlocked);
    assert.ok(changes.some(b=>b.id===(n===2?'double':'triple')));
    assert.ok(!roundReward(careerFrom([fire(n)]),fire(5-n)).changes.some(b=>b.id==='shotgun'));
  }
  assert.ok(!roundFacts(fire(1)).shotgun);
});

test('基米精神：单钓二筒桌面两张加自己一张，未见的最后一张在对手手上也触发',()=>{
  for(const visible of [1,2,3]){
    const g=game();
    const p=g.players[0];
    p.hand=countsFrom([0,1,2,3,4,5,18,19,20,10,26,26,26,26]);
    g.players[3].discards=Array(visible).fill(10);
    g.players[2].hand=countsFrom(visible===3?[]:[10]);
    g.wall=null;
    g.declare('kai_gang',26);
    assert.deepEqual(g.intents[0].kongWaits,[{tile:10,left:3-visible}]);
    assert.equal(!!roundFacts({actions:g.intents,winners:[]}).kimi,visible===2);
    assert.ok(!roundFacts({actions:g.intents,mySeat:1}).kimi);
  }
});
test('基米精神：五八筒合计七张可见，按实际手牌、副露、牌河逐张扣，补张不算',()=>{
  for(const visible of [2,3,4]){
    const g=game();
    g.players[0].hand=countsFrom([0,1,2,18,19,20,14,15,4,4,26,26,26,26]);
    g.players[2].melds=[{type:'peng',tiles:[13,13,13]}];
    g.players[1].discards=[13,...Array(visible).fill(16)];
    const snapshot=JSON.stringify(g.snapshot());
    assert.deepEqual(g.kongWaits(0,26),[{tile:13,left:0},{tile:16,left:4-visible}]);
    assert.equal(JSON.stringify(g.snapshot()),snapshot);
    g.declare('kai_gang',26);
    assert.equal(!!roundFacts({actions:g.intents}).kimi,visible===3);
  }
  const g=game();g.players[0].hand=countsFrom([0,1,2,18,19,20,14,15,4,4,26,26,26,26]);
  g.players[1].discards=[13,13,13,13,16,16,16];
  g.declare('bu',26);
  assert.ok(!roundFacts({actions:g.intents}).kimi);
});
test('明杠、碰后加杠、亮牌续杠均按开杠者视角，打出的第四张不重复计算',()=>{
  for(const kind of ['claim','added','continue','reveal']){
    const g=game(),p=g.players[1];
    p.hand=countsFrom([0,1,2,3,4,5,18,19,20,10,26,26,26]);
    g.players[2].discards=[10,10];g.current=1;
    if(kind==='claim'){
      g.phase='CLAIM';g.lastDiscard=26;g.lastDiscarder=0;g.players[0].discards=[26];
      g.doClaim(1,'gang');
    }else if(kind==='added'){
      p.hand[26]=1;p.melds=[{type:'peng',tiles:[26,26,26]}];g.declare('kai_gang',26);
    }else{
      g.phase='REVEAL_CLAIM';g.current=kind==='continue'?1:2;g.revealed=[26,8,7,6];
      g.doRevealClaim(1,kind==='continue'?'continue_gang':'gang',26);
    }
    assert.ok(roundFacts({actions:g.intents,mySeat:1}).kimi,kind);
    assert.ok(!roundFacts({actions:g.intents,mySeat:0}).kimi);
  }
});

const feed=(seat,to,kind='peng')=>[{ev:'discard',seat},{ev:'claim',seat:to,kind}];
test('严查IP！！！双方各得一次，第三人、摸牌、断档均打断',()=>{
  const cycle=(a,b)=>[...feed(a,b,'chi'),...feed(b,a)];
  const pair=cycle(0,1);
  for(const [a,b] of [[0,1],[3,0],[2,3]]){
    const c=cycle(a,b);
    assert.equal(!!roundFacts({log:[...c,...c]}).rally,a===0||b===0);
  }
  for(const split of [[{ev:'draw'}],[{ev:'discard'}],feed(0,3)]){
    assert.ok(!roundFacts({log:[...pair,...split,...pair]}).rally);
  }
  assert.ok(!roundFacts({log:[...pair,...pair],practice:'any'}).rally);
});
test('送佛送到西只奖励给同一赢家送三副再点炮的人',()=>{
  const three=[...feed(0,1,'chi'),{ev:'draw'},...feed(0,1),...feed(0,1,'bu')];
  const hit=(log,extra={})=>!!roundFacts({log,winners:[{seat:1,from:0,...extra}]}).escort;
  assert.ok(hit(three));
  for(const w of [{from:null},{from:2},{rob:true},{kongDiscard:true},{seat:3}])assert.ok(!hit(three,w));
  assert.ok(!hit([...three.slice(0,-2),...feed(0,2),{ev:'declare',seat:1,kind:'kai_gang'}]));
});

test('收手吧阿祖：过自摸后只能继续操作，不能重复胡；直接出牌也算，吃碰后不算',()=>{
  for(const op of ['passSelf','discard','claim']){
    const g=game();g.players[0].hand=countsFrom([0,1,2,3,4,5,6,7,8,9,10,11,13,13]);
    g.log.push({ev:op==='claim'?'claim':'draw',seat:0,tile:13});
    assert.equal(g.available(0).includes('hu'),op!=='claim');
    if(op==='passSelf'){
      const before=g.log.length;g.passSelf(0);
      assert.equal(g.log.length,before);assert.throws(()=>g.passSelf(0));
      assert.ok(!Game.fromSnapshot(g.snapshot()).available(0).includes('hu'));
    }
    g.discard(13);
    assert.equal(!!roundFacts({actions:g.intents}).azu,op!=='claim');
    assert.ok(!roundFacts({actions:g.intents,mySeat:1}).azu);
  }
});
test('收手吧阿祖：杠上花点过算，超时、托管和过别人的炮不算',()=>{
  for(const source of ['player','timeout','bot']){
    const g=game();g.players[0].hand=countsFrom([0,1,2,3,4,5,6,7,8,9,10,11,13]);
    g.phase='REVEAL_CLAIM';g.revealed=[13];g.revealStage='owner_hu';
    g.respond(0,null,source);g.revealNextStage();
    assert.equal(!!roundFacts({actions:g.intents}).azu,source==='player');
  }
  assert.ok(!roundFacts({actions:[{responses:[{seat:0,kind:'pass',source:'player',passedHu:true}]}]}).azu);
});

test('。。。。。。只给前三圈为大胡实际付分的玩家，庄家轮转与截碰按座次换圈',()=>{
  const big={ev:'win',large:true,seat:1,pay:{0:8,2:8,3:8}};
  const turns=n=>Array.from({length:n},(_,i)=>({ev:'discard',seat:(i+2)%4}));
  const hit=(log,w=big)=>!!roundFacts({log:[...log,w],dealer:2}).speechless;
  assert.ok(hit([]));assert.ok(hit(turns(12)));
  assert.ok(!hit([...turns(12),{ev:'draw',seat:2}]));
  assert.ok(!hit([...turns(11),{ev:'claim',kind:'peng',seat:3}]));
  assert.ok(hit([...turns(11),{ev:'bu_draw',seat:0},{ev:'continue_gang',seat:0}]));
  assert.ok(!hit([{ev:'deal_hu',seat:1,pay:{0:2}}],{...big,pay:{2:8}}));
  assert.ok(!hit([],{...big,large:false,bigs:['抢补']}));
  assert.ok(hit([],{...big,large:undefined,bigs:['清一色'],pay:{0:8}}));
  assert.ok(!hit([],{...big,seat:0,pay:{1:8}}));
});

test('将一色狂热爱好者：起手重复按张算，庄家含第十四张，非将副露排除，听成后荒庄也算',()=>{
  for(const meld of [1,2]){
    const g=game(),p=g.players[0];
    p.melds=[{type:'peng',tiles:[meld,meld,meld]}];
    p.hand=countsFrom([4,4,7,10,13,16,19,19,22,25,0]);
    g.discard(0);
    const wall=Array(108).fill(0);
    for(let i=0;i<5;i++)wall[4*i]=i<3?1:4;
    const r={dealer:0,wallTiles:wall,actions:g.intents,log:[{ev:'liuju'}],winners:[]};
    assert.equal(!!roundFacts(r).jiangFan, meld===1);
    wall[52]=7;
    assert.ok(!roundFacts(r).jiangFan);
    assert.equal(!!roundFacts({...r,dealer:1}).jiangFan, meld===1);
    assert.ok(!roundFacts({...r,mySeat:1}).jiangFan);
  }
});
test('成长目标使用直接名称，只有趣味成就有打趣短句',()=>{
  const a=badges({xp:0});
  assert.ok(a.every(b=>b.title.trim()));
  assert.equal(new Set(a.map(b=>b.title)).size,a.length);
  const fun=a.filter(b=>b.max===1&&b.id!=='small');
  assert.ok(fun.every(b=>b.quote?.trim()));
  assert.equal(new Set(fun.map(b=>b.quote)).size,fun.length);
  assert.ok(a.filter(b=>!fun.includes(b)).every(b=>!b.quote));
  assert.equal(a.find(b=>b.id==='big').title,'累计大胡');
  assert.equal(a.find(b=>b.id==='flush').title,'清一色');
});

test('成就的完成、进度和未完成互斥，逐阶边界和满阶去重',()=>{
  const empty=badges({xp:0});
  assert.equal(empty.length,63);
  assert.equal(new Set(empty.map(b=>b.id)).size,empty.length);
  assert.ok(empty.every(b=>b.status==='未完成'));
  const started=badges({xp:1,best:1,big:1,early:1,draw:1});
  assert.equal(started.filter(b=>b.status==='进行中').length,4);
  assert.equal(started.filter(b=>b.status==='已完成').length,1);
  for(const initial of empty){
    let c={xp:0},b=initial;
    for(let i=1;i<=initial.max;i++){
      const set=n=>initial.id==='level'?{xp:(n-1)*128}:{xp:0,[b.id]:n};
      const get=x=>badges(x).find(a=>a.id===initial.id);
      assert.equal(get(set(b.goal-1)).rank,i-1);
      const next=set(b.goal);
      assert.ok(changesFor(c,next).some(a=>a.id===initial.id&&a.unlocked));
      b=get(next);c=next;
      assert.equal(b.rank,i);
      assert.equal(b.status,i===initial.max?'已完成':'进行中');
    }
    assert.equal(changesFor(c,c).length,0);
    assert.ok(!changesFor(c,setHigher()).some(v=>v.id===b.id));
    function setHigher(){return b.id==='level'?{xp:c.xp+128}:{xp:0,[b.id]:b.value+1};}
  }
});
test('旧记录和练习即使自带缓存成就也不发奖励，未触发不误点亮',()=>{
  const facts={draw:1,big:1,early:3,best:999,xp:1};
  const cold=careerFrom([{legacy:true,facts},{practice:'any',facts}]);
  assert.deepEqual(cold,{xp:0});
  const fresh=careerFrom([{scores:[12],facts:{...facts,draw:0}}]);
  assert.equal(fresh.best,12);assert.equal(fresh.xp,12);assert.ok(!fresh.draw);
});
