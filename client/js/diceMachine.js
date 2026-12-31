import * as T from './vendor/three.module.js';
import {RoundedBoxGeometry} from './vendor/RoundedBoxGeometry.js';
import {initialDice,simulateRoll,upperFace,WELL,SIDE,FLOOR,LID,HZ} from './dicePhysics.js';

const tau=2*Math.PI;
const material=(color,metalness=.1,roughness=.37)=>new T.MeshStandardMaterial({color,metalness,roughness});
const light=color=>new T.MeshBasicMaterial({color});
function mesh(parent,geometry,mat,y=0){
  const node=new T.Mesh(geometry,mat);
  node.position.y=y;
  parent.add(node);
  return node;
}
function flat(parent,geometry,mat,y){
  const m=mesh(parent,geometry,mat,y);
  m.rotation.x=-Math.PI/2;
  return m;
}
// 桌布、暗角和地板都开孔，保留原来覆盖整张桌面的 UV。
export function aperture(size,radius){
  // 环带分段，四角恰好落在采样点上，避免圆孔到桌角的细长三角形。
  const xyz=[],uv=[],indices=[],half=size/2,n=64;
  for(let i=0;i<n;i++){
    const a=tau*i/n,x=Math.cos(a),y=Math.sin(a);
    const outer=half/Math.max(Math.abs(x),Math.abs(y));
    for(const r of [radius,outer]){
      xyz.push(r*x,r*y,0);uv.push(.5+r*x/size,.5+r*y/size);
    }
    const j=2*i,k=(j+2)%(2*n);
    indices.push(j,j+1,k,k,j+1,k+1);
  }
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(xyz,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(indices);geometry.computeVertexNormals();return geometry;
}

function makeDie(parent){
  // 保留圆角和棱，用带孔的面替换六块平面，点数下凹至骰子内部。
  const bevel=SIDE*.10,half=SIDE/2-bevel;
  const shell=new RoundedBoxGeometry(SIDE,SIDE,SIDE,5,bevel);
  const pos=shell.attributes.position.array,indices=[];
  for(let i=0;i<pos.length;i+=9){
    const plane=[0,1,2].some(k=>[i+k,i+k+3,i+k+6].every(j=>Math.abs(Math.abs(pos[j])-SIDE/2)<1e-5));
    if(!plane)indices.push(i/3,i/3+1,i/3+2);
  }
  shell.setIndex(indices);
  const die=mesh(parent,shell,material(0xfffaf1,0,.23));
  die.castShadow=die.receiveShadow=true;
  const normals=[[0,1,0],[0,0,1],[1,0,0],[-1,0,0],[0,0,-1],[0,-1,0]];
  const points=[[5],[1,9],[1,5,9],[1,3,7,9],[1,3,5,7,9],[1,3,4,6,7,9]];
  const ink=material(0x050919,0,.82),red=material(0xd50615,0,.75);
  for(let f=0;f<6;f++){
    const face=new T.Group(),normal=new T.Vector3(...normals[f]);
    face.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),normal);
    face.position.copy(normal).multiplyScalar(SIDE/2);
    const panel=new T.Shape();
    panel.moveTo(-half,-half);panel.lineTo(half,-half);
    panel.lineTo(half,half);panel.lineTo(-half,half);panel.closePath();
    const radius=SIDE*[.205,.134,.128,.134,.121,.114][f];
    const spacing=SIDE*(f===5?.272:.25);
    const bowl=new T.CircleGeometry(radius,32);
    bowl.attributes.position.setZ(0,-radius*.26);
    bowl.computeVertexNormals();
    for(const id of points[f]){
      const x=((id-1)%3-1)*spacing,y=(1-Math.floor((id-1)/3))*spacing;
      const hole=new T.Path();
      hole.absarc(x,y,radius,0,tau,true);
      panel.holes.push(hole);
      const pip=mesh(face,bowl,f===0||f===3?red:ink);
      pip.position.set(x,y,0);
    }
    mesh(face,new T.ShapeGeometry(panel,16),die.material);
    die.add(face);
  }
  return die;
}

