import fs from 'node:fs';
import path from 'node:path';
import {createHash,randomBytes,randomInt,scrypt,timingSafeEqual} from 'node:crypto';
import {promisify} from 'node:util';
const derive=promisify(scrypt);

// 浏览器持有私有凭证，公开编号仅用于查找好友。只向群成员或聊天双方返回消息。
export function communityService(dir,rooms,tokenRoom,media){
  const file=path.join(dir,'community.json');
  const db=fs.existsSync(file)?JSON.parse(fs.readFileSync(file,'utf8')):{users:{},groups:{},dialogs:{}};
  const users=db.users,groups=db.groups;
  const nickKey=name=>String(name??'').normalize('NFKC').trim().toLowerCase();
  const named=name=>Object.values(users).find(v=>v.name&&nickKey(v.name)===nickKey(name));
  const seen=new Map(),keys=new Map(),codes=new Map();
  for(const u of Object.values(users)){
    // 只恢复最后一个在线会话。设备授权仅用于显式登录，不能直接访问牌局。
    if(u.devices?.length){
      delete u.key;
      u.devices=u.devices.slice(-1);
      const [d]=u.devices;
      if(d.until>Date.now())keys.set(d.key,u);
    }else if(u.key)keys.set(u.key,u);
  }
  const browserId=value=>typeof value==='string'&&/^[a-f0-9]{32}$/.test(value)?value:undefined;
  const fingerprint=proof=>createHash('sha256').update(proof).digest('hex');
  // 给升级前仍在线的设备补发独立授权。机器标识、昵称和旧会话都不能用来顶号。
  const upgrade=(u,key)=>{
    const session=u.devices?.find(s=>s.key===key)??(key===u.key?u:null);
    if(!session||session.grant)return;
    const proof=randomBytes(32).toString('hex'),prev=u.grants;
    session.grant=fingerprint(proof);
    u.grants=[...(prev||[]),session.grant];
    try{persist();}catch(error){delete session.grant;u.grants=prev;throw error;}
    return proof;
  };
  const issue=(u,device,knownGrant)=>{
    const key=randomBytes(32).toString('hex');
    // 仅在新凭证落盘后切断原设备，发码、验证失败和写盘失败均不影响旧端。
    const previous=u.devices,legacy=u.key,prevGrants=u.grants;
    const deviceGrant=knownGrant?undefined:randomBytes(32).toString('hex');
    const grant=knownGrant||fingerprint(deviceGrant);
    if(deviceGrant)u.grants=[...(prevGrants||[]),grant];
    delete u.key;
    u.devices=[{key,until:Date.now()+90*86400000,grant,browser:browserId(device)}];
    try{persist();}catch(error){
      u.devices=previous;u.grants=prevGrants;
      if(legacy)u.key=legacy;
      throw error;
    }
    if(legacy)keys.delete(legacy);
    for(const d of previous||[])keys.delete(d.key);
    for(const [code,e] of codes)if(e.user===u)codes.delete(code);
    keys.set(key,u);
    return {ok:true,key,deviceGrant,...info(u)};
  };
  const revoke=(u,key)=>{
    keys.delete(key);
    if(u.key===key)delete u.key;
    u.devices=(u.devices||[]).filter(d=>d.key!==key);
  };
  const valid=key=>{
    const u=keys.get(key);
    return u&&(u.key===key||u.devices?.some(d=>d.key===key&&d.until>Date.now()))?u:null;
  };
  // 重置后仍保存旧牌谱，不能把旧玩家的编号分给新用户。
  const retired=new Set(db.retiredIds||[]);
  const idFor=map=>{let id;do{id=String(randomInt(100000,1000000));}while(map[id]||(map===users&&retired.has(id)));return id;};
  const persist=()=>{
    fs.mkdirSync(dir,{recursive:true});
    fs.writeFileSync(file+'.tmp',JSON.stringify(db),{mode:0o600});
    fs.renameSync(file+'.tmp',file);
  };
  const fail=msg=>{throw new Error(msg);};
  const clean=(v,n)=>String(v??'').trim().slice(0,n);
  const info=u=>({id:u.id,name:u.name,avatar:u.avatar,online:Date.now()-(seen.get(u.id)||0)<45000});
  const pair=(a,b)=>[a,b].sort().join('-');
  const account=async body=>{
    const {op,key}=body,u=valid(key);
    const credentials=async (password, salt)=>{
      if(typeof password!=='string'||password.length<10||password.length>128)fail('密码需为 10 至 128 位');
      return derive(password,Buffer.from(salt,'hex'),32,{N:32768,r:8,p:2,maxmem:64*1024*1024});
    };
    if(op==='signup'){
      const name=typeof body.name==='string'?body.name.trim():'';
      if(!nickKey(name)||name.length>10||/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/.test(name))fail('请填写 1 至 10 个字的昵称');
      if(named(name))fail('昵称已被使用，换一个昵称或使用原设备的登录码');
      const id=idFor(users);
      const avatar=body.image?media.save(id,'avatar',body.image):Number.isInteger(body.avatar)&&body.avatar>=0&&body.avatar<32?body.avatar:0;
      return issue(users[id]={id,name,avatar,friends:[],pending:[],nicknameId:true},body.browser);
    }
    if(op==='login'){
      const target=/^\d{6}$/.test(body.id)?users[body.id]:null;
      const saved=target?.password;
      const check=await credentials(body.password,saved?.salt||randomBytes(16).toString('hex'));
      if(!saved||saved!==target.password||!timingSafeEqual(check,Buffer.from(saved.hash,'hex')))fail('编号或密码不正确');
      return issue(target,body.browser);
    }
    if(op==='reenter'){
      const name=typeof body.name==='string'?nickKey(body.name):'';
      const target=name&&named(name);
      const grant=typeof body.proof==='string'&&/^[0-9a-f]{64}$/.test(body.proof)?fingerprint(body.proof):null;
      if(!target||!grant||!target.grants?.includes(grant))fail('请在已登录设备生成登录码，重新授权本机');
      return issue(target,body.browser,grant);
    }
    if(op==='redeem'){
      const name=typeof body.name==='string'?nickKey(body.name):'';
      const entry=codes.get(name);
      const invalid='昵称或登录码有误，请检查或重新生成';
      if(!entry||entry.until<=Date.now()||valid(entry.key)!==entry.user||nickKey(entry.user.name)!==name)fail(invalid);
      if(typeof body.code!=='string'||body.code!==entry.code){
        if(++entry.errors>=3)codes.delete(name);
        fail(invalid);
      }
      return issue(entry.user,body.browser);
    }
    if(!u)fail('登录已失效，请从已登录的设备获取登录码');
    if(op==='code'){
      const name=nickKey(u.name);
      const previous=codes.get(name)?.code;
      for(const [id,e] of codes)if(e.user===u||e.until<=Date.now())codes.delete(id);
      let code;
      do{code=String(randomInt(10000)).padStart(4,'0');}while(code===previous);
      codes.set(name,{user:u,key,code,errors:0,until:Date.now()+300000});
      return {ok:true,code,name:u.name,deviceGrant:body.rememberDevice===true?upgrade(u,key):undefined};
    }
    if(op==='password'){
      if(u.phoneIndex||u.nicknameId)fail('请使用一次性登录码');
      const prev=u.password;
      if(prev){
        const hash=await credentials(body.current,prev.salt);
        if(!timingSafeEqual(hash,Buffer.from(prev.hash,'hex')))fail('原密码不正确');
      }
      const salt=randomBytes(16).toString('hex');
      const hash=(await credentials(body.password,salt)).toString('hex');
      if(valid(key)!==u||prev!==u.password)fail('请重新登录');
      u.password={salt,hash};
      const keep=u.devices?.find(s=>s.key===key)?.grant||u.grant;
      u.grants=keep?[keep]:[];
      for(const [k,v] of keys)if(v===u&&k!==key)revoke(u,k);
      for(const [c,e] of codes)if(e.user===u)codes.delete(c);
      persist();return {ok:true};
    }
    if(op==='logout'){
      const grant=u.devices?.find(s=>s.key===key)?.grant||(u.key===key?u.grant:null);
      u.grants=(u.grants||[]).filter(x=>x!==grant);
      revoke(u,key);persist();return {ok:true};
    }
    if(op==='status')return {ok:true,...info(u),bound:!!u.password};
    fail('未知账号操作');
  };
  const community=body=>{
    const {op,key}=body;
    let u=valid(key);
    if(op==='register'||op==='account'){
      if(key&&!u)return {ok:false,expired:true,msg:'登录已过期，请重新登录'};
      // 活跃设备按月续期，避免免密玩家在注册 90 天后突然失去账号。
      const device=op==='account'&&key&&u?.devices?.find(d=>d.key===key);
      if(device&&device.until<Date.now()+60*86400000){
        device.until=Date.now()+90*86400000;
        persist();
      }
      if(!u){
        const id=idFor(users);
        u=users[id]={id,key:randomBytes(24).toString('hex'),friends:[],pending:[]};
        keys.set(u.key,u);
      }
      if(op==='account'&&browserId(body.browser)){
        const session=u.devices?.find(d=>d.key===key);
        if(session&&!session.browser){session.browser=body.browser;persist();}
      }
      const name=clean(body.name,12)||'牌友',avatar=Number.isInteger(body.avatar)&&body.avatar>=0&&body.avatar<32?body.avatar:
        media?.owns(u.id,body.avatar)?body.avatar:u.avatar??0;
      if(!u.name||op==='register'&&(u.name!==name||u.avatar!==avatar)){
        if(u.name&&u.name!==name&&(u.nicknameId||named(name)&&named(name)!==u))fail('请在设置中切换昵称');
        Object.assign(u,{name,avatar});persist();
      }
      seen.set(u.id,Date.now());
      const deviceGrant=op==='account'&&key&&body.rememberDevice===true?upgrade(u,key):undefined;
      return {ok:true,key:key||u.key,deviceGrant,...info(u)};
    }
    if(!u)return {ok:false,expired:true,msg:'请重新进入大厅'};
    seen.set(u.id,Date.now());
    if(op==='avatar'){
      u.avatar=media.save(u.id,'avatar',body.image);persist();
      return {ok:true,avatar:u.avatar};
    }
    if(op==='shareSticker')return {ok:true,url:media.save(u.id,'sticker',body.image)};
    if(op==='stickers')return {ok:true,items:media.list(u.id)};
    if(op==='deleteSticker'){
      if(!media.remove(u.id,body.url))fail('只能删除自己的表情');
      return {ok:true};
    }
    if(op==='watchPreference'){u.watch=body.allow===true;persist();return {ok:true};}
    if(op==='me')return {ok:true,...info(u),watch:u.watch!==false};
    const peer=op==='request'&&body.nickname?named(body.nickname):/^\d{6}$/.test(body.peer)?users[body.peer]:null;
    const group=/^\d{6}$/.test(body.group)?groups[body.group]:null;
    const mine=g=>g&&g.members.includes(u.id);
    const friend=v=>v&&u.friends.includes(v.id);
    let changed=false,created;
    if(op==='request'){
      if(!peer||peer===u)fail('请检查好友昵称');
      if(friend(peer))fail('已是好友');
      if(!peer.pending.includes(u.id))peer.pending.push(u.id);
      changed=true;
    }else if(op==='accept'||op==='decline'){
      if(!peer||!u.pending.includes(peer.id))fail('申请已处理');
      u.pending=u.pending.filter(i=>i!==peer.id);
      if(op==='accept'){
        peer.pending=peer.pending.filter(i=>i!==u.id);
        if(!friend(peer)){u.friends.push(peer.id);peer.friends.push(u.id);}
      }
      changed=true;
    }else if(op==='remove'){
      if(!friend(peer))fail('好友不存在');
      peer.friends=peer.friends.filter(i=>i!==u.id);u.friends=u.friends.filter(i=>i!==peer.id);changed=true;
    }else if(op==='createGroup'){
      const name=clean(body.name,18);if(!name)fail('请输入群名');
      created=idFor(groups);groups[created]={id:created,name,owner:u.id,members:[u.id],messages:[]};changed=true;
    }else if(op==='joinGroup'){
      if(!group)fail('没有找到这个群');
      if(!mine(group)){group.members.push(u.id);changed=true;}
    }else if(op==='leaveGroup'){
      if(!mine(group))fail('未加入此群');
      group.members=group.members.filter(i=>i!==u.id);
      if(!group.members.length)delete groups[group.id];
      else if(group.owner===u.id)group.owner=group.members[0];
      changed=true;
    }else if(op==='chat'||op==='invite'||op==='read'){
      const isGroup=!!body.group;
      if(!(isGroup?mine(group):friend(peer)))fail('无法访问此会话');
      const messages=isGroup?group.messages:(db.dialogs[pair(u.id,peer.id)]??=[]);
      if(op!=='read'){
        let text=clean(body.text,240),roomCode;
        if(op==='invite'){
          const known=tokenRoom.get(body.token),room=rooms.get(body.code);
          const seat=room&&known?.code===room.code?room.seats[known.seat]:null;
          const host=seat?.host&&(!seat.uid||seat.uid===u.id)||room?.watchers?.get(u.id)?.host;
          if(!room||!host||room.phase!=='waiting')fail('请由房主在开局前邀请');
          roomCode=room.code;text='邀请你加入房间 '+roomCode;
          if(!isGroup&&room.seats.some(s=>s?.uid===peer.id))fail('对方已在房间');
          const i=messages.findIndex(m=>m.from===u.id&&m.roomCode===roomCode&&m.time>=(room.createdAt||0));
          if(i>=0)messages.splice(i,1);
        }
        if(!text)fail('请输入消息');
        messages.push({from:u.id,name:u.name,avatar:u.avatar,text,roomCode,time:Date.now()});
        if(messages.length>100)messages.shift();
        persist();
      }
      return {ok:true,messages:messages.map(m=>{
        const room=m.roomCode&&rooms.get(m.roomCode);
        const status=!m.roomCode?undefined:!room||m.time<room.createdAt?'房间已结束':
          room.seats.some(s=>s?.uid===u.id)?'已在房间':room.phase!=='waiting'?'已开局':
          room.seats.every(Boolean)?'房间已满':'';
        return {...m,avatar:users[m.from]?.avatar??m.avatar,roomStatus:status};
      })};
    }else if(op!=='list')fail('未知操作');
    if(changed)persist();
    return {ok:true,id:u.id,created,friends:u.friends.map(id=>info(users[id])),
      requests:u.pending.map(id=>info(users[id])),
      groups:Object.values(groups).filter(mine).map(g=>({id:g.id,name:g.name,count:g.members.length,owner:g.owner}))};
  };
  community.account=account;
  // 与房间分开保存，续局对局数的修改不能写回下次建房参数。
  community.roomPreset=(uid,cfg)=>{
    const user=users[uid];
    if(!user)throw Error('请先登录');
    if(!cfg)return user.roomPreset&&structuredClone(user.roomPreset);
    const saved=user.roomPreset;
    const next={hidden:!!cfg.hidden,rules:{...cfg.rules}};
    if(JSON.stringify(saved)===JSON.stringify(next))return;
    user.roomPreset=next;
    try{persist();}catch(e){user.roomPreset=saved;throw e;}
  };
  community.generation=db.generation;
  return community;
}
