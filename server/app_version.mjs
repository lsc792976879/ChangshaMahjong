import {readFileSync,watchFile} from 'node:fs';
const file=new URL('./release.json',import.meta.url);
export function validateRelease({latest,minimum,history,hotBase=latest}){
  // 109 was the first APK that identified its build and checked for updates.
  if(!Number.isSafeInteger(latest)||latest<109||!Number.isSafeInteger(minimum)||minimum<0||
     minimum>latest||!Array.isArray(history)||history.length!==latest-108)throw Error('版本或公告数量不符');
  for(const [index,e] of history.entries()){
    if(e?.build!==latest-index||!Array.isArray(e.items)||!e.items.length||
      e.items.some(s=>typeof s!=='string'||!s.trim()||s.length>500))
      throw Error('公告缺失或顺序不正确，检查 v0.5.'+(latest-index));
  }
  if(!Number.isSafeInteger(hotBase)||hotBase>latest||hotBase<Math.min(latest,128))throw Error('热更新基础包版本不符');
  return {latest,minimum,history,hotBase};
}
export function readRelease(){
  return validateRelease(JSON.parse(readFileSync(file,'utf8')));
}
function clientBuild(ua,reported){
  const native=/ChangshaMJ\/(\d+)/.exec(ua);
  return native?Number(native[1]):reported;
}
export function releaseFor(ua='',policy=release,reported){
  if(!policy.history)return policy;
  const code=clientBuild(ua,reported);
  const history=policy.history.filter(entry=>entry.build>(Number.isSafeInteger(code)?code:0));
  // Older apps only display the plain text field.
  const notes=history.map(e=>'【v0.5.'+e.build+'】'+e.items.join(' ')).join('\n');
  return {latest:policy.latest,minimum:policy.minimum,hotBase:policy.hotBase,notes,history};
}
export let release=readRelease();
watchFile(file,{persistent:false,interval:3000},()=>{
  try{release=readRelease();}catch{console.warn('沿用上一次有效版本配置');}
});
const play=new Set(['join','watch','standUp','audienceBot','ready','start','act','flip','add_bot','remove_bot','create','next',
  'opening','resumeSeat','extend','dissolve','handPeek','auto','table','poll','sync']);
export function versionGate(body,ua='',policy=release){
  if(!policy.minimum||!play.has(body.t))return;
  const build=clientBuild(ua,body.appBuild);
  if(build!=null&&(!Number.isSafeInteger(build)||build<policy.minimum))
    return {ok:false,msg:'请更新长沙麻将后继续游戏',update:releaseFor(ua,policy,build)};
}
