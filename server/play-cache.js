// Only built-in game resources. Accounts, player uploads, room data and APKs
// must always use the network. Each active version has its own asset index.
self.addEventListener('install',event=>event.waitUntil(self.skipWaiting()));
self.addEventListener('activate',event=>event.waitUntil(self.clients.claim()));
const indices=new Map();
// 同一个开发版本重新构建后，页面完成校验才通知本机切换索引。
self.addEventListener('message',event=>{
  if(event.data?.type==='mj-ready')indices.delete(String(event.data.version));
});
async function index(version){
  if(indices.has(version))return indices.get(version);
  const response=await caches.match('/ready-v'+version,{cacheName:'mj-ready'});
  if(!response)return;
  const data=await response.json();
  indices.set(version,data);
  return data;
}
self.addEventListener('fetch',event=>{
  const req=event.request,url=new URL(req.url);
  if(req.method!=='GET'||url.origin!==location.origin||url.searchParams.has('mj-repair'))return;
  const match=/^\/table-v(\d+)\/(game3d\.html|(?:js|css|assets)\/.+)$/.exec(url.pathname);
  if(!match&&!/^\/assets\/(table|stickers|audio|skins)\//.test(url.pathname))return;
  event.respondWith((async()=>{
    const version=match?.[1]||new URL(self.location.href).searchParams.get('v');
    const file=match?.[2]||url.pathname.slice(1);
    const group=(await index(version))?.[file];
    if(!group)return fetch(req);
    const cached=await caches.match('/'+file,{cacheName:'mj-pack-'+group});
    if(!cached)return fetch(req);
    const range=/^bytes=(\d+)-(\d*)$/.exec(req.headers.get('Range')||'');
    if(!range)return cached;
    const data=await cached.blob(),start=Number(range[1]),end=Math.min(data.size-1,range[2]?Number(range[2]):Infinity);
    if(start>end)return new Response(null,{status:416,headers:{'Content-Range':'bytes */'+data.size}});
    return new Response(data.slice(start,end+1),{status:206,headers:{
      'Content-Type':data.type,'Accept-Ranges':'bytes','Content-Length':end-start+1,
      'Content-Range':'bytes '+start+'-'+end+'/'+data.size}});
  })().catch(()=>fetch(req)));
});