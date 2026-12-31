import {gameRequest} from './store.js';
const blessingsSeen=new Set();
let blessingTimer;
export function displayBlessing(item){
  if(blessingsSeen.has(item.id))return;
  blessingsSeen.add(item.id);
  if(blessingsSeen.size>100)blessingsSeen.delete(blessingsSeen.values().next().value);
  document.getElementById('blessing')?.remove();clearTimeout(blessingTimer);
  const el=document.createElement('div');el.id='blessing';el.role='status';
  const god=new Image();god.src='assets/table/fortune.svg';god.alt='财神';
  const text=document.createElement('div'),title=document.createElement('strong'),who=document.createElement('span');
  title.textContent='财神到';who.textContent=item.name+' 拜了财神';
  text.append(title,who);
  el.append(god,text);document.body.append(el);
  if(!matchMedia('(prefers-reduced-motion: reduce)').matches){
    // 每枚铜钱沿抛物线飞出，使用独立的表现层时间轴，不消耗牌局随机数。
    for(let i=0;i<26;i++){
      const coin=document.createElement('i');
      coin.setAttribute('aria-hidden','true');el.append(coin);
      const x=(i%2?1:-1)*(9+(i*13%34)),height=16+(i*7%22);
      const frames=Array.from({length:25},(_,j)=>{
        const t=j/24;
        return {transform:'translate3d('+x*t+'vw,'+((height+50)*t*t-height*t)+'vh,0) rotate('+(i*47+360*t)+'deg) rotateY('+(t*900)+'deg) scale('+(1.14-.48*t)+')',
          opacity:Math.min(1,t*14,(1-t)*4)};
      });
      coin.animate(frames,{duration:1090+(i*89%520),delay:260+i*39,fill:'both'});
    }
  }
  blessingTimer=setTimeout(()=>el.remove(),3100);
}
export function listenBlessings(){
  const poll=async()=>{
    try{
      if(!document.hidden){
        const result=await gameRequest({t:'blessings'});
        for(const item of result.items)displayBlessing(item);
      }
    }catch{}
    setTimeout(poll,4800);
  };
  poll();
}
