import test from 'node:test';
import assert from 'node:assert/strict';

// 浏览器替身只测业务流程。系统文件选择、解码器和 IndexedDB 实现仍需在设备验证。
test('相册导入仅落本机，点击后发送，刷新可见，管理可删除',async()=>{
  const storage=new Map(), sent=[], errors=[],images=[];
  let input;
  class Element {
    constructor(){this.children=[];this.dataset={};this.classList={add(){},contains:()=>true};}
    setAttribute(name,v){this[name]=v;}
    append(...a){this.children.push(...a);}
    replaceChildren(){this.children=[];}
    showModal(){this.children[2].onclick();}
    close(value){this.returnValue=value;this.onclose();}
    remove(){}
    click(){input=this;}
    getContext(){return {drawImage:(_,x,y,w,h)=>images.push([w,h])};}
    toDataURL(){return 'data:image/webp;base64,ZmFrZQ==';}
  }
  globalThis.Image=Element;
  globalThis.document={body:new Element(),createElement:()=>new Element(),createTextNode:t=>({textContent:t})};
  globalThis.createImageBitmap=async()=>({width:800,height:400,close(){}});
  globalThis.indexedDB={open(){
    const r={result:{transaction(){
      const tx={objectStore:()=>({
        put:(d,k)=>storage.set(k,d),delete:k=>storage.delete(k),
        getAllKeys:()=>({result:[...storage.keys()]}),get:k=>({result:storage.get(k)})
      })};
      queueMicrotask(()=>tx.oncomplete());return tx;
    }}};
    queueMicrotask(()=>r.onsuccess());return r;
  }};
  const pop=new Element();
  const open=async id=>{
    const {showMedia}=await import('../js/tableMedia.js?test='+id);
    await new Promise(resolve=>setImmediate(resolve));
    showMedia(pop,'emoji',(...a)=>sent.push(a),err=>errors.push(err));
  };
  const button=name=>pop.children.flatMap(n=>n.children).find(el=>(el['aria-pressed']===undefined||el.className==='album-edit')&&el.textContent===name);
  const tab=name=>pop.children[0].children.find(el=>el['aria-label']===name);
  await open(1);
  for(const name of ['小狐狸','蹦蹦兔','牌仔','自定义']){
    assert.equal(tab(name).textContent,'');
    assert.match(tab(name).children[0].src,/^assets\/(stickers|table)\//);
    assert.equal(tab(name)['aria-pressed'],String(name==='小狐狸'));
  }
  assert.equal(pop.children.at(-1).children.length,8);
  tab('蹦蹦兔').onclick();await button('').onclick();
  assert.deepEqual(sent.pop(),['emoji',8]);
  tab('牌仔').onclick();
  assert.equal(tab('牌仔')['aria-pressed'],'true');
  assert.equal(tab('蹦蹦兔')['aria-pressed'],'false');
  const tiles=pop.children.at(-1).children;
  assert.equal(tiles.length,8);
  await tiles[0].onclick();assert.deepEqual(sent.pop(),['emoji',16]);
  await tiles[7].onclick();assert.deepEqual(sent.pop(),['emoji',23]);
  tab('自定义').onclick();assert.ok(button('管理'));
  button('＋ 相册').onclick();
  input.files=[{type:'image/png',size:6123}];await input.onchange();
  assert.deepEqual(images,[[160,80]]);assert.equal(sent.length,0);assert.equal(storage.size,1);
  await open(2);tab('自定义').onclick();await button('').onclick();
  assert.deepEqual(sent,[['sticker',0,'data:image/webp;base64,ZmFrZQ==']]);
  button('管理').onclick();await button('').onclick();
  assert.equal(storage.size,0);assert.equal(sent.length,1);
  button('＋ 相册').onclick();input.files=[{type:'image/svg+xml',size:200}];await input.onchange();
  assert.equal(storage.size,0);assert.equal(errors.length,1);
  // 模拟文件仍在解码时切换分类，上传结束不能抢回面板。
  let resolveImage;
  globalThis.createImageBitmap=()=>new Promise(done=>{resolveImage=done;});
  button('＋ 相册').onclick();input.files=[{type:'image/png',size:100}];
  const pending=input.onchange();await new Promise(r=>setImmediate(r));
  tab('牌仔').onclick();resolveImage({width:100,height:100});await pending;
  assert.equal(tab('牌仔')['aria-pressed'],'true');
  assert.equal(storage.size,1);
  assert.equal(sent.length,1);
});

