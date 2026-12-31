// 机器人策略（纯函数，不依赖渲染）
import { discardOptions,waitTilesOf,remainingOf } from './logic3d.js';
import { tileRank } from './rules.js';

// 从进入机器人出牌回合开始计时，发牌演出单独计算。
export const BOT_TURN_MS = 1500;

// 轻量线性策略：风险、听牌番值、门清、清一色、对子、进张、开杠下限、将牌。
export const POLICIES = {"fast": [0.836, 0.043, -0.617, 1.023, 0.477, 0.274, 5, 0.013], "big": [0.441, 1.447, 18.004, 6.948, 4.057, 0.059, 2, 2.82], "score": [0.702, 1.081, 16.929, 2.179, 2.164, 0.171, 2, 0.97]};
function policyFor(g,seat){
  return g.policies?.[seat]??POLICIES[['score','fast','big','score'][seat]];
}
export const CLAIM_ORDER = { hu: 0, gang: 1, bu: 2, peng: 3, chi: 4 };

/** 2/5/8 三种牌 */
export function isJiang(t) {
  const r = tileRank(t);
  return r === 2 || r === 5 || r === 8;
}

export function jiangCount(hand) {
  let n = 0;
  for (let t = 0; t < 27; t++) if (isJiang(t)) n += hand[t];
  return n;
}

/** 起手 ≥8 张将 → 这一局固定做将一色（不吃、只碰，保留所有将牌） */
export function ensureStyle(g, seat) {
  const p = g.players[seat];
  if (!p) return 'normal';
  if (!p._style) p._style = jiangCount(p.hand) >= 8 && p.melds.length === 0 ? 'jiang' : 'normal';
  return p._style;
}

export function drawnTile(g, seat) {
  for (let i = g.log.length - 1; i >= 0; i--) {
    const e = g.log[i];
    if (e.seat !== seat) continue;
    if (e.ev === 'draw' || e.ev === 'bu_draw') return e.tile;
    if (['discard', 'claim', 'win', 'an_gang'].includes(e.ev)) return null;
  }
  if (seat === g.dealer && g.dealExtra != null && g.players[seat].hand[g.dealExtra] > 0) return g.dealExtra;
  return null;
}

// 每种花色独立拆解，缓存最优组合。刻顺 > 将对 > 两面 > 嵌张。
const suitCache=new Map();
function suitValue(a){
  const key=a.join('');
  if(suitCache.has(key))return suitCache.get(key);
  const i=a.findIndex(n=>n>0);
  if(i<0)return 0;
  a[i]--;
  let best=suitValue(a);
  function take(points,...tiles){
    for(const t of tiles)a[t]--;
    best=Math.max(best,points+suitValue(a));
    for(const t of tiles)a[t]++;
  }
  if(a[i]>=2)take(30,i,i);
  if(a[i])take(isJiang(i)?18:13,i);
  if(a[i+1])take(i===0||i===7?10:14,i+1);
  if(a[i+2])take(9,i+2);
  if(a[i+1]&&a[i+2])take(30,i+1,i+2);
  a[i]++;
  if(suitCache.size>24000)suitCache.clear();
  suitCache.set(key,best);
  return best;
}
export function shape(hand,open){
  const standard=open*30+suitValue(hand.slice(0,9))+suitValue(hand.slice(9,18))+suitValue(hand.slice(18));
  if(open)return standard;
  const pairs=hand.reduce((n,c)=>n+Math.floor(c/2),0);
  return Math.max(standard,pairs*19);
}
export function usefulness(hand, t) {
  const r = tileRank(t);
  const base = t - (r - 1);
  let n = hand[t] * 2;
  for (const k of [1, 2]) {
    if (r - k >= 1) n += hand[base + (r - k) - 1];
    if (r + k <= 9) n += hand[base + (r + k) - 1];
  }
  if (r <= 2 || r >= 8) n -= 1;
  return n;
}

