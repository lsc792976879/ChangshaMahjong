import assert from 'node:assert/strict';
import {test} from 'node:test';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {openEconomy} from '../../server/economy.mjs';
import {townDemo} from './demo.mjs';

test('余额、库存和流水一同提交，任一步异常均回滚',t=>{
  const db=openEconomy(':memory:',{rice:{limit:10},tea:{limit:12}});
  t.after(db.close);
  const record={reason:'收获',items:{rice:10,tea:1},coins:35};
  assert.equal(db.post('a','harvest',record),true);
  assert.equal(db.post('a','harvest',{...record,items:{tea:1,rice:10}}),false);
  const before=db.snapshot('a');
  assert.equal(before.coins,35);assert.equal(before.ledger.length,1);
  assert.throws(()=>db.post('a','harvest',{...record,coins:36}),/冲突/);
  assert.throws(()=>db.post('a','a2',{reason:'买',coins:-40,items:{tea:1}}),/不足/);
  assert.throws(()=>db.post('a','a3',{reason:'卖',coins:25,items:{rice:-2,tea:-2}}),/不足/);
  assert.throws(()=>db.post('a','a4',{reason:'库存',coins:-2,items:{rice:1}}),/上限/);
  for(const coins of [NaN,Infinity,0.5,'1',Number.MAX_SAFE_INTEGER,-1.5]){
    assert.throws(()=>db.post('a','a5',{reason:'非法',coins}));
  }
  for(const items of [{rice:0.1},{tea:'5'},{constructor:1},{unknown:1}]){
    assert.throws(()=>db.post('a','a6',{reason:'非法',items}));
  }
  assert.deepEqual(db.snapshot('a'),before);
  assert.equal(db.snapshot('b').coins,0);
});

test('重启重试不会重复出售或发礼，两名玩家的同一请求号互不影响',t=>{
  const dir=mkdtempSync(join(tmpdir(),'mj-wallet-')),file=join(dir,'ledger.sqlite');
  let demo=townDemo(file);
  t.after(()=>{demo.close();rmSync(dir,{recursive:true,force:true})});
  const view=uid=>demo.handle(uid,{op:'view'});
  view('a');view('b');
  const sale={op:'sell',sku:'rice',qty:2,requestId:'sale-0001',coins:1e9,uid:'b',price:999999};
  assert.equal(demo.handle('a',sale).coins,1316);
  demo.close();demo=townDemo(file);
  assert.equal(demo.handle('a',sale).applied,false);
  assert.equal(view('a').bag.rice,10);assert.equal(view('a').ledger.length,2);
  assert.equal(view('b').coins,1280);
  assert.equal(demo.handle('b',sale).applied,true);
  assert.throws(()=>demo.handle('a',{...sale,qty:3}),/冲突/);
});

test('服务端限定道具用途、定价和数量，禁止客户端自发奖励',t=>{
  const demo=townDemo(':memory:');t.after(demo.close);
  const run=(op,sku,qty=1)=>demo.handle('a',{op,sku,qty,requestId:crypto.randomUUID()});
  const start=run('view');
  for(const req of [['sell','gift'],['grant','rice'],['buy','rice'],['open','fish'],['sell','rice',0],['sell','rice',-2],['sell','rice',13],['sell','rice',1.5],['sell','toString']]){
    assert.throws(()=>run(...req));
  }
  assert.deepEqual(run('view'),start);
  assert.equal(run('open','gift').bag.tea,7);
  assert.throws(()=>run('open','gift'),/不足/);
  assert.equal(run('buy','lantern').coins,1080);
  assert.throws(()=>run('buy','lantern'),/上限/);
  const result=run('view');
  assert.equal(result.coins,1080);assert.equal(result.ledger.length,3);
  assert.equal(result.bag.lantern,1);assert.equal(result.bag.gift,undefined);
});
