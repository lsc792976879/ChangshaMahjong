// 独立回环服务器，测试时不使用玩家的真实房间和日志目录。
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {mkdtempSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {Game} from '../client/js/game.js';
import {countsFrom} from '../client/js/rules.js';
import {tileCallMs} from '../client/js/callTiming.js';
import {advanceCareer,roundFacts,changesFor} from '../client/js/progression.js';
import {replayAt,rotateTable} from '../client/js/tableSession.js';
import {pickDiscard} from '../client/js/bots.js';
import {advice} from '../client/js/advice.js';
import {groupChiChoices} from '../client/js/chiPicker.js';
const port=18000+Math.floor(Math.random()*16000);
const root='http://127.0.0.1:'+port;
const logs=mkdtempSync(join(tmpdir(),'mj-sim-'));
const launch=()=>spawn(process.execPath,['--experimental-sqlite','server/mj_server.mjs','--host','127.0.0.1','--port',String(port),'--udp','0','--logs',logs],{windowsHide:true,stdio:['ignore','pipe','inherit']});
let proc=launch();
async function restart(){
  const exited=once(proc,'exit');proc.kill();await exited;
  proc=launch();await once(proc.stdout,'data',{signal:AbortSignal.timeout(7000)});
}
const post=async(t,token,extra={})=>(await fetch(root+'/api',{method:'POST',body:JSON.stringify({t,token,...extra}),signal:AbortSignal.timeout(6000)})).json();
async function stream(token){
  const ctrl=new AbortController(),res=await fetch(root+'/events?view=3d&token='+encodeURIComponent(token),{signal:ctrl.signal});
  const reader=res.body.pipeThrough(new TextDecoderStream()).getReader();
  let buffer='';
  return {close:()=>ctrl.abort(),async read(type){
    const timeout=setTimeout(()=>ctrl.abort(),5000);
    try{
      for(;;){
        const n=buffer.indexOf('\n\n');
        if(n<0){const {value,done}=await reader.read();assert.ok(!done);buffer+=value;continue;}
        const frame=buffer.slice(0,n);buffer=buffer.slice(n+2);
        if(!frame.startsWith('data:'))continue;
        const msg=JSON.parse(frame.slice(5));
        if(msg.t===type)return msg;
      }
    }finally{clearTimeout(timeout);}
  }};
}
try{
  await once(proc.stdout,'data',{signal:AbortSignal.timeout(7000)});
  const entry=await (await fetch(root+'/')).text();
  assert.match(entry,/id="web-progress"/);
  const {version,packs}=JSON.parse(entry.match(/const \{version,packs\}=(\{.*\});/)[1]);
  assert.ok(entry.includes('name="mj-build" content="0.5.'+version+'"'));
  const android=async ua=>(await fetch(root+'/',{headers:{'user-agent':ua}})).text();
  const pinned=await android('ChangshaMJ/128 MJHot/128');
  assert.ok(pinned.includes('window.MJPlayer.gameEntry()')&&!pinned.includes('bundle.js?build='));
  assert.ok((await android('ChangshaMJ/127')).includes('bundle.js?build='+version));
  const files=packs.flatMap(([,list])=>list);
  for(const file of ['game3d.html','bundle.js','css/home.css','js/render3d.js','js/micProcessor.js','assets/audio/river.mp3','assets/audio/calls/cs/0.mp3','assets/skins/riichi/tiles/0.svg']){
    assert.ok(files.some(([p])=>p===file),file);
  }
  const {createHash}=await import('node:crypto');
  for(const [hash,list] of packs){
    const response=await fetch(root+'/resources/'+hash);
    assert.equal(response.status,200);
    const raw=Buffer.from(await response.arrayBuffer());
    assert.equal(createHash('sha256').update(raw).digest('hex'),hash);
    assert.equal(raw.length,list.reduce((n,[,size])=>n+size,0));
  }
  for(const [file,size] of files.filter(([p])=>['bundle.js','css/home.css','assets/table/scene-122.webp','assets/table/friends-122.webp'].includes(p))){
    const asset=await fetch(root+'/'+file+'?build='+version);
    assert.equal(asset.status,200);
    assert.ok(asset.headers.get('cache-control').includes('immutable'));
    assert.equal((await asset.arrayBuffer()).byteLength,size);
  }
  console.log('WEB_RESOURCES_OK',files.length);
  const bg=(await (await fetch(root+'/',{headers:{'user-agent':'ChangshaMJ/122'}})).text()).match(/assets\/table\/river-[a-f0-9]{12}\.jpg/)[0];
  for(const file of [bg,'assets/table/pavilion.svg','css/app.css','bundle.js']){
    const res=await fetch(root+'/'+file);
    assert.equal(res.status,200);
    const cache=res.headers.get('cache-control');
    assert.ok(cache.includes(file===bg?'immutable':file.startsWith('assets/')?'max-age=86400':'no-cache'));
    const bytes=await res.arrayBuffer();
    if(file===bg)assert.ok(bytes.byteLength<450000);
    assert.equal((await fetch(root+'/'+file,{headers:{'If-None-Match':res.headers.get('etag')}})).status,304);
  }
  console.log('ART_CACHE_OK');
  for(const range of ['bytes=0-63','bytes=-64','bytes=2048-2111']){
    const music=await fetch(root+'/assets/audio/river.mp3',{headers:{range}});
    assert.equal(music.status,206);
    assert.equal(music.headers.get('content-type'),'audio/mpeg');
    assert.equal((await music.arrayBuffer()).byteLength,64);
  }
  // 新网页版房间强制按座位同步，四人老客户端的完整协议留给后续参考引擎比对。
  {
    const host=await post('create',null,{view:'3d',name:'测试房主',cfg:{seats:4}});
    const {code}=host.room;
    const aStream=await stream(host.token);
    await aStream.read('room');
    const lobby=await post('rooms');
    assert.deepEqual(lobby.rooms.map(r=>r.code),[code]);
    const club=(key,op,opts={},token)=>post('community',token,{key,op,...opts});
    const x=await club(null,'register',{name:'房主'}),y=await club(null,'register',{name:'访客'});
    const z=await club(null,'register',{name:'第三人'});
    assert.ok((await club(x.key,'request',{peer:y.id})).ok);
    assert.equal((await club(y.key,'list')).requests[0].id,x.id);
    assert.ok((await club(y.key,'accept',{peer:x.id})).ok);
    assert.equal((await club(x.key,'list')).friends[0].id,y.id);
    assert.ok((await club(x.key,'chat',{peer:y.id,text:'一起打牌'})).ok);
    assert.equal((await club(y.key,'read',{peer:x.id})).messages[0].text,'一起打牌');
    const group=(await club(x.key,'createGroup',{name:'牌友'})).created;
    assert.ok((await club(y.key,'joinGroup',{group})).ok);
    assert.ok((await club(y.key,'chat',{group,text:'来了'})).ok);
    assert.equal((await club(x.key,'read',{group})).messages[0].text,'来了');
    assert.equal((await club(z.key,'read',{group})).ok,false);
    assert.equal((await club(z.key,'chat',{peer:y.id,text:'消息'})).ok,false);
    assert.ok((await club(x.key,'invite',{code,group},host.token)).ok);
    assert.equal((await club(y.key,'read',{group})).messages.at(-1).roomCode,code);
    assert.ok((await club(x.key,'invite',{code,peer:y.id},host.token)).ok);
    assert.equal((await club(y.key,'read',{peer:x.id})).messages.at(-1).roomCode,code);
    assert.ok((await club(y.key,'leaveGroup',{group})).ok);
    assert.equal((await club(y.key,'read',{group})).ok,false);
    aStream.close();
    const player=await post('join',null,{code,name:'新房主'});
    assert.equal((await post('leave',host.token)).ok,true);
    const token=player.token;
    const first=await post('add_bot',token);
    assert.equal(first.botSeat,0);assert.ok(first.room.seats[1].host);
    assert.ok((await post('remove_bot',token,{seat:0})).ok);
    assert.equal((await post('add_bot',token,{seat:3})).botSeat,3);
    assert.equal((await post('add_bot',token,{seat:3})).ok,false);
    assert.equal((await post('add_bot',token,{seat:5})).ok,false);
    await post('ready',token,{ready:true});
    assert.equal((await post('add_bot',token,{seat:0})).room.phase,'waiting');
    assert.ok((await post('add_bot',token,{seat:2})).ok);
    assert.equal((await post('ready',token,{ready:false})).ok,false);
    const snap=await post('sync',token);
    assert.ok(!snap.round&&!snap.snapshot);
    assert.ok(snap.table.ended||snap.table.snapshot.seed===0);
    assert.ok(!(await post('join',token,{code})).round);
    assert.ok((await post('leave',token)).ok);
    assert.equal((await post('join',null,{code})).ok,false);
  }
  {
    const voters=await Promise.all(['一','二','三','四'].map(n=>post('community',null,{op:'account',name:'加局玩家'+n})));
    const a=await post('create',null,{key:voters[0].key,view:'3d',name:'甲',cfg:{seats:4,initialRounds:16,rules:{rounds:4}}});
    assert.equal(a.room.cfg.initialRounds,4);
    const tokens=[a.token],streams=[];
    try{
      for(const {key} of voters.slice(1))tokens.push((await post('join',null,{code:a.room.code,key})).token);
      for(const token of tokens){
        const events=await stream(token);
        streams.push(events);
        const msg=await events.read('room');
        assert.equal(msg.seats.filter(s=>s.ready).length,0);
      }
      assert.equal((await post('add_bot',tokens[1],{seat:0})).ok,false);
      for(const token of tokens.slice(0,3))assert.equal((await post('ready',token,{ready:true})).room.phase,'waiting');
      assert.equal((await post('ready',tokens[3],{ready:true})).ok,true);
      const tables=await Promise.all(streams.map(events=>events.read('table')));
      assert.ok(tables.every(t=>t.roundNo===1&&t.gameId&&t.gameId===tables[0].gameId));
      const feedback={key:voters[0].key,kind:'bug',request:'testing-client-001',message:'联机反馈测试',
        context:{page:'table',code:a.room.code,gameId:tables[0].gameId,step:0}};
      const ticket=await post('feedback',null,feedback);
      assert.ok(ticket.ok&&ticket.id,JSON.stringify(ticket));
      assert.equal((await post('feedback',null,feedback)).id,ticket.id);
      assert.equal((await post('ready',a.token,{ready:false})).ok,false);
      console.log('FOUR_READY_OK');
      assert.ok(tables.every(v=>!v.previous));
      assert.equal((await post('previous',a.token,{gameId:tables[0].gameId})).ok,false);
      let views=tables;
      const syncAll=()=>Promise.all(tokens.map(async token=>(await post('table',token)).table));
      async function playToSettlement(roundNo){
        let claimed=false,discardAt=0,windows=0;
        for(let n=0;n<250&&!views[0].ended;n++){
          const seat=views.findIndex(v=>v.choices.length);
          if(seat===-1&&views.every(v=>v.snapshot.phase==='CLAIM')){
            const {seq,snapshot}=views[0];
            assert.equal(snapshot.log.at(-1).ev,'discard');
            const early=await Promise.all(tokens.map(token=>post('act',token,{seq,roundNo,a:{op:'passClaims'}})));
            assert.ok(early.every(r=>!r.ok),'accepted pass during announcement');
            const deadline=Date.now()+3000;
            do{
              await new Promise(r=>setTimeout(r,50));
              views=await syncAll();
            }while(!views.some(v=>v.choices.length)&&Date.now()<deadline);
            assert.ok(views.some(v=>v.choices.length),'claim options did not resume');
            assert.ok(Date.now()-discardAt>=tileCallMs(snapshot.lastDiscard)-10,'buttons shown before announcement window');
            assert.ok(views.every(v=>v.seq===seq),'timer changed the action history');
            windows++;
            continue;
          }
          assert.notEqual(seat,-1);
          const {choices,snapshot,seq}=views[seat];
          if(snapshot.phase==='CLAIM')assert.ok(Date.now()-discardAt>=tileCallMs(snapshot.lastDiscard)-10,'early claim');
          const c=choices.find(c=>c.kind==='hu')||choices.find(c=>c.kind==='discard')||
            (!claimed&&choices.find(c=>['peng','chi'].includes(c.kind)))||choices.find(c=>c.kind==='pass')||choices[0];
          if(c.op==='doClaim')claimed=true;
          if(c.op==='discard')discardAt=Date.now();
          const args=c.op==='discard'?[pickDiscard(Game.fromSnapshot(snapshot),seat)]:c.args;
          const response=await post('act',tokens[seat],{a:{op:c.op,args},seq,roundNo});
          assert.ok(response.ok,JSON.stringify({response,seat,c,seq}));
          views=await syncAll();
        }
        assert.ok(views.every(v=>v.ended));
        console.log('CLAIM_WINDOW_OK',roundNo,windows);
      }
      for(let roundNo=1;roundNo<=3;roundNo++){
        if(roundNo!==1){
          const next=i=>post('next',tokens[i],{roundNo:roundNo-1});
          const first=await next(1),preview=first.room.continuation.preview;
          assert.ok(first.waiting&&preview.hand.length===27);
          const prior=views[0].snapshot;
          const wins=prior.log.filter(e=>e.ev==='win');
          const winnerCount=new Set(wins.map(e=>e.seat)).size;
          const dealer=winnerCount>1?wins[0].from:winnerCount===1?wins[0].seat:prior.dealer;
          assert.equal(preview.dealer,dealer);
          assert.deepEqual(Object.keys(preview).sort(),['dealTiles','dealer','extra','hand','wallSide']);
          assert.equal(preview.dealTiles.length,dealer===1?14:13);
          assert.deepEqual(countsFrom(preview.dealTiles),preview.hand);
          if(dealer===1)assert.equal(preview.dealTiles.at(-1),preview.extra);
          assert.equal((await post('table',tokens[0])).room.continuation.preview,undefined);
          assert.deepEqual((await next(1)).room.continuation.preview,preview);
          assert.ok((await next(0)).waiting);
          if(roundNo===2){
            streams.forEach(s=>s.close());streams.length=0;
            await restart();
            for(const token of tokens)streams.push(await stream(token));
            assert.deepEqual((await post('table',tokens[1])).room.continuation.preview,preview);
          }
          assert.ok((await next(3)).waiting);
          const waiting=await post('table',tokens[1]);
          assert.deepEqual(waiting.room.continuation.ready,[true,true,false,true]);
          assert.ok(waiting.table.ended);
          for(const a of [{op:'discard',args:[0]},{op:'doClaim',args:[1,'chi',[1,2,3]]},
            {op:'doClaim',args:[1,'peng',null]},{op:'declare',args:['an_gang',0,1]},
            {op:'declare',args:['kai_gang',0,1]},{op:'declare',args:['bu',0,1]},{op:'win',args:[1]}]){
            const blocked=await post('act',tokens[1],{roundNo:roundNo-1,seq:waiting.table.seq,a});
            assert.equal(blocked.ok,false);
            assert.equal(blocked.msg,'等待其他玩家确认上局结算');
          }
          const held=await syncAll();
          assert.ok(held.every(v=>v.ended&&!v.choices.length&&v.roundNo===roundNo-1&&v.seq===waiting.table.seq));
          assert.ok((await next(2)).ok);
          assert.equal((await next(1)).ok,false);
          views=await syncAll();
          assert.deepEqual(views[1].snapshot.players[1].hand,preview.hand);
          assert.equal(views[1].snapshot.dealExtra,preview.extra);
          assert.equal(views[1].snapshot.wallSide,preview.wallSide);
          assert.ok(views.every(v=>v.snapshot.dealer===dealer));
          assert.equal(views[1].snapshot.dealer,preview.dealer);
        }
        await playToSettlement(roundNo);
        const extras=await Promise.all(streams.map(s=>s.read('highlights')));
        assert.ok(extras.every(v=>v.gameId===views[0].gameId&&v.moments.length===4));
        views=await syncAll();
        for(const v of views)assert.deepEqual(v.moments,extras[0].moments);
      }
      for(const token of tokens)assert.ok((await post('next',token,{roundNo:3})).ok);
      const extended=await syncAll();
      assert.ok(extended.every(v=>v.roundNo===4&&v.snapshot.rules.rounds===4));
      assert.deepEqual(extended[0].scores,views[0].snapshot.players.map(p=>p.score));
      for(const [seat,v] of extended.entries()){
        assert.ok(v.previous&&!v.humanOnly&&!v.defense&&!v.moments);
        const {record}=await post('previous',tokens[seat],{gameId:v.gameId});
        assert.equal(record.mySeat,seat);
        assert.equal(record.roundNo,3);
        assert.equal(record.humanOnly,true);
        assert.deepEqual(record.moments,views[seat].moments);
        const result=replayAt(record,record.actions.length);
        assert.equal(result.phase,'SETTLE');
        assert.deepEqual(result.players.map(p=>p.score),record.total);
        assert.deepEqual(result.players[0].hand,views[seat].snapshot.players[seat].hand);
        assert.equal((await post('previous',tokens[seat],{gameId:tables[seat].gameId})).ok,false);
        assert.equal((await post('table',tokens[seat])).table.seq,v.seq);
      }
      const vote=(i,p)=>post('extend',tokens[i],{roundNo:4,...p});
      assert.ok((await vote(1,{apply:true})).ok);
      const until=(await post('table',tokens[1])).room.extension.until;
      assert.ok((await Promise.all([0,2].map(i=>vote(i,{apply:true})))).every(x=>x.ok));
      assert.equal((await post('next',a.token,{roundNo:4})).ok,false);
      streams.forEach(s=>s.close());streams.length=0;
      await restart();
      for(const token of tokens)streams.push(await stream(token));
      const pendingExtension=(await post('table',tokens[1])).room.extension;
      assert.equal(pendingExtension.proposer,1);
      assert.deepEqual([...pendingExtension.yes].sort(),[0,1,2]);
      assert.equal((await post('table',tokens[0])).room.cfg.rules.rounds,4);
      assert.ok((await vote(3,{until,agree:true})).ok);
      for(const [i,token] of tokens.entries()){
        const {room}=await post('table',token);
        assert.equal(room.cfg.rules.rounds,8);
        assert.deepEqual(room.extensionAwards?.ids??[],[]);
        const data=await post('history',null,{key:voters[i].key});
        assert.equal(data.history.length,3);
        const latest=data.history[0],key=voters[i].key;
        assert.equal(latest.endHand.hand.length,27);
        for(const saved of [false,true]){
          assert.equal((await post('pickReplay',null,{key,ts:latest.ts,saved})).ok,true);
          assert.equal((await post('history',null,{key})).history[0].highlighted,saved);
        }
        for(const id of ['ganben','stay']){
          assert.equal(data.career[id]??0,0);
        }
      }
      assert.equal((await vote(3,{until,agree:true})).ok,false);
      console.log('EXTEND_CONCURRENT_OK');
      // The last unconfirmed human explicitly leaves. Their robot replacement
      // is ready immediately, while merely disconnecting must not auto-confirm.
      views=await syncAll();
      assert.ok(views.every(v=>v.snapshot.rules.rounds===8));
      await playToSettlement(4);
      streams[0].close();
      for(const i of [1,2,3])assert.ok((await post('next',tokens[i],{roundNo:4})).waiting);
      const waiting=await post('table',tokens[2]);
      assert.equal(waiting.room.phase,'settle');
      assert.ok((await post('leave',tokens[0])).ok);
      const resumed=await post('table',tokens[2]);
      assert.equal(resumed.table.roundNo,5);
      assert.deepEqual(resumed.table.snapshot.players[2].hand,waiting.room.continuation.preview.hand);
      console.log('CONTINUE_PREVIEW_OK');
      console.log('PREVIOUS_OK');
      console.log('EXTEND_RESUME_OK');
      // Dissolve round five with three seated humans and one replacement bot.
      // Compare the settled records, not just the number of finished rounds.
      const histories=()=>Promise.all(voters.map(async({key})=>(await post('history',null,{key})).history));
      const settled=await histories();
      assert.ok(settled.every(h=>h.length===4));
      const dissolve=(i,data)=>post('dissolve',tokens[i],{createdAt:resumed.room.createdAt,roundNo:5,...data});
      assert.equal((await dissolve(1,{start:true})).dissolved,false);
      const pending=(await post('table',tokens[2])).room.dissolve;
      assert.deepEqual(pending.yes,[0,1]);
      const yes={until:pending.until,agree:true};
      assert.equal((await dissolve(3,yes)).dissolved,false);
      assert.equal((await dissolve(2,yes)).dissolved,true);
      assert.equal((await post('table',tokens[1])).ok,false);
      assert.deepEqual(await histories(),settled);
      console.log('DISSOLVE_PRESERVED_HISTORY_OK');
    }finally{
      streams.forEach(events=>events.close());
      for(const token of tokens)await post('leave',token);
    }
  }
  const user=await post('community',null,{op:'account',name:'服务器甲'});
  const other=await post('community',null,{op:'account',name:'服务器乙'});
  const tester=await post('community',null,{op:'account',name:'单机测试'});
  const solo=await post('create',null,{key:tester.key,solo:true,practice:'any',view:'3d',cfg:{seats:4}});
  const snap=await post('table',solo.token);
  assert.ok(snap.table);
  await restart();
  assert.deepEqual((await post('table',solo.token)).table,snap.table);
  const soloStream=await stream(solo.token);
  let lastSolo=-1;
  for(let i=0;i<200;i++){
    const v=await soloStream.read('table');
    if(v.flip){
      if(!v.flip.done&&v.flip.owner===0){
        await new Promise(resolve=>setTimeout(resolve,v.flip.ready+10));
        await post('flip',solo.token,{roundNo:1,seq:v.seq,move:'all'});
      }
      continue;
    }
    if(v.seq<=lastSolo&&!v.ended)continue;
    if(v.ended)break;
    const g=Game.fromSnapshot(v.snapshot);
    const c=v.choices.find(c=>c.kind==='hu')||v.choices.find(c=>c.kind==='discard')||v.choices[0];
    if(!c){
      if(v.snapshot.phase==='CLAIM')assert.equal(v.snapshot.log.at(-1).ev,'discard');
      else assert.notEqual(v.snapshot.current,0);
      continue;
    }
    lastSolo=v.seq; // 同一出牌先推牌河，播报间隔结束后再推同序号的选项。
    const a={op:c.op,args:c.op==='discard'?[pickDiscard(g,0)]:c.args};
    const response=await post('act',solo.token,{a,seq:v.seq,roundNo:1});
    assert.ok(response.ok,JSON.stringify({response,a,seq:v.seq}));
  }
  const result=await post('history',null,{key:tester.key});
  assert.equal(result.xp,0);
  assert.equal(result.history.length,1);
  assert.equal(result.history[0].practice,'any');
  const ts=result.history[0].ts;
  const recorded=(await post('record',null,{key:tester.key,ts})).record;
  assert.equal(replayAt(recorded,recorded.actions.length).phase,'SETTLE');
  assert.equal((await post('record',null,{key:user.key,ts})).ok,false);
  const autoNext=await post('next',solo.token,{roundNo:1});
  assert.ok(autoNext.ok&&!autoNext.waiting);
  assert.equal((await post('table',solo.token)).table.roundNo,2);
  soloStream.close();
  await post('leave',solo.token);
  const rounds=Number(process.argv[2]||4);
  const a=await post('create',null,{key:user.key,name:'甲',cfg:{seats:4,rules:{rounds}}});
  const b=await post('join',null,{key:other.key,code:a.room.code,name:'乙'});
  const tokens=[a.token,b.token];
  const awards=[new Map(),new Map()];
  for(let i=0;i<2;i++)assert.equal((await post('add_bot',a.token)).room.mySeat,0);
  await post('ready',b.token,{ready:true});
  const streams=await Promise.all(tokens.map(stream));
  let scores=[0,0,0,0],dealer=0,total=0,lows=[0,0,0,0];
  for(let r=1;r<=rounds;r++){
    assert.ok((await post(r===1?'start':'next',a.token,{roundNo:r-1})).ok);
    const sync=await post('sync',a.token);
    assert.equal(sync.round.dealer,dealer);
    assert.deepEqual(sync.round.scores,scores);
    const g=new Game(sync.round);g.start();g._replay=true;
    g.players.forEach((p,i)=>p.score+=scores[i]);
    let seq=0,steps=0;
    for(;;){
      assert.ok(++steps<350);
      let views=await Promise.all(streams.map(s=>s.read('table')));
      assert.equal(views[0].seq,views[1].seq);
      const state=await post('sync',a.token);
      while(seq<state.round.actions.length){
        const {op,args}=state.round.actions[seq++].a;g[op](...args);
      }
      assert.deepEqual(g.snapshot(),state.snapshot);
      for(let seat=0;seat<2;seat++){
        const v=views[seat], local=rotateTable(v.snapshot,seat);
        assert.equal(v.seq,seq);assert.equal(v.roundNo,r);
        assert.deepEqual(local.players[0].hand,g.players[seat].hand);
        assert.equal(local.current,(g.current-seat+4)%4);
        assert.equal(local.wall.remaining(),g.wall.remaining());
        assert.deepEqual(local.wall.taken,g.wall.taken);
        if(!v.ended){
          assert.equal(v.actions,undefined);
          assert.equal(v.snapshot.seed,0);
          assert.ok(v.snapshot.wall.piles.flat().every(t=>t===0));
          if(g.showdown)assert.deepEqual(local.players.map(p=>p.hand),g.players.map((_,j)=>g.players[(seat+j)%4].hand));
          else assert.ok(local.players.slice(1).every(p=>p.hand.slice(1).every(n=>n===0)));
          for(const e of local.log)if(['draw','bu_draw'].includes(e.ev)&&e.seat!==0)assert.equal(e.tile,undefined);
        }
        assert.deepEqual(local.paymentsFor(0),g.paymentsFor(seat));
      }
      if(steps===2){
        streams[1].close();streams[1]=await stream(b.token);
        const restored=await streams[1].read('table');
        assert.deepEqual(restored,views[1]);
        if(r===1){
          assert.equal((await post('social',a.token,{kind:'voice',index:8})).ok,false);
          assert.equal((await post('social',a.token,{kind:'sticker',image:'data:image/png;base64,WA=='})).ok,false);
          const image='data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=';
          assert.ok((await post('social',b.token,{kind:'sticker',image})).ok);
          assert.equal((await streams[0].read('social')).image,image);
          await streams[1].read('social');
          assert.ok((await post('social',a.token,{kind:'emoji',index:1})).ok);
          assert.equal((await streams[1].read('social')).index,1);
          await streams[0].read('social');
          await new Promise(resolve=>setTimeout(resolve,730));
          assert.equal((await post('social',a.token,{kind:'emoji',index:24})).ok,false);
          const shared=await post('community',null,{op:'shareSticker',key:user.key,image});
          const avatar=await post('community',null,{op:'avatar',key:user.key,image});
          assert.ok(shared.url&&avatar.avatar);
          for(const bad of [avatar.avatar,'/media/'+'0'.repeat(32),'https://invalid.example/asset']){
            assert.equal((await post('social',b.token,{kind:'sticker',image:bad})).ok,false);
          }
          assert.ok((await post('social',b.token,{kind:'sticker',image:shared.url})).ok);
          for(const stream of streams)assert.equal((await stream.read('social')).image,shared.url);
          const before=await post('sync',a.token);
          assert.ok((await post('social',a.token,{kind:'emoji',index:23,pack:'mood',duration:999999,url:'ignore'})).ok);
          for(const stream of streams){
            const event=await stream.read('social');
            assert.deepEqual([event.index,event.pack,event.duration,event.url],[23,'mood',undefined,undefined]);
          }
          const after=await post('sync',a.token);
          assert.deepEqual(after.round.actions,before.round.actions);
          assert.deepEqual(after.snapshot,before.snapshot);
          await new Promise(resolve=>setTimeout(resolve,730));
          for(const [to,index] of [[0,0],[4,0],[1,6],[1,4.5],[1,-1],[1.5,1]])
            assert.equal((await post('social',a.token,{kind:'gesture',to,index})).ok,false);
          assert.ok((await post('social',a.token,{kind:'gesture',to:1,index:5})).ok);
          for(const stream of streams){
            const m=await stream.read('social');
            assert.deepEqual([m.kind,m.seat,m.to,m.index],['gesture',0,1,5]);
          }
          assert.equal((await post('social',a.token,{kind:'gesture',to:1,index:2})).ok,false);
        }
      }
      if(views[0].ended){
        assert.equal(g.phase,'SETTLE');
        for(const [i,v] of views.entries()){
          assert.ok(v.matchId);
          assert.deepEqual(v.lows,views[0].lows);
          for(let j=0;j<4;j++)assert.ok(v.lows[j]<=lows[j]&&v.lows[j]<=g.players[j].score);
          assert.equal(v.reward.gain,Math.max(0,g.players[i].score-scores[i]));
          assert.deepEqual(v.reward.changes,[]);
          awards[i].set(v.matchId,v.reward);
        }
        lows=views[0].lows;
        scores=g.players.map(p=>p.score);
        assert.equal(scores.reduce((x,y)=>x+y),0);
        dealer=g.nextDealer;
        const record=JSON.parse(JSON.stringify({...state.round,version:2,rolls:views[1].rolls,wallTiles:views[1].snapshot.wall.piles.flat(),
          actions:views[1].actions,startScores:state.round.scores,mySeat:1,total:[...scores.slice(1),scores[0]]}));
        const end=replayAt(record,seq);
        assert.deepEqual(end.log,rotateTable(g.snapshot(),1).log);
        assert.ok(record.actions.every(it=>it.phase&&Array.isArray(it.responses)));
        assert.deepEqual(end.players[0].hand,g.players[1].hand);
        assert.equal(end.players[0].score,scores[1]);
        console.log('round',r,'actions',seq,'scores',scores);
        break;
      }
      const seat=views.findIndex(v=>v.choices.length);
      assert.ok(seat!==-1,'no prompt '+g.phase);
      const opts=views[seat].choices;
      const choice=opts.find(c=>c.kind==='hu')||opts.find(c=>c.kind==='kai_gang')||opts.find(c=>c.kind==='discard')||opts[0];
      let act;
      if(process.argv.includes('--assist')){
        const local=rotateTable(views[seat].snapshot,seat);
        const actions=groupChiChoices(opts.filter(c=>c.kind!=='discard'),()=>{}).map(({choice:c})=>
          ({...c,options:c.kind==='chi'?opts.filter(x=>x.kind==='chi'):null}));
        const top=advice(local,['fast','score','big'][(seat+r)%3],opts.some(c=>c.kind==='discard'),actions)[0];
        assert.ok(top);
        act=top.kind==='discard'?{op:'discard',args:[top.tile]}:{op:top.choice.op,args:top.choice.args};
      }else act={op:choice.op,args:choice.op==='discard'?[pickDiscard(g,seat)]:choice.args};
      const out=await post('act',tokens[seat],{roundNo:r,seq,a:act});
      assert.ok(out.ok,JSON.stringify([out,g.phase,act]));
      if(steps===1)assert.equal((await post('act',tokens[seat],{roundNo:r,seq:-1,a:act})).ok,false);
      total++;
    }
  }
  assert.equal((await post('next',a.token,{roundNo:rounds})).ok,false);
  streams.forEach(s=>s.close());
  await restart();
  for(const [seat,u] of [user,other].entries()){
    const data=await post('history',null,{key:u.key});
    assert.equal(data.history.length,rounds);
    assert.ok(data.history[0].seriesId);
    assert.equal(new Set(data.history.map(r=>r.seriesId)).size,1);
    for(const entry of data.history)assert.equal(entry.total.reduce((sum,n)=>sum+n,0),0);
    assert.equal(data.xp,data.history.reduce((n,r)=>n+Math.max(0,r.scores[0]),0));
    let career={xp:0};
    assert.equal(awards[seat].size,rounds);
    for(const summary of data.history.slice().reverse()){
      const {record}=await post('record',null,{key:u.key,ts:summary.ts});
      assert.equal(summary.humanOnly,false);assert.deepEqual(summary.facts,{});
      assert.deepEqual(roundFacts(record),summary.facts);
      const updated=advanceCareer(career,record);
      const reward=awards[seat].get(summary.matchId);
      assert.deepEqual(reward.changes,changesFor(career,updated));
      assert.equal(reward.xp,updated.xp);
      career=updated;
    }
    assert.deepEqual(career,data.career);
    const rec=(await post('record',null,{key:u.key,ts:data.history[0].ts})).record;
    assert.equal(rec.mySeat,seat);
    const end=replayAt(rec,rec.actions.length);
    assert.deepEqual(end.players.map(p=>p.score),rec.total);
    assert.equal((await post('record',null,{ts:rec.ts})).ok,false);
  }
  console.log('ONLINE_OK',rounds,'rounds',total,'human actions');
}finally{proc.kill();}
