import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Game} from '../js/game.js';
import {archive} from '../../server/archive.mjs';
import {advanceCareer,roundFacts,changesFor,badges} from '../js/progression.js';
import {removeRoom,updateLifetime} from '../../server/room_lifetime.mjs';
import {scatterRiver,sweepRiver} from '../js/river3d.js';
import {checkFootprints} from './riverGeometry.mjs';

test('一台机器人取消整局成就，保留普通经验，不污染下一局等级和累计项',()=>{
  const start={xp:0};
  for(const flag of [{mode:'solo'},{hasBots:true},{humanOnly:false}]){
    const r={...flag,scores:[130],log:[{ev:'liuju'}],facts:{draw:1,early:2,big:1}};
    assert.deepEqual(roundFacts(r),{});
    const middle=advanceCareer(start,r);
    assert.equal(middle.xp,130);
    assert.deepEqual(changesFor(start,middle),[]);
    const end=advanceCareer(middle,{humanOnly:true,scores:[127],facts:{early:1}});
    assert.equal(end.early,1);assert.equal(end.best,127);assert.equal(end.draw,undefined);
    assert.equal(badges(end)[0].rank,0);
    assert.equal(badges(advanceCareer(end,{scores:[1]}))[0].rank,1);
  }
});
test('四人局、机器人局、中途离席分别写档，重复结算和重启后只发一次',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mj-career-'));
  const db=archive(dir);
  for(const kind of ['bot','left','human']){
    const g=new Game({seed:122,dealer:0});g.start();
    const users=['a','b','c',kind==='bot'?null:'d'];
    const seats=users.map(uid=>({uid,bot:!uid,name:uid||'bot'}));
    if(kind==='left')seats[3].bot=true;
    const room={code:kind,phase:'settle',actions:[],game:g,seats,
      round:{roundNo:1,users,id:kind,scores:[0,0,0,0],dealer:0,seed:122}};
    db.checkpoint(room);db.checkpoint(room);
    assert.equal(room.round.rewards[0].changes.some(b=>b.id==='early'),kind==='human');
  }
  const data=archive(dir).access('a',{t:'history'});
  assert.equal(data.history.length,3);
  assert.equal(data.career.early,1);assert.equal(data.earned.early.rank,1);
  assert.equal(data.history.filter(r=>r.humanOnly).length,1);
});
test('断线 5 分钟边界、重连重计、观众和机器人不能续时，清理凭据与持久化',()=>{
  const room={code:'1234',seats:[{token:'a',online:true},{online:true,bot:true}],watchers:new Map([[1,1]]),streams:new Map()};
  assert.equal(updateLifetime(room,10).expired,false);
  room.seats[0].online=false;updateLifetime(room,20);
  assert.equal(updateLifetime(room,300019).expired,false);
  room.seats[0].online=true;updateLifetime(room,300019);
  room.seats[0].online=false;updateLifetime(room,310000);
  assert.equal(updateLifetime(room,609999).expired,false);
  assert.ok(updateLifetime(room,610000).expired);
  const rooms=new Map([[room.code,room]]),tokens=new Map([['a',{code:room.code}]]);let deleted=0;
  removeRoom(room,rooms,tokens,{remove:()=>deleted++});
  assert.equal(deleted,1);assert.equal(rooms.size+tokens.size+room.watchers.size,0);
});
test('单机挂后台超过五分钟仍保留未完牌局，联机和已结算房按原时限清理',()=>{
  const room={solo:true,phase:'playing',seats:[{online:false}]};
  updateLifetime(room,0);
  assert.equal(updateLifetime(room,86400000).expired,false);
  assert.equal(updateLifetime({...room,solo:false},86400000).expired,true);
  assert.equal(updateLifetime({...room,phase:'settle'},86400000).expired,true);
});
test('牌河可覆盖骰盅，每张有独立退让位置，重放后不回跳',()=>{
  const players=Array.from({length:4},()=>({discards:[]}));
  const log=Array.from({length:56},(_,i)=>{
    const seat=i%4,tile=i%27;players[seat].discards.push(tile);return {ev:'discard',seat,tile};
  });
  const g={players,log};
  const river=scatterRiver(g);
  assert.ok(river.some(p=>Math.hypot(p.x,p.z)<40));
  checkFootprints(river);
  const sweep=sweepRiver(river,0);
  log.push({ev:'reveal_gang'});
  const final=scatterRiver(g);
  checkFootprints(final,true);
  for(const [i,p] of sweep.final.entries()){
    assert.ok(Math.hypot(p.x-final[i].x,p.z-final[i].z)<1e-5);
  }
});