// 估算已经锁牌的对手可能在等哪些牌。只用公开信息，不把打过的牌当成绝对安全牌。
function defenseCost(t,locked,left){
  let cost=0;
  for(const pl of locked){
    const suit=Math.floor(t/9),r=t%9;
    const suits=new Set(pl.melds.flatMap(m=>m.tiles.map(x=>Math.floor(x/9))));
    let risk=left[t]+(isJiang(t)?1:0);
    for(const [a,b] of [[-2,-1],[-1,1],[1,2]]){
      if(r+a>=0&&r+b<9&&left[t+a]&&left[t+b])risk+=1.5;
    }
    if(pl.melds.length>=2&&suits.size===1&&suits.has(suit))risk*=1.55;
    if(pl.discards.includes(t))risk*=.55;
    cost+=risk;
  }
  return cost;
}

// 引擎已扣除自己手牌、牌河、副露和亮墩。另扣对手还亮在手里的牌，
// 这些牌打出或移入副露时会同步从 reveal 移除。
export function liveKongOuts(g,seat,tile){
  const shown=g.players.flatMap((p,i)=>i===seat?[]:p.reveal?.tiles??[]);
  return g.kongWaits(seat,tile).reduce((n,w)=>{
    const held=shown.reduce((sum,t)=>sum+Number(t===w.tile),0);
    return n+Math.max(0,w.left-held);
  },0);
}

// 同样的番和余张，能接炮的听口比只等自己摸更有用。
// 使用与牌桌相同的接炮判定，不能把有门清自摸番等同于必须自摸。
export function waitValue(g,seat,opt){
  const p=g.players[seat],policy=policyFor(g,seat);
  const after={...p,hand:p.hand.slice()};
  after.hand[opt.tile]--;
  const from=(seat+1)%g.rules.seats;
  let value=0;
  for(const w of opt.waits){
    if(!w.left)continue;
    const claim=g.canClaimWin?.(after,w.tile,from)??true;
    const flexibility=claim ? 1 : policy[1]<0.1 ? .38 : .58;
    value+=w.left*flexibility*(1+Math.min(6,w.base/8)*policy[1]);
  }
  return value;
}
// 这些是公开出牌的线索，不据此断定他人听口，也不读取暗手或牌墙内容。
function lastOpenPair(g,seat){
  let dropped;
  for(let i=g.log.length-1;i>=0;i--){
    const e=g.log[i];
    if(e.seat!==seat)continue;
    if(e.ev==='discard'){
      if(dropped!=null||!isJiang(e.tile))return null;
      dropped=e.tile;
    }else if(e.ev==='claim'||e.ev==='reveal_claim'){
      if(dropped==null||!['chi','peng'].includes(e.kind))return null;
      return {dropped,tiles:e.kind==='peng'?[e.tile]:e.tiles};
    }else if(['draw','bu_draw','sea_take'].includes(e.ev))return null;
  }
  return null;
}
function nearRank(a,b){
  return Math.floor(a/9)===Math.floor(b/9)&&Math.abs(a-b)<=1;
}
export function publicDiscardRisk(g,seat,tiles,left,drawn){
  const risk=new Float32Array(27);
  const me=g.players[seat];
  for(const p of g.players){
    if(p===me)continue;
    // 第四手吃碰后退将：防原张、邻张及整组副露的内外沿。再摸牌后线索失效。
    if(p.melds.length===4){
      const clue=lastOpenPair(g,p.seat);
      if(clue?.tiles)for(const t of tiles){
        if(left[t]===0)continue;
        const pair=t===clue.dropped?13:nearRank(t,clue.dropped)?9:0;
        const group=clue.tiles.some(x=>nearRank(t,x))?9:0;
        risk[t]+=Math.max(pair,group)+(pair&&group?3:0);
      }
    }
    if(p.seat!==(seat+1)%g.rules.seats)continue;
    const count=p.melds.length;
    // 吃走的弃牌会从牌河移除，用出牌日志判断长期不打什么。
    const history=p.discards;
    if(history.length<6&&g.log.length<6&&count<2)continue;
    const drops=g.log.filter(e=>e.seat===p.seat&&e.ev==='discard').map(e=>e.tile);
    const seen=drops.length>=history.length?drops:history;
    const suit=t=>Math.floor(t/9);
    const suits=new Set(seen.map(suit));
    const openSuit=count?suit(p.melds[0].tiles[0]):-1;
    const oneSuit=count>=2&&p.melds.every(m=>suit(m.tiles[0])===openSuit);
    const allJiang=p.melds.every(m=>m.type!=='chi'&&m.tiles.every(isJiang));
    const noJiang=seen.length>=6&&!seen.some(isJiang);
    for(const t of tiles){
      const color=suit(t);
      const heldSuit=seen.length>=6&&suits.size===2&&!suits.has(color)&&
        p.melds.every(m=>suit(m.tiles[0])===color);
      const flush=(oneSuit&&color===openSuit?5+(count-2)*2:0)+(heldSuit?3:0);
      const jiang=isJiang(t)&&allJiang?((count>=2?6+(count-2)*3:0)+(noJiang?3:0)):0;
      if(!flush&&!jiang)continue;
      // 四副露时只剩单钓，手里没有三张可供直杠。
      const canKong=count<4&&left[t]>=3&&!g.isLocked(p.seat);
      risk[t]+=Math.max(flush,jiang)+(flush&&jiang?2:0)+(canKong&&count>=2?4:0);
    }
  }
  // 残局刚摸到某种幺九，四张都没在桌上露过。自己手里有多张则相应降权。
  if(drawn!=null&&(drawn%9===0||drawn%9===8)&&g.wall?.remaining?.()<=12&&
      left[drawn]+me.hand[drawn]===4&&!me.reveal?.tiles?.includes(drawn)){
    risk[drawn]+=left[drawn]*3;
  }
  return risk;
}

