import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {webDownloads,downloadRate,entryPage} from '../../server/downloads.mjs';
import {runInNewContext} from 'node:vm';
import {createHash} from 'node:crypto';
import {communityService} from '../../server/community.mjs';

test('手机资源版本与补丁按路径隔离，清单支持 304，文件支持断点续传',async t=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'mj-mobile-')),sub=join(dir,'media','124');
 fs.mkdirSync(sub,{recursive:true});
 const hash='a'.repeat(64),paths=[join(sub,'index'),join(sub,hash),join(dir,'update-124-125.mjd')];
 paths.forEach(p=>fs.writeFileSync(p,'123456789'));
 const downloads=webDownloads(dir,new Map(),124,dir);
 const server=createServer((req,res)=>{if(!downloads.serve(req,res,req.url))res.writeHead(404).end()});
 t.after(()=>{server.close();paths.forEach(p=>fs.unlinkSync(p));fs.rmdirSync(sub);fs.rmdirSync(join(dir,'media'));fs.rmdirSync(dir)});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port,idx=base+'/media-update/124/index';
 const first=await fetch(idx);
 assert.equal(await first.text(),'123456789');
 assert.equal((await fetch(idx,{headers:{'If-None-Match':first.headers.get('etag')}})).status,304);
 for(const path of ['/media-update/124/'+hash,'/update-124-125.mjd']){
   const r=await fetch(base+path,{headers:{Range:'bytes=4-'}});
   assert.equal(r.status,206);assert.equal(r.headers.get('content-range'),'bytes 4-8/9');
   assert.equal(await r.text(),'56789');
 }
 for(const path of ['/media-update/125/index','/media-update/124/password','/update-123-125.mjd'])
   assert.equal((await fetch(base+path)).status,404);
});

test('游戏热更只提供对应基础包和目标版本的清单及内容文件', async t=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'mj-game-update-')),sub=join(dir,'game-update','128','130');
 fs.mkdirSync(sub,{recursive:true});
 const hash='c'.repeat(64),prefix='/game-update/128/130/';
 fs.writeFileSync(join(sub,'index'),'signed');
 fs.writeFileSync(join(sub,hash),'content');
 const downloads=webDownloads(dir,new Map(),130,dir);
 const server=createServer((req,res)=>{if(!downloads.serve(req,res,req.url))res.writeHead(404).end();});
 t.after(()=>{server.close();fs.rmSync(dir,{recursive:true,force:true});});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port;
 assert.equal(await (await fetch(base+prefix+'index')).text(),'signed');
 const response=await fetch(base+prefix+hash,{headers:{Range:'bytes=3-'}});
 assert.equal(response.status,206);
 assert.equal(await response.text(),'tent');
 for(const file of ['/game-update/129/130/index','/game-update/128/129/index',prefix+'bundle.js',prefix+'index.unsigned'])
   assert.equal((await fetch(base+file)).status,404);
});

test('账号库重建时只移除旧登录和座位，后续刷新保留新授权',()=>{
 const html='<head></head>',stamp='f'.repeat(32);
 const original=entryPage(html);
 assert.equal(original.body.toString(),html);
 const page=entryPage(html,stamp);
 assert.notEqual(page.tag,original.tag);
 const js=page.body.toString().split('<script>')[1].split('</script>')[0];
 const localStorage={'mj.club':'old','mj.player.甲':'id','mj.grant.甲':'old','mj_net':'seat','music':'on',
   getItem(k){return this[k]},setItem(k,v){this[k]=v},removeItem(k){delete this[k]}};
 runInNewContext(js,{localStorage});
 for(const key of ['mj.club','mj.player.甲','mj.grant.甲','mj_net'])assert.equal(localStorage[key],undefined);
 assert.equal(localStorage.music,'on');
 localStorage['mj.club']='new';
 runInNewContext(js,{localStorage});
 assert.equal(localStorage['mj.club'],'new');
});

