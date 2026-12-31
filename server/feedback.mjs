import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {permit} from './transport.mjs';

// 仅用于工单分流，不授予登录、查阅或管理玩家数据的权限。
const priorityAccount='846334';
const kinds=new Set(['bug','overlap','audio','ui','other']);
const states=new Set(['new','working','review','approval','more','fixed','duplicate','closed']);
const fail=msg=>({ok:false,msg});

export function feedbackQueue(dir,{rooms,records}={}){
  // Separate database: no game snapshots, messages or account keys in tickets.
  const db=new DatabaseSync(join(dir,'feedback.sqlite'));
  db.exec(`PRAGMA journal_mode=WAL;PRAGMA busy_timeout=100;
    CREATE TABLE IF NOT EXISTS tickets(
      id INTEGER PRIMARY KEY,uid TEXT NOT NULL,request TEXT NOT NULL,kind TEXT NOT NULL,
      message TEXT NOT NULL,context TEXT NOT NULL,created INTEGER NOT NULL,
      status TEXT NOT NULL DEFAULT 'new',updated INTEGER NOT NULL,note TEXT NOT NULL DEFAULT '',
      UNIQUE(uid,request));
    CREATE INDEX IF NOT EXISTS pending_feedback ON tickets(status,id);
    CREATE TABLE IF NOT EXISTS changes(ticket INTEGER,at INTEGER,status TEXT,note TEXT);`);
  const find=db.prepare('SELECT id,kind,message FROM tickets WHERE uid=? AND request=?');
  const add=db.prepare('INSERT INTO tickets(uid,request,kind,message,context,created,updated) VALUES(?,?,?,?,?,?,?)');
  function reference(uid,c){
    if(!c||c.page==='home')return {page:'home'};
    if(c.page==='lobby')return {page:'lobby'};
    // 离线牌桌没有服务器局号，只记录本机上报的场次与步数。
    if(c.page==='offline'&&typeof c.localId==='string'&&/^local-\d{13}$/.test(c.localId)
        &&Number.isSafeInteger(c.roundNo)&&c.roundNo>0&&c.roundNo<=100000)
      return {page:'offline',localId:c.localId,reportedRound:c.roundNo,step:step(c.step,10000)};
    if(c.page==='sample')return {page:'sample'};
    if(c.page==='replay'&&Number.isSafeInteger(c.ts)){
      const rec=records.feedbackRef(uid,null,c.ts);
      if(rec)return {page:'replay',...rec,step:step(c.step,rec.steps)};
      return null;
    }
    if(typeof c.code!=='string'||!/^\d{4}$/.test(c.code))return null;
    const room=rooms.get(c.code);
    const seat=room?.seats.findIndex(s=>s&&!s.bot&&s.uid===uid)??-1;
    if(c.page==='waiting')return seat>=0?{page:'waiting',code:c.code}:null;
    if(c.page!=='table')return null;
    const round=room?.round;
    if(round&&room.watchers?.has(uid)&&c.observing&&c.roundNo===round.roundNo)
      return {page:'watch',code:c.code,gameId:round.id,roundNo:round.roundNo,step:step(c.step,room.actions.length)};
    if(typeof c.gameId!=='string'||!c.gameId||c.gameId.length>64)return null;
    if(round&&round.id===c.gameId&&seat>=0&&round.users[seat]===uid)
      return {page:'table',code:c.code,gameId:round.id,roundNo:round.roundNo,seat,
        step:step(c.step,room.actions.length),mode:room.solo?'solo':'online',bots:room.seats.filter(s=>s?.bot).length};
    // A player may finish typing after the table has advanced or closed.
    const rec=records.feedbackRef(uid,c.gameId,null);
    return rec?{page:'table',...rec,step:step(c.step,rec.steps)}:null;
  }
  function step(n,max){return Number.isSafeInteger(n)&&n>=0&&n<=max?n:null;}
  function submit(uid,b){
    if(!uid)return fail('请先登录');
    if(b.feedbackOwner!=null&&b.feedbackOwner!==uid)return fail('请切回提交反馈的账号');
    const {request,kind}=b;
    const message=typeof b.message==='string'?b.message.trim():'';
    if(!kinds.has(kind)||!message||message.length>500||typeof request!=='string'||!/^[a-zA-Z0-9_-]{12,64}$/.test(request))
      return fail('请选择类型并填写 1 至 500 字');
    const prior=find.get(uid,request);
    if(prior)return prior.message===message&&prior.kind===kind?{ok:true,id:prior.id}:fail('请重新提交');
    if(!permit('feedback:'+uid,8))return fail('提交太频繁，请稍后重试');
    let context=reference(uid,b.context);
    // 房间解散后可能没有牌谱，只接受为未核实的反馈，不将客户端自报局号关联到其他牌局。
    if(!context&&b.queued===true&&b.feedbackOwner===uid){
      context={page:'unverified'};
      if(/^\d{4}$/.test(b.context?.code))context.reportedCode=String(b.context.code);
      if(Number.isSafeInteger(b.context?.roundNo))context.reportedRound=b.context.roundNo;
    }
    if(!context)return fail('无法核对这局牌，请返回设置重试');
    if(Number.isInteger(b.width)&&b.width>0&&b.width<=16384&&Number.isInteger(b.height)&&b.height>0&&b.height<=16384)
      context.screen=b.width+'×'+b.height;
    if(typeof b.largeText==='boolean')context.largeText=b.largeText;
    if(typeof b.version==='string'&&/^\d{1,4}\.\d{1,4}\.\d{1,4}$/.test(b.version))context.version=b.version;
    const now=Date.now();
    return {ok:true,id:add.run(uid,request,kind,message,JSON.stringify(context),now,now).lastInsertRowid};
  }
  function list(filter='pending',after=0){
    if(!['all','pending',...states].includes(filter)||!Number.isSafeInteger(after)||after<0)throw Error('Invalid filter');
    return db.prepare(`SELECT id,kind,message,context,created,status,updated,note,uid=? AS admin FROM tickets WHERE id>?
      AND (?='all' OR status=? OR (?='pending' AND (status='new' OR (status='working' AND updated<?))))
      ORDER BY CASE WHEN ?='pending' THEN admin ELSE 0 END DESC,id LIMIT 50`).all(priorityAccount,after,filter,filter,filter,Date.now()-3600000,filter)
      .map(r=>({...r,admin:!!r.admin,context:JSON.parse(r.context)}));
  }
  function mark(id,expected,status,note){
    if(!Number.isSafeInteger(id)||!Number.isSafeInteger(expected)||!states.has(status)||!note?.trim()||note.length>500)
      throw Error('Invalid transition');
    const now=Math.max(Date.now(),expected+1);
    db.exec('BEGIN IMMEDIATE');
    try{
      const r=db.prepare('UPDATE tickets SET status=?,updated=?,note=? WHERE id=? AND updated=?').run(status,now,note,id,expected);
      if(!r.changes)throw Error('工单已更新，请重新读取');
      db.prepare('INSERT INTO changes VALUES(?,?,?,?)').run(id,now,status,note);
      db.exec('COMMIT');return {id,status,updated:now};
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  return {submit,list,mark,close:()=>db.close()};
}
