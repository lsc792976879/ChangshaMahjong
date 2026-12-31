import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {resourceCatalog,checkPack,fetchPack,moodImage} from '../js/resourcePacks.js';

const pack=resourceCatalog.find(p=>p.id==='mood');
const data=readFileSync(new URL('../assets/optional/'+pack.file,import.meta.url));

test('未下载仍可使用静态表情，动态包校验完整后才可用',async()=>{
  const images=await checkPack(pack,data);
  assert.equal(images.length,8);
  images.forEach((svg,i)=>{
    assert.equal(moodImage(i),'assets/table/tile-mood-'+i+'.svg');
    assert.match(svg,/<animateTransform /);
    assert.doesNotMatch(svg,/<script|<foreignObject|\bhref=|\bon\w+=/i);
  });
  const corrupt=Buffer.from(data);corrupt[3]^=1;
  await assert.rejects(checkPack(pack,corrupt),/校验失败/);
  await assert.rejects(checkPack(pack,data.subarray(1)),/不完整/);
});

test('安卓离线首页从云端按需取包，网页走同源，下载不带账号或凭据',async t=>{
  let url,opts,body=data;
  const previous=globalThis.location;
  t.after(()=>{if(previous===undefined)delete globalThis.location;else globalThis.location=previous;});
  t.mock.method(globalThis,'fetch',async (input,options)=>{
    url=input;opts=options;return new Response(body);
  });
  globalThis.location={hostname:'appassets.androidplatform.net'};
  const ctrl=new AbortController(),frames=[];
  const result=await fetchPack(pack,ctrl.signal,m=>frames.push(m));
  assert.equal(url,'https://47.116.162.71/assets/optional/'+pack.file);
  assert.equal(opts.credentials,'omit');
  assert.equal(opts.signal,ctrl.signal);
  assert.equal(result.items.length,8);
  assert.equal(frames.at(-1).percent,100);
  globalThis.location.hostname='localhost';
  body=Buffer.concat([data,Buffer.from([0])]);
  await assert.rejects(fetchPack(pack,ctrl.signal,()=>{}),/大小异常/);
  assert.equal(url,'/assets/optional/'+pack.file);
});

test('同一头像只发一次请求，下载完成不覆盖已经换人的座位',async t=>{
  const {setPortrait}=await import('../js/store.js');
  const requests=[],old=globalThis.Image;
  globalThis.Image=class {set src(url){this.url=url;requests.push(this);}};
  t.after(()=>{if(old===undefined)delete globalThis.Image;else globalThis.Image=old;});
  const left={style:{}},right={style:{}},id='/media/'+'e'.repeat(32);
  setPortrait(left,id);setPortrait(right,id);setPortrait(left,id);
  assert.equal(requests.length,1);
  assert.match(right.style.background,/bear-122/);
  setPortrait(left,14);requests[0].onload();
  assert.match(left.style.background,/panda-122/);
  assert.ok(right.style.background.includes(id));
  setPortrait(left,id);
  assert.ok(left.style.background.includes(id));
  assert.equal(requests.length,1);
  setPortrait(right,'https://invalid.example/avatar');
  assert.equal(requests.length,1);
});

test('表情使用本地静态图立即展示，资源只按已知包请求一次，断网不阻塞',async t=>{
  const {showEmoji,emojiPack}=await import('../js/tableMedia.js');
  const events=[],show=(...args)=>events.push(args);
  const saved={location:globalThis.location,indexedDB:globalThis.indexedDB};
  t.after(()=>{for(const [k,v] of Object.entries(saved)){if(v===undefined)delete globalThis[k];else globalThis[k]=v;}});
  globalThis.location={hostname:'localhost'};
  globalThis.indexedDB={open(){
    const req={result:{transaction(){
      const tx={objectStore:()=>({get:()=>({result:undefined})})};
      queueMicrotask(()=>tx.oncomplete());return tx;
    }}};
    queueMicrotask(()=>req.onsuccess());return req;
  }};
  let requests=0;
  t.mock.method(globalThis,'fetch',async()=>{requests++;throw TypeError('offline');});
  const tick=()=>new Promise(r=>setImmediate(r));
  showEmoji(16,'other',1,show);showEmoji(1,'mood',1,show);
  await tick();assert.equal(requests,0);
  showEmoji(16,'mood',1,show);showEmoji(23,'mood',2,show);
  assert.deepEqual(events[3].slice(1),[2,'assets/table/tile-mood-7.svg',7]);
  assert.equal(requests,0);
  await tick();assert.equal(requests,1);
  showEmoji(17,'mood',1,show);await tick();
  assert.equal(requests,1);assert.equal(emojiPack(17),undefined);
});
