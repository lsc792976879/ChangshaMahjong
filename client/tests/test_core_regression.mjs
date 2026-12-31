import test from 'node:test';
import assert from 'node:assert/strict';
import { Game } from '../js/game.js';
import { settledWinTiles } from '../js/logic3d.js';
import { rotateTable } from '../js/tableSession.js';
import { Wall, countsFrom } from '../js/rules.js';
import { playBotTurn } from '../js/bots.js';
import { choicesFor } from '../../server/table_view.mjs';

function game(rules = {}) {
  const g = new Game({ seed: 42, rules: { birds: 0, dealHu: false, ...rules } });
  g.start();
  return g;
}

test('能胡改吃碰后不再自摸，普通弃牌和杠后亮牌均适用，重连也一样',()=>{
  for(const source of ['discard','reveal'])for(const kind of ['chi','peng']){
    const g=game(),p=g.players[1];
    p.hand=countsFrom([...(kind==='chi'?[0,1]:[2,2]),3,4,5,6,7,8,9,10,11,13,13]);
    if(source==='discard'){
      g.players[0].hand=countsFrom([2,12,12,14,14,15,15,16,16,17,17,18,18,19]);
      g.discard(2);
      const opts=g.claimers().filter(c=>c.seat===1);
      assert.ok(opts.some(c=>c.kind==='hu'));
      const c=opts.find(c=>c.kind===kind);
      assert.ok(c);g.doClaim(1,kind,c.tiles);
    }else{
      g.phase='REVEAL_CLAIM';g.revealed=[2];g.revealStage='other_hu';
      assert.ok(g.revealClaimers().some(c=>c.seat===1&&c.kind==='hu'));
      g.revealNextStage();
      const c=g.revealClaimers().find(c=>c.seat===1&&c.kind===kind);
      assert.ok(c);g.doRevealClaim(1,kind,c.tile,c.tiles);
    }
    assert.ok(g.canWinWith(p,p.hand));
    for(const state of [g,Game.fromSnapshot(g.snapshot())]){
      assert.deepEqual(state.available(1),['discard']);
      assert.deepEqual(choicesFor({phase:'playing',game:state},1).map(c=>c.kind),['discard']);
      assert.throws(()=>state.win(1),/吃碰后不能/);
      assert.equal(state.phase,'TURN');
    }
    g.discard(13,1);
    p.hand[13]++;g.current=1;g.phase='TURN';g.log.push({ev:'draw',seat:1,tile:13});
    assert.ok(g.available(1).includes('hu'));
    g.log.push({ev:'bu_draw',seat:1,tile:13});
    assert.ok(g.available(1).includes('hu'));
  }
});

test('起手胡开关和四喜时限', () => {
  const wallTiles = Array.from({length:108}, (_,i) => Math.floor(i/4));
  for (let i=0; i<4; i++) [wallTiles[i], wallTiles[i*4]] = [wallTiles[i*4], wallTiles[i]];
  for (const dealHu of [true,false]) {
    const g = new Game({rules:{dealHu}});
    g.start({wallTiles});
    assert.equal(g.log.some(e=>e.ev==='deal_hu'),dealHu);
    assert.ok(!g.available(0).includes('an_gang:0'));
    assert.equal(g.players[0].score,g.paymentsFor(0).early);
    for (const e of g.log.filter(e=>e.dice)) assert.ok(e.dice.every(d=>d>=27 && d<=32));
  }
  const g = game();
  g.players[0].hand = countsFrom([0,0,0,0,1,2,3,4,5,6,7,8,9,10]);
  assert.ok(g.available(0).includes('an_gang:0'));
  g.discard(10);
  g.draw(0);
  assert.ok(!g.available(0).includes('an_gang:0'));
});

test('指定两墩取牌，半墩不多取，兴小色关闭不跳墩', () => {
  const w = new Wall(Array.from({length:108},(_,i)=>i));
  assert.deepEqual(w.revealFromBack(3,4),[102,103,104,105]);
  w.drawBack();
  assert.deepEqual(w.revealFromBack(1,2),[107]);
  for (const gangSmall of [true,false]) {
    const g=game({gangSmall});
    const copy=Game.fromSnapshot(g.snapshot());
    copy.doReveal(0);
    g.wall.takePile(54-copy.revealX);
    g.doReveal(0);
    assert.equal(g.log.some(e=>e.ev==='reveal_small'),gangSmall);
    assert.equal(g.phase,gangSmall?'REVEAL_CLAIM':'TURN');
    assert.equal(g.current,gangSmall?0:1);
  }
});

