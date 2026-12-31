import test from 'node:test';
import assert from 'node:assert/strict';
import {statSync,readdirSync} from 'node:fs';
import {TILE_NAMES,callSource,callAction,saveLevel} from '../js/sound.js';
test('旧语言偏好一律使用长沙话，完整保留牌序与动作',()=>{
  assert.deepEqual(readdirSync(new URL('../assets/audio/calls/',import.meta.url)),['cs']);
  const values=new Map();
  globalThis.localStorage={getItem:k=>values.get(k)??null,setItem:(k,v)=>values.set(k,v)};
  const pack='cs';
  for(const i of [0,1,2,3,99]){
    saveLevel('callPack',i/100);
    const line=callAction({ev:'win',from:1,seat:0});
    assert.equal(line,'胡哒');
    assert.equal(callSource(line),'assets/audio/calls/'+pack+'/hu-da.mp3');
    assert.ok(statSync(new URL('../'+callSource(line),import.meta.url)).size>1000);
    [...TILE_NAMES.slice(0,27),'吃','碰','杠','补','不要','胡了','自摸'].forEach((t,j)=>{
      assert.equal(callSource(t),'assets/audio/calls/'+pack+'/'+j+'.mp3');
      assert.ok(statSync(new URL('../'+callSource(t),import.meta.url)).size>1000);
    });
  }
  assert.equal(callAction({ev:'win',from:0,rob:true}),'胡哒');
  assert.equal(callAction({ev:'win',from:null,bigs:['杠上花']}),'自摸');
  assert.equal(callAction({ev:'win',from:0,kongDiscard:true}),'胡哒');
  assert.equal(callAction({ev:'continue_gang'}),'杠');
  assert.equal(callAction({ev:'an_gang'}),'胡哒');
  assert.equal(callAction({ev:'win',from:null}),'自摸');
  assert.equal(callAction({ev:'claim',kind:'chi'}),'吃');
  delete globalThis.localStorage;
});
