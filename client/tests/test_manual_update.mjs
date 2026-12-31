import test from 'node:test';
import assert from 'node:assert/strict';
import {updateButton} from '../js/updates.js';

class Node {
  constructor(tag){this.tag=tag;this.children=[];this.isConnected=true;}
  setAttribute(){}
  append(...items){this.children.push(...items);}
  before(){}
  removeAttribute(){}
  addEventListener(){}
  querySelector(){return this.children[0];}
  showModal(){this.open=true;}
  remove(){this.isConnected=false;}
  close(){this.open=false;this.onclose?.();}
  all(){return [this,...this.children.flatMap(c=>c.all())];}
}
test('手动检测允许稍后提醒后重查，局内不下载，网页版可刷新，失败可重试',async()=>{
  const body=new Node('body'), settings={open:true}, last=()=>body.children.at(-1);
  const find=s=>last().all().find(n=>n.textContent===s);
  let latest=145,calls=0,reloads=0,downloads=0;
  globalThis.window={MJPlayer:{buildCode:()=>145,baseBuild:()=>142,contentStatus:()=>JSON.stringify({state:downloads?'ready':'idle',total:80,done:80}),
    fetchContent:()=>{downloads++;return true},updateStatus(){}}};
  globalThis.localStorage={getItem:()=>String(Date.now()+86400000)};
  globalThis.document={body,addEventListener(){},head:{querySelector:()=>({content:'0.5.145'})},createElement:t=>new Node(t),querySelector:s=>s.includes('dialog')?settings:null};
  globalThis.location={hostname:'appassets.androidplatform.net',reload:()=>reloads++};
  globalThis.fetch=async(url,options)=>{
    calls++;assert.equal(options.cache,'no-store');
    assert.equal(url,location.hostname==='appassets.androidplatform.net'?'https://47.116.162.71/app-version.json':'/app-version.json');
    return {ok:latest>0,json:async()=>({latest,minimum:139,hotBase:142,history:[{build:146,items:['测试公告']}]})};
  };
  try{
    const check=updateButton(settings);
    assert.equal(check.textContent,'检测更新');
    await Promise.all([check.onclick(),check.onclick()]);
    assert.equal(calls,1);assert.ok(find('已是最新版本'));last().close();
    latest=0;await check.onclick();assert.ok(find('检测失败，请检查网络后重试。'));last().close();
    latest=146;await updateButton(settings,true).onclick();
    assert.ok(find('发现新版本 v0.5.146，请返回首页后更新。'));assert.equal(downloads,0);last().close();
    await check.onclick();assert.equal(downloads,1);assert.ok(find('立即生效'));assert.ok(find('测试公告'));last().close();
    delete window.MJPlayer;location.hostname='47.116.162.71';
    await check.onclick();find('刷新更新').onclick();assert.equal(reloads,1);last().close();
    const count=body.children.length;
    const pending=check.onclick();settings.open=false;await pending;
    assert.equal(body.children.length,count);
  }finally{
    for(const key of ['window','document','localStorage','location','fetch'])delete globalThis[key];
  }
});
