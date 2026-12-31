import test from 'node:test';
import assert from 'node:assert/strict';
import {Scene,MeshBasicMaterial,OrthographicCamera,PerspectiveCamera,Group,Vector3} from '../js/vendor/three.module.js';
import {Wall,openingPick,openingTiles} from '../js/rules.js';
import {viewFor} from '../../server/table_view.mjs';
import {Game} from '../js/game.js';
import {practiceWall,countsOf,discardOptions} from '../js/logic3d.js';
import {replayAt} from '../js/tableSession.js';
import {slotPosition,buildWall,riverPosition,wallScale,tileBackColor,dealBeats,dealtCount,drawDuration,dealLandings} from '../js/wall3d.js';
import {localRow} from '../js/handLayout.js';
import {pickDiscard,botClaim} from '../js/bots.js';

test('四个视角的牌墙各有108个独立槽位，补张、开杠、海底和正摸不重复',()=>{
  for(let seat=0;seat<4;seat++){
    const slots=Array.from({length:108},(_,i)=>slotPosition(i,seat).p.toArray().map(Math.round).join());
    assert.equal(new Set(slots).size,108);
  }
  const wall=new Wall(Array.from({length:108},(_,i)=>i));
  const scene=new Scene(), mat=new MeshBasicMaterial();
  const model=buildWall(scene,mat,mat);
  const taken=new Set();
  for(const fn of [()=>wall.drawFront(),()=>wall.drawBack(),()=>wall.revealFromBack(5,4),()=>wall.drawLast(),()=>wall.revealFromBack(5,4)]){
    const drawn=[fn()].flat();
    assert.deepEqual(drawn,wall.lastSlots);
    for(const slot of drawn){assert.ok(!taken.has(slot));taken.add(slot);}
    model.sync(wall,1,{seat:2,slots:wall.lastSlots});
    assert.equal(scene.children[0].children[0].count,108-taken.size);
    assert.equal(model.active,drawn.length>0);
    model.advance(.22);model.advance(.31);assert.equal(model.active,false);
  }
});
test('练习牌谱序列化后起手、出牌和累计分一致',()=>{
  const g=new Game({dealer:1,seed:203});
  const wallTiles=practiceWall(g,'七小对');
  g.start({wallTiles});
  const startScores=[2,3,-3,-2];
  g.players.forEach((p,i)=>p.score+=startScores[i]);
  g.discard(pickDiscard(g,1),1);
  const rec=JSON.parse(JSON.stringify({dealer:1,seed:g.seed,rules:g.rules,actions:g.intents,wallTiles,startScores}));
  assert.equal(rec.actions.length,1);
  const end=replayAt(rec,1);
  assert.deepEqual(end.players.map(p=>[p.score,p.hand,p.discards]),g.players.map(p=>[p.score,p.hand,p.discards]));
  assert.equal(replayAt(rec,0).players[1].discards.length,0);
});
test('机器人保留有进张的听牌，不因对手暗牌变化改变选择',()=>{
  const g=new Game({dealer:0,seed:5});g.start();
  const p=g.players[0];p.hand=countsOf([0,1,2,3,4,5,9,10,11,13,13,20,21,26]);
  const before=p.hand.slice(),chosen=pickDiscard(g,0);
  assert.ok(discardOptions(g).some(o=>o.tile===chosen&&o.totalLeft>0));
  g.players[1].hand.fill(0);assert.equal(pickDiscard(g,0),chosen);
  assert.deepEqual(p.hand,before);
  p.hand[26]--;g.lastDiscarder=3;g.lastDiscard=13;
  assert.ok(g.claimers().some(c=>c.kind==='peng'&&c.seat===0));
  assert.equal(botClaim(g,0),null);
});

