import { Rng, payOne } from './rules.js';
// 纯计算层：不依赖 three.js / DOM / 动画。
// 只有"给定牌局状态 g 和手牌，算出结果"的纯函数，方便单独测试和替换渲染层。

/** 牌型清单（练习模式的靶子） */
export const HU_TYPES = ['any', '清一色', '七小对', '大对胡', '将一色', '门前清'];

/** 把牌数组转成 27 长度的计数数组 */
export function countsOf(tiles) {
  const c = new Array(27).fill(0);
  for (const t of tiles) c[t] += 1;
  return c;
}

/** 13 张手牌是否听牌：+1 张能胡即算 */
export function isTenpai13(g, p) {
  for (let t = 0; t < 27; t++) {
    if (p.hand[t] >= 4) continue;
    p.hand[t] += 1;
    const c = p.hand.slice();
    p.hand[t] -= 1;
    if (g.canWinWith(p, c)) return true;
  }
  return false;
}

/** 13/14 张都支持：14 张时逐张退一张再判 */
export function tenpaiNow(g, p) {
  const n = p.hand.reduce((a, b) => a + b, 0);
  const resting = 13 - 3 * p.melds.length;
  if (n === resting) return isTenpai13(g, p);
  if (n !== resting + 1) return false;
  for (let t = 0; t < 27; t++) {
    if (p.hand[t] <= 0) continue;
    p.hand[t] -= 1;
    const ok = isTenpai13(g, p);
    p.hand[t] += 1;
    if (ok) return true;
  }
  return false;
}

// 普通听口的每家倍率，未计抓鸟和杠上花等尚未发生的事件。
export function waitRates(g,seat,tile,discard=null){
  const me=g.players[seat],after={...me,hand:me.hand.slice()};
  if(discard!=null)after.hand[discard]--;
  const fromSeat=(seat+1)%g.rules.seats;
  const complete=g.withTile(after,tile);
  const {base,mode,cap}=g.rules;
  const rate=types=>payOne((types.length?8:2)*base,types.length||1,mode,0,0,cap)/base;
  // 副露后自摸与接炮的普通牌型一致，只算一次，接炮资格仍按房间规则判断。
  const closed=me.melds.length===0;
  const self=g.bigHuTypes(complete,{ignoreMenqing:!closed});
  const selfRate=rate(self);
  return {
    self:selfRate,closed:closed&&self.includes('门清'),
    claim:!g.canClaimWin(after,tile,fromSeat)?null:closed?rate(g.bigHuTypes(complete,{fromSeat})):selfRate
  };
}

/** 等待牌 + 剩余张数（扣掉自己手牌/副露、四家牌河、别人副露与亮牌） */
export function waitTilesOf(g, seat = 0) {
  const me = g.players[seat];
  const out = [];
  for (let t = 0; t < 27; t++) {
    if (me.hand[t] >= 4) continue;
    me.hand[t] += 1;
    const ok = g.canWinWith(me, me.hand.slice());
    me.hand[t] -= 1;
    if (!ok) continue;
    let used = me.hand[t];
    for (const m of me.melds) for (const x of m.tiles) if (x === t) used += 1;
    for (const pl of g.players) {
      for (const x of pl.discards) if (x === t) used += 1;
      if (pl !== me) {
        for (const m of pl.melds) for (const x of m.tiles) if (x === t) used += 1;
        if (pl.reveal) for (const x of pl.reveal.tiles) if (x === t) used += 1;
      }
    }
    out.push({ tile: t, left: Math.max(0, 4 - used) });
  }
  return out;
}

/** 某一类点数（rank=2/5/8）三色合计还剩多少张（扣掉自己手牌/副露、四家牌河、别人副露与亮牌） */
export function rankRemaining(g, seat, rank) {
  let used = 0;
  const me = g.players[seat];
  for (const suit of [0, 1, 2]) {
    const t = suit * 9 + (rank - 1);
    used += me.hand[t];
    for (const m of me.melds) for (const x of m.tiles) if (x === t) used += 1;
  }
  for (const pl of g.players) {
    for (const x of pl.discards) if ((x % 9) + 1 === rank) used += 1;
    if (pl !== me) {
      for (const m of pl.melds) for (const x of m.tiles) if ((x % 9) + 1 === rank) used += 1;
      if (pl.reveal) for (const x of pl.reveal.tiles) if ((x % 9) + 1 === rank) used += 1;
    }
  }
  return Math.max(0, 12 - used);
}

