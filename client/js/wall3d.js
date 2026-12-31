import * as T from './vendor/three.module.js';
import {RoundedBoxGeometry} from './vendor/RoundedBoxGeometry.js';
import {openingPick} from './rules.js';

const V=T.Vector3,PI=Math.PI;
// 同一副实体牌。手牌操作区有独立相机，桌面各区只改变位置和朝向。
export const tableScale=.80;
export const wallScale=tableScale;
export function tileBackColor(round=1){
  return round>0 && round%2===0 ? 0x197bc4 : 0x288124;
}
const scale=wallScale, step=33.8*scale, height=23*scale;
// 12 把整墩，庄家跨墩跳牌，最后三家依次补齐。
export const dealBeats=Array.from({length:12},(_,i)=>i*.047).concat(.605,.748,.812,.876);
const flightTime=batch=>batch<13 ? .155 : .124;
export function dealtCount(deal,view,dealer){
  const offset=(view-dealer+4)%4;
  let count=0;
  for(let batch=offset;batch<16;batch+=4){
    if(deal<dealBeats[batch]+flightTime(batch))break;
    count+=batch<12?4:batch===12?2:1;
  }
  return count;
}
const clamp=t=>Math.min(1,Math.max(0,t));
function smooth(t){t=clamp(t);return t*t*(3-2*t);}
export const drawDuration=.82;

// 手牌在独立的正交相机里。沿目标槽位的视线反投影，飞行和落手共用屏幕坐标。
function projectLanding(mesh,camera,handCam){
  const pos=mesh.position.clone(),size=mesh.scale.clone();
  const ray=pos.clone().add(new V(0,0,-4.8*size.z));
  const depth=ray.clone().applyMatrix4(handCam.matrixWorldInverse).z;
  ray.project(handCam);
  ray.z=0;
  ray.unproject(camera).sub(camera.position);
  const end=camera.position.clone().addScaledVector(ray,(30-camera.position.y)/ray.y);
  const view=handCam.quaternion.clone().multiply(camera.quaternion.clone().invert());
  return {mesh,pos,size,q:mesh.quaternion.clone(),camera,handCam,end,depth,view,center:new V(),shadow:mesh.children[1]};
}
function transferTile(landing,source,blend,align=0,lift=0){
  const {mesh,camera,handCam,view,center,pos,q,size}=landing;
  const depth=-center.copy(source.position).applyMatrix4(camera.matrixWorldInverse).z;
  const ratio=handCam.right*camera.projectionMatrix.elements[0]*scale/depth;
  center.copy(source.position).project(camera);
  center.set(center.x*handCam.right,center.y*handCam.top,landing.depth).applyMatrix4(handCam.matrixWorld);
  center.x+=(pos.x-center.x)*align;
  center.y+=lift;
  mesh.scale.set(33/27.8,45/37,23/24.6).multiplyScalar(ratio).lerp(size,blend);
  mesh.quaternion.copy(view).multiply(source.quaternion).slerp(q,blend);
  mesh.position.set(0,0,4.8*mesh.scale.z).applyQuaternion(mesh.quaternion).add(center);
  mesh.visible=true;
}

export const dealDuration=2.4,sortDuration=.30;
export function dealLandings(meshes,camera,handCam){
  camera.updateMatrixWorld();handCam.updateMatrixWorld();
  const slots=meshes.map(m=>projectLanding(m,camera,handCam));
  // 同牌保持原始顺序，庄家跳来的第十四张不参与理牌。
  const sorted=slots.slice(0,13).sort((a,b)=>a.mesh.userData.t-b.mesh.userData.t);
  sorted.forEach((slot,i)=>{slot.sortedX=slots[i].pos.x;});
  for(const {mesh} of slots)mesh.visible=false;
  return slots;
}

