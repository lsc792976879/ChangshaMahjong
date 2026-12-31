import {WebSocketServer} from './vendor/ws/wrapper.mjs';

// Each binary packet is 40 ms of mono G.711 µ-law at 12 kHz.
// Authenticate in the first frame so account and seat tokens never enter URLs.
export function attachVoice(server,{rooms,tokenRoom,community}){
  const hub=new WebSocketServer({noServer:true,maxPayload:1024,perMessageDeflate:false});
  const peers=new Map();
  server.on('upgrade',(req,socket,head)=>{
    if(req.url!=='/voice'||req.headers['x-forwarded-proto']!=='https'||
       req.headers.origin!=='https://'+req.headers.host||hub.clients.size>=128)return socket.destroy();
    hub.handleUpgrade(req,socket,head,ws=>hub.emit('connection',ws));
  });
  function member(p){
    if(rooms.get(p.room.code)!==p.room||peers.get(p.id)!==p)return false;
    if(p.watching)return p.room.watchers?.has(p.uid)&&!p.room.seats.some(s=>s?.uid===p.uid);
    const s=p.room.seats[p.seat];
    return s?.online&&!s.bot&&s.token===p.token&&s.uid===p.uid&&p.room.streams.get(p.token)?.key===p.key;
  }
  function roster(room){
    const audience=[...peers.values()].filter(p=>p.room===room&&p.watching&&member(p));
    for(const p of peers.values()){
      if(p.room!==room||!p.shared||p.ws.readyState!==1||!member(p))continue;
      p.ws.send(JSON.stringify({listeners:audience.filter(v=>v!==p).map(v=>[v.seat,room.watchers.get(v.uid).name])}));
    }
  }
  hub.on('connection',ws=>{
    let peer,alive=true,credit=8,last=Date.now();
    const deadline=setTimeout(()=>ws.terminate(),6000);
    ws.on('error',()=>ws.terminate());
    ws.on('pong',()=>alive=true);
    const ping=setInterval(()=>{
      if(!alive||!peer||!member(peer)||!community({op:'me',key:peer.key}).ok)return ws.terminate();
      alive=false;ws.ping();
    },12000);
    ws.on('close',()=>{
      clearTimeout(deadline);clearInterval(ping);
      if(peer&&peers.get(peer.id)===peer){
        peers.delete(peer.id);
        if(peer.watching)roster(peer.room);
      }
    });
    ws.on('message',(data,binary)=>{
      if(!peer){
        let auth;
        try{if(!binary)auth=JSON.parse(data.toString());}catch{}
        const {key,token,watch,shared}=auth||{};
        const known=tokenRoom.get(token),room=rooms.get(watch?.code??known?.code);
        const user=typeof key==='string'&&community({op:'me',key});
        if(!user?.ok||!room?.privateTable||(!room.round&&room.phase!=='waiting')||room.solo)return ws.close(4003);
        const id=JSON.stringify([room.code,room.createdAt,user.id]);
        let seat=known?.seat;
        if(watch){
          if(shared!==true||token||!Number.isSafeInteger(watch.createdAt)||watch.createdAt!==room.createdAt||
             !room.watchers?.has(user.id)||room.seats.some(s=>s?.uid===user.id))return ws.close(4003);
          const occupied=new Set([...peers.values()].filter(p=>p.room===room&&p.id!==id&&p.watching&&member(p)).map(p=>p.seat));
          seat=4;while(occupied.has(seat))seat++;
          if(seat>=36)return ws.close(4003);
        }else{
          const s=room.seats[seat];
          if(!s||s.bot||s.token!==token||s.uid!==user.id)return ws.close(4003);
          if(!s.online||room.streams.get(token)?.key!==key)return ws.close(4010);
        }
        clearTimeout(deadline);
        const old=peers.get(id);
        old?.ws.close(4009);
        peer={ws,room,token,key,id,seat,uid:user.id,watching:!!watch,shared:shared===true};
        peers.set(id,peer);ws.send('ready');
        if(peer.shared||old?.watching)roster(room);
        return;
      }
      const now=Date.now();
      credit=Math.min(12,credit+(now-last)*.026);last=now;
      if(!binary||data.length!==480)return ws.close(4003);
      if(!member(peer))return ws.close(4010);
      if(--credit<0)return ws.close(4008);
      const frame=Buffer.concat([Buffer.from([peer.seat]),data]);
      for(const to of peers.values()){
        if((to.watching||peer.watching)&&!(to.shared&&peer.shared))continue;
        if(to!==peer&&to.room===peer.room&&member(to)&&to.ws.readyState===1&&to.ws.bufferedAmount<4096)
          to.ws.send(frame);
      }
    });
  });
}
