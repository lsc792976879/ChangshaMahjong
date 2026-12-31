import {Game} from './game.js';
import {isYao,openingPick} from './rules.js';

export const XP_STEP=128;
// 暂停玩家端展示。仍然正常记录进度、经验和牌谱，恢复时沿用原数据。
export const ACHIEVEMENTS_VISIBLE=false;
export function levelFor(xp){
  return {xp,level:1+Math.floor(xp/XP_STEP),progress:xp%XP_STEP};
}
// 称号只从现有等级推导。个人资料用总经验，生涯奖杯沿用全真人局的经验。
const rankLevels=[1,2,5,10,20,30,50,100];
const rankNames=['麻将菜鸟','麻将新手','牌桌熟客','牌桌老手','麻将高手','麻将名家','麻将大师','长沙雀圣'];
export function careerRank(level){
  const at=rankLevels.reduce((i,n,k)=>level>=n?k:i,0);
  return {name:rankNames[at],next:rankNames[at+1],target:rankLevels[at+1]};
}
function eligibleRound(r){return !r.legacy&&(!r.practice||r.practice==='off');}
// Require both a confirmed result and four live human seats before showing any trophy UI.
export function showTableAwards(room,confirmed,solo=false){
  return confirmed===true&&!solo&&!room?.solo&&!room?.observing&&room?.seats?.length===4&&
    Array.from(room.seats).every(s=>s&&!s.bot);
}
export function countsForAwards(r){
  return eligibleRound(r)&&r.mode!=='solo'&&r.hasBots!==true&&r.humanOnly!==false;
}
export function matchXP(r){
  return eligibleRound(r)?Math.max(0,r.scores?.[0]||0):0;
}
const bigGoals=[3,10,30,100];
const typeGoals=[1,10,30,100];
const scoredTypes=new Map([
  ['门清','closedWin'],['清一色','flush'],['将一色','jiangWin'],['七小对','pairs'],
  ['大对胡','allTriples'],['全求人','exposedWin'],['杠上花','kongFlower'],
  ['豪华七小对','luxuryPairs'],['海底','seaWin']
]);
const publicGoals=['handsPlayed','points','huCount','fireCount','small','big','early','best','level',...scoredTypes.values()];
const goalOrder=new Map(publicGoals.map((key,i)=>[key,i]));
const scoredLabels=new Map([...scoredTypes].map(([label,id])=>[id,label]));
// One hand can have several scoring types. Each type counts at most once,
// including multiple winning tiles in one kong reveal.
function includeScores(facts,wins){
  // An official result overrides shape-only guesses, e.g. a forced small win.
  if(wins?.some(w=>w.seat===0&&Array.isArray(w.bigs))){
    delete facts.flush;delete facts.pairs;delete facts.allTriples;
  }
  return Object.assign(facts,scoredFacts(wins));
}
function scoredFacts(wins){
  const found={};
  for(const w of wins||[]){
    if(w.seat!==0)continue;
    const types=Array.isArray(w.bigs)?w.bigs:[];
    const big=w.large??(types.length>0);
    if(!big){
      if(w.large===false||Array.isArray(w.bigs))found.small=1;
      continue;
    }
    found.big=1;
    if(types.includes('嘉豪'))found.doubleLuxury=1;
    for(const name of types){
      const id=scoredTypes.get(name);
      if(id)found[id]=1;
    }
  }
  return found;
}
export const milestones=[
  ['level','等级','每 128 经验升一级',rankLevels.slice(1)],
  ['big','累计大胡','同一局只计一次',bigGoals],
  ['best','单局最高赢分','按单局净赢分计算',[16,32,64,128,256,512,1024]],
  ['early','起手胡','累计起手胡次数',[1,5,10,25,50,100,500]],
  ['handsPlayed','累计对局','完成的对局数',[1,10,50,100,250,500,1000,2000,5000]],
  ['huCount','累计胡牌','小胡和大胡合计',[1,5,10,25,50,100,250,500,1000]],
  ['fireCount','累计点炮','一炮多响只计一次',[1,5,10,25,50,100,250,500,1000]],
  ['small','小胡','累计小胡次数',[1,3,10,25,50,100,250,500,1000]],
  ['points','累计赢分','只加赢分，输分不扣',[10,50,100,500,1000,5000,10000]],
  ['closedWin','门清','门清',typeGoals],
  ['jiangWin','将一色','将一色',typeGoals],
  ['exposedWin','全求人','全求人',typeGoals],
  ['kongFlower','杠上花','杠上花',typeGoals],
  ['luxuryPairs','豪华七小对','豪华七小对',[1,3,5]],
  ['doubleLuxury','嘉豪','胡七小对，手里至少两组四张相同的牌',null,'这桌得加两把椅子。'],
  ['seaWin','海底','海底',typeGoals],
  ['onlyWin', '三家抬轿', '打完整场，仅你赢分，其余三家都输分', null, '下回还坐这儿。'],
  ['onlyLoss', '全桌我请', '打完整场，仅你输分，其余三家都赢分', null, '菜还没上，账先结了。'],
  ['echo','回响形态','用杠翻四张中的牌续杠，接力双方都算',null,'开回响形态了，开回响形态了'],
  ['bloom', '胡一送一', '一次杠上花翻出至少两张能胡的牌', null, '刚喊完胡，底下还有一张。'],
  ['scatter', '开杠请客', '一次开杠亮牌给至少两家点炮', null, '我掀的盖，你们动的筷。'],
  ['shotgun','散射炮','打出一炮多响',null,'<随机混乱的词句>'],
  ['double', '一炮双响', '打出一张牌，两家同时胡', null, '你俩先商量一下，牌只有一张。'],
  ['triple', '一炮三响', '打出一张牌，三家同时胡', null, '除了我，全桌起立。'],
  ['supplement', '一张就够', '能开杠时选补，补到的牌立即自摸', null, '不用麻烦骰子了。'],
  ['pass', '假装放过', '主动放过别人的点炮，随后在本局自摸', null, '刚才只收一家。'],
  ['draw', '都别胡了', '荒庄 · 本局结束时无人胡牌', null, '最后一张也下班了。'],
  ['six', '六种九牌', '起手集齐万、筒、条三门的一和九', null, '头尾到齐，中间请假。'],
  ['lastBu', '压箱底', '补到牌墙中最后一张同牌并立即自摸', null, '这一张，翻箱倒柜找的。'],
  ['sea', '海底捞月', '摸到海底牌自摸', null, '等会儿！先别推牌。'],
  ['comeback', '逆风翻盘', '曾负分超过最终最高分的一半，整场结束时转为正分', null, '刚才说最后一局的，坐下。'],
  ['four', '开门四胞胎', '起手拿到四张相同的牌', null, '谁把洗牌机暂停了？'],
  ['heaven', '天和', '庄家发完牌直接自摸', null, '牌都没理，先胡了。'],
  ['earth', '地和', '闲家首次摸牌自摸，之前无人吃碰杠补', null, '庄家说开始，我说散会。'],
  ['fortune', '相信玄学', '祈福后至下一次摸牌结束前胡牌', null, '刚拜完，就到账了。'],
  ['nextDraw', '上碰下自摸', '你碰牌打出后，下家紧接着摸牌自摸', null, '这声碰，就当我没喊。'],
  ['robWin', '截个胡', '抢杠胡', null, '这张麻烦放我这边。'],
  ['robLoss', '杠到嘴边', '开杠时被别人抢杠胡', null, '我连骰子都没摸着。'],
  ['jiangFan', '将一色狂热爱好者', '起手最多 5 张二、五、八，随后听成将一色', null, '凑着凑着，满桌都是将。'],
  ['speechless', '。。。。。。', '开局前三圈，有人胡大胡，你为这次胡牌付了分', null, '我这茶都还烫嘴。'],
  ['azu', '收手吧阿祖', '可以自摸时主动选择过或出牌，杠上花也算', null, '外面全是等你点炮的人。'],
  ['showdown', '摊牌吧', '四家都开杠锁牌，无人胡牌，全桌亮牌继续打', null, '都摊开吧，反正谁也换不了。'],
  ['ganben', '赶本!赶本!', '全票加至初始局数的 4 倍，累计分为负', null, '这把打完……我刚说啥来着？'],
  ['stay', '盛情难却', '全票加至初始局数的 4 倍，累计分 ≥ 0', null, '都挽留了，那我再坐会儿。'],
  ['wish', '心想事成', '看到对方手牌后，胡了对方在 5 秒内打出的牌', null, '我就看一眼，你真给啊？'],
  ['rally', '严查IP！！！', '同一局与同一人连续互接四次出牌，双方达成', null, '你俩开着小窗呢？'],
  ['escort', '送佛送到西', '给同一人送出至少三副副露，最后又给对方点炮', null, '人送到家，门也给开了。'],
  ['kimi', '基米精神', '开杠时，所有听牌合计只剩一张未见', null, '还有一张，优势在我。'],
  ['simple', '掐头去尾', '断幺九 · 胡牌时没有任何一或九', null, '一九先回去，中间的留下开会。'],
  ['straight', '一路直达', '一气通贯 · 同一门凑齐 123、456、789 三副顺子并胡牌', null, '从一到九，站站都停。'],
  ['rainbow', '撞衫了', '三色同顺 · 万、筒、条各有一副数字相同的顺子并胡牌', null, '同一个号，三个花色。'],
  ['triplet', '三桌同号', '三色同刻 · 三门各有一副同点数的刻子或杠并胡牌', null, '报个数，怎么还有回声？'],
  ['twin', '再来一碟', '一杯口 · 门清胡牌，含两副相同的顺子', null, '跟刚才那份一样。'],
  ['twice', '重影了', '二杯口 · 门清胡牌，四副顺子两两相同', null, '擦了眼镜，还是两份。'],
  ['outside', '把边的坐好', '纯全带幺九 · 每组面子和对子都带一或九，至少有一副顺子', null, '一和九，每组都得来一个。'],
  ['terminals', '只打两头', '清老头 · 胡牌只用一和九，全是刻子或杠加一对', null, '二到八，今天休息。'],
  ['green', '全桌吃素', '绿一色 · 只用二、三、四、六、八条胡牌', null, '连幺鸡都没敢留。'],
  ['gates', '九莲宝灯', '门清同一门 1112345678999 加任意一张同门牌', null, '这一把得先拍照，再洗牌。'],
  ['pureGates', '九门全开', '纯正九莲宝灯 · 胡牌前正好是同一门的 1112345678999', null, '你随便打这门的一张试试。'],
  ['pairs','七小对','七小对',typeGoals],
  ['flush','清一色','清一色',typeGoals],
  ['allTriples','大对胡','大对胡',typeGoals],
  ['fourDark', '没吭一声', '四暗刻 · 门清四副暗刻，须自摸或单骑胡牌', null, '一声没碰，全摸齐了。']
];
const milestoneIds=new Set(milestones.map(([id])=>id));
const countedGoals=new Set(['early','small','big',...scoredTypes.values()]);
// Table highlights describe this hand. Keep career counters on the trophy shelf.
export function isTableBadge(id){
  return milestoneIds.has(id)&&!goalOrder.has(id);
}
export function hiddenAwards(facts){
  return Object.keys(facts||{}).filter(id=>facts[id]>0&&isTableBadge(id));
}
export function trophyShelf(c){
  return badges(c).filter(b=>!b.secret||b.rank>0)
    .sort((a,b)=>(goalOrder.get(a.id)??100)-(goalOrder.get(b.id)??100));
}
// Only earned trophies determine the length. Unrevealed slots contain no badge metadata.
export function trophySlots(shelf,earned={}){
  const slots=shelf.filter(b=>b.secret&&b.rank>0)
    .sort((a,b)=>(earned[a.id]?.ts??0)-(earned[b.id]?.ts??0));
  while(slots.length<10)slots.push(null);
  return slots;
}
export function badges(c){
  return milestones.map(([id,title,description,steps,quote])=>{
    const value=id==='level'?levelFor(c.awardXP??c.xp).level:c[id]||0;
    if(id==='level'){
      const stage=careerRank(value);
      title=stage.name;
      description=stage.next?'Lv. '+stage.target+' 晋升'+stage.next:'已获最高称号';
    }
    const gilded=id==='echo'&&value>=2;
    if(gilded){
      quote='开回响形态了，开回响形态了，开回响形态了';
      description='用杠翻的牌连开三杠，参与者全部镀金';
    }
    const goals=steps||[1],rank=goals.filter(n=>n<=value).length;
    const done=rank===goals.length;
    const started=id==='level'?(c.awardXP??c.xp)>0:value>0;
    const label=scoredLabels.get(id);
    const goal=goals[rank]??goals.at(-1);
    const condition=id==='small'&&!rank?'首次小胡':label?(!rank?'首次胡出'+label:label+' · 累计 '+goal+' 次'):description;
    return {id,title,gilded,description:condition,quote,value,rank,max:goals.length,goal,done,steps:goals,secret:!goalOrder.has(id),
      status:done?'已完成':steps&&started?'进行中':'未完成'};
  });
}