function settleDeal(slot,progress){
  const {mesh,pos,size,sortedX,q,shadow}=slot;
  mesh.visible=true;
  mesh.position.copy(pos);mesh.quaternion.copy(q);mesh.scale.copy(size);
  shadow?.scale.setScalar(1);
  if(sortedX==null||sortedX===pos.x||progress<=0)return;
  const t=smooth(progress),arc=4*t*(1-t);
  const dx=sortedX-pos.x;
  mesh.position.x+=dx*t;
  // 左右分层交错理牌，避免同深度牌面闪烁。
  mesh.position.y+=arc*size.y*(dx>0?14:3);
  mesh.position.z+=arc*(dx>0?26:0)+arc*dx*.025;
}

export const windAngle=PI/36;
// 六列的区域沿中轴对称。每家从自己左手边起排，旧牌位置只取决于序号。
const columns=6;
export function riverPosition(seat,index,width=33,length=45){
  const scale=tableScale,dx=(width+1)*scale;
  let row=Math.floor(index/columns),col=index%columns;
  // 连续开杠可能使单家超过三排。用外侧两排右端的空位，避免第四排伸入牌墙。
  if(row>=3){
    const overflow=index-3*columns;
    row=1+Math.floor(overflow/3)%2;
    col=columns+Math.floor(overflow/6)*3+overflow%3;
  }
  const u=(col-(columns-1)/2)*dx;
  const v=columns*dx/2+(row+.5)*(length+1)*scale;
  const yaw=seat*PI/2;
  return {x:u*Math.cos(yaw)+v*Math.sin(yaw),z:v*Math.cos(yaw)-u*Math.sin(yaw),
    yaw,scale,row,firstRow:row===0};
}

// 108 张牌顺时针排成 14/13/14/13 墩。偶数槽在上，奇数槽在下。
// 起点错开七墩，发完四人起手牌后，墙头墙尾分别留在左右两侧。
export function slotPosition(slot,viewSeat=0,shifts=null){
  const pile=(Math.floor(slot/2)+54-7)%54;
  const side=pile<14?0:pile<27?1:pile<41?2:3;
  const i=pile-[0,14,27,41][side];
  const a=-(side+viewSeat)*PI/2+windAngle;
  // 短边顶住相邻长边，四角留出同样长的尾巴。发牌不会改变这套坐标。
  const edge=(-side-viewSeat)&3, n=side%2?13:14,tail=.64*step;
  const u=((n-1)/2-i)*step-22.5*scale-tail;
  const radius=(27-n)*step/2-tail+(shifts?.[edge]??0);
  const p=new V(u,(slot%2 ? .5 : 1.5)*height+.5,radius);
  p.applyAxisAngle(new V(0,1,0),a);
  return {p,a,edge,u,radius};
}

// 在墙自身的坐标里检查弃牌的外接矩形。只计仍有牌的墩，开杠留下的缺口也是空位。
export function clearance(row,tile){
  const {a}=row[0],c=Math.cos(a),s=Math.sin(a);
  const u=tile.x*c-tile.z*s,v=tile.x*s+tile.z*c;
  const x=Math.abs(Math.cos(tile.yaw-a)),z=Math.abs(Math.sin(tile.yaw-a));
  const across=(16.5*x+22.5*z)*tile.scale+16.5*scale;
  const outer=v+(22.5*x+16.5*z)*tile.scale+22.5*scale;
  if(outer+14<=row[0].radius)return 0;
  let need=0;
  for(const slot of row){
    if(Math.abs(slot.u-u)>across+1)continue;
    // 第二层高过牌面，在近侧还会遮住约 13 个单位。四个视角共用这份余量。
    need=Math.max(need,outer+(slot.p.y>height?14:1));
  }
  return need;
}

