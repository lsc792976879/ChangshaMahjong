import {permit} from './transport.mjs';

// 战绩归属由 archive.access 按登录账号校验，离桌后仍可读写。
export const isArchiveRequest=t=>['history','record','legacy','pickReplay'].includes(t);

export function webAccess({community,rooms,tokenRoom}){
  return async function authorize(body,{external,local,ip,protectedMode}){
    const {t,op,key,token}=body;
    const me=key&&community({op:'me',key});
    const reject=msg=>{throw Error(msg);};
    if(t==='auth'){
      if(!local&&!external) reject('账号登录请使用公网 HTTPS 或电脑本机入口');
      if(!permit('auth:'+ip,25))reject('操作太频繁，请稍后再试');
      if(op==='redeem'&&!permit('transfer:'+ip,6))reject('请稍后再试');
      if(['login','redeem','reenter','password','signup'].includes(op)&&(!permit('check:'+ip,12)||!permit('total',75)))reject('请稍后再试');
      const result=await community.account(body);
      if(['logout','password','login','redeem','reenter'].includes(op)){
        for(const room of rooms.values())for(const stream of room.streams.values()){
          if(stream.key&&!community({op:'me',key:stream.key}).ok)stream.end();
        }
      }
      return result;
    }
    if(t==='legacy'&&!local)reject('仅限本机操作');
    if(!protectedMode)return;
    if(!permit('api:'+ip,900))reject('操作太频繁，请稍后再试');
    if(t==='community'&&op==='watchPreference')reject('请在牌桌设置中修改');
    if(t==='community'&&op==='account'&&!key){
      if(external)reject('请先设置昵称');
      if(!permit('new:'+ip,16))reject('请稍后再注册');
      return;
    }
    if(!me?.ok)return {ok:false,expired:true,msg:'登录已过期，请重新登录'};
    if(t==='community'&&['shareSticker','avatar'].includes(op)&&!permit('media:'+me.id,30))reject('请稍后上传');
    if(t==='feedback')return;
    if(isArchiveRequest(t)||t==='audienceBot'||t==='watch'||t==='blessings'||t==='community'||t==='rooms')return;
    if(t==='resumeList'){
      const list=[];
      for(const r of rooms.values()){
        if(!r.privateTable)continue;
        const seat=r.seats.find(s=>s?.uid===me.id&&!s.bot);
        if(seat)list.push({code:r.code,solo:r.solo,practice:r.cfg.practice,phase:r.phase,round:r.round?.roundNo,online:r.streams.has(seat.token)});
      }
      return {ok:true,list};
    }
    if(t==='resumeSeat'){
      const r=rooms.get(body.code);
      const s=r?.seats.find(s=>s?.uid===me.id&&!s.bot);
      if(!r?.privateTable||!s)reject('没有找到原座位');
      if(r.streams.has(s.token))reject('请先关闭另一台设备的牌桌，稍后再试');
      return {ok:true,token:s.token};
    }
    if(t==='roomRules')return; // 在座和观战房主均由房间校验权限
    if(t==='create'){
      if(body.view!=='3d'||body.cfg?.seats!==4)reject('请使用四人房间');
      if(!permit('room:'+me.id,16))reject('开房过于频繁');
      if([...rooms.values()].filter(r=>r.seats.some(s=>s?.uid===me.id&&!s.bot)||r.watchers?.get(me.id)?.host).length>=12)reject('请先退出未结束的房间');
      return;
    }
    if(t==='join'&&!token){
      if(!permit('join:'+me.id,25))reject('请稍后再试');
      const room=rooms.get(String(body.code));
      if(!room?.privateTable||room.solo)reject('房间不存在');
      return;
    }
    const known=tokenRoom.get(token);
    const room=rooms.get(known?.code);
    if(!room?.privateTable||room.seats[known.seat]?.uid!==me.id||t==='join'&&room.code!==body.code)
      reject('请重新进入房间');
  };
}