export function pickDiscard(g,seat){
  return rankDiscards(g,seat)[0]?.tile??-1;
}

export function rankDiscards(g, seat) {
  const p = g.players[seat];
  const style = ensureStyle(g, seat);
  const drawn = drawnTile(g, seat);
  const [defend,,,flush,pair,improve,,jiang]=policyFor(g,seat);

  // D28 开杠锁定：只能打刚摸到的那张
  if (g.isLocked(seat) && g.lastDrawn != null && p.hand[g.lastDrawn] > 0) return [{tile:g.lastDrawn,score:0}];

  // 将一色：先打非将牌；有多张非将时挑最没用的
  if(style==='jiang'){
    const tiles=p.hand.flatMap((n,t)=>n?[t]:[]);
    const pool=tiles.filter(t=>!isJiang(t));
    return (pool.length?pool:tiles).map(tile=>({tile,score:pool.length?
      (tile===drawn?10:-usefulness(p.hand,tile)):-Math.min(3,p.hand[tile])*6
    })).sort((a,b)=>b.score-a.score);
  }

  const tiles = [];
  for (let t = 0; t < 27; t++) if (p.hand[t] > 0) tiles.push(t);
  if (!tiles.length) return [];
  const locked=g.players.filter(pl=>pl!==p&&g.isLocked(pl.seat));
  const left=Array.from({length:27},(_,i)=>remainingOf(g,seat,i));
  const danger=publicDiscardRisk(g,seat,tiles,left,drawn);
  const suits=[0,0,0];
  for(const t of tiles)suits[Math.floor(t/9)]+=p.hand[t];
  for(const m of p.melds)suits[Math.floor(m.tiles[0]/9)]+=3;
  const main=suits.indexOf(Math.max(...suits));
  const mono=suits[main]>=8&&p.melds.every(m=>Math.floor(m.tiles[0]/9)===main);
  const pairs=p.hand.filter(c=>c>=2).length;
  const chasePairs=(!p.melds.length&&pairs>=4)||(pairs>=3&&p.melds.every(m=>m.type!=='chi'));
  const chaseJiang=jiangCount(p.hand)+p.melds.length*3>=7&&p.melds.every(m=>m.tiles.every(isJiang));
  const ranked=tiles.map(tile=>{
    const h=p.hand.slice();h[tile]--;
    const value=shape(h,p.melds.length);
    const safe=!danger[tile]&&g.players.some(other=>other!==p&&other.discards?.includes(tile));
    const risk=defenseCost(tile,locked,left);
    const plan=(mono&&Math.floor(tile/9)!==main?flush:0)+(chasePairs&&p.hand[tile]===1?pair:0)
      +(chaseJiang&&!isJiang(tile)?jiang:0);
    return {tile,value,score:value+plan+(safe?1:0)-usefulness(p.hand,tile)*.08-risk*defend};

  });
  // 听牌必须至少已有三组面子，七对、将一色另算。只用公开信息估计有效进张。
  if(g.canWinWith && ranked.some(o=>o.value>=90)){
    for(const opt of discardOptions(g,seat)){
      const live=waitValue(g,seat,opt);
      if(live<=0)continue;
      // 有活的大胡听口可以抢攻。小胡听牌之间的选择也要考虑放炮风险。
      const attack=opt.waits.some(w=>w.left>0&&w.bigs.length);
      const o=ranked.find(o=>o.tile===opt.tile);
      o.score+=1000+live*50;
      if(attack)danger[o.tile]=0;
      else if(danger[o.tile])o.score-=Math.min(live,defend*danger[o.tile]*.35)*50;
    }
  }
  for(const o of ranked)o.score-=danger[o.tile]*defend;
  // 没听时比较接近的拆法：下一摸能明显改善结构的牌越多越好。
  const best=Math.max(...ranked.map(o=>o.score));
  if(best<1000){
    for(const o of ranked.filter(x=>x.score>=best-4)){
      const h=p.hand.slice();h[o.tile]--;
      let outs=0;
      for(let t=0;t<27;t++)if(left[t]>0){
        h[t]++;
        if(shape(h,p.melds.length)>=o.value+11)outs+=left[t];
        h[t]--;
      }
      o.score+=Math.min(6,outs*improve);
    }
  }
  return ranked.sort((a,b)=>b.score-a.score);
}

