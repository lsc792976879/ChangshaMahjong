import test from 'node:test';
import {archive} from '../../server/archive.mjs';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import assert from 'node:assert/strict';
import {extendMatch,extensionView,endExtension} from '../../server/extension.mjs';

function table(roundNo=4,phase='playing'){
  return {privateTable:true,phase,cfg:{rules:{rounds:4}},round:{roundNo,rules:{rounds:4}},
    game:{rules:{rounds:4}},seats:[{host:true},{},{online:false},{bot:true}]};
}
const propose=(r,i=0)=>extendMatch(r,i,{roundNo:r.round.roundNo,apply:true},0);
const vote=(r,i,agree=true,now=1)=>extendMatch(r,i,{roundNo:r.round.roundNo,agree,until:30000},now);
test('仅限有上限的末局，单机和联机共用，客户端不能指定加局数',()=>{
  const r=table();
  assert.equal(extensionView(table(3,'settle')),null);
  assert.equal(extensionView(table(3)),null);
  assert.equal(extensionView(table(4,'settle')),null);
  assert.equal(propose(r,3).ok,false);
  assert.equal(extendMatch(r,1,{roundNo:4,extra:16}).ok,false);
  assert.equal(extendMatch(r,1,{roundNo:3,apply:true}).ok,false);
  r.cfg.rules.rounds=0;assert.equal(propose(r).ok,false);
});
test('单机机器人自动同意，按原始局数重复追加，同一局不会加两次',()=>{
  const r=table(8);r.solo=true;r.cfg.rules.rounds=8;
  r.seats=[{},...Array.from({length:3},()=>({bot:true}))];
  for(const cap of [16,24,32]){
    assert.equal(extensionView(r).extra,8);
    assert.ok(propose(r).ok);assert.ok(propose(r).ok);
    assert.equal(r.round.extension.status,'accepted');
    assert.equal(r.cfg.rules.rounds,cap);assert.equal(r.game.rules.rounds,cap);
    assert.equal(r.round.rules.rounds,cap);
    last(r);
  }
});
test('首位申请者保留，重复申请自动同意且只计一次，掉线不代投',()=>{
  const r=table();propose(r,1);
  assert.ok(extendMatch(r,0,{roundNo:4,apply:true},9000).ok);
  propose(r,0);vote(r,1);assert.equal(vote(r,3).ok,false);
  assert.equal(r.round.extension.proposer,1);
  assert.equal(r.round.extension.until,30000);
  assert.deepEqual(r.round.extension.yes,[1,0]);
  assert.equal(r.cfg.rules.rounds,4);
  r.seats[2].online=true;vote(r,2);
  assert.equal(r.cfg.rules.rounds,8);assert.equal(r.round.rules.rounds,8);
  assert.equal(vote(r,2).ok,false);assert.equal(r.cfg.rules.rounds,8);
});
test('申请者和已同意玩家均不能撤回，不影响其余人继续投票',()=>{
  const r=table();propose(r,1);vote(r,0);
  for(const i of [1,0])assert.equal(vote(r,i,false).ok,false);
  assert.deepEqual(r.round.extension.yes,[1,0]);
  assert.equal(r.round.extension.status,'pending');
  vote(r,2);
  assert.equal(r.cfg.rules.rounds,8);
});
test('拒绝、超时和末局终止均不能继续通过',()=>{
  for(const reason of ['declined','timeout','expired']){
    const r=table();propose(r,1);
    if(reason==='expired')endExtension(r,reason);
    else vote(r,0,reason==='timeout',reason==='timeout'?30000:1);
    assert.equal(r.round.extension.status,reason);
    assert.equal(vote(r,2).ok,false);assert.equal(r.cfg.rules.rounds,4);
  }
});
function voters(initial=4){
  const r=table(initial,'playing');
  r.cfg.rules.rounds=initial;
  r.seats=[{host:true},{},{},{}].map((s,i)=>({...s,uid:'u'+i}));
  r.round.users=r.seats.map(s=>s.uid);
  r.game.players=[-10,0,2,8].map(score=>({score}));
  r.round.id='vote1';
  return r;
}
function nearThreshold(){
  const r=voters();r.cfg.initialRounds=4;r.cfg.rules.rounds=12;last(r);
  return r;
}
function pass(r){
  assert.ok(propose(r).ok);
  vote(r,1);vote(r,2);
  assert.equal(r.round.extensionGrants,undefined);
  vote(r,3);
}
function last(r){
  r.round={...r.round,roundNo:r.cfg.rules.rounds,id:'vote'+r.cfg.rules.rounds};
  delete r.round.extension;
  delete r.round.extensionGrants;
}
test('四倍按初始上限计算，负分赶本、零分和正分盛情难却，后续加局不重复',()=>{
  for(const initial of [4,8,16]){
    const r=voters(initial);
    for(let n=1;n<=3;n++){
      pass(r);
      assert.equal(r.cfg.initialRounds,initial);
      if(n<3){
        assert.equal(r.round.extensionGrants,undefined);
        last(r);
      }
    }
    r.game.players[1].score=-8;
    assert.deepEqual(r.round.extensionGrants,[['ganben'],['stay'],['stay'],['stay']]);
    last(r);pass(r);
    assert.equal(r.round.extensionGrants,undefined);
  }
});
test('不全票、有机器人、账号重复或无账号不能触发加局成就',()=>{
  const refused=nearThreshold();propose(refused);vote(refused,1);vote(refused,2);vote(refused,3,false);
  assert.equal(refused.round.extensionGrants,undefined);
  for(const change of [r=>r.round.humanMatch=false,r=>r.seats[3].uid=r.round.users[3]='u0',
    r=>r.seats[3].uid=r.round.users[3]=null,r=>r.seats[3].bot=true]){
    const r=nearThreshold();change(r);pass(r);
    assert.equal(r.cfg.rules.rounds,16);
    assert.equal(r.round.extensionGrants,undefined);
  }
});

test('局中加局独立入库，重启后不重复，另一场可获相反成就，不增加经验或虚构牌谱',()=>{
  const dir=mkdtempSync(join(tmpdir(),'mj-vote-'));
  const db=archive(dir),r=nearThreshold();
  r.code='1234';pass(r);
  db.checkpoint(r);db.checkpoint(r);
  const restarted=archive(dir);
  const [saved]=restarted.load();
  assert.equal(saved.cfg.initialRounds,4);
  assert.deepEqual(saved.round.extensionUnlocks,[['ganben'],['stay'],['stay'],['stay']]);
  restarted.checkpoint(saved);
  const read=i=>restarted.access('u'+i,{t:'history'});
  const first=read(0);
  assert.equal(first.xp,0);assert.equal(first.history.length,0);
  assert.equal(first.earned.ganben.replayTs,null);
  assert.deepEqual(Object.keys(read(1).earned),['stay']);
  const again=nearThreshold();again.code=r.code;again.round.id='second';
  again.game.players[0].score=1;again.game.players[2].score=-9;
  pass(again);restarted.checkpoint(again);
  assert.deepEqual(again.round.extensionUnlocks,[['stay'],[],['ganben'],[]]);
  assert.deepEqual(read(0).earned.ganben,first.earned.ganben);
  assert.equal(read(0).career.stay,1);
});
