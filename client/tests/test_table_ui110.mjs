import test from 'node:test';
import assert from 'node:assert/strict';
import {orderedActions,groupChiChoices} from '../js/chiPicker.js';
import {showTableAwards} from '../js/progression.js';
import {advice} from '../js/advice.js';
import {Game} from '../js/game.js';

test('人机、混合、退桌补位、缺座及观战都不显示亮点或奖杯',()=>{
 const seats=['甲','乙','丙','丁'].map(name=>({name,bot:false}));
 assert.ok(showTableAwards({seats},true));
 assert.equal(showTableAwards({seats},false),false);
 assert.equal(showTableAwards({seats},undefined),false);
 assert.equal(showTableAwards({seats},true,'off'),false);
 assert.equal(showTableAwards({seats,observing:true},true),false);
 assert.equal(showTableAwards({seats,solo:true},true),false);
 for(let mask=1;mask<16;mask++){
   const mixed=seats.map((s,i)=>({...s,bot:!!(mask&(1<<i))}));
   assert.equal(showTableAwards({seats:mixed},true),false);
 }
 seats[2]=null;
 assert.equal(showTableAwards({seats},true),false);
});
test('按钮按四喜、胡、杠、补、碰、吃、过排列，同类牌序与点击动作保持一致',()=>{
 const input=['chi','bu','pass','peng','kai_gang','an_gang','hu','kai_gang'].map((kind,i)=>({kind,tile:i,tiles:[0,1,2]}));
 const sent=[];
 const buttons=groupChiChoices(input,c=>sent.push(c)).map(({choice,onClick})=>({...choice,onClick}));
 const output=orderedActions(buttons);
 assert.deepEqual(output.map(x=>x.kind),['an_gang','hu','kai_gang','kai_gang','bu','peng','chi','pass']);
 assert.equal(buttons[0].kind,'chi');
 output[0].onClick();output[1].onClick();output[3].onClick();output[5].onClick();output[7].onClick();
 assert.deepEqual(sent,[input[5],input[6],input[7],input[3],input[2]]);
 assert.deepEqual(orderedActions([{kind:'chi'},{kind:'peng'}]).map(x=>x.kind),['peng','chi']);
});
test('推荐百分比与代打使用显示后的索引，锁定按钮不可被选中',()=>{
 const g=new Game({seed:8});g.start();
 const items=orderedActions([{kind:'pass'},{kind:'bu',blocked:true},{kind:'an_gang'},{kind:'hu'}]);
 for(const style of ['fast','score','big']){
   const plan=advice(g,style,false,items);
   assert.equal(items[plan[0].index].kind,'hu');
   assert.ok(plan.every(c=>items[c.index].kind===c.kind&&!items[c.index].blocked));
   assert.equal(plan.reduce((n,x)=>n+x.percent,0),100);
 }
});
