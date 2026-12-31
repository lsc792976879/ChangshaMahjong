import fs from 'node:fs';
import path from 'node:path';
import {createHash} from 'node:crypto';
import {gzipSync,createGzip} from 'node:zlib';
import {Readable} from 'node:stream';

// 在线入口随账号库重置一次。保留偏好、浏览器标识、离线存档和游戏资源。
export function entryPage(html,generation){
  if(/^[a-f0-9]{32}$/.test(generation||'')){
    html=html.replace('<head>',`<head><script>
    (()=>{
      const stamp='mj.accountGeneration', current='${generation}';
      if(localStorage.getItem(stamp)===current)return;
      for(const k of Object.keys(localStorage)){
        if(['mj.club','mj_net','lixian.profile.v1'].includes(k)||
           ['mj.player.','mj.display.','mj.grant.','mj_solo_'].some(p=>k.startsWith(p)))
          localStorage.removeItem(k);
      }
      localStorage.setItem(stamp,current);
    })();
    </script>`);
  }
  const body=Buffer.from(html);
  return {body,tag:'"'+createHash('sha256').update(body).digest('hex')+'"'};
}

// One FIFO of small chunks for ALL bulk downloads. Game messages, voice and sign-in
// never enter this queue. A slow receiver only waits on its own socket.
export function createBudget(rate){
  let timer;
  const queue=[];
  function tick(){
    timer=null;
    while(queue.length){
      const {res,chunk,done}=queue.shift();
      if(res.destroyed){done(false);continue;}
      const writable=res.write(chunk);
      if(writable)done(true);
      else{
        const finish=()=>{res.off('drain',finish);res.off('close',finish);done(!res.destroyed);};
        res.once('drain',finish);res.once('close',finish);
      }
      timer=setTimeout(tick,Math.ceil(1000*chunk.length/rate()));
      return;
    }
  }
  return async function sendStream(res,stream){
    const cancel=()=>stream.destroy();
    res.once('close',cancel);
    try{
      for await(const chunk of stream){
        for(let offset=0;offset<chunk.length;offset+=4096){
          if(res.destroyed)return;
          const ok=await new Promise(done=>{
            queue.push({res,chunk:chunk.subarray(offset,offset+4096),done});
            if(!timer)tick();
          });
          if(!ok)return;
        }
      }
      if(!res.destroyed)res.end();
    }catch{res.destroy();}
    finally{res.off('close',cancel);stream.destroy();}
  };
}
export function downloadRate(rooms){
  let tables=0;
  for(const room of rooms.values())if(room.streams?.size&&room.round)tables++;
  return (tables===0?256:tables===1?96:32)*1024;
}
export function webDownloads(root,rooms,version,apkDir='/var/www/lixian'){
  const sendStream=createBudget(()=>downloadRate(rooms));
  const packs=new Map(),file=path.join(root,'web-cache.json');
  if(fs.existsSync(file)){
    const manifest=JSON.parse(fs.readFileSync(file));
    if(manifest.version===version)for(const [hash,entries] of manifest.packs){
      const raw=Buffer.concat(entries.map(([p])=>fs.readFileSync(path.join(root,p))));
      if(createHash('sha256').update(raw).digest('hex')!==hash)throw Error('网页资源与清单不一致 '+entries[0][0]);
      packs.set('/resources/'+hash,{data:gzipSync(raw,{level:4}),entries});
    }
  }
  const worker=fs.readFileSync(new URL('./play-cache.js',import.meta.url));
  function serve(req,res,p){
    if(!['GET','HEAD'].includes(req.method))return false;
    if(p==='/play-cache.js'){
      res.writeHead(200,{'Content-Type':'text/javascript','Cache-Control':'no-cache'});
      res.end(req.method==='HEAD'?null:worker);return true;
    }
    // 只按打包清单中的递增序号取文件，避免拼入任意路径或重复条目。
    const part=/^(\/resources\/[a-f0-9]{64})\/([0-9,]{1,1600})$/.exec(p);
    const pack=packs.get(part?part[1]:p);
    if(pack&&part){
      const ids=part[2].split(',').map(Number);
      if(ids.join(',')!==part[2]||ids.some((n,i)=>n>=pack.entries.length||i&&n<=ids[i-1])){
        res.writeHead(400);res.end();return true;
      }
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Encoding':'gzip',
        'Cache-Control':'private, no-store','X-Accel-Buffering':'no'});
      if(req.method==='HEAD'){res.end();return true;}
      const input=Readable.from((async function*(){
        for(const n of ids)yield* fs.createReadStream(path.join(root,pack.entries[n][0]));
      })());
      const gzip=createGzip({level:4});
      input.on('error',err=>gzip.destroy(err));
      gzip.on('close',()=>input.destroy());
      sendStream(res,input.pipe(gzip));
      return true;
    }
    if(pack){
      const {data}=pack;
      res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Encoding':'gzip',
        'Content-Length':data.length,'Cache-Control':'private, no-store','X-Accel-Buffering':'no'});
      if(req.method==='HEAD')res.end();else sendStream(res,Readable.from([data]));
      return true;
    }
    const apk=/^\/changsha-(\d{3,6})\.apk$/.exec(p);
    const patch=/^\/update-(\d{3,6})-(\d{3,6})\.mjd$/.exec(p);
    const media=/^\/media-update\/(\d{3,6})\/(index|[a-f0-9]{64})$/.exec(p);
    const hot=/^\/game-update\/(\d{3,6})\/(\d{3,6})\/(index|[a-f0-9]{64})$/.exec(p);
    if(!apk&&!patch&&!media&&!hot)return false;
    const disk=hot?path.join(apkDir,'game-update',hot[1],hot[2],hot[3]):
      media?path.join(apkDir,'media',media[1],media[2]):path.join(apkDir,p.slice(1));
    if(media?.[2]==='index'||hot?.[3]==='index'){
      fs.readFile(disk,(err,buf)=>{
        if(err||!buf.length||buf.length>262144){res.writeHead(404);res.end();return;}
        const tag='"'+createHash('sha256').update(buf).digest('hex')+'"';
        res.setHeader('Cache-Control','no-cache');
        res.setHeader('ETag',tag);
        if(req.headers['if-none-match']===tag){res.writeHead(304);res.end();return;}
        res.writeHead(200,{'Content-Type':'application/octet-stream','Content-Length':buf.length});
        if(req.method==='HEAD')res.end();else sendStream(res,Readable.from([buf]));
      });
      return true;
    }
    fs.stat(disk,(err,s)=>{
      if(err||!s.isFile()){res.writeHead(404);res.end();return;}
      const range=/^bytes=(\d*)-(\d*)$/.exec(req.headers.range||'');
      let start=0,end=s.size-1;
      if(range){
        start=range[1]?Number(range[1]):Math.max(0,s.size-Number(range[2]));
        if(range[1]&&range[2])end=Math.min(end,Number(range[2]));
        if(start>end){res.writeHead(416,{'Content-Range':'bytes */'+s.size});res.end();return;}
        res.setHeader('Content-Range','bytes '+start+'-'+end+'/'+s.size);
      }
      if(apk)res.setHeader('Content-Disposition','attachment; filename="ChangshaMahjong-0.5.'+Number(apk[1])+'.apk"');
      res.writeHead(range?206:200,{'Content-Type':apk?'application/vnd.android.package-archive':'application/octet-stream',
        'Content-Length':end-start+1,'Accept-Ranges':'bytes','X-Accel-Buffering':'no'});
      if(req.method==='HEAD')res.end();else sendStream(res,fs.createReadStream(disk,{start,end}));
    });
    return true;
  }
  return {serve,sendStream};
}
