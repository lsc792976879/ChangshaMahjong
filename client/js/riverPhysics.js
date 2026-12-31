// 桌面局部坐标，牌始终面朝上。按固定步长算动力学，渲染帧率不参与结算。
import {tableScale} from './wall3d.js';
const W=16.5*tableScale,H=22.5*tableScale,I=(W*W+H*H)/3;
const edge=159.5,dt=1/120,gap=.85;
export const tileRadius=Math.hypot(W,H);
export function body(x,z,yaw){
  return {x,z,yaw,c:Math.cos(yaw),s:Math.sin(yaw),vx:0,vz:0,w:0};
}
function span(p,x,z){
  return W*Math.abs(p.c*x-p.s*z)+H*Math.abs(p.s*x+p.c*z);
}
// 矩形的四个分离轴，取穿入最浅的方向。用接触面的中点计算偏心冲量。
function contact(a,b,solve,relax=false){
  const x=b.x-a.x,z=b.z-a.z;
  if(Math.abs(x)>46||Math.abs(z)>46||x*x+z*z>46*46)return 0;
  let depth=Infinity,nx,nz;
  for(let i=0;i<4;i++){
    const p=i<2?a:b,u=i%2?p.s:p.c,v=i%2?p.c:-p.s;
    const d=x*u+z*v,h=span(a,u,v)+span(b,u,v)+gap-Math.abs(d);
    if(h<=.00001)return 0;
    if(h<depth){depth=h;nx=d<0?-u:u;nz=d<0?-v:v;}
  }
  if(!solve)return depth;
  const offset=z*nx-x*nz;
  const wa=span(a,-nz,nx),wb=span(b,-nz,nx);
  const ra=(Math.max(-wa,offset-wb)+Math.min(wa,offset+wb))*.5,rb=ra-offset;
  const closing=(a.vx-b.vx)*nx+(a.vz-b.vz)*nz+a.w*ra-b.w*rb;
  if(closing>0){
    const j=1.48*closing/(2+(ra*ra+rb*rb)/I);
    const sa=span(a,nx,nz),sb=span(b,nx,nz);
    const slip=(a.vz-b.vz)*nx-(a.vx-b.vx)*nz-a.w*sa-b.w*sb;
    const f=Math.max(-j*.22,Math.min(j*.22,slip/(2+(sa*sa+sb*sb)/I)));
    const ix=j*nx-f*nz,iz=j*nz+f*nx;
    a.vx-=ix;a.vz-=iz;b.vx+=ix;b.vz+=iz;
    a.w+=(sa*f-ra*j)/I;b.w+=(sb*f+rb*j)/I;
  }
  // 密集牌堆里受挤的牌角允许转动，避免一串斜牌在两条边界间卡死。
  if(relax){
    for(const p of [a,b]){
      const u=nx*p.c-nz*p.s,v=nx*p.s+nz*p.c;
      const torque=Math.sign(u)*v*W-Math.sign(v)*u*H;
      p.yaw+=Math.sign(torque)*Math.min(.008,depth*.012,Math.abs(u)*.5,Math.abs(v)*.5);
      p.c=Math.cos(p.yaw);p.s=Math.sin(p.yaw);
    }
  }
  a.x-=nx*depth/2;a.z-=nz*depth/2;b.x+=nx*depth/2;b.z+=nz*depth/2;
  return Math.max(.001,closing);
}
export function free(p,others){
  return Math.abs(p.x)+span(p,1,0)<=edge&&Math.abs(p.z)+span(p,0,1)<=edge&&
    !others.some(q=>contact(p,q,false));
}
function contain(p,incoming,disc){
  if(incoming&&p.x*incoming.x+p.z*incoming.z>edge+tileRadius)return;
  if(disc){
    const length=Math.hypot(p.x,p.z),x=length?p.x/length:1,z=length?p.z/length:0;
    const depth=disc+span(p,x,z)-length;
    if(depth>0){p.x+=x*depth;p.z+=z*depth;}
  }
  const x=edge-span(p,1,0),z=edge-span(p,0,1);
  // 出手时只打开出牌方这条边。完全进入桌内后，碰撞不能把牌打回手牌。
  if(Math.abs(p.x)>x&&Math.sign(p.x)!==incoming?.x){
    const sign=Math.sign(p.x);
    p.x=sign*x;if(p.vx*sign>0)p.vx*=-.23;
  }
  if(Math.abs(p.z)>z&&Math.sign(p.z)!==incoming?.z){
    const sign=Math.sign(p.z);
    p.z=sign*z;if(p.vz*sign>0)p.vz*=-.23;
  }
}
function advance(p){
  p.x+=dt*p.vx;p.z+=dt*p.vz;
  const speed=Math.hypot(p.vx,p.vz),drag=speed?Math.max(0,1-920*dt/speed):0;
  p.vx*=drag;p.vz*=drag;
  if(p.w){
    p.yaw+=dt*p.w;p.c=Math.cos(p.yaw);p.s=Math.sin(p.yaw);
    p.w=Math.sign(p.w)*Math.max(0,Math.abs(p.w)-12*dt);
  }
}
// 骰盘升起时，逐步扩大的圆形边界把牌挤开，邻牌同样参与求解。
export function simulate(bodies,entry,record){
  const frames=[],hits=[],last=bodies.at(-1);
  function capture(){
    if(!record)return;
    const f=new Float32Array(bodies.length*3);
    let i=0;
    for(const p of bodies){f[i++]=p.x;f[i++]=p.z;f[i++]=p.yaw;}
    frames.push(f);
  }
  capture();
  let disc=0,gate=entry;
  function solve(passes,time){
    for(let pass=0;pass<passes;pass++){
      let active=false;
      for(let i=1;i<bodies.length;i++){
        const p=bodies[i];
        for(let j=0;j<i;j++){
          const q=bodies[j];
          if(Math.abs(p.x-q.x)>46||Math.abs(p.z-q.z)>46)continue;
          const impact=contact(p,q,true,pass>30);
          if(impact)active=true;
          if(record&&impact>55&&(!hits.length||time-hits.at(-1)>65))hits.push(time);
        }
      }
      for(const p of bodies)contain(p,p===last?gate:null,disc);
      if(!active&&pass>0)break;
    }
  }
  for(let step=1;step<=120;step++){
    for(const p of bodies)if(p.vx||p.vz||p.w)advance(p);
    if(!entry)disc=46*Math.min(1,step/32);
    if(gate&&last.x*gate.x+last.z*gate.z<=edge-tileRadius)gate=null;
    if(gate&&step>49){
      const limit=edge-span(last,gate.x,gate.z);
      const d=last.x*gate.x+last.z*gate.z-limit;
      if(d>0){last.x-=Math.min(d,3)*gate.x;last.z-=Math.min(d,3)*gate.z;}
      else gate=null;
    }
    solve(4,step*dt*1000);
    if(!gate&&(entry||step>=32)&&!bodies.some(p=>p.vx||p.vz||p.w))break;
    capture();
  }
  gate=null;
  solve(480,1000);
  capture();
  return {frames,hits,step:dt*1000};
}