function ready(g,seat=0) {
  const p = g.players[seat];
  p.melds = [{type:'kai_gang',tiles:[26,26,26,26]}];
  p.hand = countsFrom([1,2,9,10,11,18,19,20,13,13]);
  return p;
}

test('杠上花每张命中算一重，含一万、重复牌和不同听张', () => {
  for (const tiles of [[0],[0,3],[0,0,3]]) {
    const g=game();
    ready(g);
    g.revealed=tiles;
    g.phase='REVEAL_CLAIM';
    assert.equal(g.revealOwnerHuTile(),0);
    g.doRevealOwnerWin(0);
    const win=g.log.find(e=>e.ev==='win');
    assert.equal(win.x,tiles.length);
    assert.equal(win.pay[1],8*2**(tiles.length-1));
    assert.equal(g.players[0].score,3*win.pay[1]);
  }
});

test('结算只展示最后一次开杠的亮牌，按顺序标注重复胡张，不改手牌或分数',()=>{
  for(const tiles of [[0,4,0,3],[3,6],[0,4,5]]){
    const g=game();
    ready(g);
    g.log.push({ev:'reveal_gang',seat:0,tiles:[6,7,8,9]},
      {ev:'reveal_gang',seat:0,tiles:tiles.slice()});
    g.phase='REVEAL_CLAIM';g.revealed=tiles.slice();
    g.doRevealOwnerWin(tiles[0]);
    for(let seat=0;seat<4;seat++){
      const view=rotateTable(g.snapshot(),seat),before=view.snapshot();
      const win=view.log.find(e=>e.ev==='win');
      assert.deepEqual(settledWinTiles(view,win),{inHand:tiles[0],gang:true,
        tiles:tiles.map(tile=>({tile,hit:tile===0||tile===3}))});
      assert.deepEqual(view.snapshot(),before);
    }
  }
});

test('普通胡张取本次摸牌或庄家多拿的牌，忽略早先的杠翻',()=>{
  const g=game();
  g.win(0);
  assert.equal(settledWinTiles(g,g.log.at(-1)).inHand,g.dealExtra);
  const draw=game();
  ready(draw);
  draw.log.push({ev:'reveal_gang',seat:0,tiles:[0,0,3,3]});
  draw.wall=new Wall(Array(108).fill(0));
  draw.draw();draw.win(0);
  assert.deepEqual(settledWinTiles(draw,draw.log.at(-1)),{inHand:0,gang:false,tiles:[{tile:0,hit:true}]});
  assert.equal(settledWinTiles(draw,null),null);
});

test('异型杠上花分笔，同型叠加，抓鸟一次，每笔独立封顶', () => {
  for (const [tiles,birds,mode,cap,expected] of [
    [[10,16],[],'mul',0,[32,16]],
    [[16,10],[],'mul',0,[32,16]],
    [[16,10],[0,4],'mul',0,[128,64]],
    [[10,16],[0,4],'mul',64,[64,64]],
    [[10,16],[0,4],'add',0,[40,32]],
    [[10,16,13],[],'mul',0,[64,16]],
  ]) {
    const g=game({birds:birds.length,mode,cap});
    const p=g.players[0];
    p.hand=countsFrom([4,4,4,7,7,7,10,10,13,13]);
    p.melds=[{type:'gang',tiles:[1,1,1,1]}];
    g.current=0;
    g.phase='REVEAL_CLAIM';
    g.revealed=tiles.concat([3,6]).slice(0,4);
    const revealed=g.revealed.slice();
    g.log.push({ev:'reveal_gang',seat:0,tiles:revealed});
    let draws=0;
    g.drawBirds=()=>{ draws++; return birds; };
    g.doRevealOwnerWin(g.revealOwnerHuTile());
    assert.equal(draws,1);
    const wins=g.log.filter(e=>e.ev==='win');
    assert.equal(wins.length,1);
    const [win]=wins;
    assert.deepEqual(settledWinTiles(g,win).tiles,revealed.map(tile=>({tile,hit:tiles.includes(tile)})));
    assert.deepEqual(win.parts.map(p=>p.bigs),[['将一色','大对胡','杠上花'],['将一色','杠上花']]);
    assert.deepEqual(win.parts.map(p=>p.total),expected.map(n=>3*n));
    const due=expected[0]+expected[1];
    assert.deepEqual(g.players.map(p=>p.score),[3*due,-due,-due,-due]);
    assert.equal(g.paymentsFor(0).gain,3*due);
    assert.equal(p.hand.reduce((a,b)=>a+b),11);
    assert.equal(p.discards.length,3);
  }
});