test('每家的整齐牌河从左起排，换行左对齐，四个视角均留出骰盘和牌墙空间',()=>{
  for(let s=0;s<4;s++){
    const row=Array.from({length:24},(_,i)=>riverPosition(s,i));
    const u=p=>p.x*Math.cos(p.yaw)-p.z*Math.sin(p.yaw);
    for(const r of new Set(row.map(p=>p.row))){
      const line=row.filter(p=>p.row===r);
      assert.ok(line.every(p=>p.scale===wallScale));
      assert.ok(Math.abs(u(line[0])+2.5*34*wallScale)<1e-6);
      for(let i=1;i<line.length;i++)assert.ok(Math.abs(u(line[i])-u(line[i-1])-34*wallScale)<1e-6);
    }
  }
  for(const count of [14,16,18,24]){
    const river=Array.from({length:count*4},(_,i)=>{
      const s=Math.floor(i/count);
      const {x,z,scale,yaw}=riverPosition(s,i%count);
      assert.equal(yaw,s*Math.PI/2);
      return {x,z,yaw,scale,w:(s%2?45:33)*scale,h:(s%2?33:45)*scale};
    });
    const riverScale=riverPosition(0,0).scale;
    for(const [i,a] of river.entries()){
      for(const b of river.slice(0,i)){
        assert.ok(Math.abs(a.x-b.x)+1e-6>=(a.w+b.w)/2 || Math.abs(a.z-b.z)+1e-6>=(a.h+b.h)/2);
      }
      // 从相机到骰盅最前端光圈的视线，在牌面高度仍留有间距。
      const minR=Math.max(Math.abs(a.x)-a.w/2,Math.abs(a.z)-a.h/2);
      assert.ok(minR>49+(560-49)*(23*riverScale+.5-4)/(640-4));
      assert.ok(Math.max(Math.abs(a.x)+a.w/2,Math.abs(a.z)+a.h/2)<=192);
    }
    // 把高于牌面的墙角投影到牌面高度，检查墙和所有牌面。
    const mat=new MeshBasicMaterial(),display=buildWall(new Scene(),mat,mat);
    for(let seat=0;seat<4;seat++){
      display.sync({isTaken:()=>false},seat);
      display.makeRoom(river,true,false);
      for(let i=0;i<108;i++){
      const {p,a}=slotPosition(i,seat,display.shifts);
      const xs=[],zs=[];
      for(const dx of [-1,1])for(const dz of [-1,1])for(const dy of [-1,1]){
        const z=p.z+.5*wallScale*(45*dz*Math.cos(a)-33*dx*Math.sin(a));
        const x=p.x+.5*wallScale*(45*dz*Math.sin(a)+33*dx*Math.cos(a));
        const k=(640-23*riverScale-.5)/(640-Math.max(23*riverScale+.5,p.y+dy*.5*wallScale*23));
        const top={x:x*k,z:z*k+560*(1-k)},base={x,z};
        xs.push(top.x,base.x);zs.push(top.z,base.z);
      }
      for(const r of river)assert.ok(Math.min(...xs)>r.x+r.w/2 || Math.max(...xs)<r.x-r.w/2 ||
        Math.min(...zs)>r.z+r.h/2 || Math.max(...zs)<r.z-r.h/2,JSON.stringify({seat,i,r,xs,zs}));
      }
    }
  }
});

