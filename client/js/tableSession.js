import {decorateChoice} from './sound.js';
import {Game} from './game.js';
import {readRecord} from './store.js';

// 服务器和牌谱都用原始座次，镜头里本家始终在下方。只转换展示副本。
export function rotateTable(snap, seat){
  const rel=i=>i==null?i:(i-seat+4)%4;
  const g=Game.fromSnapshot(snap);
  for(const key of ['dealer','current','lastDiscarder','locked'])g[key]=rel(g[key]);
  g.players=g.players.map((_,i)=>g.players[(seat+i)%4]);
  g.players.forEach((p,i)=>{
    p.seat=i;
    for(const m of p.melds)if(m.from!=null)m.from=rel(m.from);
    if(p.reveal)p.reveal.seat=i;
  });
  g.seaOrder=g.seaOrder.map(rel);
  if(g.pending?.seat!=null)g.pending.seat=rel(g.pending.seat);
  for(const event of g.log){
    for(const k of ['seat','from','winner'])if(Number.isInteger(event[k]))event[k]=rel(event[k]);
    if(event.pay)event.pay=Object.fromEntries(Object.entries(event.pay).map(([i,n])=>[rel(+i),n]));
  }
  return g;
}

export function replayAt(rec,index){
  const g=new Game({rules:{lockAfterGang:false,...rec.rules},seed:rec.seed,dealer:rec.originDealer??rec.dealer});
  g._replay=true;
  g.replayingHistory=true;
  if(rec.version===2&&(!Array.isArray(rec.wallTiles)||rec.wallTiles.length!==108||!Array.isArray(rec.rolls)))throw Error('缺少牌墙或骰点记录');
  g.start({wallTiles:rec.wallTiles,rolls:rec.rolls});
  g.players.forEach((p,i)=>p.score+=rec.startScores?.[i]||0);
  for(const it of rec.actions.slice(0,index)){
    if(it.phase&&it.phase!==g.phase)throw Error('牌谱阶段不匹配');
    const {op,args}=it.a||it;
    if(!Object.hasOwn(g,op)||typeof g[op]!=='function'||!Array.isArray(args))throw Error('不支持的牌谱动作');
    g[op](...args);
  }
  const result=rotateTable(g.snapshot(),rec.mySeat||0);
  if(rec.version===2&&index===rec.actions.length&&rec.total){
    if(g.phase!=='SETTLE'||g.rolls.length!==rec.rolls.length||result.players.some((p,i)=>p.score!==rec.total[i]))throw Error('牌谱结算不一致');
  }
  return result;
}

// 只读动作记录，避免为每个标记重建一次牌局。before 是已执行的步数。
export function replayMoments(rec){
  const marks=[];
  const actions=rec.actions||[];
  for(let i=0;i<actions.length;i++){
    const action=actions[i]?.a||actions[i]||{};
    const {op,stage=actions[i]?.stage}=action,args=Array.isArray(action.args)?action.args:[];
    const kind=op==='declare'?args[0]:['doClaim','doRevealClaim'].includes(op)?args[1]:null;
    let label,finish=false;
    if(op==='win'){label='自摸';finish=true;}
    else if(op==='doRevealClaim'&&kind==='hu'){
      label=stage==='owner_hu'?'杠上花':stage==='other_hu'?'杠上炮':'亮墩胡牌';finish=true;
    }else if(op==='doMultiWin'||kind==='hu'){
      const n=op==='doMultiWin'&&Array.isArray(args[0])?new Set(args[0].map(s=>s?.seat??s)).size:1;
      label=n===3?'一炮三响':n===2?'一炮双响':'接炮';finish=true;
    }else if(op==='doRevealOwnerWin'){label='杠上花';finish=true;}
    else if(op==='doRevealWin'){label='杠上炮';finish=true;}
    else if(op==='resolveRobbing'&&args[0]!=null){
      const prev=actions[i-1]?.a||actions[i-1];
      label=prev?.args?.[prev.op==='declare'?0:1]==='bu'?'抢补':'抢杠';finish=true;
    }else if(op==='seaTake'){label='海底';finish=true;}
    else if(kind==='an_gang')label='中途四喜';
    else if(kind==='continue_gang')label='续杠';
    else if(kind==='kai_gang'||kind==='gang')label='开杠';
    else if(kind==='bu')label='补张';
    if(label)marks.push({before:i,label,finish});
  }
  if(actions.length&&!marks.at(-1)?.finish){
    const before=actions.length-1;
    if(marks.at(-1)?.before!==before)marks.push({before,label:'收尾',finish:false});
  }
  return marks;
}

