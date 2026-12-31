// HTTPS 通道使用一次只挂一个请求的长轮询。每次都检查当前设备和座位。
export function pollChannel(room,seat,token,key,initial,disconnect){
  let queue=[],waiting,timeout,idle,closed=false;
  function drain(){
    if(!waiting)return;
    clearTimeout(timeout);
    const done=waiting;waiting=null;
    done(closed?{ok:false,msg:'连接已切换'}:{ok:true,events:queue.filter(m=>m.t!=='handPeek'||!m.until||m.until>Date.now())});
    queue=[];
  }
  const channel={table3d:true,key,
    write(data){
      if(closed)return;
      const event=JSON.parse(data.slice(6));
      if(event.t==='room'||event.t==='table')queue=queue.filter(m=>m.t!==event.t);
      queue.push(event);
      if(queue.length>32)queue.splice(queue.findIndex(m=>m.t==='social'),1);
      queueMicrotask(drain);
    },
    end(){
      if(closed)return;
      // A room deletion ends the stream immediately. Deliver its terminal
      // event before reporting the disconnection to a waiting long poll.
      if(queue.some(m=>m.t==='dissolved'))drain();
      closed=true;clearTimeout(idle);drain();disconnect();
    },
    read(){
      if(waiting)drain();
      clearTimeout(idle);
      idle=setTimeout(()=>channel.end(),28000);
      return new Promise(resolve=>{
        waiting=resolve;
        if(queue.length)drain();
        else timeout=setTimeout(drain,12000);
      });
    }
  };
  const old=room.streams.get(token);
  room.streams.set(token,channel);
  old?.end();
  initial(channel);
  return channel;
}

const requests=new Map();
export function permit(bucket,max){
  const now=Date.now();
  let item=requests.get(bucket);
  if(!item||item.until<=now){
    if(requests.size>4096){
      for(const [k,v] of requests)if(v.until<=now)requests.delete(k);
      if(requests.size>4096)return false;
    }
    item={until:now+60000,count:0};requests.set(bucket,item);
  }
  return ++item.count<=max;
}
