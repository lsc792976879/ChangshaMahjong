import test from 'node:test';
import assert from 'node:assert/strict';
import {announce,announceTile,saveLevel,playPhrase,resetCalls,callAction,callsPending} from '../js/sound.js';
test('连续吃牌完整播报两家出牌，重牌不合并，碰胡不抢音，静音和后台不播',()=>{
  const saved=new Map(),clips=[];
  globalThis.window={};
  globalThis.localStorage={getItem:k=>saved.get(k)??null,setItem:(k,v)=>saved.set(k,v)};
  globalThis.document={hidden:false};
  globalThis.Audio=class {
    constructor(src){this.src=src;}
    play(){clips.push(this);return Promise.resolve();}
    pause(){this.paused=true;}
  };
  try{
    announceTile(2);
    announceTile(3,true);
    assert.equal(clips.length,1);
    assert.ok(!clips[0].paused);
    clips[0].onended();
    assert.equal(clips.length,2);
    assert.match(clips[1].src,/cs\/3\.mp3$/);
    announce('碰',{force:true});announceTile(4);
    assert.equal(clips.length,2);
    assert.ok(!clips[1].paused);
    clips[1].onended();
    assert.match(clips[2].src,/cs\/28\.mp3$/);
    clips[2].onended();
    assert.match(clips[3].src,/cs\/4\.mp3$/);
    clips[3].onended();
    const chi=()=>announce(callAction({ev:'claim',kind:'chi'}),{force:true});
    announceTile(5,true);chi();announceTile(11);chi();announceTile(11);announceTile(11);
    for(const [i,id] of [5,27,11,27,11,11].entries()){
      assert.ok(callsPending());
      assert.equal(clips.length,5+i);
      const clip=clips.at(-1);
      assert.ok(clip.src.endsWith('/'+id+'.mp3')&&!clip.paused);
      clip.onended();
    }
    assert.ok(!callsPending());
    announceTile(6,true);announce('胡哒',{force:true});
    saveLevel('call',0);clips.at(-1).onended();
    announceTile(8,true);
    saveLevel('call',.8);document.hidden=true;announceTile(9,true);
    assert.equal(clips.length,11);
    document.hidden=false;
    announce('杠',{force:true});
    assert.equal(clips.at(-1).playbackRate,1.03);
    assert.equal(clips.at(-1).preservesPitch,false);
    announce('自摸',{force:true});
    const failed=clips.at(-1);
    failed.onerror();failed.onended();
    assert.notEqual(clips.at(-1),failed);
    assert.equal(clips.at(-1).src,failed.src);
    clips.at(-1).onended();
    assert.equal(clips.at(-1).playbackRate,undefined);
    assert.match(clips.at(-1).src,/33\.mp3$/);
    announce('胡哒',{force:true});
    clips.at(-1).onended();
    assert.match(clips.at(-1).src,/hu-da\.mp3$/);
    for(let i=0;i<8;i++){
      playPhrase(i);
      assert.equal(clips.at(-1).src,'assets/audio/quick/'+i+'.mp3');
    }
  }finally{
    resetCalls();
    for(const k of ['window','localStorage','Audio','document'])delete globalThis[k];
  }
});