/** 某张牌 t 在牌桌上还剩几张（扣掉自己手牌/副露、四家牌河、别人副露与亮牌） */
export function remainingOf(g, seat, t) {
  const me = g.players[seat];
  let used = me.hand[t];
  for (const m of me.melds) for (const x of m.tiles) if (x === t) used += 1;
  for (const pl of g.players) {
    for (const x of pl.discards) if (x === t) used += 1;
    if (pl !== me) {
      for (const m of pl.melds) for (const x of m.tiles) if (x === t) used += 1;
      if (pl.reveal) for (const x of pl.reveal.tiles) if (x === t) used += 1;
    }
  }
  return Math.max(0, 4 - used);
}

/** 出牌参谋：遍历每张可打手牌，算「打掉后能听哪些牌、每张听牌的底分与剩余张数」。
 *  只返回能听牌的出张。底分按自摸口径估算（含门清，不含杠上花/海底/鸟）。
 *  base = n×base×2^(x-1)（乘算）或 n×base×x（加算），n=8(大胡)/2(小胡)，x=大胡数。 */
export function discardOptions(g, seat = 0) {
  const me = g.players[seat];
  const melds = me.melds.length;
  const meldTiles = me.melds.flatMap((m) => m.tiles);
  const hasChi = me.melds.some((m) => m.type === 'chi');
  const mode = g.rules.mode || 'mul';
  const B = g.rules.base || 1;
  const opts = [];
  for (let d = 0; d < 27; d++) {
    if (me.hand[d] <= 0) continue;
    me.hand[d] -= 1;                       // 打掉 d → 13 张
    const waits = [];
    for (let w = 0; w < 27; w++) {
      if (me.hand[w] >= 4) continue;
      me.hand[w] += 1;                     // 胡 w → 14 张
      const c = me.hand.slice();
      const ok = g.canWinWith(me, c);
      me.hand[w] -= 1;
      if (!ok) continue;
      const bigs = g.bigHuTypesOn(c, melds, { hasChi, meldTiles, fromSeat: null, ignoreMenqing:melds>0 });
      const n = bigs.length ? 8 : 2;
      const x = bigs.length || 1;
      const base = (mode === 'add' ? n * x : n * 2 ** (x - 1)) * B;
      waits.push({ tile: w, left: Math.max(0, remainingOf(g, seat, w) - Number(d === w)), base: Math.min(base, g.rules.cap || Infinity), bigs });
    }
    me.hand[d] += 1;                       // 还原
    if (waits.length) {
      opts.push({
        tile: d,
        waits,
        maxBase: Math.max(...waits.map((q) => q.base)),
        totalLeft: waits.reduce((a, b) => a + b.left, 0),
      });
    }
  }
  return opts;
}

