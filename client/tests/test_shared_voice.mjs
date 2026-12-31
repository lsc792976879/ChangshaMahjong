import test from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {once} from 'node:events';
import WebSocket from '../../server/vendor/ws/wrapper.mjs';
import {attachVoice} from '../../server/voice.mjs';

test('同桌准备、开局和观战双向收听，旁观者离开即停止转发',{timeout:6000},async()=>{
  const server=createServer(),sockets=[];
  const seat={uid:1,online:true,token:'seat'};
  const room={code:'1234',createdAt:100,privateTable:true,phase:'waiting',round:0,
    seats:[seat,null,null,null],watchers:new Map([[2,{name:'观众'}]]),streams:new Map([['seat',{key:'1'}]])};
  attachVoice(server,{rooms:new Map([[room.code,room]]),tokenRoom:new Map([['seat',{seat:0,code:room.code}]]),
    community:({key})=>({ok:true,id:Number(key)})});
  server.listen(0,'127.0.0.1');await once(server,'listening');
  async function connect(key,auth,reject=false){
    const ws=new WebSocket('ws://127.0.0.1:'+server.address().port+'/voice',{headers:{
      Host:'localhost',Origin:'https://localhost','X-Forwarded-Proto':'https'}});
    sockets.push(ws);await once(ws,'open');
    ws.send(JSON.stringify({key,shared:true,...auth}));
    if(reject){assert.equal((await once(ws,'close'))[0],4003);return;}
    assert.equal(String((await once(ws,'message'))[0]),'ready');
    ws.on('message',(data,binary)=>{if(binary)ws.emit('voice-frame',data);});
    return ws;
  }
  async function send(from,to,slot){
    from.send(Buffer.alloc(480,42));
    const [frame]=await once(to,'voice-frame');
    assert.equal(frame.length,481);assert.equal(frame[0],slot);assert.equal(frame[1],42);
  }
  try{
    const watch={code:room.code,createdAt:room.createdAt};
    const a=await connect('1',{token:seat.token}),b=await connect('2',{watch});
    await connect('3',{watch},true);
    await connect('2',{watch:{...watch,createdAt:99}},true);
    await send(a,b,0);await send(b,a,4);
    room.phase='playing';room.round=1;
    await send(a,b,0);await send(b,a,4);
    room.watchers.clear();b.send(Buffer.alloc(480));
    assert.equal((await once(b,'close'))[0],4010);
  }finally{for(const ws of sockets)ws.terminate();server.close();}
});