test('四角首尾相接成风车，第一排放满仍旧不动，只后移挡住第二排的那一面',()=>{
  const mat=new MeshBasicMaterial(),scene=new Scene(),model=buildWall(scene,mat,mat);
  for(let seat=0;seat<4;seat++){
    model.reset();
    const wall={isTaken:()=>false};
    model.sync(wall,seat);
    for(const start of [0,14,27,41]){
      const head=slotPosition((start+7)%54*2,seat);
      const end=slotPosition((start+6)%54*2,seat);
      const delta=head.p.clone().sub(end.p).applyAxisAngle({x:0,y:1,z:0},-head.a);
      assert.ok(Math.abs(Math.abs(delta.x)-39*wallScale)<1);
      assert.ok(Math.abs(delta.z)>33*wallScale);
    }
    const row=Array.from({length:6},(_,key)=>({...riverPosition(seat,key),key}));
    model.makeRoom(row,true,true);
    assert.deepEqual(model.shifts,[0,0,0,0]);
    const next={...riverPosition(seat,6),key:6};
    model.makeRoom([...row,next],true,true);
    const shifts=model.shifts;
    assert.deepEqual(shifts.map(Boolean),[0,1,2,3].map(s=>s===seat));
    assert.ok(model.pushing&&model.placement(6).waiting&&!model.placement(5));
    const layer=scene.children[0].children[0].instanceMatrix.array,initial=layer.slice();
    model.advance(.15);
    assert.deepEqual(layer,initial);
    model.advance(.17);
    const pair=scene.children.slice(3);
    assert.equal(pair.filter(h=>h.visible).length,2);
    assert.ok(pair[0].scale.x*pair[1].scale.x<0);
    assert.ok(pair[0].position.distanceTo(pair[1].position)>290);
    for(let i=0;i<108;i++){
      const {edge}=slotPosition(i,seat,shifts);
      const j=i*16;
      const delta=Math.hypot(layer[j+12]-initial[j+12],layer[j+14]-initial[j+14]);
      if(edge===seat)assert.ok(delta>0&&delta<shifts[edge]);
      else assert.equal(delta,0);
    }
    model.sync(wall,seat);
    model.makeRoom(row,true,false);
    model.advance(.15);
    assert.ok(!model.placement(6).waiting&&model.placement(6).lift>0);
    model.advance(.25);
    assert.ok(!model.pushing&&!model.placement(6)&&pair.every(h=>!h.visible));
    assert.deepEqual(model.shifts,shifts);
    const slot=Array.from({length:108},(_,i)=>i).find(i=>slotPosition(i,seat).edge===seat);
    model.sync({isTaken:i=>i===slot},seat,{ev:'bu_draw',seat,slots:[slot]});
    const draw=scene.children[2].children[0];
    assert.ok(draw.position.distanceTo(slotPosition(slot,seat,shifts).p)<1e-6);
  }
});

test('摸空的位置不推墙，剩余一墩时两手不重叠，关牌墙立即收手且换局归位',()=>{
  const mat=new MeshBasicMaterial(),scene=new Scene(),model=buildWall(scene,mat,mat);
  const row=[{...riverPosition(0,6),key:9}];
  model.sync({isTaken:i=>i!==14});
  model.makeRoom(row,true,true);
  assert.ok(!model.pushing);
  model.sync({isTaken:i=>i!==30});
  model.makeRoom(row,true,true);
  model.advance(.3);
  assert.ok(model.pushing);
  const [l,r]=scene.children.slice(3);
  assert.ok(l.position.distanceTo(r.position)>=17);
  model.setVisible(false);
  assert.ok(!model.pushing&&!l.visible&&!r.visible);
  model.reset();assert.deepEqual(model.shifts,[0,0,0,0]);
});

test('四墙原地升起，发牌时除拿走的牌外各墩不位移，奇数局绿牌，偶数局蓝牌',()=>{
  const scene=new Scene(),mat=new MeshBasicMaterial(),display=buildWall(scene,mat,mat);
  const layers=scene.children[0].children;
  const slot=()=>({x:0,z:310,ry:0});
  for(let view=0;view<4;view++){
    display.present(1,0,view,1,2,slot);
    const initial=layers.map(m=>m.instanceMatrix.array.slice());
    for(const [rise,deal] of [[0,0],[.6,0],[1,.02],[1,.35],[1,.7],[1,.86],[1,1]]){
      display.present(rise,deal,view,1,2,slot);
      const first=dealBeats.findIndex(t=>t>=deal);
      const start=first<0||first>=12?53:first*4;
      layers.forEach((layer,j)=>{
        for(let i=start;i<108;i++){
          const at=i*16;
          for(const axis of [12,14])assert.equal(layer.instanceMatrix.array[at+axis],initial[j][at+axis]);
        }
      });
    }
  }
  assert.deepEqual([1,2,3,4,undefined].map(tileBackColor),[0x288124,0x197bc4,0x288124,0x197bc4,0x288124]);
});