// 只在长沙麻将已判胡后识别牌型。枚举所有合法拆分，不改变胡牌资格或计分。
export function shapeFacts(hand,melds=[],winningTile=null,selfDraw=true){
  const c=hand.slice(),out={},closed=!melds.length;
  const used=c.flatMap((n,i)=>n?[i]:[]).concat(melds.flatMap(m=>m.tiles));
  if(!used.length||c.reduce((a,b)=>a+b,0)+3*melds.length!==14)return out;
  const terminal=t=>t%9===0||t%9===8;
  if(!used.some(terminal))out.simple=1;
  if(used.every(t=>[19,20,21,23,25].includes(t)))out.green=1;
  if(closed&&c.filter(n=>n===2).length===7)out.pairs=1;
  const base=Math.floor(used[0]/9)*9;
  if(used.every(t=>t>=base&&t<base+9)){
    out.flush=1;
    if(closed&&[3,1,1,1,1,1,1,1,3].every((n,i)=>c[base+i]>=n)){
      out.gates=1;
      if(winningTile!=null&&c[winningTile]>(terminal(winningTile)?3:1))out.pureGates=1;
    }
  }
  const runs=[],sets=[];
  for(const m of melds)(m.type==='chi'?runs:sets).push(Math.min(...m.tiles));
  function check(pair){
    if(!runs.length){
      out.allTriples=1;
      if(used.every(terminal))out.terminals=1;
      if(closed&&(selfDraw||winningTile===pair))out.fourDark=1;
    }
    if(runs.length&&terminal(pair)&&sets.every(terminal)&&runs.every(t=>t%9===0||t%9===6))out.outside=1;
    const across=(list,t)=>[0,9,18].every(b=>list.includes(b+t%9));
    if(runs.some(t=>across(runs,t)))out.rainbow=1;
    if(sets.some(t=>across(sets,t)))out.triplet=1;
    if(runs.some(t=>t%9===0&&runs.includes(t+3)&&runs.includes(t+6)))out.straight=1;
    if(closed){
      let pairs=0;
      for(const t of new Set(runs))pairs+=Math.floor(runs.filter(x=>x===t).length/2);
      if(pairs===2)out.twice=1;
      else if(pairs===1)out.twin=1;
    }
  }
  function split(pair){
    const i=c.findIndex(n=>n>0);
    if(i<0){check(pair);return;}
    if(c[i]>=3){c[i]-=3;sets.push(i);split(pair);sets.pop();c[i]+=3;}
    if(i%9<=6&&c[i+1]&&c[i+2]){
      c[i]--;c[i+1]--;c[i+2]--;runs.push(i);split(pair);runs.pop();c[i]++;c[i+1]++;c[i+2]++;
    }
  }
  for(let t=0;t<27;t++)if(c[t]>=2){c[t]-=2;split(t);c[t]+=2;}
  if(out.twice)delete out.twin;
  return out;
}
function specialFacts(r,me){
  const facts={},log=r.log||[],seat=r.mySeat??0,wall=r.wallTiles;
  if(!r.winners?.length&&log.some(e=>e.ev==='liuju'))facts.draw=1;
  if(wall?.length===108){
    const dealer=r.originDealer??(seat+r.dealer)%4;
    const open=r.rules?.dealFour
      ?wall.slice(0,52).filter((_,i)=>openingPick(i,dealer).seat===seat)
      :Array.from({length:13},(_,i)=>wall[i*4+seat]);
    if(r.dealer===0)open.push(wall[52]);
    if(open.filter(isYao).length<=5&&r.actions?.some(it=>it.seat===seat&&it.jiangReady))facts.jiangFan=1;
    if([0,8,9,17,18,26].every(t=>open.includes(t)))facts.six=1;
    if(open.some(t=>open.filter(x=>x===t).length===4))facts.four=1;
  }
  if(r.winners?.some(w=>w.seat===1&&w.from==null)){
    const [claim,discard,draw]=log.filter(e=>!['reveal_off','bird_fill','win','sea_start','sea_pass'].includes(e.ev)).slice(-3);
    if(['claim','reveal_claim'].includes(claim?.ev)&&claim.kind==='peng'&&claim.seat===0&&
        discard.ev==='discard'&&discard.seat===0&&['draw','sea_take'].includes(draw.ev)&&draw.seat===1)facts.nextDraw=1;
  }
  if(!me)return facts;
  const mark=r.prayers?.at(-1);
  if(mark&&Number.isInteger(mark.logIndex)){
    let drawn=false;
    for(const e of log.slice(mark.logIndex)){
      if(e.seat!==0)continue;
      if(e.ev==='win'){facts.fortune=1;break;}
      if(['draw','bu_draw','sea_take','reveal_gang'].includes(e.ev)){
        if(drawn)break;
        drawn=true;
      }else if(drawn&&['discard','sea_discard','reveal_discard','declare'].includes(e.ev))break;
    }
  }
  const win=log.find(e=>e.ev==='win'&&e.seat===0);
  const before=log.filter(e=>e.ev!=='bird_fill').at(-2);
  const self=me.from==null;
  if(self&&win){
    if(before?.ev==='sea_take'&&before.seat===0)facts.sea=1;
    const uninterrupted=!log.some(e=>['claim','declare','an_gang','reveal_gang','bu_draw','sea_take'].includes(e.ev));
    if(uninterrupted&&r.dealer===0&&!log.some(e=>e.ev==='discard'||e.ev==='draw'))facts.heaven=1;
    if(uninterrupted&&r.dealer>0&&before?.ev==='draw'&&before.seat===0&&
        log.filter(e=>e.ev==='draw'&&e.seat===0).length===1)facts.earth=1;
    if(before?.ev==='bu_draw'&&before.seat===0&&wall?.length===108&&before.slots?.length){
      const taken=new Set(log.flatMap(e=>e.slots||[]));
      if(!wall.some((t,i)=>i>=53&&!taken.has(i)&&t===before.tile))facts.lastBu=1;
    }
  }
  let final=r.finalHand;
  if(!final&&r.version===2&&wall?.length===108&&r.actions?.length){
    try{
      const g=rebuildDecisionGame(r);
      for(const it of r.actions)applyRecordedAction(g,it);
      if(g.phase==='SETTLE')final=g.players[seat];
    }catch{ /* 老版本牌谱缺失时跳过无法验证的牌型 */ }
  }
  if(final){
    const hand=final.hand.slice();
    if(win?.took===false)hand[win.tile]++;
    const tile=win?.tile??(before?.seat===0&&['draw','bu_draw','sea_take'].includes(before.ev)?before.tile:null);
    Object.assign(facts,shapeFacts(hand,final.melds,tile,self));
  }
  return facts;
}
function rebuildDecisionGame(r){
  const g=new Game({rules:{lockAfterGang:false,...r.rules},seed:r.seed,dealer:r.originDealer??r.dealer});
  g._replay=true;g.start({wallTiles:r.wallTiles,rolls:r.rolls});
  return g;
}
function applyRecordedAction(g,it){
  const {op,args}=it.a||it;
  if(!Object.hasOwn(g,op)||typeof g[op]!=='function'||!Array.isArray(args))throw Error('牌谱动作缺失');
  g[op](...args);
}