// 在副本中先吃碰再试打，比较最好的活听，不提前摸牌。
// 认领的牌仍在原桌的牌河或亮墩里，余张统一以动作前的公开数量为准。
function claimWait(g,seat,c,t,hand,exposed){
  const type=c.kind,tiles=type==='peng'?[t,t,t]:c.tiles;
  const p=g.players[seat],trial=Object.create(g);
  trial.players=g.players.slice();
  trial.players[seat]={...p,hand,melds:[...p.melds,{type,tiles}]};
  let best=0;
  for(const opt of discardOptions(trial,seat)){
    for(const w of opt.waits){
      w.left=Math.max(0,remainingOf(g,seat,w.tile)-exposed.filter(x=>x===w.tile).length);
    }
    best=Math.max(best,waitValue(trial,seat,opt));
  }
  return best;
}

/** 从本家所有可选动作挑一项，跨座次的优先级交给牌局裁决。 */
export function botClaim(g, seat, offered=null) {
  const style = ensureStyle(g, seat);
  const mine = offered??(g.claimers() || []).filter((c) => c.seat === seat);
  if (!mine.length) return null;
  const policy=policyFor(g,seat);
  const hu=mine.find(c=>c.kind==='hu');
  if(hu)return hu;
  // 杠翻的几张牌可各自被认领。先挑本家愿意做的动作，再由牌局按原优先级裁定。
  let kong=null,outs=0;
  for(const c of mine){
    if(c.kind!=='gang'&&c.kind!=='continue_gang')continue;
    const left=liveKongOuts(g,seat,c.tile??g.lastDiscard);
    if(left>=policy[6]&&(!kong||left>outs)){kong=c;outs=left;}
  }
  if(kong)return kong;
  const p=g.players[seat];
  if(style==='jiang')return mine.find(c=>
    (c.kind==='peng'||c.kind==='bu')&&isJiang(c.tile??g.lastDiscard))||null;
  const exposed=g.phase==='REVEAL_CLAIM'?(g.revealed??[]):[];
  if(g.canWinWith&&waitTilesOf(g,seat).some(w=>
    w.left>exposed.reduce((n,t)=>n+Number(t===w.tile),0)))return null;
  const before=shape(p.hand,p.melds.length);
  let best=null,score=before+(p.melds.length?Math.min(2,policy[2]):policy[2]);
  const floor=score,compare=mine.filter(c=>c.kind==='chi'||c.kind==='peng').length>1;
  for(const c of mine){
    if(c.kind==='bu')return c;
    if(!['chi','peng'].includes(c.kind))continue;
    const t=c.tile??g.lastDiscard;
    const hand=p.hand.slice();
    for(const i of c.kind==='peng'?[t,t]:c.tiles.slice(0,2))hand[i]--;
    let value=-Infinity;
    for(let d=0;d<27;d++)if(hand[d]){
      hand[d]--;
      value=Math.max(value,shape(hand,p.melds.length+1));
      hand[d]++;
    }
    if(value>=90&&g.canWinWith&&(compare||value<=floor)){
      const live=claimWait(g,seat,c,t,hand,exposed);
      // 快攻与已开门的牌优先抓住进听机会。门清大胡路线保留原来的开门门槛。
      if(live>0&&(value>floor||live>=3&&(p.melds.length||policy[2]<0)))value+=1000+live*50;
    }
    if(value>score){best=c;score=value;}
  }
  return best;
}