test('网页补传仅返回指定文件，拒绝越界、乱序、空项和重复请求',async t=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'mj-pack-test-'));
 const raw=['one','two','three'];
 const entries=raw.map((s,n)=>{fs.writeFileSync(join(dir,String(n)),s);return [String(n),s.length]});
 const hash=createHash('sha256').update(raw.join('')).digest('hex');
 fs.writeFileSync(join(dir,'web-cache.json'),JSON.stringify({version:123,packs:[[hash,entries]]}));
 const downloads=webDownloads(dir,new Map(),123,dir);
 const server=createServer((req,res)=>{if(!downloads.serve(req,res,req.url))res.writeHead(404).end()});
 t.after(()=>{server.close();for(const name of ['0','1','2','web-cache.json'])fs.unlinkSync(join(dir,name));fs.rmdirSync(dir)});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port+'/resources/'+hash;
 assert.equal(await (await fetch(base)).text(),'onetwothree');
 assert.equal(await (await fetch(base+'/0,2')).text(),'onethree');
 for(const suffix of ['0,0','1,0','3','0,,2'])assert.equal((await fetch(base+'/'+suffix)).status,400);
});

test('升级中的在线设备保留授权，退出只撤销本机，重启仍可切换',async t=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'mj-auth-test-'));
 const file=join(dir,'community.json');
 const key='fixture',name='升级测试';
 fs.writeFileSync(file,JSON.stringify({users:{123456:{id:'123456',name,nicknameId:true,devices:[{key,until:Date.now()+86400000}]}},dialogs:{},groups:{}}));
 t.after(()=>{fs.unlinkSync(file);fs.rmdirSync(dir)});
 const service=communityService(dir);
 const phone=service({op:'account',name,key,rememberDevice:true});
 assert.ok(phone.deviceGrant);
 assert.ok(!fs.readFileSync(file,'utf8').includes(phone.deviceGrant));
 const {code}=await service.account({op:'code',key});
 const pc=await service.account({op:'redeem',name,code});
 assert.equal(service({op:'account',key}).expired,true);
 const next=communityService(dir);
 const me=await next.account({op:'reenter',name,proof:phone.deviceGrant});
 assert.equal(me.id,pc.id);
 assert.equal(next({op:'me',key:pc.key}).expired,true);
 await next.account({op:'logout',key:me.key});
 await assert.rejects(next.account({op:'reenter',name,proof:phone.deviceGrant}));
 assert.equal((await next.account({op:'reenter',name,proof:pc.deviceGrant})).id,pc.id);
});
test('有对局时网页和安装包共享下载上限，支持续传，普通请求不排队',async t=>{
 const dir=fs.mkdtempSync(join(tmpdir(),'mj-rate-test-')),file=join(dir,'changsha-123.apk');
 const data=Buffer.alloc(128*1024,7);
 fs.writeFileSync(file,data);
 const rooms=new Map(),busy={streams:new Map([[1,{}]]),round:{}};
 const downloads=webDownloads(dir,rooms,123,dir);
 const server=createServer((req,res)=>{
   if(!downloads.serve(req,res,req.url))res.end('ok');
 });
 t.after(()=>{server.close();fs.unlinkSync(file);fs.rmdirSync(dir)});
 server.listen(0,'127.0.0.1');await once(server,'listening');
 const base='http://127.0.0.1:'+server.address().port;
 assert.equal(downloadRate(rooms),256*1024);
 rooms.set(1,busy);assert.equal(downloadRate(rooms),96*1024);
 const started=performance.now();
 let done=0;
 const requests=[0,1,2].map(async i=>{
   const start=i*32768,end=start+32767;
   const r=await fetch(base+'/changsha-123.apk',{headers:{Range:'bytes='+start+'-'+end}});
   assert.equal(r.status,206);
   assert.equal(r.headers.get('content-range'),'bytes '+start+'-'+end+'/'+data.length);
   assert.deepEqual(Buffer.from(await r.arrayBuffer()),data.subarray(start,end+1));done++;
 });
 assert.equal(await (await fetch(base+'/health')).text(),'ok');assert.equal(done,0);
 await Promise.all(requests);
 const elapsed=performance.now()-started;
 assert.ok(elapsed>=900);
 console.log('3 并发共 96 KiB，耗时',Math.round(elapsed),'ms');
 rooms.set(2,busy);assert.equal(downloadRate(rooms),32*1024);
 assert.equal((await fetch(base+'/changsha-123.apk',{headers:{Range:'bytes=999999-'}})).status,416);
});