// 旧牌谱按原始座位重放，补全当时可选的操作。缺少决策证据时不推测。
function decisionFacts(r){
  const seat=r.mySeat??0,actions=r.actions||[];
  const result={};
  let g;
  const old=actions.some(it=>{
    const {op,args}=it.a||it;
    return op==='declare'&&args[0]==='bu'&&it.couldGang==null||
      op==='doRevealOwnerWin'&&it.hits==null||
      it.responses?.some(d=>d.seat===seat&&d.kind==='pass'&&d.passedHu==null);
  });
  if(old&&r.wallTiles?.length===108){
    g=rebuildDecisionGame(r);
  }
  let optionalBu=false;
  for(const it of actions){
    const {op,args}=it.a||it;
    if(it.responses?.some(d=>d.seat===seat&&d.source==='player'&&d.kind==='pass'&&
      (d.passedHu??(g?.phase==='CLAIM'&&g.claimers().some(x=>x.seat===seat&&x.kind==='hu')))))result.pass=1;
    if(op==='declare'&&args[0]==='bu'&&it.seat===seat)
      optionalBu=it.couldGang??g?.available(seat).includes('kai_gang:'+args[1]);
    else if(op==='doClaim'&&args[1]==='bu')optionalBu=false;
    if(op==='doRevealOwnerWin'&&it.seat===seat&&(it.hits??g?.revealHits(g.players[seat]))>=2)result.bloom=1;
    if(g)applyRecordedAction(g,it);
  }
  const before=r.log?.filter(e=>e.ev!=='bird_fill').at(-2);
  if(optionalBu&&before?.ev==='bu_draw'&&before.seat===0)result.supplement=1;
  return result;
}
// 每笔支付按日志顺序结算，不能只取每局结束时的净分。
export function scoreLows(start,log,previous=[]){
  const scores=start.slice(),lows=start.map((n,i)=>Math.min(0,n,previous[i]??0));
  for(const e of log){
    if(!e.pay||!Number.isInteger(e.seat))continue;
    for(const [payer,n] of Object.entries(e.pay)){
      scores[payer]-=n;scores[e.seat]+=n;
      lows[payer]=Math.min(lows[payer],scores[payer]);
    }
  }
  return lows;
}
// 日志已经转成本家为 0 的视角。只计实际接走的弃牌，碰后加杠不再记一副。
export function interactionFacts(log=[],wins=[]){
  const facts={},sent=new Map();
  let streak=0,previous=null;
  for(let i=1;i<log.length;i++){
    const d=log[i-1],c=log[i];
    if(d.ev!=='discard'||c.ev!=='claim'||!['chi','peng','gang','bu'].includes(c.kind)||
        !Number.isInteger(d.seat)||!Number.isInteger(c.seat)||d.seat===c.seat)continue;
    if(d.seat===0)sent.set(c.seat,(sent.get(c.seat)||0)+1);
    streak=previous?.index===i-2&&previous.from===c.seat&&previous.to===d.seat?streak+1:1;
    previous={index:i,from:d.seat,to:c.seat};
    if(streak>=4&&(d.seat===0||c.seat===0))facts.rally=1;
  }
  if(wins.some(w=>w.from===0&&!w.rob&&!w.kongDiscard&&sent.get(w.seat)>=3))facts.escort=1;
  return facts;
}
// 庄家起手为第一圈。按座次推进，截碰跨过庄家也换圈，补张、续杠不换圈。
export function earlyBigPayer(log=[],dealer=0){
  let active=dealer,steps=0;
  for(const e of log){
    if(['draw','claim','reveal_claim','discard','sea_take'].includes(e.ev)&&Number.isInteger(e.seat)){
      steps+=(e.seat-active+4)%4;
      active=e.seat;
      if(steps>=12)return false;
    }
    if(e.ev==='win'&&e.seat!==0&&(e.large??e.bigs?.length)&&e.pay?.[0]>0)return true;
  }
  return false;
}
// A reveal claim can still be robbed. Commit each link only on its own reveal_gang.
// consumeRevealed logs the leftover tiles before another seat claims, after a self continuation.
export function echoTier(log=[],seat=0){
  let source=null,pending=null,links=0,inChain=false,best=0,discarded=false;
  for(const e of log){
    if(e.ev==='reveal_gang'){
      if(pending!==null&&pending===e.seat){
        links++;
        inChain ||= seat===e.seat;
      }else{
        links=0;
        inChain=seat===e.seat;
      }
      if(inChain)best=Math.max(best,links);
      if(best>=2)return 2;
      source=Array.isArray(e.tiles)&&e.tiles.length===4?e:null;
      pending=null;
      discarded=false;
    }else if(e.ev==='continue_gang'||(e.ev==='reveal_claim'&&e.kind==='gang')){
      const owner=e.ev==='continue_gang';
      pending=source&&source.tiles.includes(e.tile)&&
        (owner?!discarded&&source.seat===e.seat:source.seat!==e.seat)?e.seat:null;
      source=null;
    }else if(e.ev==='reveal_discard'){
      discarded=true;
    }else if(e.ev!=='reveal_small'){
      source=null;
      pending=null;
    }
  }
  return best;
}

