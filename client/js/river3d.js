import {windAngle,slotPosition,riverPosition,tableScale,clearance} from './wall3d.js';
import {body,free,simulate,tileRadius} from './riverPhysics.js';

const quarter=Math.PI/2;
function turn(x,z,a){
  return {x:x*Math.cos(a)+z*Math.sin(a),z:z*Math.cos(a)-x*Math.sin(a)};
}
const slots=Array.from({length:4},(_,side)=>Array.from({length:108},(_,i)=>slotPosition(i,side)));
// 只从公开事件生成出手参数。重绘、切视角和重连时不能再掷一次随机数。
function randomFor(seed){
  return ()=>{
    seed=(seed+0x6d2b79f5)|0;
    let t=Math.imul(seed^seed>>>15,1|seed);
    t^=t+Math.imul(t^t>>>7,61|t);
    return ((t^t>>>14)>>>0)/4294967296;
  };
}
function local(x,z,seat){
  return turn(x,z,seat*quarter);
}
// 检查出手射线扫过的牌宽，包含半墩、补牌缺口和相邻墙伸出的墙尾。
export function crossesWall(ray,wall,side,shifts){
  if(!wall)return false;
  for(const [i,s] of slots[side&3].entries()){
    if(wall.isTaken(i))continue;
    const r=shifts?.[s.edge]?222:s.radius;
    const origin=local(ray.x,ray.z,-s.edge),v=local(ray.dx,ray.dz,-s.edge);
    const a=(s.u-origin.x)/(v.x||1e-10),b=(r-origin.z)/(v.z||1e-10);
    const da=(16.5*tableScale+tileRadius)/Math.abs(v.x||1e-10);
    const db=(22.5*tableScale+tileRadius)/Math.abs(v.z||1e-10);
    if(Math.max(0,a-da,b-db)<=Math.min(ray.range,a+da,b+db))return true;
  }
  return false;
}
function throwRay(seat,random){
  const a=.09+.78*random(),speed=745+140*random();
  const v=local(-Math.sin(a),-Math.cos(a),seat);
  return {...local(158,338,seat),dx:v.x,dz:v.z,speed,range:(338-120)/Math.cos(a)};
}
function place(ray,random,bodies){
  const x=ray.x+ray.dx*ray.range,z=ray.z+ray.dz*ray.range;
  // 墙后的散牌优先在出手方向内侧落下。拥挤时扩大搜索半径，不占固定格子。
  let best,score=Infinity;
  for(let i=0;i<280;i++){
    const a=random()*2*Math.PI,d=(i<28?48:i<90?120:310)*Math.sqrt(random());
    const p=body(x+Math.cos(a)*d,z+Math.sin(a)*d,random()*2*Math.PI);
    if(!free(p,bodies))continue;
    if(i<28)return p;
    if(d<score){score=d;best=p;}
    if(i>90&&best)break;
  }
  // 极少数满桌情况没有完整空位，交给同一套接触约束把邻牌挤开。
  return best;
}
function project(p,angle){
  const {x,z}=turn(p.x,p.z,angle);
  return {x,z,yaw:p.yaw+angle};
}
export function surfaceHeight(x,z){
  return 6*Math.max(0,Math.min(1,(87-Math.hypot(x,z))/22));
}
export function sampleMotion(motion,elapsed,i){
  const {frames,step,angle}=motion;
  const at=Math.max(0,Math.min(frames.length-1,elapsed/step)),k=Math.floor(at);
  const a=frames[k],b=frames[k+1]||a,u=at-k;
  const value=j=>a[j]+(b[j]-a[j])*u;
  return project({x:value(i*3),z:value(i*3+1),yaw:value(i*3+2)},angle);
}
function pose(p){return {x:p.x,z:p.z,yaw:p.yaw};}
function cloneBodies(list){return list.map(p=>body(p.x,p.z,p.yaw));}
function clearDisc(bodies,record){
  if(!bodies.some(p=>Math.hypot(p.x,p.z)<46+tileRadius))return null;
  return simulate(bodies,null,record);
}
// 试摇和实际开杠使用相同的物理退让。动画期间保留原视角，结束后再换镜头。
export function sweepRiver(list,view){
  const angle=windAngle-view*quarter;
  const bodies=cloneBodies(list.map(p=>project(p,-angle)));
  const motion=clearDisc(bodies,true);
  if(!motion)return null;
  return {...motion,angle,final:bodies.map(p=>project(p,angle))};
}

