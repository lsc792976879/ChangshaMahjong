import assert from 'node:assert/strict';
import {windAngle} from '../js/wall3d.js';

// Tight packing allows intersecting circumscribed circles. Test the actual
// oriented tile footprints on the four separating axes of each pair.
function radius(p,a){
  return p.scale*(16.5*Math.abs(Math.cos(a-p.yaw))+22.5*Math.abs(Math.sin(a-p.yaw)));
}
export function checkFootprints(list,cleared=false){
  for(const [i,p] of list.entries()){
    const x=Math.abs(p.x*Math.cos(windAngle)-p.z*Math.sin(windAngle));
    const z=Math.abs(p.z*Math.cos(windAngle)+p.x*Math.sin(windAngle));
    const w=radius(p,windAngle),h=radius(p,windAngle+Math.PI/2);
    assert.ok(x+w<=160&&z+h<=160);
    if(cleared){
      const u=p.x*Math.cos(p.yaw)-p.z*Math.sin(p.yaw);
      const v=p.x*Math.sin(p.yaw)+p.z*Math.cos(p.yaw);
      assert.ok(Math.hypot(Math.max(0,Math.abs(u)-16.5*p.scale),Math.max(0,Math.abs(v)-22.5*p.scale))>=44);
    }
    for(const q of list.slice(0,i)){
      const separate=[p.yaw,q.yaw,p.yaw+Math.PI/2,q.yaw+Math.PI/2].some(a=>
        Math.abs((p.x-q.x)*Math.cos(a)-(p.z-q.z)*Math.sin(a))>=radius(p,a)+radius(q,a));
      assert.ok(separate,'重叠 '+p.key+' / '+q.key);
    }
  }
}