export function roundFacts(r){
  if(!countsForAwards(r))return {};
  const facts={},wins=r.winners||[],me=wins.find(w=>w.seat===0);
  Object.assign(facts,specialFacts(r,me),interactionFacts(r.log,wins));
  if(r.actions?.some(it=>it.seat===(r.mySeat??0)&&it.kongWaits?.reduce((n,w)=>n+w.left,0)===1))facts.kimi=1;
  const seat=r.mySeat??0;
  if(r.actions?.some(it=>(it.seat===seat&&it.passedSelf)||
    it.responses?.some(c=>c.seat===seat&&c.source==='player'&&c.kind==='pass'&&c.passedSelf)))facts.azu=1;
  if(earlyBigPayer(r.log,r.dealer))facts.speechless=1;
  if(r.log?.some(e=>e.ev==='showdown'))facts.showdown=1;
  const peek=r.peekDiscard;
  if(peek&&peek.elapsed>=0&&peek.elapsed<=5000&&me?.from!=null&&!me.rob&&!me.kongDiscard){
    const d=r.log?.[peek.index];
    if(d?.ev==='discard'&&d.seat===me.from&&r.log.slice(peek.index+1).every(e=>['win','bird_fill'].includes(e.ev))&&
      r.log.slice(peek.index+1).some(e=>e.ev==='win'&&e.seat===0&&e.from===d.seat&&e.tile===d.tile))facts.wish=1;
  }
  includeScores(facts,wins);
  const echo=echoTier(r.log,0);
  if(echo)facts.echo=echo;
  facts.early=0;
  for(const e of r.log||[])if(e.ev==='deal_hu'&&e.seat===0)facts.early++;
  for(const w of wins){
    if(!w.rob||!w.large)continue;
    if(w.seat===0)facts.robWin=1;
    if(w.from===0)facts.robLoss=1;
  }
  const pay=wins.filter(w=>w.from===0&&!w.rob);
  const count=new Set(pay.filter(w=>!w.kongDiscard).map(w=>w.seat)).size;
  if(count>=2)facts.shotgun=1;
  if(count===2)facts.double=1;
  if(count===3)facts.triple=1;
  if(new Set(pay.filter(w=>w.kongDiscard).map(w=>w.seat)).size>=2)facts.scatter=1;
  if(me&&me.from==null){
    try{Object.assign(facts,decisionFacts(r));}catch{ /* 不完整的旧牌谱仍保留分数与普通成就 */ }
  }
  if(r.rules?.rounds>0&&r.roundNo===r.rules.rounds&&r.total?.length===4&&r.fullMatch!==false){
    const [own,...rest]=r.total;
    const low=r.lows?.[0]??scoreLows(r.total.map((v,i)=>v-(r.scores?.[i]||0)),r.log||[])[0];
    if(own>0&&low<0&&-2*low>Math.max(...r.total))facts.comeback=1;
    if(own>0&&rest.every(n=>n<0))facts.onlyWin=1;
    if(own<0&&rest.every(n=>n>0))facts.onlyLoss=1;
  }
  return facts;
}
export function advanceCareer(prev,r){
  if(!eligibleRound(r))return prev;
  const gain=matchXP(r);
  const next={...prev,xp:prev.xp+gain};
  if(!countsForAwards(r))return {...next,awardXP:prev.awardXP??prev.xp};
  if(prev.awardXP!=null)next.awardXP=prev.awardXP+gain;
  next.handsPlayed=(prev.handsPlayed||0)+1;
  if(r.winners?.some(w=>w.seat===0))next.huCount=(prev.huCount||0)+1;
  if(r.winners?.some(w=>w.from===0))next.fireCount=(prev.fireCount||0)+1;
  next.best=Math.max(prev.best||0,gain);
  next.points=(prev.points??prev.awardXP??prev.xp)+gain;
  // Older summaries already contain the official winners. No replay scan or database rewrite.
  const facts=r.facts?includeScores({...r.facts},r.winners):roundFacts(r);
  for(const [key,n] of Object.entries(facts)){
    if(!(n>0)||!milestoneIds.has(key)||['best','level','points','handsPlayed','huCount','fireCount'].includes(key))continue;
    if(key==='echo'){next.echo=Math.max(prev.echo||0,Math.min(2,n));continue;}
    next[key]=countedGoals.has(key)?(prev[key]||0)+n:1;
  }
  return next;
}
export function changesFor(before,after){
  const old=badges(before),xp=after.awardXP??after.xp;
  return badges(after).flatMap((b,i)=>{
    const prev=old[i];
    if(prev.done)return [];
    if(b.value>prev.value)return [{...b,unlocked:b.rank>prev.rank}];
    if(b.id==='level'&&xp>(before.awardXP??before.xp))return [{...b,title:b.title+' Lv. '+b.value,value:xp%XP_STEP,goal:XP_STEP,unlocked:false}];
    return [];
  });
}
// Count events for this hand, never all the trophies in a player's career.
export function trophyEvents(before,facts,changes){
  const owned=new Set(hiddenAwards(before));
  const first=[],repeated=new Set();
  for(const [id,n] of Object.entries(facts||{}))if(n>0&&owned.has(id))repeated.add(id);
  for(const b of changes){
    if(!b.unlocked||!isTableBadge(b.id))continue;
    if(owned.has(b.id))repeated.add(b.id);
    else first.push(b.id);
  }
  return {first,repeated:[...repeated]};
}
export function careerFrom(history){
  return history.slice().reverse().reduce(advanceCareer,{xp:0});
}