// 只引用牌谱明记的那一张。自摸、海底等缺少牌号时不猜。
export function replayFocusTiles(rec,step){
  const at=i=>rec.actions[i-1]?.a||rec.actions[i-1]||{};
  const {op,args}=at(step),prev=at(step-1);
  if(!Array.isArray(args))return [];
  let tiles=[];
  if(op==='declare')tiles=[args[1]];
  else if(op==='doRevealClaim')tiles=[args[2]];
  else if(op==='doRevealOwnerWin')tiles=[args[0]];
  else if(op==='doRevealWin'&&Array.isArray(args[0]))tiles=args[0].map(p=>p?.tile);
  else if((op==='doClaim'||op==='doMultiWin')&&prev.op==='discard')tiles=[prev.args?.[0]];
  else if(op==='resolveRobbing'&&args[0]!=null){
    if(prev.op==='declare')tiles=[prev.args?.[1]];
    else if(prev.op==='doRevealClaim')tiles=[prev.args?.[2]];
    else if(prev.op==='doClaim'&&at(step-2).op==='discard')tiles=[at(step-2).args?.[0]];
  }
  return [...new Set(tiles.filter(t=>Number.isInteger(t)&&t>=0&&t<27))].slice(0,4);
}

export function highlightStep(marks){
  // 荒庄前有杠或四喜时先看这次操作，不让玩家只看到最后一次过牌。
  const last=marks.at(-1);
  return (last?.label==='收尾'?marks.at(-2)?.before:null)??last?.before??0;
}

export function replayStart(count,marks,params){
  if(params.has('step'))return Math.max(0,Math.min(count,Math.floor(Number(params.get('step'))||0)));
  if(!params.has('highlight'))return 0;
  return highlightStep(marks);
}