test('显隐设置跨摸牌、收牌和新一局保持，不改逻辑牌墙',()=>{
  const scene=new Scene(),mat=new MeshBasicMaterial(),wall=new Wall([...Array(108).keys()]);
  const display=buildWall(scene,mat,mat),base=scene.children[0];
  display.sync(wall);assert.ok(base.visible);
  display.setVisible(false);wall.drawFront();display.sync(wall,1,{seat:0,slots:wall.lastSlots});
  assert.equal(base.visible,false);assert.equal(wall.remaining(),107);
  display.advance(.6);display.collect(1);display.reset();display.sync(wall);
  assert.equal(base.visible,false);display.setVisible(true);
  assert.ok(base.visible);assert.equal(base.children[0].count,107);
  assert.ok(base.children.every(m=>m.material.opacity===1));
});

test('仅在视线穿过尚未摸走的牌墙时提示遮挡',()=>{
  const mat=new MeshBasicMaterial(),m=buildWall(new Scene(),mat,mat);
  const p=slotPosition(20).p,eye=p.clone();eye.y=640;eye.z=560;eye.x=0;
  const target=new Scene();
  target.position.copy(p).sub(eye).multiplyScalar(1.03).add(eye);
  target.rotation.x=-Math.PI/2;
  m.sync({isTaken:i=>i!==20});
  assert.equal(m.obstructed(eye,[target]),true);
  m.setVisible(false);
  assert.equal(m.obstructed(eye,[target]),false);
  m.setVisible(true);
  target.position.copy(p).lerp(eye,.2);
  assert.equal(m.obstructed(eye,[target]),false);
  m.sync({isTaken:()=>true});
  assert.equal(m.obstructed(eye,[target]),false);
});

test('摸牌与补张交接投影连续，重复快照不重播，落位与中断都恢复完整手牌',()=>{
  const mat=new MeshBasicMaterial();
  for(const [aspect,ev] of [[20/9,'draw'],[16/9,'bu_draw'],[4/3,'draw']]){
    const scene=new Scene(),model=buildWall(scene,mat,mat);
    const cam=new PerspectiveCamera(38,aspect,1,5000);
    cam.zoom=Math.min(1,aspect/1.67);cam.updateProjectionMatrix();
    cam.position.set(0,640,560);cam.lookAt(0,0,51);
    const view=new OrthographicCamera(-212,212,212/aspect,-212/aspect,.1,600);
    view.position.set(0,32,300);view.lookAt(0,0,0);
    const make=()=>{
      const obj=new Group();
      obj.add(new Group(),new Group());
      obj.position.set(144,view.bottom+20,0);obj.scale.setScalar(.8);
      return obj;
    };
    const tile=make(),wall={isTaken:i=>i<54};
    const carrier=scene.children[2].children[0];
    model.sync(wall,2,{ev,seat:0,slots:[53]},drawDuration,11);
    model.drawTo(0,tile,cam,view);
    assert.ok(!tile.visible&&carrier.visible&&model.drawing);
    model.advance(.571*drawDuration);
    assert.ok(tile.visible&&!carrier.visible);
    const screen=carrier.position.clone().project(cam);
    const received=tile.localToWorld(new Vector3(0,0,-4.8)).project(view);
    assert.ok(Math.hypot(screen.x-received.x,screen.y-received.y)<1e-6);
    const mid=tile.position.clone(),next=make();
    model.sync(wall,2,null,drawDuration,11);
    model.drawTo(0,next,cam,view);
    assert.ok(next.visible&&next.position.distanceTo(mid)<1e-6);
    model.advance(.4*drawDuration);
    assert.ok(next.position.distanceTo(make().position)<1e-6);
    model.setVisible(false);
    assert.ok(!model.active&&next.visible&&next.scale.equals(make().scale));
    assert.ok(next.quaternion.equals(make().quaternion)&&next.children[1].scale.x===1);
  }
});
test('三家摸牌时只显示一张，直到到达实际空位才交给手牌组',()=>{
  for(const seat of [1,2,3]){
    const scene=new Scene(),mat=new MeshBasicMaterial(),model=buildWall(scene,mat,mat);
    const tile=new Group(),carrier=scene.children[2].children[0];
    tile.position.set(330,18,-105);tile.rotation.set(.06,seat*Math.PI/2,0,'YXZ');
    model.sync({isTaken:i=>i<54},0,{ev:'draw',slots:[53],seat},drawDuration,11);
    model.drawTo(seat,tile);
    model.advance(.97*drawDuration);
    assert.ok(carrier.visible&&!tile.visible&&carrier.position.distanceTo(tile.position)<1e-6);
    assert.ok(carrier.quaternion.angleTo(tile.quaternion)<1e-6);
    model.advance(.04*drawDuration);
    assert.ok(!carrier.visible&&tile.visible&&!model.active);
  }
});
test('隐藏牌墙立即取消摸牌手，恢复手牌，重新勾选后才播放新动作',()=>{
  const scene=new Scene(),mat=new MeshBasicMaterial(),wall=buildWall(scene,mat,mat);
  const draw=()=>wall.sync({isTaken:()=>true},0,{ev:'draw',seat:0,slots:[22]});
  draw();
  const tile=new Group();
  wall.drawTo(0,tile);assert.equal(tile.visible,false);
  wall.setVisible(false);
  assert.equal(tile.visible,true);
  assert.equal(wall.active,false);
  assert.equal(scene.children[1].visible,false);
  for(const ev of ['draw','bu_draw','birds','reveal_gang']){
    wall.sync({isTaken:()=>true},0,{ev,seat:1,slots:[22]});
    assert.equal(wall.active,false);
  }
  wall.setVisible(true);draw();assert.equal(wall.active,true);
});