export function buildMachine(scene){
  const lift=new T.Group();
  scene.add(lift);
  const steel=material(0xd2d7d8,.5,.25), casing=material(0x122133,.25), porcelain=material(0xb9dbef,.15);
  const ring=(r,w,y,m)=>flat(lift,new T.TorusGeometry(r,w,10,96),m,y);
  const sleeve=(r,y0,y1,m)=>{
    const skin=m.clone();
    skin.side=T.DoubleSide;
    return mesh(lift,new T.CylinderGeometry(r,r,y1-y0,96,1,true),skin,(y0+y1)/2);
  };
  sleeve(95,-6,1,steel);
  flat(lift,new T.RingGeometry(WELL,95,96),material(0x116456,0,.92),1);
  ring(95,1.35,1.3,steel);
  // 玻璃操作面板与圆形开口
  const panel=new T.Shape();
  panel.moveTo(-55,-67);
  for(let i=0;i<4;i++){
    const a=i*Math.PI/2, x=55*(Math.cos(a)+Math.sin(a)),y=55*(Math.sin(a)-Math.cos(a));
    panel.absarc(x,y,12,a-Math.PI/2,a,false);
  }
  panel.closePath();
  const hole=new T.Path();hole.absarc(0,0,WELL,0,tau,true);panel.holes.push(hole);
  flat(lift,new T.ExtrudeGeometry(panel,{depth:2,bevelEnabled:false,curveSegments:40}),casing,1.1);
  sleeve(WELL,FLOOR-2,4,porcelain);
  ring(WELL+2,1.5,3.5,steel);
  const glow=light(0x8fdcff);
  ring(WELL,1.25,4,glow);
  // 内圈灯带沿玻璃边缘衰减。
  for (let i=0;i<6;i++) {
    const halo=new T.MeshBasicMaterial({color:0x5ebdff,transparent:true,
      opacity:.36*(1-i/6),depthWrite:false,blending:T.AdditiveBlending});
    flat(lift,new T.RingGeometry(WELL-1-i,WELL+i+1,96),halo,4.9+i*.02);
  }
  const rotor=new T.Group();lift.add(rotor);
  const disk=mesh(rotor,new T.CylinderGeometry(WELL,WELL,3,80),material(0x188447,.12,.56),FLOOR-1.5);
  disk.receiveShadow=true;
  for(let i=0;i<16;i++){
    const a=i*tau/16;
    const dash=mesh(rotor,new T.BoxGeometry(1,.15,i%4?4:9),light(0x98cce1),FLOOR+.12);
    dash.position.x=36*Math.sin(a);dash.position.z=36*Math.cos(a);dash.rotation.y=a;
  }
  const ribs=[-24,24].map(x=>{
    const rib=mesh(rotor,new RoundedBoxGeometry(26,6,4,2,.8),porcelain,FLOOR-3.1);
    rib.position.x=x;
    return rib;
  });
  const first=makeDie(lift),second=first.clone();
  lift.add(second);
  const dice=[first,second];
  // 灯效只作用于骰子和转盘。散落牌会经过玻璃上方，点光源会照白牌面。
  first.material.emissive.setHex(0x526079);
  disk.material.emissive.setHex(0x052d1c);
  function illuminate(rolling){
    glow.color.setHex(rolling?0xc2f5ff:0x8fdcff);
    first.material.emissiveIntensity=disk.material.emissiveIntensity=rolling?1.6:1;
  }
  const glass=new T.MeshPhysicalMaterial({color:0xb6e6ff,opacity:.08,transparent:true,roughness:.13,depthWrite:false});
  flat(lift,new T.CircleGeometry(WELL,80),glass,LID);
  // 四向实体按键
  const buttons=[];
  for(let i=0;i<4;i++){
    const mount=new T.Group();
    mount.rotation.y=i*tau/4;lift.add(mount);
    const button=mesh(mount,new RoundedBoxGeometry(26,4,21,3,2),material(0x183044,.2),4);
    button.position.z=57;
    buttons.push(button);
    const label=flat(button,new T.PlaneGeometry(20,19),new T.MeshBasicMaterial({transparent:true}),2.3);
    button.userData.label=label;
    const led=mesh(mount,new T.CylinderGeometry(4,4,1,24),light(i===0?0xff9e4a:0x559bff),3.7);
    led.position.set(42,3.7,48);
  }
  const winds=typeof document==='undefined'?[]:[...'东南西北'].map((word,i)=>{
    const canvas=document.createElement('canvas');canvas.width=canvas.height=128;
    const ctx=canvas.getContext('2d');ctx.font='900 112px KaiTi,serif';
    ctx.fillStyle=i?'#ffedaf':'#ff7151';ctx.textAlign='center';ctx.textBaseline='middle';ctx.fillText(word,64,67);
    const tex=new T.CanvasTexture(canvas);tex.colorSpace=T.SRGBColorSpace;return tex;
  });
  let dealer=-1;
  let state=initialDice(), frames=null, time=0;
  function place(poses){
    poses.forEach(({p,q},i)=>{dice[i].position.copy(p);dice[i].quaternion.copy(q);});
  }
  place(state);
  return {
    lift,
    copyDie(index){
      const die=dice[index];
      die.updateWorldMatrix(true,false);
      const copy=die.clone(true);
      die.matrixWorld.decompose(copy.position,copy.quaternion,copy.scale);
      return copy;
    },
    setDealer(d){
      if(d===dealer)return;
      dealer=d;
      buttons.forEach((b,i)=>{
        const mat=b.userData.label.material;
        mat.map=winds[(i-d+4)%4];mat.needsUpdate=true;
      });
    },
    get running(){return !!frames;},
    get result(){return frames && time>=frames.length/HZ+.18 ? frames.at(-1).dice.map(d=>upperFace(d.q)) : null;},
    get values(){return state.map(d=>upperFace(d.q));},
    hit(ray){return ray.intersectObject(lift,true).length>0;},
    start(target){
      if(frames)return;
      frames=simulateRoll(state,target);
      time=0;
    },
    reset(){
      frames=null;time=0;place(state);
      ribs.forEach(r=>r.position.y=FLOOR-3.1);
      buttons.forEach(b=>b.position.y=4);
      illuminate(false);
    },
    advance(dt,rate=1,kong=false){
      if(!frames)return 0;
      const duration=frames.length/HZ;
      // Map only the physics frames to the roll. Camera phases stay in real seconds.
      const elapsed=Math.min(dt,.08)*rate;
      const landed=duration+.18;
      if(kong&&time<landed){
        const remaining=(landed-time)*1.30/landed;
        time=elapsed<remaining?time+elapsed*landed/1.30:landed+elapsed-remaining;
      }else time+=elapsed;
      const t=Math.max(0,time-.18);
      const frame=frames[Math.min(frames.length-1,Math.floor(t*HZ))];
      if(time>=.18)place(frame.dice);
      rotor.quaternion.copy(frame.rot);
      ribs.forEach(r=>r.position.y=FLOOR-3.1+frame.lift);
      buttons.forEach(b=>b.position.y=time<.18?2.5:4);
      illuminate(t<1.44);
      const end=kong?landed+.32+.48:duration+1.34;
      const u=Math.max(0,Math.min(1,kong?time*1.30/landed/.56:time/.42,(end-time)/.48));
      if(time>=end){state=frame.dice;frames=null;}
      return u*u*(3-2*u);
    }
  };
}
