import {test} from 'node:test';
import assert from 'node:assert/strict';
import {confirmsHandTap} from '../js/handPick.js';

test('二次按同张允许慢点，长按、取消、换牌、滑回原牌不出',()=>{
  const mesh={},hold={mesh,previous:mesh,start:2000};
  for(const ms of [120,199,200,280,350])assert.ok(confirmsHandTap(hold,2000+ms));
  for(const ms of [-1,360,550])assert.equal(confirmsHandTap(hold,2000+ms),false);
  for(const extra of [{drag:true},{cancelled:true},{previous:null},{previous:{}}]){
    assert.equal(confirmsHandTap({...hold,...extra},2100),false);
  }
  assert.equal(confirmsHandTap(null,2100),false);
});
