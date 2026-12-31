import {World, Body, Box, Vec3, Quaternion} from './vendor/cannon-es.js';

export const WELL = 44, SIDE = 17, FLOOR = -23, LID = 12, HZ = 180;
const MOTOR_RATIO = 5;
const Y = new Vec3(0,1,0), half = SIDE/2;
const normals = [[0,1,0],[0,0,1],[1,0,0],[-1,0,0],[0,0,-1],[0,-1,0]].map(v=>new Vec3(...v));
export function upperFace(q) {
  const ys = normals.map(n=>q.vmult(n).y);
  return 1+ys.indexOf(Math.max(...ys));
}
const at = (x,y,z)=>new Vec3(x,y,z);
const box = (x,y,z)=>new Box(at(x,y,z));
const pose = b=>({p:b.position.clone(),q:b.quaternion.clone()});
export function initialDice(){
  return [-1,1].map((sign,i)=>({
    p:at(17*sign,FLOOR+half,0),
    q:new Quaternion().setFromEuler(0,sign*.25,i?Math.PI/2:0,'YXZ')
  }));
}

// 固定步长预演。旋转底板上的拨片把骰子掀起，减速时缩回盘面。
export function simulateRoll(start,target,rng=Math.random){
  const speedSeed=rng(),dir=rng();
  // 斜靠或叠骰时改变电机转速重新预演，不接受悬空的结果。
  for(let attempt=0;attempt<6;attempt++){
    const frames=runMotor(start,target,(speedSeed+attempt*.381966)%1,(dir+attempt*.5)%1);
    if(frames.at(-1).dice.every(d=>Math.abs(d.p.y-FLOOR-half)<.1))return frames;
  }
  // 卡在同一位置时从标准落座位置重新启动。
  return runMotor(initialDice(),target,0,0);
}
function runMotor(start,target,speedSeed,dir){
  const world=new World({gravity:at(0,-1800,0)});
  world.solver.iterations=12;
  Object.assign(world.defaultContactMaterial,{friction:.42,restitution:.47,contactEquationStiffness:1e8});
  const wall=new Body({mass:0});
  wall.addShape(box(50,3,50),at(0,LID+3,0));
  for(let i=0;i<24;i++){
    const a=i*Math.PI/12;
    wall.addShape(box(7,25,3),at(47*Math.sin(a),-5,47*Math.cos(a)),new Quaternion().setFromAxisAngle(Y,a));
  }
  world.addBody(wall);
  const rotor=new Body({type:Body.KINEMATIC,position:at(0,FLOOR-3,0)});
  rotor.addShape(box(47,3,47));
  world.addBody(rotor);
  const paddles=new Body({type:Body.KINEMATIC,position:at(0,FLOOR-3,0)});
  for(let s of [-1,1]) paddles.addShape(box(13,3,2),at(s*24,3,0));
  world.addBody(paddles);
  const bodies=start.map(({p,q})=>{
    const b=new Body({mass:1,position:p,quaternion:q,shape:box(half,half,half),linearDamping:.32,angularDamping:.3});
    world.addBody(b);
    return b;
  });
  const frames=[], peak=MOTOR_RATIO*(18+7*speedSeed), direction=dir<.5?-1:1;
  const ramp=x=>Math.min(1,Math.max(0,x));
  for(let k=0;k<3*HZ;k++){
    const t=k/HZ;
    const speed=direction*peak*ramp(t/.16)*ramp((1.44-t)/.55);
    rotor.angularVelocity.y=paddles.angularVelocity.y=speed;
    const lift=3*ramp(t/.1)*ramp((1.2-t)/.24);
    paddles.position.y=FLOOR-6.1+lift;
    paddles.aabbNeedsUpdate=true;
    // 停机时用浅碟形盘面的向心分力把骰子从外沿送回可视区。
    if(t>1.05){
      for(const b of bodies){
        const {x,z}=b.position;
        const pull=ramp((t-1.05)/.28)*Math.max(0,Math.hypot(x,z)-14)*85;
        b.force.x-=pull*x/25;
        b.force.z-=pull*z/25;
      }
    }
    if(t>1.44){
      world.defaultContactMaterial.restitution=.08;
      world.defaultContactMaterial.friction=.12;
      for(const b of bodies) b.linearDamping=b.angularDamping=.95;
    }
    // 高速时细分碰撞步长，拨片每步最多转约 8 度，回放帧率不变。
    const steps=Math.max(1,Math.ceil(Math.abs(speed)/25));
    for(let j=0;j<steps;j++)world.step(1/(HZ*steps));
    frames.push({dice:bodies.map(pose),rot:rotor.quaternion.clone(),lift});
    if(t>1.85 && bodies.every(b=>b.velocity.length()<1.5 && b.angularVelocity.length()<.15 && b.position.y<FLOOR+half+.1)) break;
  }
  // 牌局点数由规则引擎决定。利用立方体对称性在回放前确定六面朝向，不在落地时翻面。
  for(let i=0;i<2;i++){
    const n=target?.[i];
    if(!Number.isInteger(n)||n<1||n>6) continue;
    const up=upperFace(frames.at(-1).dice[i].q);
    const align=new Quaternion().setFromVectors(normals[n-1],normals[up-1]);
    for(const frame of frames) {
      const d=frame.dice[i];
      d.q=d.q.mult(align);
    }
  }
  return frames;
}