test('从庄家每人抓两墩，三圈后跳抓第一、第三墩上张，新旧牌谱分别还原',()=>{
  for(let dealer=0;dealer<4;dealer++){
    const slots=Array.from({length:4},()=>[]);
    for(let i=0;i<53;i++){
      const {seat,column}=openingPick(i,dealer);
      assert.equal(column,slots[seat].length);
      slots[seat].push(i);
    }
    for(let d=0;d<4;d++){
      const expected=[0,16,32].flatMap(i=>[0,1,2,3].map(j=>i+4*d+j));
      assert.deepEqual(slots[(dealer+d)%4],expected.concat(d?[48+d]:[48,52]));
    }
    for(const dealFour of [false,true]){
      const rules={dealHu:false,...(dealFour?{dealFour}: {})};
      const game=new Game({dealer,seed:516+dealer,rules});game.start();
      const wallTiles=game.wall.tiles;
      assert.equal(game.dealExtra,wallTiles[52]);
      assert.equal(game.wall.remaining(),55);
      const replay=replayAt({version:2,rules,originDealer:dealer,mySeat:0,wallTiles,rolls:[],actions:[]},0);
      for(let seat=0;seat<4;seat++){
        const idx=dealFour?slots[seat]:Array.from({length:13},(_,i)=>4*i+seat).concat(seat===dealer?[52]:[]);
        const hand=countsOf(idx.map(i=>wallTiles[i]));
        assert.deepEqual(openingTiles(game,seat),idx.map(i=>wallTiles[i]));
        assert.deepEqual(game.players[seat].hand,hand);
        assert.deepEqual(replay.players[seat].hand,hand);
      }
      assert.equal(game.wall.drawFront(),wallTiles[53]);
    }
  }
});