test('亮墩多响按不同实体牌分配，同张不复制，点炮分数汇总', () => {
  for (const second of [0,3]) {
    const g=game();
    ready(g,1); ready(g,2);
    g.revealed=[0,second];
    g.phase='REVEAL_CLAIM';
    g.doRevealWin([{seat:1,tile:0},{seat:2,tile:second}]);
    const result=g.log.filter(e=>e.ev==='win').map(e=>settledWinTiles(g,e));
    assert.deepEqual(result.map(r=>r.inHand),[0,second===0?null:second]);
    assert.deepEqual(result.map(r=>r.tiles[0].tile),[0,second]);
    assert.equal(g.players[2].hand[second],Number(second!==0));
    assert.equal(g.players[0].discards.length,Number(second===0));
    assert.equal(g.paymentsFor(0).loss,32);
    assert.equal(g.nextDealer,0);
  }
});

test('海底自摸和海底炮补齐鸟，普通抓鸟只复制末张', () => {
  for (const seat of [0,1]) {
    const g=game({birds:4});
    const asker=ready(g);
    if (seat) { asker.hand[1]--; asker.hand[3]++; ready(g,1); }
    g.wall = new Wall(Array(108).fill(0));
    while(g.wall.remaining()>1) g.wall.drawFront();
    g.startSea();
    g.seaTake();
    const win=g.log.find(e=>e.ev==='win');
    assert.equal(win.seat,seat);
    assert.equal(g.nextDealer,seat);
    assert.equal(win.from,seat?0:null);
    assert.equal(settledWinTiles(g,win).inHand,0);
    assert.deepEqual(win.birds,[0,0,0,0]);
    assert.equal(win.x,1);
  }
  const g=game();
  while(g.wall.remaining()>1) g.wall.drawFront();
  const t=g.wall.peekLast();
  assert.deepEqual(g.drawBirds(4),[t,t,t,t]);
});

test('补张自摸不额外算杠上花，机器人不会放弃自摸', () => {
  const g=game();
  ready(g);
  g.wall=new Wall(Array(108).fill(0));
  g.afterBu(0);
  playBotTurn(g);
  assert.equal(settledWinTiles(g,g.log.find(e=>e.ev==='win')).inHand,0);
  assert.equal(g.phase,'SETTLE');
  assert.equal(g.players[0].score,6);
});

test('新局保留累计、按上一局结果定庄，读快照不修改原数据', () => {
  const g=game();
  const snap=g.snapshot();
  const copy=Game.fromSnapshot(snap);
  playBotTurn(copy);
  assert.deepEqual(g.snapshot(),snap);
  g.phase='SETTLE';
  g.players[0].score=6;
  g.players[1].score=-6;
  for (const [event,dealer] of [[{ev:'liuju'},0],[{ev:'win',seat:2,from:null},2],[{ev:'win',seat:0,from:1},0],[{ev:'win',from:3,multi:2},3]]) {
    g.log.push(event);
    assert.deepEqual(Game.roundSetup(g,99,g.rules),{dealer,scores:[6,-6,0,0]});
  }
});

test('D17 多响从点炮者数鸟，各胡家只拿对应的鸟，兴加和兴乘分别封顶', () => {
  for (const mode of ['add','mul']) {
    const g=game({mode,birds:2,cap:7});
    ready(g,1); ready(g,2);
    g.phase='CLAIM';
    g.lastDiscarder=0;
    g.lastDiscard=0;
    g.players[0].discards=[0];
    g.wall=new Wall(Array(108).fill(1)); // 两张二万都指向下家
    g.doMultiWin([1,2]);
    assert.equal(g.players[1].score,mode==='add'?6:7);
    assert.equal(g.players[2].score,2);
    assert.equal(g.paymentsFor(0).loss,mode==='add'?8:9);
    assert.throws(()=>g.doMultiWin([1,2]),/已结算/);
    assert.equal(g.intents.length,1);
  }
});

test('补被抢需要小胡资格，不能借用自摸门清，开杠被抢按大胡', () => {
  const g=game();
  const p=g.players[1];
  p.hand=countsFrom([1,2,9,10,11,18,19,20,21,22,23,8,8]);
  g.phase='ROBBING';
  g.pending={seat:0,tile:0,kind:'bu'};
  assert.ok(!g.robbers().includes(1));
  g.pending.kind='kai_gang';
  assert.ok(g.robbers().includes(1));
  g.resolveRobbing(1);
  assert.equal(p.score,8);
  assert.ok(!g.log.at(-1).bigs.includes('门清'));
});
