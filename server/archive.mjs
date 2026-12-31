import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
import {serialize,deserialize} from 'node:v8';
import {nextRobHistory} from './moments.mjs';
import {sharedMedia} from './media.mjs';
import {roundReward} from '../client/js/store.js';
import {hiddenAwards,trophyEvents,changesFor,advanceCareer,interactionFacts,scoreLows,matchXP,roundFacts} from '../client/js/progression.js';

export function archive(dir){
  const db=new DatabaseSync(path.join(dir,'mahjong.sqlite'));
  db.exec(`PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL;
    CREATE TABLE IF NOT EXISTS highlights(game TEXT PRIMARY KEY, data TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS live(code TEXT PRIMARY KEY, state BLOB NOT NULL);
    CREATE TABLE IF NOT EXISTS match_awards(uid TEXT, badge TEXT, game TEXT, ts INTEGER,
      PRIMARY KEY(uid,badge));
    CREATE TABLE IF NOT EXISTS replay_picks(uid TEXT NOT NULL,game TEXT NOT NULL,saved INTEGER NOT NULL,
      PRIMARY KEY(uid,game));
    CREATE TABLE IF NOT EXISTS results(uid TEXT, game TEXT, ts INTEGER, xp INTEGER, summary TEXT, detail TEXT,
      PRIMARY KEY(uid,game), UNIQUE(uid,ts));`);
  // 只回填派生数据，原始牌谱和结算分不动。
  const pending=db.prepare("SELECT uid,game FROM results WHERE json_type(summary,'$.facts') IS NULL").all();
  if(pending.length){
    const read=db.prepare('SELECT detail,summary FROM results WHERE uid=? AND game=?');
    const update=db.prepare('UPDATE results SET xp=?,summary=? WHERE uid=? AND game=?');
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const {uid,game} of pending){
        const row=read.get(uid,game),r=JSON.parse(row.detail);
        update.run(matchXP(r),JSON.stringify({...JSON.parse(row.summary),facts:roundFacts(r),matchId:game}),uid,game);
      }
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  // 补算已有完整牌谱的两项交互成就，保留原有分数和其他成就。
  const upgrade=db.prepare("SELECT uid,game,summary FROM results WHERE json_type(summary,'$.interactionsV1') IS NULL").all();
  if(upgrade.length){
    const read=db.prepare('SELECT detail FROM results WHERE uid=? AND game=?');
    const write=db.prepare('UPDATE results SET summary=? WHERE uid=? AND game=?');
    db.exec('BEGIN IMMEDIATE');
    try{
      for(const {uid,game,summary} of upgrade){
        const s=JSON.parse(summary);
        if(!s.legacy&&(!s.practice||s.practice==='off')){
          const r=JSON.parse(read.get(uid,game).detail);
          Object.assign(s.facts??={},interactionFacts(r.log,r.winners));
        }
        s.interactionsV1=true;
        write.run(JSON.stringify(s),uid,game);
      }
      db.exec('COMMIT');
    }catch(e){db.exec('ROLLBACK');throw e;}
  }
  // Old rounds did not store seat types. Four distinct saved accounts are
  // required. Annotate summaries in memory and keep the original replays intact.
  const oldHumans=new Set(db.prepare(`SELECT game FROM results
    WHERE json_type(summary,'$.humanOnly') IS NULL AND json_extract(summary,'$.mode')='online'
    GROUP BY game HAVING count(DISTINCT uid)=4`).all().map(row=>row.game));
  // 旧版摘要没有场次信息。启动时只读提取分组所需字段，不在每次查战绩时解析牌谱。
  const oldSeries=new Map(db.prepare(`SELECT uid,game,json_extract(detail,'$.code') AS code,
    json_extract(detail,'$.total') AS totals,json_extract(detail,'$.rules.rounds') AS limitRounds
    FROM results WHERE json_type(summary,'$.limit') IS NULL AND json_valid(detail)`).all()
    .map(r=>[r.uid+':'+r.game,{code:r.code,total:r.totals?.startsWith?.('[')?JSON.parse(r.totals):null,limit:r.limitRounds}]));
  function eligibility(row){
    const r=JSON.parse(row.summary);
    return {...r,humanOnly:r.humanOnly??oldHumans.has(row.game)};
  }
  const put=db.prepare('INSERT INTO results VALUES(?,?,?,?,?,?)');
  function insert(uid,id,ts,rec){
    if(db.prepare('SELECT 1 FROM results WHERE uid=? AND game=?').get(uid,id))return;
    while(db.prepare('SELECT 1 FROM results WHERE uid=? AND ts=?').get(uid,ts))ts++;
    const {scores,names,winners,practice,roundNo,mode,legacy}=rec;
    const summary={humanOnly:rec.humanOnly===true,interactionsV1:true,scores,names,winners,practice,roundNo,mode,legacy,ts,matchId:id,facts:roundFacts(rec)};
    Object.assign(summary,{seriesId:rec.seriesId,code:rec.code,total:rec.total,limit:rec.rules?.rounds??null});
    if(rec.finalHand){
      const win=rec.log?.find(e=>e.ev==='win'&&e.seat===0);
      summary.endHand={hand:rec.finalHand.hand,melds:rec.finalHand.melds,extra:win?.took===false?win.tile:null};
    }
    if(summary.humanOnly){
      summary.spotlights=hiddenAwards(summary.facts);
      summary.vote=rec.vote;
    }
    const reward=legacy||(practice&&practice!=='off')?null:roundReward(access(uid,{t:'career'}).career,summary);
    put.run(uid,id,ts,matchXP(rec),JSON.stringify(summary),JSON.stringify({...rec,ts}));
    return reward;
  }
  function settle(room){
    const {game:g,round:r,seats,actions}=room;
    const humanOnly=!room.solo&&r.users.length===4&&new Set(r.users).size===4&&
      r.users.every((uid,i)=>uid&&!seats[i]?.bot&&seats[i]?.uid===uid);
    r.humanOnly=humanOnly&&!r.practice;
    if(r.humanOnly&&!r.moments){
      r.moments=[[],[],[],[]];
      try{
        if(!actions?.length&&r.heldThreats)r.defense=r.heldThreats.map(tiles=>tiles[0]??null);
        r.robHistory=nextRobHistory(r,g.log);
      }catch(err){console.warn('已跳过亮点记录',err.message);}
    }
    r.lows=scoreLows(r.scores,g.log,r.lows);
    for(const [i,uid] of r.users.entries()){
      if(!uid)continue;
      const at=j=>(i+j)%seats.length, rel=j=>j==null?null:(j-i+seats.length)%seats.length;
      const total=seats.map((_,j)=>g.players[at(j)].score);
      const winners=g.log.filter(e=>e.ev==='win').map(e=>({seat:rel(e.seat),from:rel(e.from),
        bigs:e.bigs||[],large:e.large,rob:e.rob,kongDiscard:e.kongDiscard}));
      const reward=insert(uid,r.id,Date.now(),{version:2,code:room.code,humanOnly,fullMatch:humanOnly&&r.humanMatch!==false&&(r.fullMatch?.[i]??true),roundNo:r.roundNo,mode:room.solo?'solo':'online',practice:r.practice,
        seriesId:r.seriesId??r.id,seed:r.seed,dealer:rel(r.dealer),originDealer:r.dealer,mySeat:i,wallTiles:g.wall.tiles,rules:g.rules,
        vote:r.extensionEvents?.[i],moments:r.humanOnly?r.moments:undefined,
        defense:r.defense?.map((_,j)=>r.defense[at(j)]),
        peekDiscard:r.peekDiscard?.[i],prayers:r.prayers?.[i]||[],lows:seats.map((_,j)=>r.lows[at(j)]),finalHand:{hand:g.players[i].hand,melds:g.players[i].melds},
        rolls:g.rolls,actions,startScores:r.scores,total,scores:total.map((v,j)=>v-r.scores[at(j)]),winners,
        names:seats.map((_,j)=>seats[at(j)].name),avatars:seats.map((_,j)=>seats[at(j)].avatar),
        log:g.log.map(e=>{const v={...e};for(const k of ['seat','from','winner'])if(Number.isInteger(v[k]))v[k]=rel(v[k]);
          if(v.pay)v.pay=Object.fromEntries(Object.entries(v.pay).map(([k,n])=>[rel(+k),n]));return v;})});
      if(reward!==undefined){
        (r.rewards??={})[i]=reward;
        if(reward?.repeated.length)(r.repeats??={})[i]=reward.repeated.slice();
      }
    }
  }
  const grant=db.prepare('INSERT OR IGNORE INTO match_awards(uid,badge,game,ts) VALUES(?,?,?,?)');
  const matchAwards=db.prepare('SELECT badge,game,ts FROM match_awards WHERE uid=?');
  function checkpoint(room){
    const {code,round,phase,actions,cfg,privateTable,solo,pending}=room;
    const seats=room.seats.map(s=>{if(!s)return null;const {offlineTimer,...seat}=s;return seat;});
    db.exec('BEGIN IMMEDIATE');
    try{
      if(phase==='settle')settle(room);
      // The vote may be after settlement or before it. Store it with the room, independently of XP.
      if(round?.extensionGrants){
        const ts=Date.now();
        round.extensionEvents=round.extensionGrants;
        // The vote can complete after the original score was already stored.
        if(phase==='settle'){
          const addVote=db.prepare("UPDATE results SET summary=json_set(summary,'$.vote',json(?)) WHERE uid=? AND game=?");
          round.extensionGrants.forEach((ids,i)=>addVote.run(JSON.stringify(ids),round.users[i],round.id));
        }
        round.extensionUnlocks=round.extensionGrants.map((ids,i)=>
          ids.filter(id=>grant.run(round.users[i],id,round.id,ts).changes===1));
      }
      if(phase==='settle'&&round?.humanOnly&&round.extensionEvents){
        for(const [i,ids] of round.extensionEvents.entries()){
          const prior=round.repeats?.[i]||[];
          const again=ids.filter(id=>!round.extensionUnlocks[i].includes(id));
          if(again.length)(round.repeats??={})[i]=[...new Set([...prior,...again])];
        }
      }
      const savedRound=round?.extensionGrants?{...round,extensionGrants:undefined}:round;
      const data=serialize({code,emptySince:room.emptySince,createdAt:room.createdAt,dissolve:room.dissolve,round:savedRound,phase,actions,cfg,privateTable,solo,pending,seats,responses:room.game?.responses});
      db.prepare('INSERT OR REPLACE INTO live VALUES(?,?)').run(code,data);
      db.exec('COMMIT');
      if(round)delete round.extensionGrants;
    }catch(err){db.exec('ROLLBACK');throw err;}
  }
  function access(uid,body,local){
    if(body.t==='pickReplay'){
      if(!Number.isSafeInteger(body.ts)||typeof body.saved!=='boolean')return {ok:false,msg:'无效的收藏请求'};
      const item=db.prepare("SELECT game FROM results WHERE uid=? AND ts=? AND coalesce(json_extract(summary,'$.legacy'),0)=0").get(uid,body.ts);
      if(!item)return {ok:false,msg:'未找到可回放的牌局'};
      db.prepare('INSERT INTO replay_picks VALUES(?,?,?) ON CONFLICT(uid,game) DO UPDATE SET saved=excluded.saved')
        .run(uid,item.game,Number(body.saved));
      return {ok:true,saved:body.saved};
    }
    if(body.t==='record'){
      const row=db.prepare('SELECT game FROM results WHERE uid=? AND ts=?').get(uid,Number(body.ts));
      return row?{ok:true,record:previous(uid,row.game)}:{ok:false,msg:'找不到这局牌谱'};
    }
    if(body.t==='legacy'){
      // 老版无可信座位绑定。仅本机可迁入，单独展示，不计入正式统计。
      if(!local||!Array.isArray(body.records)||body.records.length>60)throw Error('仅限本机导入旧战绩');
      for(const r of body.records){
        if(!Number.isSafeInteger(r?.ts)||!Array.isArray(r.scores)||!r.scores.every(Number.isFinite))continue;
        insert(uid,'legacy-'+r.ts,r.ts,{legacy:true,mode:'legacy',scores:r.scores,roundNo:Number(r.roundNo)||1,
          winners:(Array.isArray(r.winners)?r.winners:[]).filter(w=>Number.isInteger(w?.seat)).map(w=>({seat:w.seat,from:w.from})),
          names:Array.isArray(r.names)?r.names.map(n=>String(n).slice(0,16)):[],log:Array.isArray(r.log)?r.log:[]});
      }
      return {ok:true};
    }
    const list=db.prepare('SELECT game,summary FROM results WHERE uid=? ORDER BY ts DESC').all(uid);
    const history=list.map(eligibility);
    if(body.t==='history'&&oldSeries.size)for(const r of history)Object.assign(r,oldSeries.get(uid+':'+r.matchId));
    let career={xp:0};
    const earned={};
    for(let i=history.length-1;i>=0;i--){
      const r=history[i],next=advanceCareer(career,r);
      if(body.t==='history'&&r.humanOnly){
        const changes=changesFor(career,next);
        const events=trophyEvents(career,r.facts,changes);
        r.awardIds=[...changes.filter(b=>b.unlocked).map(b=>b.id),...events.repeated];
        for(const b of changes)if(b.unlocked)earned[b.id]={ts:r.ts,rank:b.rank};
        // The same trophy keeps its original slot. Open the first gold replay after promotion.
        if(next.echo===2&&career.echo!==2&&earned.echo)earned.echo.replayTs=r.ts;
      }
      career=next;
    }
    for(const {badge,game,ts} of matchAwards.all(uid)){
      career[badge]=1;
      if(body.t==='history'){
        const entry=history.find(h=>h.matchId===game);
        if(entry)entry.vote=[...new Set([...(entry.vote||[]),badge])];
        earned[badge]={ts,rank:1,replayTs:entry?.ts??null};
      }
    }
    if(body.t==='history'){
      // Keep one canonical replay. Explicit choices, including removals, always win.
      const picks=new Map(db.prepare('SELECT game,saved FROM replay_picks WHERE uid=?').all(uid).map(p=>[p.game,!!p.saved]));
      for(const r of history){
        const eligible=r.humanOnly&&!r.legacy&&r.mode!=='solo'&&(!r.practice||r.practice==='off');
        const priorPick=eligible&&r.spotlights?.length>0;
        r.spotlights=eligible?[...new Set([...hiddenAwards(r.facts),...(r.vote||[])])]:[];
        r.awardIds=eligible?[...new Set([...r.spotlights,...(r.awardIds||[])])]:[];
        r.highlighted=!r.legacy&&(picks.get(r.matchId)??(!body.manualOnly&&(r.spotlights.length>0||priorPick)));
      }
    }
    return {ok:true,xp:career.xp,career,history,earned};
  }
  const byGame=db.prepare('SELECT game,detail,summary FROM results WHERE uid=? AND game=?');
  // Separate from the score transaction. A late result belongs only to its game.
  function saveHighlights(id,result){
    db.prepare('INSERT OR IGNORE INTO highlights VALUES(?,?)').run(id,JSON.stringify(result));
  }
  function highlights(id){
    const row=db.prepare('SELECT data FROM highlights WHERE game=?').get(id);
    if(row)return JSON.parse(row.data);
  }
  function feedbackRef(uid,id,ts){
    const sql=`SELECT game AS gameId, json_extract(detail,'$.code') AS code,
      json_extract(detail,'$.roundNo') AS roundNo,json_extract(detail,'$.mySeat') AS seat,
      json_extract(detail,'$.mode') AS mode,json_array_length(detail,'$.actions') AS steps
      FROM results WHERE uid=? AND `;
    return id?db.prepare(sql+'game=?').get(uid,id):db.prepare(sql+'ts=?').get(uid,ts);
  }
  function previous(uid,id){
    const row=byGame.get(uid,id);
    if(!row)return;
    const rec={...JSON.parse(row.detail),humanOnly:eligibility(row).humanOnly};
    const extra=rec.humanOnly&&highlights(id);
    if(extra){
      rec.moments=extra.moments;
      rec.defense=extra.defense?.map((_,i)=>extra.defense[(rec.mySeat+i)%4]);
    }
    return rec;
  }
  return {media:sharedMedia(db),access,checkpoint,previous,feedbackRef,saveHighlights,highlights,remove:code=>db.prepare('DELETE FROM live WHERE code=?').run(code),
    load:()=>db.prepare('SELECT state FROM live').all().map(r=>deserialize(r.state))};
}