test('四个座位分别落手 4、8、12、13/14，牌背同步移除，不给观战者发牌序',()=>{
  const scene=new Scene(),mat=new MeshBasicMaterial(),display=buildWall(scene,mat,mat);
  const layer=scene.children[0].children[0];
  for(let dealer=0;dealer<4;dealer++){
    const game=new Game({dealer,seed:22+dealer,rules:{dealFour:true,dealHu:false}});game.start();
    const room={game,phase:'playing',actions:[],round:{dealUntil:Date.now()+3000},seats:[{},{},{},{}]};
    for(let me=0;me<4;me++){
      const hand=viewFor(room,me).dealTiles;
      assert.deepEqual(countsOf(hand),game.players[me].hand);
      assert.equal(viewFor(room,me,true).dealTiles,undefined);
      const offset=(me-dealer+4)%4;
      for(let i=0;i<4;i++){
        const batch=4*i+offset;
        const at=dealBeats[batch]+(batch<13?.155:.124);
        assert.equal(dealtCount(at-.001,me,dealer),i*4);
        const n=dealtCount(at,me,dealer);
        assert.equal(n,i<3?(i+1)*4:hand.length);
        display.present(1,at,me,1,dealer,()=>({x:0,z:200,ry:0}),n);
        assert.equal(layer.count,108-n);
      }
    }
    room.round.dealUntil=0;
    assert.equal(viewFor(room,0).dealTiles,undefined);
  }
});

test('发牌在本家槽位交接，整手守恒，稳定理牌且庄家第十四张留在右端',()=>{
  const scene=new Scene(),mat=new MeshBasicMaterial(),display=buildWall(scene,mat,mat);
  const layer=scene.children[0].children[0];
  for(const [w,h] of [[1280,576],[640,360],[2560,1440]]){
    const camera=new PerspectiveCamera(38,w/h,1,5000);
    camera.position.set(0,640,560);camera.lookAt(0,0,51);
    const handCam=new OrthographicCamera(-212,212,212*h/w,-212*h/w,.1,600);
    handCam.position.set(0,32,300);handCam.lookAt(0,0,0);
    const {scale,handAt}=localRow(w,10,0);
    for(let me=0;me<4;me++){
      const dealer=0,values=[7,20,2,1,2,26,4,16,3,5,23,15,2];
      if(me===dealer)values.push(0);
      const meshes=values.map((t,i)=>{
        const m=new Group();m.userData.t=t;
        m.position.set(handAt(i,i===13),handCam.bottom+19.5*scale+4,0);
        m.scale.setScalar(scale);return m;
      });
      const slots=dealLandings(meshes,camera,handCam);
      assert.ok(meshes.every(m=>!m.visible));
      const draw=(t,sort=0)=>display.present(1,t,me,1,dealer,()=>({x:0,z:200,ry:0}),
        dealtCount(t,me,dealer),slots,sort);
      for(let frame=0;frame<=120;frame++){
        const t=frame/120;
        draw(t);
        assert.equal(layer.count+meshes.filter(m=>m.visible).length,108);
        for(const m of meshes)assert.ok(m.position.toArray().every(Number.isFinite));
      }
      for(const [i,m] of meshes.entries())assert.ok(m.position.equals(slots[i].pos));
      draw(1,.5);
      assert.ok(meshes[0].position.y>slots[0].pos.y);
      draw(1,1);
      const sorted=meshes.slice(0,13).sort((a,b)=>a.position.x-b.position.x);
      assert.deepEqual(sorted,meshes.slice(0,13).sort((a,b)=>a.userData.t-b.userData.t));
      if(me===dealer)assert.ok(meshes[13].position.equals(slots[13].pos));
      assert.deepEqual(meshes.map(m=>m.userData.t),values);
    }
  }
});

test('洗牌不翻面，先动两墩四张，跳牌同时只提第 49 和 53 张',()=>{
  const scene=new Scene(),mat=new MeshBasicMaterial(),display=buildWall(scene,mat,mat);
  const layer=scene.children[0].children[0];
  display.wash(0);assert.equal(layer.count,108);
  display.wash(.5);assert.ok(layer.count>0&&layer.count<108);
  display.wash(1);assert.equal(layer.count,0);
  const draw=t=>display.present(1,t,2,1,3,()=>({x:0,z:200,ry:0}));
  draw(0);
  const y=i=>layer.instanceMatrix.array[i*16+13];
  const initial=Array.from({length:108},(_,i)=>y(i));
  const raised=()=>initial.flatMap((v,i)=>y(i)>v+1?[i]:[]);
  draw(.03);assert.deepEqual(raised(),[0,1,2,3]);
  draw(dealBeats[12]+.075);
  assert.deepEqual(raised().filter(i=>i>=48),[48,52]);
  display.setVisible(false);draw(.03);assert.equal(layer.count,4);
  display.reset();assert.equal(scene.children[0].visible,false);
});

