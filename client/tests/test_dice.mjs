import {test} from 'node:test';
import assert from 'node:assert/strict';
import {simulateRoll,initialDice,upperFace,FLOOR,LID,SIDE,WELL,HZ} from '../js/dicePhysics.js';
import {buildMachine} from '../js/diceMachine.js';
import {Scene,Raycaster,Vector3} from '../js/vendor/three.module.js';

test('开杠的36种骰点都朝上，骰子不穿出转盘且落稳',()=>{
  let poses=initialDice();
  for(let n=0;n<36;n++){
    const target=[n%6+1,Math.floor(n/6)+1];
    const frames=simulateRoll(poses,target,()=>n/36);
    // 从相邻帧的实际角位移核对高速段，不依赖配置的电机倍率。
    const a=frames[60].rot, b=frames[61].rot;
    const speed=2*HZ*Math.acos(Math.abs(a.x*b.x+a.y*b.y+a.z*b.z+a.w*b.w));
    assert.ok(speed>=89 && speed<=126);
    poses=frames.at(-1).dice;
    assert.deepEqual(poses.map(d=>upperFace(d.q)),target);
    assert.ok(poses.every(d=>Math.abs(d.p.y-FLOOR-SIDE/2)<.1));
    for(const frame of frames){
      for(const {p} of frame.dice){
        assert.ok(Math.hypot(p.x,p.z)<WELL);
        assert.ok(p.y>FLOOR && p.y<LID);
      }
    }
  }
});
test('连续点击不覆盖摇骰结果，试摇可重置',()=>{
  const m=buildMachine(new Scene());
  m.start([3,5]);m.start([1,2]);
  for(let i=0;i<300;i++)m.advance(.016);
  assert.equal(m.running,false);
  assert.deepEqual(m.values,[3,5]);
  m.start();m.reset();
  assert.equal(m.running,false);
});

test('两颗骰子的六面点孔清晰分隔，孔心低于骰面',()=>{
  const {lift}=buildMachine(new Scene());
  lift.traverse(node=>assert.ok(!node.isPointLight,'骰盘不能用点光源照到散牌'));
  lift.updateMatrixWorld(true);
  const dice=lift.children.filter(m=>m.children.length===6 && m.isMesh);
  assert.equal(dice.length,2);
  for(const die of dice)die.children.forEach((face,i)=>{
    const pips=face.children.filter(m=>m.geometry.type==='CircleGeometry');
    assert.equal(pips.length,i+1);
    for(const pip of pips){
      const radius=pip.geometry.parameters.radius;
      assert.ok(radius>=SIDE*.11);
      for(const other of pips)if(other!==pip)assert.ok(pip.position.distanceTo(other.position)>2*radius);
      const center=pip.getWorldPosition(new Vector3());
      const normal=face.getWorldDirection(new Vector3());
      const ray=new Raycaster(center.addScaledVector(normal,SIDE),normal.negate());
      const [hit]=ray.intersectObject(die,true);
      assert.equal(hit.object===pip,true);
      assert.ok(hit.distance>SIDE);
    }
  });
});