export async function replayControls(ts,paint,exit,showResult){
  let rec;
  try{
    rec=ts==='sample'?await (await fetch('assets/sample.json')).json():await readRecord(ts);
  }catch{exit();return;}
  if(!Array.isArray(rec?.actions)) {exit();return;}
  const count=rec.actions.length;
  const panel=document.createElement('div');
  panel.id='transport';
  panel.innerHTML='<button>上一步</button><button>播放</button><button>下一步</button><input aria-label="回放进度" type="range" min="0" value="0"><output></output><select aria-label="播放速度"><option>0.5</option><option selected>1</option><option>2</option><option>4</option></select> 倍<button>结算</button>';
  const [back,toggle,next,end]=panel.querySelectorAll('button');
  const range=panel.querySelector('input'), speed=panel.querySelector('select'),value=panel.querySelector('output');
  decorateChoice(speed);range.max=count;
  const marks=replayMoments(rec);
  const opener=document.createElement('button'),menu=document.createElement('div');
  const icon=(button,id,label)=>{
    button.className='replay-icon '+id;
    button.setAttribute('aria-label',label);button.title=label;
    button.textContent=label;
  };
  const leave=document.createElement('button');
  icon(leave,'leave-replay',new URLSearchParams(location.search).has('highlight')?'返回高光时刻':'返回历史');
  leave.onclick=()=>{stop();exit();};
  panel.prepend(leave);
  icon(back,'prev','上一步');icon(next,'next','下一步');
  icon(opener,'marks','关键一手');
  menu.className='replay-marks';menu.id='replay-marks';menu.hidden=true;
  opener.setAttribute('aria-controls',menu.id);
  opener.setAttribute('aria-expanded','false');
  panel.insertBefore(opener,range);panel.append(menu);
  const track=document.createElement('div'),cues=document.createElement('div');
  track.className='replay-track';cues.className='replay-cues';cues.setAttribute('aria-hidden','true');
  range.before(track);track.append(range,cues);
  let timer,index=0,frame=0;
  function cancelSeek(){cancelAnimationFrame(frame);frame=0;}
  function stop(){clearTimeout(timer);timer=null;icon(toggle,'play','播放');}
  function closeMarks(){menu.hidden=true;opener.setAttribute('aria-expanded','false');}
  function addMark(before,label,detail,mark){
    const b=document.createElement('button'),title=document.createElement('b'),note=document.createElement('span');
    title.textContent=label;note.textContent=detail;
    b.append(title,note);b.dataset.before=before;
    if(mark){
      const ticks=document.createElement('i');
      ticks.style.left=(100*before/count)+'%';ticks.classList.toggle('finish',mark.finish);
      ticks.dataset.before=before;cues.append(ticks);
      const tiles=replayFocusTiles(rec,before+1);
      if(tiles.length){
        const group=document.createElement('div');group.className='moment-tiles';
        for(const tile of tiles){
          const face=new Image();face.src='assets/skins/riichi/tiles/'+tile+'.svg';
          face.alt='一二三四五六七八九'[tile%9]+'万筒条'[Math.floor(tile/9)];
          group.append(face);
        }
        b.append(group);
      }
    }
    b.onclick=()=>{closeMarks();stop();seek(before);opener.focus({preventScroll:true});};
    menu.append(b);
  }
  addMark(0,'起手','从头回放');
  for(const m of marks){
    const step=m.before+1;
    addMark(m.before,m.label,'第 '+step+' 步 · '+describeStep(rec,step),m);
  }
  panel.addEventListener('focusin',e=>{
    if(e.target!==opener&&!menu.contains(e.target))closeMarks();
  });
  opener.onclick=()=>{
    if(!menu.hidden){closeMarks();return;}
    stop();menu.hidden=false;opener.setAttribute('aria-expanded','true');
    const current=[...menu.children].reverse().find(b=>+b.dataset.before<=index);
    for(const b of menu.children)b.setAttribute('aria-current',String(b===current));
    if(current)menu.scrollTop=Math.max(0,current.offsetTop-menu.clientHeight/2);
  };
  document.addEventListener('pointerdown',e=>{
    if(!menu.hidden&&!menu.contains(e.target)&&!opener.contains(e.target))closeMarks();
  },true);
  document.addEventListener('keydown',e=>{
    if(e.key==='Escape'&&!menu.hidden){closeMarks();opener.focus({preventScroll:true});}
  });
  stop();
  function seek(i){
    cancelSeek();
    index=Math.max(0,Math.min(count,i));range.value=index;
    for(const cue of cues.children)cue.classList.toggle('here',Number(cue.dataset.before)===index);
    range.setAttribute('aria-valuetext','第 '+index+' 步，共 '+count+' 步');
    back.disabled=!index;next.disabled=index===count;
    value.textContent=index+' / '+count;
    try{paint(replayAt(rec,index),rec,index);}
    catch(err){stop();value.textContent='牌谱不兼容';console.warn(err);return false;}
    if(index===count)stop();
    return true;
  }
  function play(){
    icon(toggle,'pause','暂停');
    timer=setTimeout(()=>{seek(index+1);if(timer)play();},1000/Number(speed.value));
  }
  end.onclick=()=>{stop();if(seek(count))showResult();};
  back.onclick=()=>{stop();seek(index-1);};
  next.onclick=()=>{stop();seek(index+1);};
  toggle.onclick=()=>{if(timer)stop();else{if(index===count&&!seek(0))return;play();}};
  // 拖动时只重建这一帧最后停留的局面。松手、按键、点标记都立即落位。
  range.onpointerdown=stop;
  range.oninput=()=>{
    stop();
    if(!frame)frame=requestAnimationFrame(()=>seek(+range.value));
  };
  range.onchange=()=>{if(frame||index!==+range.value)seek(+range.value);};
  document.addEventListener('keydown',e=>{
    if(e.defaultPrevented||e.altKey||e.ctrlKey||e.metaKey||e.isComposing||!panel.offsetWidth||
       !menu.hidden||document.querySelector('dialog[open],.peer-pop,.mj-options:not([hidden])')||
       e.target?.closest?.('input,select,textarea,[contenteditable],button:not(.replay-icon)'))return;
    if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
      e.preventDefault();stop();seek(+range.value+(e.key==='ArrowRight'?1:-1));
    }else if(e.code==='Space'&&!e.repeat&&!e.target?.closest?.('button')){
      e.preventDefault();toggle.click();
    }
  });
  // 回放说明随播放条一起定位，在打开结算时一并隐藏。
  panel.prepend(document.getElementById('hud'));
  document.body.append(panel);
  seek(replayStart(count,marks,new URLSearchParams(location.search)));
}