// 本局亮点只在结算展示，不写入永久成就。防守牌由服务端确认。
export function handHighlights(seat,melds=[],defendedTileName){
  const result=[];
  if(defendedTileName)result.push({icon:'shield',title:'按兵不动',detail:'扣住孤张'+defendedTileName+'，避开点炮'});
  const chi=melds.filter(m=>m.type==='chi'&&(m.from==null||m.from===(seat+3)%4)).length;
  if(chi===4)result.push({icon:'feast',title:'大胃王',detail:'四副顺子全靠吃上家'});
  else if(chi===3)result.push({icon:'bowl',title:'好胃口',detail:'吃了上家三次'});
  return result;
}

export function momentIcons(events,seat,tileName){
  const items=[];
  const add=(icon,title,detail)=>items.push({icon,title,detail});
  const side=i=>['自己','下家','对家','上家'][(i-seat+4)%4];
  for(const e of Array.isArray(events)?events:[]){
    if(!e||(['escape','retreat'].includes(e.kind)&&!Array.isArray(e.to))||
       (e.kind==='switch'&&!Array.isArray(e.old)))continue;
    const loss=()=>e.to.length===1?'点给'+side(e.to[0])+'亏'+e.loss+'分':e.to.length+'响亏'+e.loss+'分';
    switch(e.kind){
      case 'escape':add('target','唯一生路','仅'+tileName(e.chosen)+'安全。若打'+tileName(e.tile)+'，'+loss());break;
      case 'retreat':add('blade','壮士断腕','退听再胡。若打'+tileName(e.tile)+'，'+loss());break;
      case 'guard':add('peak','一夫当关','扣'+tileName(e.tile)+'到荒庄，若三响付'+e.loss+'分');break;
      case 'switch':add('fan','乾坤大挪移',(e.old.length===1?tileName(e.old[0]):'原听牌')+'见尽，改听胡'+tileName(e.tile));break;
      case 'fourHits':add('peony','天选之人','杠开四张，张张能胡');break;
      case 'revenge':add('gloves','冤家路窄','第'+e.no+'局被'+side(e.other)+'抢杠，这回抢回来');break;
      case 'sea':add('koi','众里寻他千百度','四家等'+tileName(e.tile)+'，海底自摸');break;
    }
  }
  return items;
}
