import test from 'node:test';
import assert from 'node:assert/strict';
import {dissolveVote,voting} from '../../server/dissolve.mjs';
import {pollChannel} from '../../server/transport.mjs';

const base={createdAt:50,roundNo:1},start={...base,start:true};
const room=()=>({privateTable:true,createdAt:50,phase:'playing',round:{roundNo:1},
  seats:[{host:true},{online:false,auto:true},{bot:true},{bot:true}]});
test('解散须在座真人全票，机器人自动同意，断线托管不视为机器人',()=>{
 const r=room();
 for(const i of [null,2,3,4])assert.equal(dissolveVote(r,i,start).ok,false);
 assert.equal(dissolveVote(r,0,{...start,roundNo:2}).ok,false);
 assert.equal(dissolveVote(r,0,{...start,createdAt:0}).ok,false);
 assert.equal(dissolveVote(r,0,start,100).dissolved,false);
 assert.deepEqual(r.dissolve.yes,[0,2,3]);
 assert.equal(r.dissolve.until,60100);
 assert.equal(dissolveVote(r,1,start,200).ok,false);
 assert.equal(dissolveVote(r,1,{...base,until:60099,agree:true},300).ok,false);
 const agree={...base,until:60100,agree:true};
 assert.equal(dissolveVote(r,0,agree,400).dissolved,false);
 assert.equal(dissolveVote(r,1,agree,60099).dissolved,true);
 assert.equal(dissolveVote(r,1,agree,60100).ok,false);
});
test('撤回、拒绝及超时保留牌局，翻牌计时顺延，不能和加局同时投票',()=>{
 for(const [seat,agree,at,status] of [[0,false,120,'cancelled'],[1,false,515,'declined'],[1,true,60100,'timeout']]){
   const r=room();r.pending={kind:'FLIP',ready:150,at:3500};
   r.round.extension={status:'pending'};
   assert.equal(dissolveVote(r,0,start,100).ok,false);
   delete r.round.extension;
   dissolveVote(r,0,start,100);
   assert.equal(dissolveVote(r,seat,{...base,until:60100,agree},at).dissolved,false);
   assert.equal(r.dissolve.status,status);assert.equal(voting(r),false);
   assert.equal(r.pending.at,at+3400);assert.equal(r.pending.ready,at+50);
 }
});
test('一人三机或仅有房主在座时确认即通过',()=>{
 const r=room();r.seats[1]={bot:true};
 assert.equal(dissolveVote(r,0,start).dissolved,true);
 const waiting={...room(),phase:'waiting',round:null,seats:[{},null,null,null]};
 assert.equal(dissolveVote(waiting,0,{...start,roundNo:0}).dissolved,true);
});
test('关闭房间时仍向正在等待的长轮询送达解散通知',async()=>{
 const ch=pollChannel({streams:new Map()},0,'t','k',()=>{},()=>{});
 const waiting=ch.read();
 ch.write('data: '+JSON.stringify({t:'dissolved'})+'\n\n');
 ch.end();
 assert.deepEqual((await waiting).events,[{t:'dissolved'}]);
});
