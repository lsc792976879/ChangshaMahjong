import test from 'node:test';
import assert from 'node:assert/strict';
import * as T from '../js/vendor/three.module.js';
import {RoundedBoxGeometry} from '../js/vendor/RoundedBoxGeometry.js';
import {pickHandTile,slideHandTile} from '../js/handPick.js';

test('滑选经过重复牌、抬牌原位和摸牌间隙，边缘抖动不反复切牌',()=>{
  const [a,b,c]=[0,28,70].map(x=>({position:{x},visible:true,userData:{t:1}}));
  const pick=(x,from)=>slideHandTile([a,b,c],x,from,3);
  assert.equal(pick(15,a),a);
  assert.equal(pick(16,a),b);
  assert.equal(pick(13,b),b);
  assert.equal(pick(52,b),c);
  assert.equal(pick(0,c),a);
  c.visible=false;
  assert.equal(pick(68,b),b);
});

const cam = new T.OrthographicCamera(-212,212,120,-120,.1,600);
cam.position.set(0,32,300);
cam.lookAt(0,0,0);
cam.updateMatrixWorld();
const geometry = new RoundedBoxGeometry(27.8,37,15,5,2.35);
const lift = 11.5;
for (const scale of [.45,.7,.94]) {
  test('同点确认、抬起区域、相邻同牌和空白，缩放 '+scale,()=>{
    const tiles=[0,1].map(i=>{
      const tile=new T.Mesh(geometry,new T.MeshBasicMaterial());
      tile.scale.setScalar(scale);
      tile.position.set(28*i*scale,-92,0);
      tile.userData.t=4;
      return tile;
    });
    const [a,b]=tiles;
    const ray=new T.Raycaster();
    function point(x,y){
      ray.setFromCamera(new T.Vector3(x*scale,-92+y,7.5*scale).project(cam),cam);
    }
    for(const y of [-17,-14,-8,0,12,17]){
      point(0,y*scale);
      const origin=ray.ray.origin.clone();
      assert.equal(pickHandTile(ray,tiles,null,lift),a);
      a.position.y+=lift;
      assert.equal(pickHandTile(ray,tiles,a,lift),a);
      if(y===-17)assert.equal(ray.intersectObjects(tiles,false).length,0);
      assert.deepEqual(ray.ray.origin,origin);
      a.position.y-=lift;
    }
    a.position.y+=lift;
    point(0,lift+14*scale);
    assert.equal(pickHandTile(ray,tiles,a,lift),a);
    point(28,-16*scale);
    assert.equal(pickHandTile(ray,tiles,a,lift),b);
    point(0,-21*scale);
    assert.equal(pickHandTile(ray,tiles,a,lift),null);
    point(0,-17*scale);
    assert.equal(pickHandTile(ray,[b],a,lift),null);
    assert.equal(pickHandTile(ray,tiles,null,lift),null);
  });
}
