import {test} from 'node:test';
import assert from 'node:assert/strict';
import {badges,careerRank,levelFor,XP_STEP,ACHIEVEMENTS_VISIBLE} from '../js/progression.js';

test('称号与等级节点同步，最高等级不虚构下一档，经验值独立',()=>{
  const levels=[1,2,5,10,20,30,50,100];
  for(const [i,n] of levels.entries()){
    const xp=(n-1)*XP_STEP,rank=careerRank(levelFor(xp).level);
    assert.equal(rank.target,levels[i+1]);
    assert.equal(badges({xp}).find(b=>b.id==='level').title,rank.name);
    if(i)assert.equal(careerRank(levelFor(xp-1).level).next,rank.name);
  }
  assert.equal(careerRank(168).name,'长沙雀圣');
  assert.equal(badges({xp:12800,awardXP:0}).find(b=>b.id==='level').title,'麻将菜鸟');
  assert.equal(ACHIEVEMENTS_VISIBLE,false);
});
