import assert from 'node:assert/strict';
import test from 'node:test';
import {scatterRiver,crossesWall,sampleMotion,sweepRiver} from '../js/river3d.js';
import {checkFootprints} from './riverGeometry.mjs';
import {wallScale,slotPosition,windAngle,buildWall} from '../js/wall3d.js';
import {Scene,MeshBasicMaterial} from '../js/vendor/three.module.js';

const empty={isTaken:()=>true},full={isTaken:()=>false};
function fixture(n){
  const players=Array.from({length:4},()=>({discards:[]}));
  const log=[];
  for(let i=0;i<56;i++){
    const seat=(i+(i<n?0:1))%4,tile=(i+n)%27;
    players[seat].discards.push(tile);log.push({ev:'discard',tile,seat});
  }
  return {players,log};
}
test('真实剩余墙槽拦住出牌轨迹才直接落牌，同侧的缺口可以推出',()=>{
  const ray={x:0,z:338,dx:0,dz:-1,range:220};
  for(let seat=0;seat<4;seat++){
    const slots=Array.from({length:108},(_,i)=>slotPosition(i,seat));
    const wall=u=>({isTaken:i=>i!==slots.findIndex(s=>s.edge===0&&Math.abs(s.u-u)<14)});
    assert.equal(crossesWall(ray,wall(0),seat),true);
    assert.equal(crossesWall(ray,wall(-90),seat),false);
    assert.equal(crossesWall(ray,empty,seat),false);
  }
  const players=[{discards:[5]},{discards:[]},{discards:[]},{discards:[]}];
  const g={players,log:[{ev:'discard',seat:0,tile:5}]};
  const blocked={},open={};
  const drop=scatterRiver({...g,wall:full},0,false,{motion:blocked});
  const shot=scatterRiver({...g,wall:empty},0,false,{motion:open});
  assert.equal(blocked.value,undefined);assert.ok(open.value);
  assert.ok(drop[0].z>50);
  const a=sampleMotion(open.value,0,0),b=sampleMotion(open.value,50,0),c=sampleMotion(open.value,100,0);
  assert.ok(a.x>120&&a.z>300&&b.z<a.z);
  assert.ok(Math.hypot(a.x-b.x,a.z-b.z)>Math.hypot(b.x-c.x,b.z-c.z));
  assert.ok(Math.abs((b.x-a.x)*(c.z-a.z)-(b.z-a.z)*(c.x-a.x))<.01);
  checkFootprints(shot);
});
test('真实碰撞留下位移和旋转，吃碰只移除被认领的牌',()=>{
  const g={players:Array.from({length:4},()=>({discards:[]})),log:[]};
  let prev=[];
  for(let i=0;i<30;i++){
    const seat=i%4,tile=i%27,motion={};
    g.log.push({ev:'discard',seat,tile});g.players[seat].discards.push(tile);
    const now=scatterRiver(g,0,false,{motion});
    if(motion.value.hits.length&&prev.some((p,j)=>Math.hypot(now[j].x-p.x,now[j].z-p.z)>2&&Math.abs(now[j].yaw-p.yaw)>.01)){
      const f=motion.value;
      prev.forEach((p,j)=>{
        const a=sampleMotion(f,0,j),b=sampleMotion(f,Infinity,j);
        assert.ok(Math.hypot(a.x-p.x,a.z-p.z)<.001);
        assert.ok(Math.hypot(b.x-now[j].x,b.z-now[j].z)<.001);
      });
      g.log.push({ev:'claim',kind:'peng',seat:(seat+1)%4});
      g.players[seat].discards.pop();
      assert.deepEqual(scatterRiver(g),now.slice(0,-1));
      return;
    }
    prev=now;
  }
  assert.fail('没有产生有效碰撞');
});
test('散落牌河同尺寸不穿牌，满桌、摇骰退让、断线重算结果一致',()=>{
  for(let n=0;n<56;n++){
    const g=fixture(n),list=scatterRiver(g);
    assert.equal(list.length,56);
    checkFootprints(list);
    list.forEach(p=>{
      assert.equal(p.scale,wallScale);
      assert.ok(Math.abs(p.r-Math.hypot(33,45)*wallScale/2)<1e-6);
    });
    const sweep=sweepRiver(list,0);
    if(sweep)checkFootprints(sweep.final.map(p=>({...p,scale:wallScale})),true);
    scatterRiver(fixture(n+1));
    assert.deepEqual(scatterRiver(structuredClone(g)),list);
  }
});
test('同牌被碰后不会复活，开杠剩余多张完整展示',()=>{
  const players=[{discards:[3]},{discards:[4,4]}, {discards:[]},{discards:[]}];
  const log=[{ev:'discard',tile:3,seat:0},{ev:'claim',kind:'peng',seat:1},
    {ev:'reveal_discard',seat:1,tiles:[4,4]},{ev:'discard',tile:3,seat:0}];
  assert.deepEqual(scatterRiver({players,log}).map(t=>t.key),[2,2,3]);
});
test('隐藏牌墙的整齐牌河完整留在四个对角扇区，保持等大并避开骰盘',()=>{
  for(let n=1;n<=56;n++){
    const g=fixture(n),list=scatterRiver(g,0,true,false);
    assert.equal(list.length,56);
    for(let seat=0;seat<4;seat++){
      const row=list.filter(t=>t.seat===seat);
      const u=t=>t.x*Math.cos(t.yaw)-t.z*Math.sin(t.yaw);
      for(const index of new Set(row.map(t=>t.row))){
        const line=row.filter(t=>t.row===index);
        if(!line.length)continue;
        assert.ok(Math.abs(u(line[0])-u(row[0]))<1e-8);
        for(let i=1;i<line.length;i++)assert.ok(Math.abs(u(line[i])-u(line[i-1])-34*line[i].scale)<1e-8);
      }
    }
    for(const p of list){
      const x=p.x*Math.cos(p.yaw)-p.z*Math.sin(p.yaw);
      const z=p.z*Math.cos(p.yaw)+p.x*Math.sin(p.yaw);
      assert.ok(z-22.5*p.scale>Math.abs(x)+16.5*p.scale);
      assert.ok(z-22.5*p.scale>73&&z+22.5*p.scale<=192);
      assert.equal(p.scale,scatterRiver(g,0,true,true).find(q=>q.key===p.key).scale);
    }
    assert.deepEqual(scatterRiver(g,1,true,true).map(t=>t.key),list.map(t=>t.key));
  }
});
test('整齐牌河的旧牌不随新增、换行、吃碰撤牌或牌墙显隐挪动',()=>{
  for(let seat=0;seat<4;seat++){
    const players=Array.from({length:4},()=>({discards:[]}));
    const log=[],g={players,log};
    for(let i=0;i<24;i++){
      const prior=scatterRiver(g,0,true,true);
      players[seat].discards.push(i);
      log.push({ev:'discard',seat,tile:i});
      const next=scatterRiver(g,0,true,true);
      assert.deepEqual(next.slice(0,-1),prior);
      assert.deepEqual(scatterRiver(g,0,true,false),next);
      log.push({ev:'claim',kind:'peng',seat:(seat+1)%4});
      players[seat].discards.pop();
      assert.deepEqual(scatterRiver(g,0,true,true),prior);
      log.pop();players[seat].discards.push(i);
    }
  }
});
test('正常摸牌和补张产生缺口，之前的落点保持不变，四家看同一路径',()=>{
  const taken=new Set(Array.from({length:53},(_,i)=>i));
  const g={players:Array.from({length:4},()=>({discards:[]})),wallSide:2,log:[],wall:{isTaken:i=>taken.has(i)}};
  let prev=[];
  for(let i=0;i<35;i++){
    const seat=i%4,tile=i%27;
    const slot=i%2?53+(i>>1):107-(i>>1);
    taken.add(slot);g.log.push({ev:i%2?'draw':'bu_draw',seat,slots:[slot]});
    assert.deepEqual(scatterRiver(g),prev);
    g.players[seat].discards.push(tile);g.log.push({ev:'discard',seat,tile});
    prev=scatterRiver(g);
    checkFootprints(prev);
    for(let view=1;view<4;view++){
      const rotated={...g,log:g.log.map(e=>({...e,seat:(e.seat-view+4)%4})),
        players:g.players.map((_,s)=>g.players[(s+view)%4])};
      const list=scatterRiver(rotated,view);
      assert.equal(list.length,prev.length);
      const a=view*Math.PI/2;
      list.forEach((p,j)=>{
        assert.ok(Math.abs(p.x*Math.cos(a)+p.z*Math.sin(a)-prev[j].x)<1e-6);
        assert.ok(Math.abs(p.z*Math.cos(a)-p.x*Math.sin(a)-prev[j].z)<1e-6);
      });
    }
  }
});
test('散牌挤满后推墙，前墙最高处投影与散牌之间仍有一张牌宽的间隔',()=>{
  const mat=new MeshBasicMaterial(),model=buildWall(new Scene(),mat,mat);
  for(let seat=0;seat<4;seat++){
    model.sync(full,seat);
    model.makeRoom(scatterRiver(fixture(5),seat),false,false);
    for(let i=0;i<108;i++){
    const {p,a}=slotPosition(i,seat,model.shifts);
    if((Math.round((a-windAngle)/(Math.PI/2))&3)!==0)continue;
    const edge=p.x*Math.sin(a)+p.z*Math.cos(a)-22.5*wallScale;
    const top=p.y+11.5*wallScale,face=.5+23*wallScale;
    const projected=edge-(560*Math.cos(a)-edge)*(top-face)/(640-top);
    assert.ok(projected-160>33*wallScale);
    }
  }
});

test('同一条出牌记录，有残墙与打开缺口的物理缓存彼此独立',()=>{
  const g={players:[{discards:[5]},{discards:[]},{discards:[]},{discards:[]}],
    log:[{ev:'discard',seat:0,tile:5}]};
  const open=scatterRiver({...g,wall:empty});
  const closed=scatterRiver({...g,wall:full});
  assert.notDeepEqual(open,closed);
  assert.deepEqual(scatterRiver({...g,wall:empty}),open);
  assert.deepEqual(scatterRiver({...g,wall:full}),closed);
});