// 在发牌前确定练习手牌，起手胡、亮牌、牌墙和机器人均使用同一副牌。
export function practiceWall(g, type) {
  if (!HU_TYPES.includes(type)) throw new Error('未知听牌练习');
  const wall = g.shuffled();
  const rng = new Rng(g.seed ^ 0xa781);
  const suits = rng.shuffle([0,1,2]);
  const mirror = rng.int(2);
  let target;
  if (type === 'any') {
    // 随机组成四组面子和一对将，再抽走一张。每组使用不同起点。
    const pool = rng.shuffle(Array.from({length:27}, (_,t)=>t));
    const pair = pool.find(t => [1,4,7].includes(t%9));
    target = [pair,pair];
    const counts = countsOf(target);
    for (const t of pool) {
      const start = Math.floor(t/9)*9 + Math.min(t%9,6);
      const group = rng.int(3) ? [start,start+1,start+2] : [t,t,t];
      if (group.some(x=>counts[x]+group.filter(y=>y===x).length>4)) continue;
      for (const x of group) { counts[x]++; target.push(x); }
      if (target.length === 14) break;
    }
    target.splice(rng.int(14),1);
  } else {
    const hands = {
      '清一色': [0,1,2,3,4,5,6,7,8,1,2,3,4],
      '七小对': [0,0,1,1,9,9,12,12,19,19,21,21,6],
      '大对胡': [0,0,0,9,9,9,18,18,18,3,3,3,4],
      '将一色': [1,1,4,4,7,7,10,10,13,16,19,22,25],
      '门前清': [0,1,2,3,4,5,15,16,17,18,19,20,13],
    };
    target = hands[type].map(t=>9*suits[Math.floor(t/9)]+(mirror?8-t%9:t%9));
  }
  // 0 号闲家在每轮发牌时拿第一张。已分配的位置不再参与交换。
  const fixed = new Set();
  target.forEach((t,i)=>{
    const at = i*g.rules.seats;
    const from = wall.findIndex((x,j)=>x===t && !fixed.has(j));
    if (from < 0) throw new Error('练习牌数量异常');
    [wall[at],wall[from]] = [wall[from],wall[at]];
    fixed.add(at);
  });
  return wall;
}

// 倒牌提示和结算共用同一称呼，避免把抢补小胡标成抢杠胡。
export function winTypeText(win,separator='、'){
  if(win.rob)return win.large?'抢杠胡':'抢补小胡';
  const types=win.bigs||[];
  return (win.kongDiscard?['杠上炮',...types]:types).join(separator)||'小胡';
}

// 胡张从暗手中单独摆出。一炮多响只有第一家实际拿走那张牌。
export function settledWinTiles(game,win){
  if(!win||game.phase!=='SETTLE')return null;
  let tile=win.tile??win.sea_bird;
  if(tile==null&&win.from==null){
    const turn=game.lastTurnIndex();
    if(game.selfDrawTurn(win.seat,turn))tile=turn<0?game.dealExtra:game.log[turn].tile;
  }
  if(!Number.isInteger(tile)||tile<0||tile>=27)return null;
  const p=game.players[win.seat];
  const inHand=win.took!==false&&p.hand[tile]>0?tile:null;
  const single={inHand,tiles:[{tile,hit:true}],gang:false};
  if(win.from!=null||!win.bigs?.includes('杠上花'))return single;

  // 开杠结算时亮牌已被收走。只取最后一次开杠，保留翻牌顺序与重复牌。
  const reveal=game.log.filter(e=>e.ev==='reveal_gang').at(-1);
  if(reveal?.seat!==win.seat||!reveal.tiles?.includes(tile)||inHand===null)return single;
  const hits=new Set(win.parts?.flatMap(part=>part.tiles)??[tile]);
  if(!win.parts){
    // 同型多胡的旧牌谱只留下代表张，按开杠时的原手牌逐张复核。
    const hand=p.hand.slice();
    hand[tile]--;
    for(const t of new Set(reveal.tiles)){
      if(t===tile)continue;
      hand[t]++;
      if(game.canWinWith(p,hand,{gang:true}))hits.add(t);
      hand[t]--;
    }
  }
  return {inHand,gang:true,tiles:reveal.tiles.map(t=>({tile:t,hit:hits.has(t)}))};
}

// 仅在摊牌后统计对手暗手，不把副露和弃牌算作扣牌。
export function settledWaits(game,seat=0){
  if(game.phase!=='SETTLE'||game.log.some(e=>e.ev==='win'&&e.seat===seat))return [];
  const me=game.players[seat];
  if(me.hand.reduce((a,b)=>a+b,0)!==13-3*me.melds.length)return [];
  const left=Array(27).fill(0);
  for(let i=0;i<108;i++)if(!game.wall.isTaken(i))left[game.wall.tiles[i]]++;
  return waitTilesOf(game,seat).map(({tile})=>({
    tile,wall:left[tile],held:game.players.reduce((n,p)=>n+(p===me?0:p.hand[tile]),0)
  }));
}