test('升墙与发牌不改牌序，四个视角按真实庄家多发一张，跳过后正确还原',()=>{
  const scene=new Scene(),mat=new MeshBasicMaterial(),display=buildWall(scene,mat,mat);
  const layers=scene.children[0].children;
  for(let me=0;me<4;me++)for(let dealer=0;dealer<4;dealer++){
    const assigned=[[],[],[],[]],side=(dealer+1)%4;
    const seatSlot=(seat,col,n)=>{
      assigned[seat].push(col);
      assert.equal(n,seat===(dealer-me+4)%4?14:13);
      return {x:col*10,z:seat*80,ry:seat*Math.PI/2};
    };
    display.reset();
    for(const [rise,deal] of [[0,0],[.5,0],[1,0],[1,.47],[1,1]]){
      display.present(rise,deal,me,side,dealer,seatSlot);
      for(const layer of layers){
        assert.equal(layer.count,108);
        assert.ok(layer.instanceMatrix.array.every(Number.isFinite));
      }
    }
    for(let i=0;i<4;i++)assert.deepEqual(assigned[i],Array.from({length:(me+i)%4===dealer?14:13},(_,j)=>j));
    const standing=layers.map(m=>m.instanceMatrix.array.slice(53*16));
    const wall=new Wall([...Array(108).keys()]);
    for(let i=0;i<53;i++)wall.drawFront();
    display.reset();display.sync(wall,me+side);
    layers.forEach((layer,j)=>{
      assert.equal(layer.count,55);
      assert.ok(standing[j].every((v,k)=>Math.abs(layer.instanceMatrix.array[k]-v)<.001));
    });
  }
});

import {selfRevealRow} from '../js/river3d.js';
test('本家起手亮牌排在牌墙靠自己一侧，中途四喜继续避开弃牌',()=>{
  const wall={isTaken:()=>false};
  for(let side=0;side<4;side++)for(const n of [4,13,14]){
    const row=selfRevealRow(n,wall,side);
    assert.equal(row.length,n);
    for(const {x,z,yaw,size} of row){
      const u=x*Math.cos(yaw)-z*Math.sin(yaw),v=x*Math.sin(yaw)+z*Math.cos(yaw);
      assert.ok(size<=wallScale&&size>=wallScale*.72);
      if(n===4)assert.equal(size,wallScale);
      for(let i=0;i<108;i++){
        const s=slotPosition(i,side);
        const localX=s.p.x*Math.cos(yaw)-s.p.z*Math.sin(yaw);
        const localZ=s.p.x*Math.sin(yaw)+s.p.z*Math.cos(yaw);
        assert.ok(Math.abs(localX-u)>(s.edge%2?22.5:16.5)*wallScale+16.5*size||
            Math.abs(localZ-v)>(s.edge%2?16.5:22.5)*wallScale+22.5*size);
      }
      assert.ok(Math.abs(u)+16.5*size<212);
      if(n===4)assert.ok(v-22.5*size>66&&v+22.5*size<165);
      else {
        const front=Array.from({length:108},(_,i)=>slotPosition(i,side)).find(s=>s.edge===0);
        assert.ok(v-22.5*size>front.radius+22.5*wallScale);
      }
    }
  }
  const obstacle={x:0,z:113,scale:.8};
  const shifted=selfRevealRow(4,wall,0,[obstacle]);
  assert.equal(shifted.length,4);
  assert.ok(shifted.every(t=>Math.hypot(t.x,t.z-113)>40));
  assert.equal(selfRevealRow(14,null,0)[0].z,192);
});
