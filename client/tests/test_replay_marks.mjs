import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {replayFocusTiles,describeStep,replayAt,replayMoments,replayStart,highlightStep} from '../js/tableSession.js';

test('高光停在关键动作前，普通回放从头开始，指定步数优先',()=>{
 const rec=JSON.parse(readFileSync(new URL('../assets/sample.json',import.meta.url),'utf8'));
 const original=JSON.stringify(rec);
 const marks=replayMoments(rec),n=rec.actions.length;
 const start=s=>replayStart(n,marks,new URLSearchParams(s));
 assert.equal(start(''),0);
 assert.equal(start('highlight=1'),n-1);
 assert.equal(start('highlight=1&step=0'),0);
 assert.equal(start('highlight=1&step=2'),2);
 assert.equal(start('step=9000'),n);
 assert.equal(start('step=-8'),0);
 assert.equal(start('step=x'),0);
 assert.equal(marks.at(-1).label,'接炮');
 assert.equal(replayAt(rec,n-1).phase,'CLAIM');
 assert.equal(replayAt(rec,n).phase,'SETTLE');
 assert.equal(JSON.stringify(rec),original);
});

test('支持嵌套的联机动作、抢补、接力杠、开杠后多响和座位零',()=>{
 const collect=actions=>replayMoments({actions:actions.map(([op,...args])=>({a:{op,args}}))});
 const marks=collect([['declare','an_gang',3,2],['declare','bu',3,2],['resolveRobbing',0]]);
 assert.deepEqual(marks.map(m=>m.label),['中途四喜','补张','抢补']);
 assert.equal(highlightStep(marks),2);
 assert.deepEqual(collect([['declare','kai_gang'],['resolveRobbing',null],['doRevealClaim',1,'continue_gang',5],['doRevealOwnerWin',3]]).map(m=>m.label),['开杠','续杠','杠上花']);
 for(const [ids,title] of [[[0],'接炮'],[[2,1],'一炮双响'],[[2,1,3],'一炮三响']]){
   assert.equal(collect([['doMultiWin',ids]])[0].label,title);
 }
 assert.equal(collect([['doRevealWin',[{seat:0,tile:8}]]])[0].label,'杠上炮');
 assert.equal(collect([['win',0]])[0].label,'自摸');
 assert.equal(collect([['seaTake']])[0].label,'海底');
});
test('荒庄优先看最近的特殊操作，普通牌局仍可回看收尾',()=>{
 const s=actions=>highlightStep(replayMoments({actions}));
 assert.equal(s([]),0);
 assert.equal(s([{op:'discard'},{op:'passClaims'}]),1);
 assert.equal(s([{op:'discard'},{op:'doClaim',args:[2,'gang']},{op:'seaPass'}]),1);
});

test('旧版亮墩胡牌可按阶段定位，缺失参数时仍可打开回放控件',()=>{
 const rec={actions:[{stage:'owner_hu',a:{op:'doRevealClaim',args:[0,'hu',1]}},
   {stage:'other_hu',op:'doRevealClaim',args:[1,'hu',3]},
   {op:'declare',args:null},{op:'doMultiWin',args:[1]}]};
 assert.deepEqual(replayMoments(rec).map(m=>m.label),['杠上花','杠上炮','接炮']);
 assert.equal(describeStep(rec,3),'动作记录不完整');
 assert.equal(describeStep(rec,4),'胡牌记录不完整');
});


test('回放标记从原始动作读取牌号，多响去重，缺失牌号不能猜',()=>{
 const tiles=(...actions)=>replayFocusTiles({actions:actions.map(([op,...args])=>({a:{op,args}}))},actions.length);
 assert.deepEqual(tiles(['discard',0],['doMultiWin',[0,2]]),[0]);
 assert.deepEqual(tiles(['declare','bu',16],['resolveRobbing',0]),[16]);
 assert.deepEqual(tiles(['doRevealClaim',3,'continue_gang',14]),[14]);
 assert.deepEqual(tiles(['doRevealWin',[{tile:0},{tile:0},{tile:26},{tile:32}]]),[0,26]);
 assert.deepEqual(tiles(['win',2]),[]);
 assert.deepEqual(tiles(['doClaim',1,'hu']),[]);
});