const actionTitles={passSelf:'过自摸',discard:'打',doClaim:'认领',declare:'声明',doRevealClaim:'认领',passClaims:'无人认领',seaPass:'过海底',seaTake:'抢海底',doMultiWin:'胡',resolveRobbing:'抢杠',passReveal:'过',win:'胡',doRevealOwnerWin:'杠上花',doRevealWin:'胡',revealNextStage:'过',chi:'吃',peng:'碰',gang:'杠',bu:'补',kai_gang:'开杠',an_gang:'四喜',continue_gang:'续杠',hu:'胡',pass:'过'};
export function describeStep(rec,index){
  const it=rec.actions[index-1];
  if(!it)return '起手';
  const {op,args}=it.a||it;
  if(!op||!Array.isArray(args))return '动作记录不完整';
  const who=s=>s==null?'':(rec.names?.[(s-(rec.mySeat||0)+4)%4]||('玩家'+(s+1)));
  const face=t=>Number.isInteger(t)?'一二三四五六七八九'[t%9]+'万筒条'[Math.floor(t/9)]:'';
  if(op==='doMultiWin'||op==='doRevealWin'){
    if(!Array.isArray(args[0]))return '胡牌记录不完整';
    return [...new Set(args[0].map(p=>p?.seat??p))].map(who).join('、')+' 胡';
  }
  if(op==='resolveRobbing'){
    const prev=rec.actions[index-2];
    const {op:before,args:params}=prev?.a||prev||{};
    const bu=(before==='declare'?params?.[0]:params?.[1])==='bu';
    if(args[0]==null)return bu?'补牌':'开杠亮墩';
    return who(args[0])+(bu?' 抢补小胡':' 抢杠胡');
  }
  let kind=op,tile,sequence;
  if(op==='discard')tile=args[0];
  if(op==='declare')[kind,tile]=args;
  if(op==='doClaim'||op==='doRevealClaim'){kind=args[1];if(op==='doRevealClaim')tile=args[2];
    if(kind==='chi')sequence=args[op==='doClaim'?2:3];}
  const actions=(Array.isArray(it.responses)?it.responses:[]).filter(c=>c&&c.seat!==it.seat).map(c=>who(c.seat)+(actionTitles[c.kind]||c.kind));
  return (who(it.seat)+(it.timeout?'（AI 代打）':'')+' '+(actionTitles[kind]||kind)+(Array.isArray(sequence)?sequence.map(face).join(' '):face(tile))).trim()+(actions.length?' · '+actions.join('、'):'');
}