export function makeHand(){
  const hand=new T.Group(),skin=new T.MeshStandardMaterial({color:0xf3bc92,roughness:.76});
  const sphere=new T.SphereGeometry(1,14,10);
  function part(parent,x,y,z,w,h,d,mat=skin){
    const m=new T.Mesh(sphere,mat);
    m.scale.set(w,h,d);m.position.set(x,y,z);m.castShadow=true;parent.add(m);return m;
  }
  part(hand,0,20,14,19,8,22);
  part(hand,0,20,36,13,7,18);
  const sleeve=new T.MeshStandardMaterial({color:0x12656a});
  const cuff=new T.Mesh(new RoundedBoxGeometry(34,20,40,3,6),sleeve);
  cuff.position.set(0,21,60);hand.add(cuff);
  const trim=new T.Mesh(new RoundedBoxGeometry(34.3,20.4,3,2,1),new T.MeshStandardMaterial({color:0xeabb69}));
  trim.position.set(0,21,44);hand.add(trim);
  const joints=[];
  for(let i=0;i<4;i++){
    const joint=new T.Group();
    joint.position.set(-11.7+i*7.8,20,i===3?5:1);hand.add(joint);
    const len=[17,19,17,13][i];
    part(joint,0,0,-len/2,4,4.4,len/2+2);
    const tip=new T.Group();tip.position.z=-len;joint.add(tip);
    part(tip,0,0,-6,3.9,4,8);
    joints.push([joint,tip]);
  }
  const thumb=new T.Group();thumb.position.set(-13,17,16);hand.add(thumb);
  part(thumb,-5,-3,-5,6,5,12).rotation.y=.65;part(thumb,-8,-7,-15,5,5,9);
  hand.grip=k=>{
    for(const [joint,tip] of joints){joint.rotation.x=-.13-.32*k;tip.rotation.x=-.25-.97*k;}
    thumb.rotation.y=.04-.54*k;
  };
  hand.visible=false;
  return hand;
}