// ---- 兼容旧调用 ----
export function pickClaim(claimers, seat) {
  const mine = (claimers || []).filter((c) => c.seat === seat);
  if (!mine.length) return null;
  return mine.reduce((best, c) => (CLAIM_ORDER[c.kind] < CLAIM_ORDER[best.kind] ? c : best), mine[0]);
}

// 每次只生成一个合法动作。真人超时不代做锁牌等不可撤回的选择。
export function botDecision(g,seat,{timeout=false,blocked=false}={}){
  const acts=g.available(seat);
  if(acts.includes('hu'))return {op:'win',args:[seat]};
  if(!timeout&&!blocked){
    const four=acts.find(a=>a.startsWith('an_gang:'));
    const kongs=acts.filter(a=>a.startsWith('kai_gang:')).map(a=>{
      const t=Number(a.split(':')[1]);
      return {a,outs:liveKongOuts(g,seat,t)};
    }).sort((a,b)=>b.outs-a.outs);
    const best=kongs[0];
    let choice=four||(best?.outs>=policyFor(g,seat)[6]?best.a:null);
    if(!choice&&acts.some(a=>a.startsWith('bu:'))){
      // 补和杠移出的手牌相同。补后能维持听口时，优先选未见张数较多的。
      // 没有活口的补不值得拆掉现有活听，尤其是七对或门清。
      const live=kongs.find(k=>k.outs>0&&acts.includes(k.a.replace('kai_gang:','bu:')));
      if(live)choice=live.a.replace('kai_gang:','bu:');
      else if(!discardOptions(g,seat).some(o=>o.waits.some(w=>w.left>0))){
        choice=acts.find(a=>a.startsWith('bu:'));
      }
    }
    if(choice){
      const [kind,t]=choice.split(':');
      return {op:'declare',args:[kind,Number(t),seat]};
    }
  }
  return {op:'discard',args:[pickDiscard(g,seat),seat]};
}
export function playBotTurn(g,options){
  const {op,args}=botDecision(g,g.current,options);
  return g[op](...args);
}

export function wantsSea(g, seat) {
  if (g.seaTile == null) return false;
  const p = g.players[seat];
  const c = p.hand.slice();
  c[g.seaTile] += 1;
  return g.canWinWith(p, c);
}

export function describeClaim(c) {
  if (!c) return '';
  return c.kind === 'chi' && c.tiles ? 'chi:' + c.tiles.join(',') : c.kind;
}

export function handText(hand) {
  const out = [];
  for (let t = 0; t < 27; t++) for (let i = 0; i < hand[t]; i++) out.push(t);
  return out.join(' ');
}
