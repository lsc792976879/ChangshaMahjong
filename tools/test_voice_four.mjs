// 只在本机用四个虚拟座位发送合成数据，不申请麦克风、不访问线上房间。
import {createServer} from 'node:http';
import {once} from 'node:events';
import {setTimeout as delay} from 'node:timers/promises';
import assert from 'node:assert/strict';
import WebSocket from '../server/vendor/ws/wrapper.mjs';
import {attachVoice} from '../server/voice.mjs';
const server=createServer(), seats=Array.from({length:4},(_,i)=>({token:'demo'+i,uid:i+1,online:true}));
const room={code:'mock',privateTable:true,round:1,seats,streams:new Map(seats.map(s=>[s.token,{key:s.uid+''}]))};
attachVoice(server,{rooms:new Map([[room.code,room]]),tokenRoom:new Map(seats.map((s,seat)=>[s.token,{code:room.code,seat}])),community:({key})=>({ok:true,id:+key})});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const clients=[],times=[],sentAt=[],frames=250;
try{
 for(const s of seats){
  const ws=new WebSocket('ws://127.0.0.1:'+server.address().port+'/voice',{headers:{Host:'localhost',Origin:'https://localhost','X-Forwarded-Proto':'https'}});
  clients.push(ws);
  await once(ws,'open');
  ws.send(JSON.stringify({key:String(s.uid),token:s.token}));
  assert.equal(String((await once(ws,'message'))[0]),'ready');
  const counts=[0,0,0,0];
  ws.on('message',data=>{
   assert.equal(data.length,481);
   assert.notEqual(data[0],s.uid-1);
   assert.equal(data.readUInt16BE(1),counts[data[0]]++);
   times.push(performance.now()-sentAt[data.readUInt16BE(1)]);
  });
 }
 for(let i=0;i<frames;i++){
  const bytes=Buffer.alloc(480);bytes.writeUInt16BE(i);
  sentAt.push(performance.now());
  for(const ws of clients)ws.send(bytes);
  await delay(40);
 }
 await delay(250);
 times.sort((a,b)=>a-b);
 console.log('loopback frames',times.length,'p95 ms',times[Math.floor(times.length*.95)]?.toFixed(2),'max ms',times.at(-1)?.toFixed(2));
 assert.equal(times.length,4*3*frames);
}finally{for(const ws of clients)ws.terminate();server.close();}