export function buildWall(scene,white,green){
  const base=new T.Group(), hand=makeHand();
  const handMaterials=new Set();
  hand.traverse(obj=>{if(obj.material)handMaterials.add(obj.material);});
  for(const mat of handMaterials)mat.transparent=true;
  scene.add(base,hand);
  const face=new RoundedBoxGeometry(33,45,14,3,1.9);
  const back=new RoundedBoxGeometry(33,45,9,3,1.6);
  const layers=[new T.InstancedMesh(face,white,108),new T.InstancedMesh(back,green,108)];
  for(const m of layers){m.count=0;m.frustumCulled=false;m.receiveShadow=m.castShadow=true;base.add(m);}
  const carrier=new T.Group();
  scene.add(carrier);
  const moving=Array.from({length:4},()=>{
    const obj=new T.Group();
    layers.forEach((layer,j)=>{
      const m=new T.Mesh(layer.geometry,layer.material);m.position.z=j?-7:4.5;m.castShadow=true;obj.add(m);
    });
    obj.scale.setScalar(scale);obj.visible=false;carrier.add(obj);return obj;
  });
  const temp=new T.Object3D();
  let motion=null,hidden=null;
  function finishDraw(){
    const landing=motion?.landing;
    if(landing?.camera){
      hidden.position.copy(landing.pos);
      hidden.quaternion.copy(landing.q);
      hidden.scale.copy(landing.size);
      if(landing.shadow)landing.shadow.scale.setScalar(1);
    }
    if(hidden)hidden.visible=true;
    hidden=null;motion=null;hand.visible=false;
    for(const m of moving)m.visible=false;
  }
  let enabled=true,collected=false;
  const up=new V(0,1,0),boxes=[],ray=new T.Ray(),hit=new V(),point=new V();
  const rows=[[],[],[],[]],shifts=[0,0,0,0],slides=[];
  let orientation=null,hands=null;
  function pose(slot,distance){
    const {p,a,idx,edge}=slot;
    temp.rotation.set(PI/2,a,0,'YXZ');
    temp.scale.setScalar(scale);
    temp.position.copy(p);
    temp.position.x+=distance*Math.sin(a);
    temp.position.z+=distance*Math.cos(a);
    const odd=edge&1;
    boxes[idx].setFromCenterAndSize(point.copy(temp.position).applyAxisAngle(up,-windAngle),
      hit.set(odd?45:33,23,odd?33:45).multiplyScalar(scale));
    writeTile(idx);
  }
  function paintEdge(edge,distance){
    for(const slot of rows[edge])pose(slot,distance);
    for(const m of layers)m.instanceMatrix.needsUpdate=true;
  }
  function finishSlides(){
    for(const {edge} of slides)paintEdge(edge,shifts[edge]);
    slides.length=0;
    if(hands)for(const h of hands)h.visible=false;
  }
  function finish(){finishDraw();finishSlides();}
  function advanceSlide(dt){
    const slide=slides[0];
    if(!slide)return;
    const {edge,from}=slide,row=rows[edge];
    const t=clamp((slide.elapsed+=dt)/.68);
    const reach=smooth(t/.23)*(1-smooth((t-.72)/.28));
    const k=smooth((t-.23)/.49);
    slide.current=from+(shifts[edge]-from)*k;
    paintEdge(edge,slide.current);
    if(t===1){
      slides.shift();
      for(const h of hands)h.visible=false;
      return;
    }
    if(!hands){
      hands=[makeHand(),makeHand()];
      for(const h of hands){
        const parts=new Set();
        h.traverse(m=>{if(m.material)parts.add(m.material);});
        h.materials=[...parts];
        for(const mat of h.materials)mat.transparent=true;
      }
      scene.add(...hands);
    }
    // 两手跟着实际剩下的首尾墩。最后一两墩时缩短手距，指尖分按两侧。
    const ends=[row[0],row.at(-1)],span=ends[1].u-ends[0].u;
    const size=Math.min(.92,(span+19)/52);
    for(let i=0;i<2;i++){
      const h=hands[i],dir=i?1:-1,{u,a,radius}=ends[i];
      const top=Math.max(...row.filter(s=>s.u===u).map(s=>s.p.y))+height/2;
      const x=u+dir*(span<step*1.5?9:-5);
      h.visible=true;
      for(const mat of h.materials)mat.opacity=smooth(Math.min(t,1-t)/.12);
      h.scale.set(dir*size,size,size);
      h.rotation.set(-.19-.22*(1-reach),a,dir*.08,'YXZ');
      h.position.set(x,top-5*size+50*(1-reach),
        radius+slide.current+size*10+55*(1-reach)).applyAxisAngle(up,a);
      h.grip(.08+.27*reach);
    }
  }
  function makeRoom(river,ordered,animate){
    if(!enabled)finishSlides();
    for(const row of rows){
      if(!row.length)continue;
      const {edge,radius}=row[0],from=shifts[edge];
      let needed=radius+from;
      const blocked=new Set();
      for(const tile of river){
        const need=clearance(row,tile);
        if(need>radius+from){needed=Math.max(needed,need);blocked.add(tile.key);}
      }
      if(needed<=radius+from)continue;
      // 一次退够下一排，散牌还要给旋转的牌角留出空间。被吃碰后不往回挪。
      const target=ordered?(needed<=201?201:236):222;
      if(target<=radius+from)continue;
      shifts[edge]=target-radius;
      if(!enabled||!animate){paintEdge(edge,shifts[edge]);continue;}
      const existing=slides.find(s=>s.edge===edge);
      if(existing){for(const k of blocked)existing.blocked.add(k);}
      else slides.push({edge,from,current:from,elapsed:0,blocked});
    }
    if(slides.length)advanceSlide(0);
  }
  function placement(key){
    // 两端开始退让后再落牌，避免弃牌悬在未移开的牌墙上。
    const slide=slides.findLast(m=>m.blocked.has(key));
    if(!slide)return null;
    return {waiting:slide.elapsed<.36,lift:42*(1-smooth((slide.elapsed-.36)/.23))};
  }
  function obstructed(eye,targets){
    if(!base.visible||!boxes.length)return false;
    ray.origin.copy(eye).applyAxisAngle(up,-windAngle);
    for(const tile of targets){
      tile.updateWorldMatrix(true,false);
      for(const [x,y] of [[0,0],[10,15],[-10,15],[10,-15],[-10,-15]]){
        point.set(x,y,tile.rotation.x>0?-11.5:11.5).applyMatrix4(tile.matrixWorld).applyAxisAngle(up,-windAngle);
        const limit=point.distanceToSquared(ray.origin);
        ray.direction.subVectors(point,ray.origin).normalize();
        for(const box of boxes)
          if(ray.intersectBox(box,hit)&&hit.distanceToSquared(ray.origin)<limit)return true;
      }
    }
    return false;
  }
  function sync(wall,seat=0,event=null,duration=.5,turn=null){
    // 同一摸牌动作可能收到多份联机快照。换新模型时接上已播时间。
    const resume=duration>0&&!event&&turn!=null&&turn===motion?.turn&&motion?.draw&&orientation===(seat&3);
    const elapsed=resume?motion.time:0;
    if(resume){event=motion.event;duration=motion.duration;}
    finishDraw();collected=false;base.visible=enabled;
    if(orientation!==(seat&3)){
      finishSlides();shifts.fill(0);orientation=seat&3;
    }
    let n=0;
    for(const row of rows)row.length=0;
    for(let i=0;i<108;i++){
      if(wall.isTaken(i))continue;
      const slot=slotPosition(i,seat);
      slot.idx=n++;
      boxes[slot.idx]??=new T.Box3();
      rows[slot.edge].push(slot);
      const slide=slides.find(s=>s.edge===slot.edge);
      pose(slot,slide?.current??shifts[slot.edge]);
    }
    boxes.length=n;
    for(const row of rows)row.sort((l,r)=>l.u-r.u);
    if(slides.some(s=>!rows[s.edge].length))finishSlides();
    for(const m of layers){m.count=n;m.instanceMatrix.needsUpdate=true;}
    if(!enabled||!event?.slots?.length||duration<=0)return;
    const current=shifts.slice();
    for(const s of slides)current[s.edge]=s.current;
    const paths=event.slots.map(i=>slotPosition(i,seat,current));
    const s=event.seat,angle=s*PI/2;
    const end=new V(s===0?211:185,30,s===0?220:330).applyAxisAngle(new V(0,1,0),angle);
    if(event.ev==='birds')end.set(0,32,0);
    if(event.ev==='reveal_gang')end.set(0,54,-110);
    const draw=paths.length===1&&(event.ev==='draw'||event.ev==='bu_draw');
    motion={time:elapsed,duration,paths,end,angle,event,draw,turn,delay:event.ev==='reveal_gang' ? .08 : 0};
    advance(0);
    if(motion?.delay)hand.visible=false;
  }
  // 本家用正交相机。把手牌实体中心反投影到牌桌，手和牌在同一条轨迹上交接。
  function drawTo(seat,mesh,camera=null,handCam=null){
    if(!motion?.draw||motion.event.seat!==seat)return;
    hidden=mesh;
    hidden.visible=false;
    if(camera){
      camera.updateMatrixWorld();handCam.updateMatrixWorld();
      motion.landing=projectLanding(mesh,camera,handCam);
      motion.end.copy(motion.landing.end);
    }else{
      motion.landing={pos:mesh.position.clone(),q:mesh.quaternion.clone(),size:mesh.scale.clone()};
      motion.end.copy(mesh.position);
    }
    advance(0);
  }
  function receiveTile(t,m){
    const {size,shadow}=motion.landing;
    // 先对齐屏幕中心、朝向与投影尺寸，牌背翻向玩家时才换到真实手牌。
    const blend=smooth((t-.57)/.39);
    // 先越过已有手牌的右沿，再减速落入空位，不能从末张背后穿出来。
    const align=smooth((t-.575)/.205);
    transferTile(motion.landing,m,blend,align,size.y*12*smooth((t-.575)/.13)*(1-smooth((t-.74)/.22)));
    if(shadow)shadow.scale.setScalar(smooth((t-.81)/.17));
    m.visible=false;
  }
  function advanceDraw(t){
    const {landing,paths,end,angle}=motion, {p,a}=paths[0],m=moving[0];
    const carry=smooth((t-.18)/.78),lift=smooth((t-.16)/.22)*(1-smooth((t-.49)/.45));
    const yaw=landing.camera?0:angle;
    // 牌背上下对称，只转最短的角度，避免跨桌摸牌时原地打转。
    const twist=Math.atan2(Math.sin(2*(a-yaw)),Math.cos(2*(a-yaw)))/2;
    m.position.copy(p).lerp(end,carry);
    if(landing.camera)m.position.x=p.x+(end.x-p.x)*smooth((t-.18)/.66);
    m.position.y+=lift*52;
    m.rotation.set(PI/2-(landing.camera ? .6 : PI/2-.06)*smooth((t-.35)/(landing.camera ? .31 : .61)),
      yaw+twist*(1-smooth((t-.22)/.35)),0,'YXZ');
    m.visible=true;
    if(landing.camera&&t>=.57)receiveTile(t,m);
    if(!landing.camera)m.quaternion.slerp(landing.q,smooth((t-.58)/.38));
    const letGo=landing.camera ? .54 : .72;
    const take=smooth(t/.19),release=smooth((t-letGo)/.24),grip=take*(1-release);
    const reach=1-take+release;
    hand.visible=release<1;
    for(const mat of handMaterials)mat.opacity=smooth(t/.11)*(1-smooth((release-.4)/.6));
    hand.position.copy(m.position);
    hand.position.x+=Math.sin(angle)*reach*85+Math.cos(angle)*release*32;
    hand.position.z+=Math.cos(angle)*reach*85-Math.sin(angle)*release*32;
    hand.position.y+=4+reach*29;
    hand.rotation.set(-.12*grip,angle,0,'YXZ');
    hand.grip(grip*.64);
  }
  function advance(seconds){
    advanceSlide(seconds);
    if(!motion)return;
    const {paths,end,angle,duration}=motion;
    if(motion.delay>0&&seconds>0){
      motion.delay-=seconds;
      if(motion.delay>0)return;
      seconds=-motion.delay;
    }
    const t=(motion.time+=seconds)/duration;
    if(t>=1){finishDraw();return;}
    if(motion.landing){advanceDraw(t);return;}
    hand.rotation.x=0;
    for(const mat of handMaterials)mat.opacity=1;
    const grip=smooth(t/.21)*(1-smooth((t-.8)/.2));
    const k=smooth((t-.18)/.66);
    paths.forEach(({p,a},i)=>{
      const m=moving[i];m.visible=true;
      m.position.copy(p).lerp(end,k);
      m.position.x+=(i-(paths.length-1)/2)*step*k;
      m.position.y+=64*Math.sin(PI*k);
      m.rotation.set(PI/2-.47*k,a+.14*k,0,'YXZ');
    });
    hand.visible=true;
    hand.position.copy(moving[0].position);
    hand.rotation.y=angle;
    hand.position.y+=26*(1-grip);
    hand.position.x+=Math.sin(angle)*(1-grip)*58;
    hand.position.z+=Math.cos(angle)*(1-grip)*58;
    hand.grip(grip);
  }
  // 首局没有上局的弃牌可收。用同一批无字牌背表现洗牌，不访问牌值或牌局随机数。
  function wash(progress){
    base.visible=true;
    let count=0;
    for(let i=0;i<108;i++){
      const jitter=Math.sin(i*47.7);
      const angle=i*2.39996323;
      const u=smooth((progress-.10-i*.0031-jitter*.035)/.42);
      if(u===1)continue;
      const spin=angle+(.64-i*.002)*smooth(progress/.84)+.36*u;
      const radius=(Math.sqrt(16200+i*810)+jitter*2)*(1-.87*u);
      const fall=smooth((85-radius)/50);
      temp.position.set(radius*Math.sin(spin),height*.5+.7-65*fall,radius*Math.cos(spin));
      temp.rotation.set(PI/2+.65*fall,spin+1.34*jitter+u*jitter,0,'YXZ');
      temp.scale.setScalar(scale);
      writeTile(count++);
    }
    for(const m of layers){m.count=count;m.instanceMatrix.needsUpdate=true;}
  }
  function writeTile(idx){
    temp.translateZ(4.5*scale);
    temp.updateMatrix();layers[0].setMatrixAt(idx,temp.matrix);
    temp.translateZ(-11.5*scale);
    temp.updateMatrix();layers[1].setMatrixAt(idx,temp.matrix);
  }
  let tracks=null;
  function present(rise,deal,view,wallSide,dealer,slot,shown=0,landings=null,sort=0){
    if(!tracks||tracks.view!==view||tracks.side!==wallSide||tracks.dealer!==dealer){
      const tiles=Array.from({length:108},(_,i)=>{
        const {p,a}=slotPosition(i,view+wallSide);
        const pick=i<53?openingPick(i,dealer):null;
        const seat=pick?(pick.seat-view+4)%4:0;
        const w=pick?slot(seat,pick.column,pick.seat===dealer?14:13):{x:p.x,z:p.z,ry:a};
        return {p,a,own:pick&&seat===0?pick.column:-1,batch:pick?.batch,angle:Math.atan2(Math.sin(w.ry-a),Math.cos(w.ry-a)),
          end:new V(w.x,45*scale/2+.5,w.z)};
      });
      tracks={tiles,view,side:wallSide,dealer};
    }
    const lift=58*(1-smooth(rise));
    base.visible=enabled||deal>0;
    temp.scale.setScalar(scale);
    let count=0;
    for(let i=0;i<(enabled?108:53);i++){
      const {p,a,angle,end,batch,own}=tracks.tiles[i];
      const landing=landings?.[own];
      if(own>=0&&own<shown){
        if(landing)settleDeal(landing,sort);
        continue;
      }
      // 两墩一起抬起，末段依次落位，最后一张不拖过本批结束时刻。
      const lead=landing&&batch<12?(3-own%4)*.006:0;
      const u=i<53?clamp((deal-dealBeats[batch])/(flightTime(batch)-lead)):0;
      const t=smooth(u);
      if(!enabled&&!t)continue;
      const fan=landing?t:smooth((t-.16)/.84);
      temp.rotation.set(PI/2-(PI/2-.06)*fan,a+angle*fan,0,'YXZ');
      const target=landing?.end??end;
      if(enabled){
        temp.position.copy(p);temp.position.y-=lift;
      }
      else temp.position.set(target.x*.30,-height,target.z*.30);
      temp.position.lerp(target,fan);
      temp.position.y+=Math.sin(Math.PI*t)*(batch===12?111:78);
      if(landing&&u>=.38){
        // 靠近已有手牌之前先对齐列，避免末张从前一张背后穿出。
        transferTile(landing,temp,smooth((u-.38)/.59),smooth((u-.38)/.38));
        landing.shadow?.scale.setScalar(smooth((u-.75)/.24));
        continue;
      }
      writeTile(count++);
    }
    for(const m of layers){m.count=count;m.instanceMatrix.needsUpdate=true;}
  }
  return {obstructed,sync,drawTo,makeRoom,placement,advance,advanceSlide,finish,present,wash,get active(){return !!motion;},
    get drawing(){return !!motion?.landing;},
    get pushing(){return slides.length>0;},
    get shifts(){return shifts.slice();},
    setVisible(v){enabled=!!v;base.visible=enabled&&!collected;if(!enabled)finish();},
    collect(t){finish();collected=t>=1;base.visible=enabled&&!collected;base.scale.set(1-.87*t,1,1-.87*t);base.position.y=-85*smooth((t-.77)/.23);},
    reset(){finish();shifts.fill(0);for(const row of rows)row.length=0;boxes.length=0;
      collected=false;base.visible=enabled;base.scale.setScalar(1);base.position.y=0;
      for(const m of layers)m.count=0;}
  };
}