// 缓存静止后的每一步。新出一张只模拟一次，回放回退从首个不同事件处分叉。
// 缓存中不保存玩家数据、三维对象或整局的动画帧。
let history=[],lastMotion;
export function scatterRiver(g,view=0,ordered=false,options={}){
  const list=[],cursor=[0,0,0,0],side=g.wallSide??0,angle=windAngle-view*quarter;
  const taken=new Set(),shifted=[false,false,false,false];
  const wall=g.wall?{isTaken:i=>taken.has(i)}:null;
  if(!ordered&&wall){
    for(let i=0;i<108;i++)if(g.wall.isTaken(i))taken.add(i);
    for(const e of g.log)for(const i of e.slots||[])taken.delete(i);
  }
  // 重新走同一组墙槽和公开摸牌事件。让墙只退一次，之后的射线也按后移后的位置判定。
  let wallKey=wall?side+':'+[...taken].join(','):'';
  const newest=ordered?-1:g.log.findLastIndex(e=>e.ev==='discard'||e.ev==='sea_discard');
  function updateWall(){
    if(!wall||shifted.every(Boolean))return;
    const rows=[[],[],[],[]];
    slots[side&3].forEach((s,i)=>{if(!shifted[s.edge]&&!taken.has(i))rows[s.edge].push(s);});
    for(const row of rows){
      if(!row.length)continue;
      if(state.some(p=>clearance(row,{...project(p,windAngle),scale:tableScale})>row[0].radius))
        shifted[row[0].edge]=true;
    }
  }
  let state=[],step=0,seed=0,latest=null;
  function transition(id,run){
    id+='|'+wallKey;
    wallKey='';
    const cached=history[step];
    if(cached?.id!==id){
      history.length=step;
      const bodies=cloneBodies(state);
      const motion=run(bodies);
      state=bodies.map(pose);
      updateWall();
      history.push({id,poses:state,shifted:shifted.slice()});
      lastMotion=motion?{...motion,stepIndex:step}:null;
    }
    state=history[step].poses;
    Object.assign(shifted,history[step].shifted);
    latest=lastMotion?.stepIndex===step?lastMotion:null;
    step++;
  }
  for(const [key,e] of g.log.entries()){
    if(!ordered){
      for(const i of e.slots||[]){taken.add(i);wallKey+=','+i;}
      if(e.ev==='reveal_gang'&&key!==options.beforeRoll)
        transition('clear'+key,bodies=>{clearDisc(bodies,false);});
    }
    const normal=e.ev==='discard'||e.ev==='sea_discard';
    const tiles=normal?[e.tile]:e.ev==='reveal_discard'?e.tiles:[];
    const seat=e.seat,who=(seat+view)%4;
    for(const tile of tiles){
      const removed=normal&&g.log[key+1]?.ev==='claim'||g.players[seat].discards[cursor[seat]]!==tile;
      if(ordered){
        if(!removed)list.push({...riverPosition(seat,cursor[seat]++),seat,key,tile});
        continue;
      }
      seed=Math.imul(seed^((key+1)*128+tile*4+who),0x9e3779b1);
      transition([key,who,tile,normal].join('/'),bodies=>{
        const random=randomFor(seed);
        const ray=throwRay(who,random);
        const blocked=!normal||crossesWall(ray,wall,side,shifted);
        const placed=blocked&&place(ray,random,bodies);
        if(placed){bodies.push(placed);return null;}
        const t=blocked?ray.range:0;
        const p=body(ray.x+ray.dx*t,ray.z+ray.dz*t,who*quarter-windAngle+(random()-.5)*.8);
        bodies.push(p);
        if(!blocked){
          p.vx=ray.dx*ray.speed;p.vz=ray.dz*ray.speed;p.w=(random()-.5)*10;
        }
        const entry=local(0,1,who);
        return simulate(bodies,{x:Math.round(entry.x),z:Math.round(entry.z)},normal&&!blocked&&key===newest);
      });
      // 已被吃碰的出牌也曾经撞过其他牌，只拿走被吃碰的那一张。
      if(removed)transition('remove'+key,bodies=>{bodies.pop();});
      else{
        cursor[seat]++;
        list.push({seat,key,tile,scale:tableScale,r:tileRadius});
      }
    }
    if(!ordered&&key===options.cleared&&e.ev!=='reveal_gang')
      transition('manual'+key,bodies=>{clearDisc(bodies,false);});
  }
  if(!ordered){
    list.forEach((p,i)=>Object.assign(p,project(state[i],angle)));
    if(options.motion&&latest?.frames.length)options.motion.value={...latest,angle};
  }
  return list;
}


// 起手亮牌贴着本家墙的外沿，给两端的风车墙留出牌厚。中途四喜仍避让牌河。
export function selfRevealRow(count,wall,side,river=[],shifts=null){
  const slots=[];
  if(wall)for(let i=0;i<108;i++)if(!wall.isTaken(i))slots.push(slotPosition(i,side,shifts));
  const front=slots.some(s=>s.edge===0),yaw=slots.length?windAngle:0;
  const facing=river.map(t=>({...turn(t.x,t.z,-yaw),r:28*t.scale}));
  const mid=count<=4;
  const outside=front&&!mid;
  const frontEdge=outside?slots.find(s=>s.edge===0).radius+22.5*tableScale+3:0;
  for(const z of outside?[frontEdge+22.5*tableScale]:front?[104,98,113]:mid?[181,161,138,104]:[192,181]){
    // 两侧短墙可能刚好伸到亮牌旁，先平移整手，确实放不下才等比收窄。
    let left=-211,right=211;
    for(const s of slots){
      if(s.edge%2===0||Math.abs((s.edge===1?-s.u:s.u)-z)>34)continue;
      if(s.edge===1)right=Math.min(right,s.radius-22);
      else left=Math.max(left,22-s.radius);
    }
    const size=Math.min(tableScale,(right-left)/(count*33.75));
    const spacing=33.75*size,half=spacing*count/2,depth=22.5*size;
    const center=Math.max(left+half,Math.min(0,right-half));
    for(const offset of mid?[0,-95,95,-52,52]:[center]){
      if(offset-half<left-.01||offset+half>right+.01)continue;
      if(!outside&&slots.some(s=>s.edge===0&&Math.abs(s.u-offset)<half+13.2&&s.radius<z+depth+32))continue;
      if(facing.some(p=>Math.abs(p.x-offset)<half+p.r&&Math.abs(p.z-z)<depth+p.r))continue;
      return Array.from({length:count},(_,i)=>({
        ...turn(offset+(i-(count-1)/2)*spacing,z,yaw),yaw,size
      }));
    }
  }
  // Never cover an existing discard. The same tiles remain in the player's hand.
  return [];
}
