// Regenerate with node tools/jade-tiles.mjs. Tile IDs follow rules.js.
import {mkdirSync,writeFileSync} from 'node:fs';
const dir=new URL('../client/assets/skins/jade/tiles/',import.meta.url);
mkdirSync(dir,{recursive:true});
const red='#c31625', ink='#102452', green='#007453';
function save(id,art){
  writeFileSync(new URL(id+'.svg',dir),`<svg xmlns="http://www.w3.org/2000/svg" width="240" height="330" viewBox="0 0 240 330">
  <defs><linearGradient id="bone" x2=".2" y2="1"><stop stop-color="#fffef7"/><stop offset=".65" stop-color="#fffdf3"/><stop offset="1" stop-color="#ecdfc5"/></linearGradient></defs>
  <rect width="240" height="330" fill="url(#bone)"/>${art}</svg>`);
}
const layouts=[[],[[120,165]],[[120,94],[120,236]],[[55,67],[120,165],[185,263]],
[[66,90],[174,90],[66,240],[174,240]],[[61,65],[179,65],[120,165],[61,265],[179,265]],
...[6,9].map(n=>Array.from({length:n},(_,i)=>[n===6?65+110*(i%2):49+71*(i%3),68+97*Math.floor(3*i/n)]))];
layouts[9]=layouts.pop();
layouts[7]=[[48,47],[120,85],[192,123],[73,190],[167,190],[73,271],[167,271]];
layouts[8]=Array.from({length:8},(_,i)=>[69+102*(i%2),52+75*Math.floor(i/2)]);
function coin(x,y,r,color){
  return `<g transform="translate(${x} ${y}) scale(${r/50})" fill="${color}">
  <circle r="49"/><circle r="35" fill="none" stroke="#fff9dd" stroke-width="4"/>
  ${Array.from({length:8},(_,i)=>`<ellipse transform="rotate(${45*i})" cy="-22" rx="4.5" ry="8" fill="#fff9dd"/>`).join('')}
  <circle r="9" fill="#fff9dd"/></g>`;
}
function bamboo(x,y,h,col,angle=0){
 return `<g transform="translate(${x} ${y}) rotate(${angle}) scale(${h/100})" fill="${col}">
 <path d="M-17 -47 Q0 -55 17 -47 L14 -37 Q10 -19 15 -6 L19 0 14 6 Q10 26 17 47 Q0 54 -17 47 Q-10 20 -14 6 L-19 0 -15 -6 Q-10 -20 -17 -47Z"/>
 <path stroke="#fffde9" stroke-width="3.5" d="M-6 -39V-8M-6 9V40M-14 0H14"/></g>`;
}
const bird=`<path fill="${green}" d="M52 264Q111 208 65 140Q32 47 113 36L146 61L113 78Q80 89 136 129Q208 170 169 214L201 296L146 251L143 290L110 222Z"/>
<path fill="${red}" d="M120 42L157 19L143 48L190 65L128 67ZM97 208L56 287L109 239ZM139 217L177 296L171 244Z"/>
<path fill="${ink}" stroke="#fff9dd" stroke-width="6" d="M82 123Q183 148 199 222Q84 215 82 123Z"/>
<path fill="none" stroke="#ffce59" stroke-width="7" d="M103 151L166 202M115 177L140 199"/>
<circle cx="101" cy="58" r="10" fill="white"/><circle cx="102" cy="57" r="6"/>`;
for(let n=1;n<=9;n++){
 save(n-1,`<g text-anchor="middle" font-family="KaiTi,STKaiti,SimSun,serif" font-weight="900" stroke-width="4" paint-order="stroke">
 <text x="120" y="144" font-size="153" fill="${ink}" stroke="${ink}">${'一二三四五六七八九'[n-1]}</text>
 <text x="120" y="290" font-size="154" fill="${red}" stroke="${red}">萬</text></g>`);
 const colors=['','g','gb','bgr','bggr','bbrbb','ggrrrr','gggrrrr','bbbbbbbb','gggrrrbbb'][n];
 const color=i=>({b:ink,r:red,g:green})[colors[i]];
 save(n+8,layouts[n].map(([x,y],i)=>coin(x,y,[0,103,62,43,49,45,44,36,35,34][n],color(i))).join('')+(n===1?coin(120,165,34,red):''));
 let sticks=layouts[n].map(([x,y],i)=>bamboo(x,y,[0,0,123,96,124,93,85,72,66,84][n],n===5&&i===2||n===7&&!i||n===9&&i%3===1?red:green)).join('');
 if(n===3) sticks=bamboo(120,84,113,green)+bamboo(64,230,115,green)+bamboo(176,230,115,green);
 if(n===8) sticks=[80,246].map((y,i)=>[44,95,145,196].map((x,j)=>bamboo(x,y,118,j===0||j===3?green:ink,(j%2?15:-15)*(i?-1:1))).join('')).join('');
 save(n+17,n===1?bird:sticks);
}
save('back',`<defs><pattern id="weave" width="36" height="36" patternUnits="userSpaceOnUse"><path d="M18 0L36 18 18 36 0 18Z" stroke="#64c3af" fill="none" opacity=".35" stroke-width="2"/></pattern></defs>
<rect width="240" height="330" fill="#08736b"/><rect width="240" height="330" fill="url(#weave)"/>
<g fill="none" stroke="#e5c888" stroke-width="5"><rect x="14" y="14" width="212" height="302" rx="16"/><circle cx="120" cy="165" r="70" fill="#07534f"/>
${Array.from({length:8},(_,i)=>`<ellipse transform="rotate(${45*i} 120 165)" cx="120" cy="135" rx="14" ry="27"/>`).join('')}</g>`);
