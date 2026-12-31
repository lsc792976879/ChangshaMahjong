import {POLICIES,rankDiscards,botClaim,shape,liveKongOuts} from './bots.js';
import {Game} from './game.js';

export const styles={fast:'小胡快攻',score:'灵活稳健',big:'狂赌大胡'};

// 只在入选的候选动作之间归一化；这些权重不估计真实胜率。
function weights(list,limit){
  const top=list.sort((a,b)=>b.value-a.value).slice(0,limit);
  if(!top.length)return top;
  const raw=top.map(x=>Math.exp(Math.max(-6,x.value-top[0].value)));
  const total=raw.reduce((a,b)=>a+b,0);
  const exact=raw.map(x=>x/total*(100-top.length));
  top.forEach((x,i)=>x.percent=1+Math.floor(exact[i]));
  const spare=100-top.reduce((n,x)=>n+x.percent,0);
  exact.map((v,i)=>({i,remainder:v%1})).sort((a,b)=>b.remainder-a.remainder)
    .slice(0,spare).forEach(({i})=>top[i].percent++);
  if(top.length>1&&top[0].percent===top[1].percent){top[0].percent++;top[1].percent--;}
  return top;
}

function afterClaim(p,c,t){
  const h=p.hand.slice();
  for(const tile of c.kind==='chi'?c.tiles.slice(0,2):[t,t])h[tile]--;
  let best=-Infinity;
  for(let i=0;i<27;i++)if(h[i]>0){
    h[i]--;best=Math.max(best,shape(h,p.melds.length+1));h[i]++;
  }
  return best;
}

// 所有选择按镜头座位计算，提交时保留服务器原始动作和座次。
export function advice(game,style,canDiscard,items){
  const policy=POLICIES[style]||POLICIES.score;
  const g=Object.create(game);
  g.players=game.players.slice();
  const p=g.players[0]={...game.players[0],hand:game.players[0].hand.slice()};
  g.policies=[policy];
  const actions=items.flatMap((it,index)=>it.blocked?[]:(it.options||[it]).map(choice=>({
    index,choice,kind:choice.kind,tile:choice.tile,tiles:choice.tiles
  })));
  const candidates=[];
  let readyDiscard=false;
  if(canDiscard){
    const ranks=rankDiscards(g,0);
    readyDiscard=ranks[0]?.score>=1000;
    for(const {tile,score} of ranks.slice(0,3)){
      const lead=ranks[0].score;
      const gap=lead>900&&score>900?(lead-score)/Math.max(50,(lead-1000)*.45):(lead-score)/4;
      candidates.push({tile,kind:'discard',value:-gap});
    }
  }
  const standard=!canDiscard&&(g.phase==='CLAIM'||
    (g.phase==='REVEAL_CLAIM'&&g.revealStage==='claim'));
  const pick=standard?botClaim(g,0,actions.filter(c=>c.kind!=='pass')):null;
  const hasHu=actions.some(a=>a.kind==='hu');
  for(const a of actions){
    const t=a.tile??g.lastDiscard;
    switch(a.kind){
      case 'hu':a.value=7;break;
      case 'pass':a.value=canDiscard?-4:0;break;
      case 'sea':a.value=1.6;break;
      case 'an_gang':a.value=3.5;break;
      case 'bu':{
        if(!canDiscard){a.value=1.2;break;}
        const outs=liveKongOuts(g,0,t);
        a.value=readyDiscard&&!outs?-2:1.2+Math.min(.5,outs*.05);
        break;
      }
      case 'kai_gang':case 'gang':case 'continue_gang':{
        const outs=liveKongOuts(g,0,t);
        a.value=outs>=policy[6]?1.8+Math.min(1,outs*.1):-.9;
        break;
      }
      case 'chi':case 'peng':{
        const gain=afterClaim(p,a,t)-shape(p.hand,p.melds.length)-(p.melds.length?Math.min(2,policy[2]):policy[2]);
        a.value=Math.max(-3,Math.min(1.1,gain/5));
        break;
      }
      default:continue;
    }
    if(standard&&!hasHu){
      if(a===pick||(!pick&&a.kind==='pass'))a.value=Math.max(1,a.value)+1.5;
      else a.value=Math.min(.8,a.value);
    }
  }
  for(const index of new Set(actions.map(a=>a.index))){
    const group=weights(actions.filter(a=>a.index===index&&Number.isFinite(a.value)),99);
    if(group.length)candidates.push({...group[0],group});
  }
  return weights(candidates,4);
}

