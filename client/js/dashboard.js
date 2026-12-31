import {XP_STEP} from './progression.js';
import {playerLevel,reportData,summarize,setPortrait} from './store.js';

export function drawDashboard(screen,profile,records){
  const {small,big,loss,totalScore,trend,types}=reportData(records);
  const stat=summarize(records),{xp,level,progress}=playerLevel();
  const pct=n=>stat.total?(100*n/stat.total).toFixed(1)+'%':'—';
  const fmt=n=>n>0?'+'+n:String(n);
  const wrap=document.createElement('div');wrap.className='dash';
  const min=Math.min(0,...trend),max=Math.max(0,...trend),span=max-min||1;
  const y=n=>max===min?64:10+108*(max-n)/span;
  const pts=[0,...trend].map((n,i)=>[6+i*388/(trend.length||1),y(n)]);
  const line=pts.map(p=>p.join(',')).join(' ');
  wrap.innerHTML=`<section class="dash-player"><span class="person-pic"></span>
   <div><b></b><small>Lv. ${level}　·　${progress} / ${XP_STEP}</small><progress value="${progress}" max="${XP_STEP}"></progress></div>
   <div><strong>${stat.total}</strong>对局</div><div><strong>${stat.wins}</strong>胡牌</div>
   <div><strong>${stat.selfDraw}</strong>自摸</div><div><strong>${fmt(stat.best)}</strong>最高单局</div></section>
   <section class="dash-rates"><h3>胡牌分布</h3><div class="ring-wrap">
    <div class="win-ring" style="--p:${stat.wins?big/stat.wins*100:0}%;--other:${stat.wins?'#ffc46b':'#e8d7c7'}"><div><b>${pct(stat.wins)}</b>胜率</div></div>
    <div class="rate-list"><span>大胡率 <b>${pct(big)}</b></span><span>小胡率 <b>${pct(small)}</b></span><span>点炮率 <b>${pct(loss)}</b></span></div>
   </div></section>
   <section class="dash-trend"><h3>累计净分 <strong>${fmt(totalScore)}</strong></h3>
    <svg role="img" aria-label="累计净分走势" viewBox="0 0 400 128">
    <defs><linearGradient id="fadeNet" x1="0" x2="0" y1="0" y2="1"><stop stop-color="#ef7c29" stop-opacity=".32"/><stop offset="1" stop-color="#ef7c29" stop-opacity="0"/></linearGradient></defs>
    <path d="M6 ${y(0)}H394" stroke="#ba9373" stroke-dasharray="5 4"/>
    ${trend.length?`<polygon points="6,126 ${line} 394,126" fill="url(#fadeNet)"/><polyline fill="none" stroke="#e66e22" stroke-width="3" stroke-linejoin="round" points="${line}"/>
    ${pts.map(([x,v],i)=>`<circle cx="${x}" cy="${v}" r="${trend.length>30?2:3.5}" fill="#e66e22"><title>第 ${i} 局　${fmt(trend[i-1]||0)}</title></circle>`).join('')}`:'<text x="200" y="53" text-anchor="middle" fill="#936c55">暂无对局</text>'}</svg>
    <small>起点 <span>第 ${trend.length} 局</span></small></section>
   <section class="dash-types"><h3>胡牌牌型</h3><div></div></section>`;
  setPortrait(wrap.querySelector('.person-pic'),profile.avatar);
  wrap.querySelector('.dash-player b').textContent=profile.nick;
  for(const [label,count] of types){
    const bar=document.createElement('div');bar.className='fan-bar';
    const name=document.createElement('span');name.textContent=label;
    const track=document.createElement('i'),fill=document.createElement('em');
    fill.style.width=(100*count/(types[0][1]||1))+'%';track.append(fill);
    const n=document.createElement('b');n.textContent=count;bar.append(name,track,n);wrap.querySelector('.dash-types div').append(bar);
  }
  screen.append(wrap);
}
