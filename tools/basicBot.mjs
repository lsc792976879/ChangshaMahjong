// 只用自己的牌计算标准向听和有效进张。动作合法性由牌局引擎提供。
const cache=new Map();
const key=(h,s)=>{let k=0;for(let i=s;i<s+9;i++)k=k*5+h[i];return k;};
// 每一门牌的可行拆法，固定面子数和雀头后只需保留最多搭子。
function splits(h,s){
  const id=key(h,s);
  if(cache.has(id))return cache.get(id);
  let i=s;
  while(i<s+9&&!h[i])i++;
  if(i===s+9)return [[0,0,0]];
  const best=new Map();
  function take(m,t,p,...a){
    for(const x of a)h[x]--;
    for(const [sets,partial,head] of splits(h,s)){
      if(p+head>1)continue;
      const z=(sets+m)*2+p+head;
      best.set(z,Math.max(best.get(z)??0,partial+t));
    }
    for(const x of a)h[x]++;
  }
  h[i]--;
  take(0,0,0);
  if(h[i]>=2)take(1,0,0,i,i);
  if(h[i]){take(0,1,0,i);take(0,0,1,i);}
  if(i<s+8&&h[i+1])take(0,1,0,i+1);
  if(i<s+7&&h[i+2]){
    take(0,1,0,i+2);
    if(h[i+1])take(1,0,0,i+1,i+2);
  }
  h[i]++;
  const result=Array.from(best,([z,t])=>[z>>1,t,z%2]);
  cache.set(id,result);
  return result;
}
export function shanten(h,open){
  const A=splits(h,0),B=splits(h,9),C=splits(h,18);
  let result=open?8:6-h.reduce((n,v)=>n+(v>>1),0);
  for(const a of A)for(const b of B)for(const c of C){
    const head=a[2]+b[2]+c[2];
    if(head>1)continue;
    const sets=open+a[0]+b[0]+c[0];
    result=Math.min(result,8-sets*2-head-Math.min(4-sets,a[1]+b[1]+c[1]));
  }
  return result;
}
function bestDrop(g,p){
  const h=p.hand.slice(),m=p.melds.length,own=h.slice();
  for(const group of p.melds)for(const t of group.tiles)own[t]++;
  let distance=Infinity,outs=-1,tile=-1;
  for(let d=0;d<27;d++)if(h[d]){
    h[d]--;
    const n=shanten(h,m);
    if(n<=distance){
      let live=0;
      for(let t=0;t<27;t++)if(own[t]<4){
        h[t]++;
        if(n===0?g.canWinWith(p,h):shanten(h,m)<n)live+=4-own[t];
        h[t]--;
      }
      if(n<distance||live>outs){distance=n;outs=live;tile=d;}
    }
    h[d]++;
  }
  return {distance,outs,tile};
}
export function playBotTurn(g){
  const s=g.current,opts=g.available(s);
  if(opts.includes('hu'))return g.win(s);
  for(const action of ['an_gang','kai_gang','bu']){
    const item=opts.find(a=>a.startsWith(action+':'));
    if(item)return g.declare(action,+item.split(':')[1],s);
  }
  return g.discard(g.isLocked(s)?g.lastDrawn:bestDrop(g,g.players[s]).tile,s);
}
export function botClaim(g,s,opts){
  const sure=opts.find(o=>['hu','continue_gang','gang','bu'].includes(o.kind));
  if(sure)return sure;
  const p=g.players[s],before=shanten(p.hand,p.melds.length);
  let best=null,distance=before,outs=-1;
  for(const c of opts){
    const t=c.tile??g.lastDiscard,hand=p.hand.slice();
    const taken=c.kind==='chi'?c.tiles.slice(0,2):[t,t];
    for(const x of taken)hand[x]--;
    const after=bestDrop(g,{...p,hand,melds:[...p.melds,{type:c.kind,tiles:[...taken,t]}]});
    if(after.distance<before&&(after.distance<distance||after.distance===distance&&after.outs>outs)){
      best=c;distance=after.distance;outs=after.outs;
    }
  }
  return best;
}