// 计算只读当时的牌局副本。回传索引，点击或代打仍使用原始选项和回调。
if(typeof WorkerGlobalScope!=='undefined' && self instanceof WorkerGlobalScope){
  self.onmessage=({data:{snapshot,style,turn,items}})=>{
    const result=advice(Game.fromSnapshot(snapshot),style,turn,items);
    for(const row of result){
      for(const entry of [row,...(row.group||[])]){
        if(entry.choice)entry.option=items[row.index].options?.indexOf(entry.choice);
      }
    }
    self.postMessage(result);
  };
}

export function adviceRunner(){
  let worker,active=false,unsupported=false;
  function cancel(){
    if(!active)return;
    active=false;
    worker?.terminate();
    worker=null;
  }
  function run(game,style,turn,items,done){
    cancel();
    const fallback=()=>done(advice(game,style,turn,items));
    if(unsupported)return fallback();
    const choice=({kind,tile,tiles,blocked})=>({kind,tile,tiles,blocked});
    const failed=()=>{
      cancel();
      unsupported=true;
      fallback();
    };
    active=true;
    try{
      const job=worker??=new Worker(new URL('./advice.js',import.meta.url),{type:'module'});
      job.onerror=e=>{
        e.preventDefault();
        if(active&&worker===job)failed();
      };
      job.onmessage=({data})=>{
        if(!active||worker!==job)return;
        active=false;
        for(const row of data){
          const item=items[row.index];
          if(!item)continue;
          for(const entry of [row,...(row.group||[])])entry.choice=item.options?.[entry.option]??item;
        }
        done(data);
      };
      job.postMessage({snapshot:game.snapshot(),style,turn,
        items:items.map(it=>({...choice(it),options:it.options?.map(choice)}))});
    }catch{failed();}
  }
  return {run,cancel};
}

export function mountAdvice(dock,onChange){
  const modes={auto:'代打',hint:'推荐',off:'关闭'};
  let style='score';
  try{const last=localStorage.getItem('mj.aiStyle');if(Object.hasOwn(styles,last))style=last;}catch{}
  const control=document.createElement('button'),panel=document.createElement('div');
  control.id='ai-switch';panel.id='ai-panel';panel.hidden=true;
  control.setAttribute('aria-controls',panel.id);
  dock.append(control,panel);
  const state={mode:'off',style,paused:()=>!panel.hidden,manual:()=>{if(state.mode==='auto')set('off');}};
  function set(mode){
    state.mode=mode;panel.hidden=true;paint();onChange();
  }
  function paint(){
    control.textContent=state.mode==='off'?'AI 助手':'AI · '+modes[state.mode];
    control.dataset.mode=state.mode;
    control.setAttribute('aria-expanded',String(!panel.hidden));
    control.title=state.mode==='off'?'AI 助手':styles[state.style];
    panel.replaceChildren();
    for(const [key,label,options] of [['style','打牌风格',styles],['mode','AI 助手',modes]]){
      const title=document.createElement('strong'),row=document.createElement('div');
      title.textContent=label;panel.append(title,row);
      for(const [id,name] of Object.entries(options)){
        const button=document.createElement('button');button.textContent=name;
        button.setAttribute('aria-pressed',String(state[key]===id));
        button.onclick=()=>{
          if(key==='mode'){set(id);return;}
          state.style=id;
          try{localStorage.setItem('mj.aiStyle',id);}catch{}
          paint();onChange();
        };
        row.append(button);
      }
    }
  }
  control.onclick=()=>{panel.hidden=!panel.hidden;paint();onChange();};
  document.addEventListener('pointerdown',e=>{
    if(!panel.hidden&&!panel.contains(e.target)&&e.target!==control)set(state.mode);
  },true);
  document.addEventListener('keydown',e=>{if(e.key==='Escape'&&!panel.hidden)set(state.mode);});
  paint();
  return state;
}
