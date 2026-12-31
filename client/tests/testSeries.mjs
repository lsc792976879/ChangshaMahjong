import {test} from 'node:test';
import assert from 'node:assert/strict';
import {groupSeries} from '../js/store.js';

const round=(roundNo,seriesId,points=5)=>({
  seriesId,roundNo,mode:'online',code:'1234',names:['A','B'],scores:[points,-points],
  total:[5*roundNo,-5*roundNo],limit:roundNo<=2?2:4
});
test('按场展示延长局，分数只累加一次，收藏仍指向原始单局',()=>{
  const pick={...round(2,'A'),highlighted:true};
  const history=[round(1,'B'),round(4,'A',-3),round(3,'A'),pick,round(1,'A')];
  const snapshot=JSON.stringify(history);
  const groups=groupSeries(history);
  assert.deepEqual(groups.map(s=>s.score),[5,12]);
  assert.equal(groups[1].limit,4);
  assert.deepEqual(groups[1].games.map(r=>r.roundNo),[1,2,3,4]);
  assert.equal(groups[1].games[1],pick);
  assert.equal(JSON.stringify(history),snapshot);
});
test('旧房间需同房同座、局序与总分连续，缺局和同房重开都分开',()=>{
  const rows=[round(1),round(3),round(2),round(1),round(4),round(2),round(1)];
  assert.deepEqual(groupSeries(rows).map(s=>s.games.length),[1,3,1,2]);
  for(const change of [{code:'5678'},{total:[0,0]},{names:['C','B']},{mode:'solo'},{legacy:true}]){
    assert.equal(groupSeries([round(2),{...round(1),...change}]).length,2);
  }
});
