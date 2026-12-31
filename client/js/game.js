// 长沙麻将 · 一局牌的状态机（由 engine/table.py 1:1 移植，规则见 规则说明书-v1.0.md）
import {
  TILE_KINDS, Rng, Wall, canKaiGang, countsFrom, dealHuTypes, empty, isTing, openingPick,
  isJiangYise, isWin, isWin258, isYao, settleXu, sum, tile, tileRank,
} from './rules.js';

export const DEFAULT_RULES = {
  seats: 4, birds: 2, mode: 'mul', cap: 0, base: 1,
  lockAfterGang: true, yaoJiang: false, selfDrawOnly: false, gangReveal: 4,
};

export const makePlayer = (seat) => ({
  seat,
  id: 1000 + seat,   // 单机伪 ID；联机时替换为真实用户 ID
  name: '',          // 联机用户名；单机留空
  hand: empty(),
  melds: [],
  discards: [],
  score: 0,
  dealHu: [],
  reveal: null,
  ting: false,
  anGang: [],
});

// 亮牌是当前手牌的公开子集。出牌或移入副露时同步移除，不能改动起手的历史记录。
function takeFromHand(p,t,n=1){
  p.hand[t]-=n;
  const shown=p.reveal?.tiles;
  if(!shown)return;
  for(let i=0;i<n;i++){
    const at=shown.indexOf(t);
    if(at<0)break;
    shown.splice(at,1);
  }
}

export class Game {
  constructor({ rules = {}, seed = 0, dealer = 0 } = {}) {
    this.rules = { ...DEFAULT_RULES, ...rules };
    this.seed = seed >>> 0;
    this.wallSide=this.seed%4;
    this.dealer = dealer;
    this.players = [];
    this.wall = null;
    this.current = 0;
    this.phase = 'IDLE';
    this.lastDiscard = null;
    this.lastDiscarder = null;
    this.log = [];
    this.dice = null;
    this.pending = null;
    this.revealed = [];
    this.revealStage = null;   // 开杠亮墩后的认领阶段：owner_hu → other_hu → claim
    this.revealX = 0;
    this.revealDice = [];
    this.dealExtra = null;
    this.seaTile = null;
    this.seaOrder = [];
    this.seaIndex = 0;
    this.seaUsed = false;
    this.gangDraw = false;
    this.locked = null;      // D28：开杠后锁定手牌的座位（null=未锁），锁定时只能摸什么打什么
    this.lastDrawn = null;   // 当前玩家刚摸到的那张（锁定状态下只能打它）
    // ---- 联机用：把玩家/机器人的外部操作记成可序列化的 intent（_replay 时不记，避免回放自增）
    this.intents = [];
    this.responses=[];
    this.rolls=[];
    this.fixedRolls=null;
    this._replay = false;
    // _replay 也用于服务器实时执行。只有还原旧牌谱时才允许按当年的抢胡结果重放。
    this.replayingHistory = false;
    for (const op of ['passSelf','discard', 'doClaim', 'declare', 'doRevealClaim', 'passClaims',
      'seaPass', 'seaTake', 'doMultiWin', 'resolveRobbing', 'passReveal',
      'win', 'doRevealOwnerWin', 'doRevealWin', 'revealNextStage']) {
      const orig = this[op].bind(this);
      this[op] = (...a) => {
        if (this._replay || this._acting) return orig(...a);
        this._acting = true;
        try {
          const turn=this.actionContext(op,a);
          const result = orig(...a);
          this.intents.push({op,args:a,...turn,responses:this.responses.splice(0)});
          return result;
        } finally { this._acting = false; }
      };
    }
  }

  // ------------------------------------------------------------ 发牌
  respond(seat,choice,source='player'){
    const passedHu=source==='player'&&!choice&&this.phase==='CLAIM'&&
      this.claimers().some(c=>c.seat===seat&&c.kind==='hu');
    const passedSelf=source==='player'&&!choice&&this.phase==='REVEAL_CLAIM'&&this.revealStage==='owner_hu'&&
      this.current===seat&&this.revealOwnerHuTile()!=null;
    this.responses.push({seat,source,passedHu,...(passedSelf?{passedSelf:true}:{}),kind:choice?.kind||'pass',tile:choice?.tile,tiles:choice?.tiles?.slice()});
  }

  actionContext(op,args){
    let seat=this.current;
    if(['doClaim','doRevealClaim','resolveRobbing','win'].includes(op))seat=args[0];
    if(['passClaims','doMultiWin','doRevealWin','passReveal'].includes(op))seat=null;
    if(op==='seaPass'||op==='seaTake')seat=this.seaOrder[this.seaIndex]??null;
    const context={seat,phase:this.phase,stage:this.revealStage,logIndex:this.log.length};
    // 操作成功后随牌谱保存，仅在结算时向客户端公开。
    const kongTile=op==='declare'&&args[0]==='kai_gang'?args[1]:
      op==='doClaim'&&args[1]==='gang'?this.lastDiscard:
      op==='doRevealClaim'&&['gang','continue_gang'].includes(args[1])?args[2]:null;
    if(kongTile!=null)context.kongWaits=this.kongWaits(seat,kongTile);
    if(op==='declare'&&args[0]==='bu')context.couldGang=this.available(seat).includes('kai_gang:'+args[1]);
    if(op==='discard'){
      const p=this.players[seat],hand=p.hand.slice();
      hand[args[0]]--;
      const wait=hand.findIndex((n,t)=>n<4&&isYao(t));
      if(wait>=0){
        hand[wait]++;
        if(isJiangYise(hand,p.melds.flatMap(m=>m.tiles),p.melds.filter(m=>m.tiles.length===4).length))
          context.jiangReady=true;
      }
    }
    if(op==='passSelf'||(op==='discard'&&this.available(seat).includes('hu')&&this.selfDrawTurn(seat)))context.passedSelf=true;
    if(op==='doRevealOwnerWin')context.hits=this.revealHits(this.players[this.current]);
    return context;
  }

  recordRoll(kind,values){
    const roll=this.fixedRolls?.[this.rolls.length];
    if(this.fixedRolls&&(!roll||roll.kind!==kind||!Array.isArray(roll.values)))throw Error('牌谱随机记录不匹配');
    const result=(roll?.values||values).slice();
    this.rolls.push({kind,values:result.slice()});return result;
  }

  start({ wallTiles = null, dice = null, rolls = null } = {}) {
    this.fixedRolls=rolls;this.rolls=[];this.responses=[];
    const n = this.rules.seats;
    this.players = Array.from({ length: n }, (_, i) => makePlayer(i));
    this.wall = new Wall(wallTiles || this.shuffled());
    this.dice = dice;
    this.current = this.dealer;
    // 老牌谱没有 dealFour，按原来的轮发顺序复原。
    for (let i = 0; i < 13*n; i++) {
      const seat=this.rules.dealFour&&n===4?openingPick(i,this.dealer).seat:i%n;
      this.players[seat].hand[this.wall.drawFront()] += 1;
    }
    const extra = this.wall.drawFront();
    this.players[this.dealer].hand[extra] += 1;
    this.dealExtra = extra;
    // 机器人风格由起手牌决定，两端重放不能依赖哪一端调用过选牌函数。
    for (const p of this.players) {
      p._style = p.hand.reduce((n, count, t) => n + (isYao(t) ? count : 0), 0) >= 8 ? 'jiang' : 'normal';
    }
    this.phase = 'TURN';
    for (const p of this.players) p.anGang = p.hand.flatMap((n, t) => n === 4 ? [t] : []);
    if (this.rules.dealHu !== false) this.settleDealHu();
    this.refreshTing();
  }

  shuffled() {
    const tiles = [];
    for (let t = 0; t < 27; t++) for (let k = 0; k < 4; k++) tiles.push(t);
    return new Rng(this.seed || 1).shuffle(tiles);
  }

  // ------------------------------------------------------------ 起手胡
  settleDealHu() {
    for (const p of this.players) {
      const types = dealHuTypes(p.hand);
      if (!types.length) continue;
      p.dealHu = types;
      const dice = this.rollBirds();
      const payers = [...Array(this.rules.seats).keys()].filter((s) => s !== p.seat);
      types.forEach((type, i) => {
        const r = settleXu({ mode: this.rules.mode, n: 2 * this.rules.base, x: 1, birdTiles: dice,
          winnerSeat: p.seat, payers, seatCount: this.rules.seats, cap: this.rules.cap });
        for (const [payer, amount] of Object.entries(r.pay)) {
          this.players[Number(payer)].score -= amount;
          p.score += amount;
        }
        this.log.push({ ev: 'deal_hu', seat: p.seat, type, dice: dice.slice(),
          pay: r.pay, seq: i });
      });
      p.reveal = { seat: p.seat, types: types.slice(), tiles: this.revealTiles(p, types), until: 'nextDraw' };
      this.log.push({ ev: 'reveal', ...p.reveal, tiles: p.reveal.tiles.slice() });
    }
  }

  // 骰子鸟只表示点数（D16 只看数字），不映射成任何实体牌，避免出现第 5 张牌；
  // 用 27..35 的虚拟鸟编号：tileRank(27 + rank - 1) 仍等于 rank
  diceBirdTile(rank) {
    return 27 + (rank - 1);
  }

  rollBirds() {
    if (this.dice) return this.recordRoll('deal',this.dice.slice(0,this.rules.birds).map(d=>this.diceBirdTile(d)));
    const rnd = new Rng((this.seed ^ 0x5eed ^ this.log.length) >>> 0);
    return this.recordRoll('deal',Array.from({ length: this.rules.birds }, () => this.diceBirdTile(1 + rnd.int(6))));
  }

  rollDiceBirds() {
    const n = this.rules.birds;
    const rnd = new Rng(((this.seed ^ 0xa116) ^ this.log.length) >>> 0);
    return this.recordRoll('bonus',Array.from({ length: n }, () => this.diceBirdTile(1 + rnd.int(6))));
  }

  revealTiles(p) {
    // 起手胡亮牌：整手牌全部翻正，避免“只亮三/四张”与看牌(全手牌)不一致、也避免六六顺+大四喜重复计数
    const hand = [];
    for (let t = 0; t < 27; t++) for (let k = 0; k < p.hand[t]; k++) hand.push(t);
    return hand;
  }

  // ------------------------------------------------------------ 查询
  isLocked(seat) {
    return this.locked===seat || (this.rules.lockAfterGang && this.log.some(e=>e.ev==='reveal_gang'&&e.seat===seat));
  }

  lastTurnIndex(){
    for(let i=this.log.length-1;i>=0;i--)if(['draw','bu_draw','claim','reveal_claim','discard'].includes(this.log[i].ev))return i;
    return -1;
  }

  selfDrawTurn(seat,index=this.lastTurnIndex()){
    const e=this.log[index];
    return e?e.seat===seat&&['draw','bu_draw'].includes(e.ev):seat===this.dealer;
  }

  passSelf(seat=this.current){
    if(!this.selfDrawTurn(seat)||!this.available(seat).includes('hu'))throw Error('当前不能放弃自摸');
    // 保留出牌及杠补选择，不改变骰子使用的日志序号。
    this.passedSelfAt=this.lastTurnIndex();
  }

  available(seat, preview=false) {
    if (this.phase !== 'TURN' || seat !== this.current) return [];
    const p = this.players[seat];
    const acts = ['discard'];
    const locked=this.isLocked(seat);
    // 吃碰后即便牌型完整，也不能把刚放过的炮算成自摸。
    const turn=this.lastTurnIndex();
    if (this.selfDrawTurn(seat,turn)&&this.passedSelfAt!==turn&&this.canWinWith(p, p.hand, { gang: this.gangDraw })) acts.push('hu');
    for (let t = 0; t < 27; t++) {
      if (locked && t!==this.lastDrawn) continue;
      if (p.hand[t] === 4) {
        if (this.gangTenpaiOk(seat, p.hand, t)) acts.push(`kai_gang:${t}`);
        if(preview||!locked)acts.push(`bu:${t}`);
        if (!locked&&!p.anGang.includes(t)) acts.push(`an_gang:${t}`);
      } else if (p.hand[t] === 1 && p.melds.some((m) => m.type === 'peng' && m.tiles[0] === t)) {
        if (this.gangTenpaiOk(seat, p.hand, t, 1)) acts.push(`kai_gang:${t}`);
        if(preview||!locked)acts.push(`bu:${t}`);
      }
    }
    return acts;
  }

  canWinWith(p, c, { gang = false, fromSeat = null, sea = false } = {}) {
    // 将一色：所有牌都是 2/5/8 且总张数 = 14 + 杠数，不要求结构（D 大胡之一）
    const meldTiles = p.melds.flatMap((m) => m.tiles);
    const gangCount = p.melds.filter((m) => m.tiles.length === 4).length;
    if (isJiangYise(c, meldTiles, gangCount)) return true;
    const S = 4 - p.melds.length;
    if (!isWin(c.slice(), S)) return false;
    if (this.rules.yaoJiang) return isWin258(c.slice(), S);
    if (!p.melds.length && fromSeat === null) return true;   // D40：门清必须自摸，点炮/抢杠/海底不给门清
    if (isWin258(c.slice(), S)) return true;
    return this.bigHuTypesOn(c, p.melds.length, {
      ignoreMenqing: true, gang, fromSeat, sea,
      hasChi: p.melds.some((m) => m.type === 'chi'),
      meldTiles: p.melds.flatMap((m) => m.tiles),
    }).length > 0;
  }

  refreshTing() {
    for (const p of this.players) p.ting = this.isTingFor(p);
  }

  // 杠后听口按通常的听牌规则计算。使用动作前的可见牌，避免重复扣除被杠走的弃牌。
  kongWaits(seat,t){
    const p=this.players[seat],known=p.hand.slice(),hand=p.hand.slice();
    for(const player of this.players){
      for(const tile of player.discards)known[tile]++;
      for(const meld of player.melds)for(const tile of meld.tiles)known[tile]++;
    }
    if(this.phase==='REVEAL_CLAIM')for(const tile of this.revealed)known[tile]++;
    const melds=p.melds.filter(m=>m.type!=='peng'||m.tiles[0]!==t);
    melds.push({type:'kai_gang',tiles:[t,t,t,t]});
    hand[t]=0;
    const after={...p,hand,melds},waits=[];
    for(let tile=0;tile<TILE_KINDS;tile++){
      if(hand[tile]>=4||tile===t)continue;
      hand[tile]++;
      if(this.canWinWith(after,hand))waits.push({tile,left:Math.max(0,4-known[tile])});
      hand[tile]--;
    }
    return waits;
  }

  // 开杠资格（完整判定）：扣掉要杠的牌后，剩余手牌必须仍处于听牌状态（存在一张摸牌能胡）——结构 + 258 将 + 将一色 + 番型
  // inHand：4=暗杠/开杠（手里 4 张）、3=明杠（手里 3 张 + 吃进别人打的 1 张）、1=碰后再摸到第 4 张
  gangTenpaiOk(seat, hand, t, inHand = 4) {
    const p = this.players[seat];
    const savedHand = p.hand;
    const savedMelds = p.melds;
    const c = hand.slice();
    c[t] -= inHand;
    p.melds = p.melds.slice();
    if (inHand === 1) {
      const i = p.melds.findIndex((m) => m.type === 'peng' && m.tiles[0] === t);
      if (i >= 0) p.melds[i] = { type: 'kai_gang', tiles: [t, t, t, t] };
    } else {
      p.melds.push({ type: 'kai_gang', tiles: [t, t, t, t] });
    }
    p.hand = c;
    try {
      for (let u = 0; u < TILE_KINDS; u++) {
        if (c[u] >= 4) continue;
        p.hand[u] += 1;
        const ok = this.canWinWith(p, p.hand);
        p.hand[u] -= 1;
        if (ok) return true;
      }
      return false;
    } finally {
      p.hand = savedHand;
      p.melds = savedMelds;
    }
  }

  isTingFor(p) {
    for (let t = 0; t < 27; t++) {
      if (p.hand[t] >= 4) continue;
      p.hand[t] += 1;
      const ok = this.canWinWith(p, p.hand);
      p.hand[t] -= 1;
      if (ok) return true;
    }
    return false;
  }

  // ------------------------------------------------------------ 摸 / 打
  get showdown(){return this.log.some(e=>e.ev==='showdown');}

  draw(seat = this.current) {
    // 第四家完成杠牌结算后才会走到下一次摸牌。翻牌或抢胡期间仍保密。
    if(this.rules.lockAfterGang&&this.players.length===4&&!this.showdown&&
       this.players.every(p=>this.isLocked(p.seat)))this.log.push({ev:'showdown'});
    const p = this.players[seat];
    if (!this.seaUsed && this.wall && this.wall.remaining() === 1) {
      this.startSea();
      return null;
    }
    if (p.reveal && p.reveal.until === 'nextDraw') {
      this.log.push({ ev: 'reveal_off', seat });
      p.reveal = null;
    }
    const t = this.wall.drawFront();
    if (t === null) {
      this.phase = 'SETTLE';
      this.log.push({ ev: 'liuju' });
      return null;
    }
    p.hand[t] += 1;
    this.phase = 'TURN';
    this.gangDraw = false;
    this.lastDrawn = t;
    this.log.push({ ev: 'draw', seat, tile: t, slots:this.wall.lastSlots.slice() });
    this.refreshTing();
    return t;
  }

  discard(t, seat = this.current) {
    if (this.phase !== 'TURN' || seat !== this.current) throw new Error('只能在自己的回合出牌');
    const p = this.players[seat];
    if (!(p.hand[t] > 0)) throw new Error('手里没有这张牌');
    if (this.isLocked(seat) && t !== this.lastDrawn) {
      throw new Error('开杠后手牌已锁定，只能打刚摸到的那张');
    }
    if (sum(p.hand) % 3 !== 2) throw new Error(`出牌前手牌张数不对：${sum(p.hand)}`);
    // 中途四喜仅在凑齐的回合有效。
    p.hand.forEach((n, i) => { if (n === 4 && !p.anGang.includes(i)) p.anGang.push(i); });
    takeFromHand(p,t);
    p.discards.push(t);
    this.lastDiscard = t;
    this.lastDiscarder = seat;
    this.phase = 'CLAIM';
    this.gangDraw = false;
    this.log.push({ ev: 'discard', seat, tile: t });
    this.refreshTing();
  }

  // ------------------------------------------------------------ 认领
  canClaimWin(p,t,fromSeat) {
    const c=p.hand.slice();
    c[t]+=1;
    return this.canWinWith(p,c,{fromSeat})&&(!this.rules.selfDrawOnly||this.isBigHuWith(p,t));
  }

  claimers() {
    const out = [];
    const t = this.lastDiscard;
    if (t == null) return out;
    for (const p of this.players) {
      if (p.seat === this.lastDiscarder) continue;
      if (this.canClaimWin(p,t,this.lastDiscarder)) {
        out.push({ seat: p.seat, kind: 'hu' });
      }
      if (this.isLocked(p.seat)) continue;   // D28：锁定后不能吃/碰/杠，只能胡
      if (p.hand[t] === 3) {
        if (this.gangTenpaiOk(p.seat, p.hand, t, 3)) {
          out.push({ seat: p.seat, kind: 'gang' });   // 听牌 → 开杠（摇骰亮墩）
        } else {
          out.push({ seat: p.seat, kind: 'bu' });      // 没听牌 → 补（明杠补 1 张）
        }
      }
      if (p.hand[t] >= 2) out.push({ seat: p.seat, kind: 'peng' });
      if (p.seat === (this.lastDiscarder + 1) % this.rules.seats) {
        for (const [a, b, tt] of chiOptions(p.hand, t)) {
          out.push({ seat: p.seat, kind: 'chi', tiles: [a, b, tt] });
        }
      }
    }
    const order = { hu: 0, gang: 1, bu: 2, peng: 3, chi: 4 };
    return out.sort((x, y) => order[x.kind] - order[y.kind]);
  }

  doClaim(seat, kind, tiles = null) {
    if(this.isLocked(seat)&&kind!=='hu')throw Error('已锁牌，只能胡牌');
    const p = this.players[seat];
    const t = this.lastDiscard;
    if (kind === 'hu') {
      const dp = this.players[this.lastDiscarder];
      if (dp.discards.length && dp.discards[dp.discards.length - 1] === t) dp.discards.pop();
      this.win(seat, { from: this.lastDiscarder, tile: t });
      return;
    }
    if (kind === 'peng') {
      takeFromHand(p,t,2);
      p.melds.push({ type: 'peng', tiles: [t, t, t] });
    } else if (kind === 'gang' || kind === 'bu') {
      if (kind === 'gang' && !this.gangTenpaiOk(seat, p.hand, t, 3)) throw new Error('未听牌不能开杠');
      takeFromHand(p,t,3);
      p.melds.push({ type: 'gang', tiles: [t, t, t, t] });
    } else if (kind === 'chi') {
      if (!tiles || !tiles.includes(t)) throw new Error('吃牌必须包含打出的那张');
      for (const x of tiles) if (x !== t) takeFromHand(p,x);
      p.melds.push({ type: 'chi', tiles: tiles.slice() });
    } else throw new Error(kind);
    this.players[this.lastDiscarder].discards.pop();
    this.lastDiscard = null;
    this.lastDiscarder = null;
    this.current = seat;
    this.log.push({ ev: 'claim', seat, kind, tile: t, tiles: p.melds[p.melds.length - 1].tiles.slice() });
    if (kind === 'gang' || kind === 'bu') {
      // 直杠 = 明杠：先抢杠询问（D26），无人抢 → 杠=摇骰亮墩 / 补=补 1 张
      this.pending = { kind: kind === 'gang' ? 'kai_gang' : 'bu', tile: t, seat };
      this.phase = 'ROBBING';
      return;
    }
    this.phase = 'TURN';
    this.refreshTing();
  }

  withTile(p, t) {
    const q = { ...p, hand: p.hand.slice(), melds: p.melds.slice() };
    q.hand[t] += 1;
    return q;
  }

  doMultiWin(seats) {
    if (this.phase === 'SETTLE') throw new Error('本局已结算');
    const disc = this.lastDiscard;
    const dealer = this.lastDiscarder;
    if (disc == null || dealer == null) throw new Error('没有可胡的弃牌');
    const winners = [...new Set(seats)].filter((s) => s !== dealer);
    if (!winners.length) throw new Error('没有胡家');
    if (this.rules.selfDrawOnly) {
      // D4：小胡必须自摸，点炮只能胡大胡（防御性过滤，正常应已被 claimers 拦住）
      const bigOnly = winners.filter((s) =>
        this.bigHuTypes(this.withTile(this.players[s], disc), { fromSeat: dealer }).length);
      if (!bigOnly.length) throw new Error('小胡不能点炮（D4）');
      winners.length = 0;
      winners.push(...bigOnly);
    }
    const dp = this.players[dealer];
    if (dp.discards.length && dp.discards[dp.discards.length - 1] === disc) dp.discards.pop();
    const birds = this.drawBirds(this.rules.birds);
    let first = true;
    for (const seat of winners) {
      const p = this.players[seat];
      const took = first;
      if (took) p.hand[disc] += 1;
      const bigs = this.bigHuTypes(took ? p : this.withTile(p, disc), { fromSeat: dealer });
      const [n, x] = bigs.length ? [8, bigs.length] : [2, 1];
      const r = settleXu({ mode: this.rules.mode, n: n * this.rules.base, x, birdTiles: birds, winnerSeat: seat,
        birdSeat: winners.length > 1 ? dealer : seat, payers: [dealer], seatCount: this.rules.seats, cap: this.rules.cap });
      for (const [payer, amount] of Object.entries(r.pay)) {
        this.players[Number(payer)].score -= amount;
        p.score += amount;
      }
      this.log.push({ ev: 'win', seat, from: dealer, tile: disc, bigs: bigs.slice(), x,
        birds: birds.slice(), birdSlots:this.birdSlots?.slice()||[], pay: r.pay, multi: winners.length, took });
      first = false;
    }
    this.phase = 'SETTLE';
    this.lastDiscard = null;
    this.lastDiscarder = null;
    this.refreshTing();
  }

  passClaims() {
    this.current = (this.lastDiscarder + 1) % this.rules.seats;
    this.phase = 'TURN';
    this.lastDiscard = null;
    this.lastDiscarder = null;
    this.draw();
  }

  // 在发牌前保存上局总分，起手胡也计入本局增减。
  static roundSetup(previous, seed, rules) {
    const done = previous?.phase === 'SETTLE';
    return {
      dealer: done ? previous.nextDealer : seed % rules.seats,
      scores: done ? previous.players.map(p => p.score) : Array(rules.seats).fill(0),
    };
  }

  paymentsFor(seat) {
    let early = 0, gain = 0, loss = 0;
    for (const e of this.log) {
      if (!e.pay) continue;
      const received = e.seat === seat ? sum(Object.values(e.pay)) : 0;
      const paid = e.pay[seat] || 0;
      if (e.ev === 'win') { gain += received; loss += paid; }
      else if (e.ev === 'deal_hu' || e.ev === 'an_gang') early += received - paid;
    }
    return { early, gain, loss };
  }

  // 只看终局胡家。吃浑、抓鸟、赢分和一人杠上花胡多张均不改变坐庄人。
  get nextDealer() {
    if (this.phase !== 'SETTLE' && this.phase !== 'OVER') return this.dealer;
    for (let i = this.log.length - 1; i >= 0; i--) {
      const e = this.log[i];
      if (e.ev === 'liuju') return this.dealer;
      if (e.ev === 'win') {
        if ((e.multi || 1) >= 2 && e.from != null) return e.from;
        return e.seat ?? this.dealer;
      }
    }
    return this.dealer;
  }

  // ------------------------------------------------------------ 抢海底
  startSea() {
    const t = this.wall.peekLast();
    if (t === null) {
      this.phase = 'SETTLE';
      this.log.push({ ev: 'liuju' });
      return;
    }
    this.seaTile = t;
    this.refreshTing();
    this.seaOrder = Array.from({ length: this.rules.seats },
      (_, i) => (this.current + i) % this.rules.seats);
    this.seaIndex = 0;
    this.phase = 'SEA';
    this.log.push({ ev: 'sea_start', seat: this.current, tile: t });
  }

  seaAsker() {
    if (this.phase !== 'SEA' || !this.seaOrder.length) return null;
    return this.seaOrder[this.seaIndex];
  }

  seaAvailable(seat) {
    if (this.phase !== 'SEA' || seat !== this.seaAsker()) return [];
    const p = this.players[seat];
    return p.ting ? ['sea_take', 'sea_pass'] : ['sea_pass'];
  }

  seaPass() {
    if (this.phase !== 'SEA' || !this.seaOrder.length) throw new Error('当前不是抢海底阶段');
    const seat = this.seaOrder[this.seaIndex];
    this.log.push({ ev: 'sea_pass', seat });
    this.seaIndex += 1;
    if (this.seaIndex >= this.seaOrder.length) {
      this.seaUsed = true;
      this.seaTile = null;
      this.phase = 'SETTLE';
      this.log.push({ ev: 'liuju', reason: 'sea' });
    }
  }

  seaTake() {
    if (this.phase !== 'SEA' || !this.seaOrder.length) throw new Error('当前不是抢海底阶段');
    const seat = this.seaOrder[this.seaIndex];
    if (!this.seaAvailable(seat).includes('sea_take')) throw new Error('未听牌不能抢海底');
    const t = this.wall.drawLast();
    if (t === null) throw new Error('海底牌不见了');
    const p = this.players[seat];
    p.hand[t] += 1;
    this.seaUsed = true;
    this.seaIndex = this.seaOrder.length;
    this.seaTile = null;
    this.log.push({ ev: 'sea_take', seat, tile: t, slots:this.wall.lastSlots.slice() });
    if (this.canWinWith(p, p.hand, { sea: true })) {
      this.win(seat, { seaBonus: true, seaBird: t });
      return;
    }
    p.hand[t] -= 1;
    const n = this.seaOrder.length;
    for (let i = 1; i < n; i++) {
      const other = this.seaOrder[(this.seaOrder.indexOf(seat) + i) % n];
      const q = this.players[other];
      const c = q.hand.slice();
      c[t] += 1;
      if (this.canWinWith(q, c, { fromSeat: seat, sea: true })) {
        this.win(other, { from: seat, tile: t, seaBonus: true, seaBird: t });
        return;
      }
    }
    p.discards.push(t);
    this.log.push({ ev: 'sea_discard', seat, tile: t });
    this.phase = 'SETTLE';
    this.log.push({ ev: 'liuju', reason: 'sea' });
  }

  // ------------------------------------------------------------ 补 / 开杠 / 抢杠
  declare(kind, t, seat = this.current) {
    if (this.phase !== 'TURN' || seat !== this.current) throw new Error('只能在自己的回合操作');
    const p = this.players[seat];
    if (!['bu', 'kai_gang', 'an_gang'].includes(kind)) throw new Error(kind);
    if(this.isLocked(seat)&&(kind!=='kai_gang'||t!==this.lastDrawn))throw Error('已锁牌，只能用摸到的牌续杠');
    const inHand = p.hand[t];
    const peng = p.melds.find((m) => m.type === 'peng' && m.tiles[0] === t);

    if (kind === 'an_gang') {
      if (!(inHand === 4 && !peng)) throw new Error('暗杠要手里 4 张');
      if (p.anGang.includes(t)) throw new Error('这张已经暗杠过了');
      const dice = this.rollDiceBirds();
      const payers = [...Array(this.rules.seats).keys()].filter((s) => s !== seat);
      const r = settleXu({ mode: this.rules.mode, n: 2 * this.rules.base, x: 1, birdTiles: dice,
        winnerSeat: seat, payers, seatCount: this.rules.seats, cap: this.rules.cap });
      for (const [payer, amount] of Object.entries(r.pay)) {
        this.players[Number(payer)].score -= amount;
        p.score += amount;
      }
      p.anGang.push(t);
      p.reveal = { seat, types: ['中途四喜'], tiles: [t,t,t,t], until: 'nextDraw' };
      this.log.push({ ev: 'an_gang', seat, tile: t, dice: dice.slice(), pay: r.pay });
      return;
    }

    if (!(inHand === 4 || (inHand === 1 && peng))) throw new Error('手里必须有 4 张相同（或碰后再摸到）');
    if (kind === 'kai_gang' && !this.gangTenpaiOk(seat, p.hand, t, inHand)) {
      throw new Error('未听牌不能开杠');
    }
    if (inHand === 4) {
      takeFromHand(p,t,4);
      p.melds.push({ type: kind, concealed:true, tiles: [t, t, t, t] });
    } else {
      takeFromHand(p,t);
      peng.type = kind;
      peng.tiles = [t, t, t, t];
    }
    this.log.push({ ev: 'declare', seat, kind, tile: t });
    this.pending = { kind, tile: t, seat };
    this.phase = 'ROBBING';
  }

  concealedDeclaration() {
    const d=this.pending;
    return !!d && this.players[d.seat].melds.some(m=>m.concealed&&m.tiles.length===4&&m.tiles[0]===d.tile);
  }

  robbers() {
    if (this.phase !== 'ROBBING' || !this.pending) return [];
    // 中途四喜只亮牌，不改变这四张的来源。暗补和暗杠均无抢胡人选。
    // 保留无抢胡的自动推进动作，保证联机序号、亮墩和旧牌谱一致。
    if (this.concealedDeclaration()) return [];
    if (this.pending.kind === 'bu' && this.rules.selfDrawOnly) return [];  // 补被抢=小胡，D4 开则小胡不能抢
    const t = this.pending.tile;
    const owner = this.pending.seat;
    const out = [];
    // 抢杠只收一位胡家，同档从开杠者的下家起算，不能固定让 0 号位优先。
    for (let step=1;step<this.players.length;step++) {
      const p=this.players[(owner+step)%this.players.length];
      const c = p.hand.slice();
      c[t] += 1;
      if (!this.canWinWith(p, c, { fromSeat: owner, gang: this.pending.kind !== 'bu' })) continue;
      out.push(p.seat);
    }
    return out;
  }

  isBigHuWith(p, t) {
    const saved = p.hand;
    const c = saved.slice();
    c[t] += 1;
    p.hand = c;
    try { return this.bigHuTypes(p, { ignoreMenqing: true }).length > 0; } finally { p.hand = saved; }
  }

  resolveRobbing(robber = null) {
    if (this.phase !== 'ROBBING' || !this.pending) throw new Error('当前不是抢杠阶段');
    if (robber!=null && !this.replayingHistory && !this.robbers().includes(robber))
      throw new Error('当前不能抢胡');
    const { tile: t, seat: owner, kind } = this.pending;
    this.pending = null;
    if (robber != null) {
      const m = this.players[owner].melds.find(
        (x) => x.tiles.length === 4 && x.tiles[0] === t);
      if (m) { m.type = 'peng'; m.tiles = [t, t, t]; }
      this.log.push({ ev: 'rob', seat: robber, from: owner, kind, tile: t });
      this.win(robber, { from: owner, tile: t, ignoreMenqing: true, forced: kind === 'bu' ? [2, 1] : [8, 1], rob: true });
      return;
    }
    if (kind === 'bu') this.afterBu(owner);
    else this.doReveal(owner);
  }

  afterBu(seat) {
    const t = this.wall.drawBack();
    if (t === null) {
      this.phase = 'SETTLE';
      this.log.push({ ev: 'liuju' });
      return;
    }
    if (this.players[seat].reveal) {
      this.players[seat].reveal = null;
      this.log.push({ ev: 'reveal_off', seat });
    }
    this.players[seat].hand[t] += 1;
    this.current = seat;
    this.phase = 'TURN';
    this.gangDraw = false;
    this.lastDrawn = t;
    this.log.push({ ev: 'bu_draw', seat, tile: t, slots:this.wall.lastSlots.slice() });
    this.refreshTing();
  }

  doReveal(seat) {
    const rnd = new Rng((this.seed ^ (seat << 8) ^ this.log.length) >>> 0);
    const dice = this.recordRoll('gang',[1 + rnd.int(6), 1 + rnd.int(6)]);
    const total = dice[0] + dice[1];
    let x = total;
    const small = Math.min(...dice);
    if (this.rules.gangSmall !== false && !this.wall.pileAvailable(54 - x) && small < x && this.wall.pileAvailable(54 - small)) {
      x = small;
      this.log.push({ ev: 'reveal_small', seat, dice: dice.slice(), sum: total, x });
    }
    this.revealDice = dice.slice();
    this.revealX = x;
    this.revealed = this.wall.revealFromBack(x, this.rules.gangReveal);
    const rec = { ev: 'reveal_gang', seat, dice: dice.slice(), x, tiles: this.revealed.slice(),slots:this.wall.lastSlots.slice() };
    if (x !== total) rec.sum = total;
    this.log.push(rec);
    if (!this.revealed.length) {
      this.log.push({ ev: 'reveal_empty', seat });
      this.current = (seat + 1) % this.rules.seats;   // 越界无事发生：杠已亮出，轮到下家
      this.phase = 'TURN';
      this.draw();
      return;
    }
    this.current = seat;
    this.phase = 'REVEAL_CLAIM';
    this.revealStage = 'owner_hu';
  }

  revealedTiles() {
    // 保持原始张数（含重复），供弹窗展示；判胡/认领逻辑内部自行去重
    return this.revealed.slice();
  }

  // 开杠者（A）能自摸胡的牌；返回 tile 或 null
  revealOwnerHuTile() {
    const owner = this.current;
    const p = this.players[owner];
    for (const t of [...new Set(this.revealed)]) {
      const c = p.hand.slice();
      c[t] += 1;
      if (this.canWinWith(p, c, { gang: true })) return t;
    }
    return null;
  }

  // 其余三家能点炮胡的牌；返回 [{seat, tile}]（每人一个，取第一张能胡的）
  revealOtherHus() {
    const owner = this.current;
    const out = [];
    for (const p of this.players) {
      if (p.seat === owner) continue;
      for (const t of [...new Set(this.revealed)]) {
        const c = p.hand.slice();
        c[t] += 1;
        if (this.canWinWith(p, c, { gang: true, fromSeat: owner })) { out.push({ seat: p.seat, tile: t }); break; }
      }
    }
    return out;
  }

  revealClaimers() {
    if (this.phase !== 'REVEAL_CLAIM') return [];
    if (this.revealStage === 'owner_hu') {
      const tile = this.revealOwnerHuTile();
      if (tile != null) return [{ seat: this.current, kind: 'hu', tile }];
    }
    if (this.revealStage !== 'claim') {
      const hus = this.revealOtherHus();
      if (hus.length) return hus.map(h => ({ ...h, kind: 'hu' }));
    }
    return this.revealClaims();
  }

  // 非胡认领（杠/碰/吃），已按「A杠 > 他人杠 > 碰 > 吃」+ 摸牌顺序排好
  revealClaims() {
    const owner = this.current;
    const tiles = [...new Set(this.revealed)];
    const claims = [];
    for (const t of tiles) {
      if (this.players[owner].hand[t] === 3) {
        const c = this.players[owner].hand.slice();
        c[t] += 1;
        if (this.gangTenpaiOk(owner, c, t, 4)) claims.push({ seat: owner, kind: 'continue_gang', tile: t, prio: 0 });
      }
    }
    for (const p of this.players) {
      if (p.seat === owner || this.isLocked(p.seat)) continue;
      for (const t of tiles) {
        if (p.hand[t] === 3 && this.gangTenpaiOk(p.seat, p.hand, t, 3)) {
          claims.push({ seat: p.seat, kind: 'gang', tile: t, prio: 1 });
        }
        if (p.hand[t] >= 2) claims.push({ seat: p.seat, kind: 'peng', tile: t, prio: 2 });
        if (p.seat === (owner + 1) % this.rules.seats) {
          for (const [a, b, tt] of chiOptions(p.hand, t)) {
            claims.push({ seat: p.seat, kind: 'chi', tile: t, tiles: [a, b, tt], prio: 3 });
          }
        }
      }
    }
    const order = (seat) => (seat - owner + this.rules.seats) % this.rules.seats;
    claims.sort((a, b) => a.prio - b.prio || order(a.seat) - order(b.seat));
    return claims;
  }

  revealHits(p) {
    return this.revealed.filter(t => this.canWinWith(p, this.withTile(p, t).hand, {
      gang: true, fromSeat: p.seat === this.current ? null : this.current,
    })).length;
  }

  // 开杠者自摸胡（A 自己亮墩后胡 = 杠上花，不是抢杠）
  doRevealOwnerWin(tile) {
    const owner = this.current;
    // 每张用同一副原手牌独立判型。同型叠加杠上花，异型分笔计鸟和封顶。
    const p = this.players[owner];
    const groups = new Map();
    for (const t of this.revealed) {
      const candidate = this.withTile(p, t);
      if (!this.canWinWith(p, candidate.hand, { gang: true })) continue;
      const bigs = this.bigHuTypes(candidate, { gang: true });
      const key = bigs.join('|');
      if (!groups.has(key)) groups.set(key, { bigs, tiles: [], x: bigs.length - 1 });
      const group = groups.get(key);
      group.tiles.push(t);
      group.x++;
    }
    const parts = [...groups.values()].sort((a,b) => b.x - a.x);
    if (!parts.some(part => part.tiles.includes(tile))) throw new Error('该亮牌不能胡');
    const bigs = [...new Set(parts.flatMap(part => part.bigs))];
    this.win(owner, { from: null, tile, forced: [8, parts[0].x], bigs,
      parts: parts.length > 1 ? parts : null });
    this.consumeRevealed(owner, [tile]);
    this.revealStage = null;
  }

  // 抢杠多响炮：所有能胡的都胡，开杠者点炮
  doRevealWin(seats) {
    const owner = this.current;
    if (new Set(seats.map(w => w.seat)).size !== seats.length) throw new Error('亮牌胡家重复');
    if (!seats.length) throw new Error('没有胡家');
    const birds = this.drawBirds(this.rules.birds);
    const taken = new Set();
    for (const w of seats) {
      const p = this.players[w.seat];
      const hit = this.revealHits(p);
      const took = !taken.has(w.tile);
      taken.add(w.tile);
      if (took) p.hand[w.tile] += 1;
      const bigs = this.bigHuTypes(took ? p : this.withTile(p, w.tile), { fromSeat: owner });
      const [n, x] = [8, hit + bigs.length];
      const r = settleXu({ mode: this.rules.mode, n: n * this.rules.base, x, birdTiles: birds, winnerSeat: w.seat,
        birdSeat: seats.length > 1 ? owner : w.seat, payers: [owner], seatCount: this.rules.seats, cap: this.rules.cap });
      for (const [payer, amount] of Object.entries(r.pay)) {
        this.players[Number(payer)].score -= amount;
        p.score += amount;
      }
      this.log.push({ ev: 'win', seat: w.seat, from: owner, tile: w.tile, bigs: bigs.slice(), x,
        birds: birds.slice(), birdSlots:this.birdSlots?.slice()||[], pay: r.pay, multi: seats.length, took, large: true, kongDiscard: true });
    }
    this.consumeRevealed(owner, [...taken]);
    this.phase = 'SETTLE';
    this.revealStage = null;
    this.refreshTing();
  }

  consumeRevealed(owner, claimed) {
    const rest = this.revealed.slice();
    for (const t of claimed) {
      const i = rest.indexOf(t);
      if (i >= 0) rest.splice(i, 1);
    }
    if (rest.length) {
      this.players[owner].discards.push(...rest);
      this.log.push({ ev: 'reveal_discard', seat: owner, tiles: rest });
    }
    this.revealed = [];
  }

  doRevealClaim(seat, kind, tile, tiles = null) {
    if(this.isLocked(seat)&&kind!=='hu'&&!(seat===this.current&&kind==='continue_gang'))throw Error('已锁牌');
    const p = this.players[seat];
    const owner = this.current;
    if (kind === 'hu') {
      // 抢杠胡统一走 doRevealOwnerWin / doRevealWin（多响炮）
      if (seat === owner) this.doRevealOwnerWin(tile);
      else this.doRevealWin([{ seat, tile }]);
      return;
    }
    if (kind === 'continue_gang') {
      const c = p.hand.slice();
      c[tile] += 1;
      if (!this.gangTenpaiOk(seat, c, tile, 4)) throw new Error('未听牌不能继续杠');
      takeFromHand(p,tile,3);
      p.melds.push({ type: 'kai_gang', tiles: [tile, tile, tile, tile] });
      this.log.push({ ev: 'continue_gang', seat, tile });
      this.consumeRevealed(owner, [tile]);
      this.doReveal(seat);
      return;
    }
    if (kind === 'peng') {
      takeFromHand(p,tile,2);
      p.melds.push({ type: 'peng', tiles: [tile, tile, tile] });
      this.consumeRevealed(owner, [tile]);
      this.current = seat;
      this.phase = 'TURN';
      this.revealStage = null;
      this.log.push({ ev: 'reveal_claim', seat, kind: 'peng', tile });
      this.refreshTing();
      return;
    }
    if (kind === 'gang') {
      takeFromHand(p,tile,3);
      p.melds.push({ type: 'gang', tiles: [tile, tile, tile, tile] });
      this.consumeRevealed(owner, [tile]);
      this.revealStage = null;
      this.log.push({ ev: 'reveal_claim', seat, kind: 'gang', tile });
      this.current = seat;
      this.pending = { kind: 'kai_gang', seat, tile };
      this.phase = 'ROBBING';
      return;
    }
    if (kind === 'chi') {
      if (!tiles || tiles.length !== 3 || !tiles.includes(tile)) throw new Error('吃牌要给出 3 张的组合');
      for (const x of tiles) if (x !== tile) takeFromHand(p,x);
      p.melds.push({ type: 'chi', tiles: tiles.slice() });
      this.consumeRevealed(owner, [tile]);
      this.current = seat;
      this.phase = 'TURN';
      this.revealStage = null;
      this.log.push({ ev: 'reveal_claim', seat, kind: 'chi', tile, tiles: tiles.slice() });
      this.refreshTing();
      return;
    }
    throw new Error(kind);
  }

  /** 开杠亮墩认领：当前阶段无人操作时进入下一阶段（owner_hu → other_hu → claim） */
  revealNextStage() {
    if (this.phase !== 'REVEAL_CLAIM') throw new Error('当前不是开杠亮墩认领阶段');
    const stage = this.revealStage || 'owner_hu';
    if (stage === 'owner_hu') { this.revealStage = 'other_hu'; return; }
    if (stage === 'other_hu') { this.revealStage = 'claim'; return; }
    throw new Error('认领阶段请直接选择认领或过');
  }

  passReveal() {
    const owner = this.current;
    if (this.revealed.length) {
      this.players[owner].discards.push(...this.revealed);
      this.log.push({ ev: 'reveal_discard', seat: owner, tiles: this.revealed.slice() });
    }
    this.revealed = [];
    this.revealStage = null;
    this.current = (owner + 1) % this.rules.seats;   // 无人认领：亮牌弃掉后轮到下家
    this.phase = 'TURN';
    this.draw();
  }

  // ------------------------------------------------------------ 胡 / 结算
  win(seat, { from = null, tile: t = null, forced = null, ignoreMenqing = false,
    seaBonus = false, seaBird = null, rob = false, bigs: bigsOverride = null, parts = null } = {}) {
    if (this.phase === 'SETTLE') throw new Error('本局已结算');
    if (!this._replay && this.phase==='TURN' && from===null &&
        ['claim','reveal_claim'].includes(this.log[this.lastTurnIndex()]?.ev))
      throw new Error('吃碰后不能直接自摸');
    const p = this.players[seat];
    if (t != null) p.hand[t] += 1;
    const gang = this.gangDraw && from === null;
    const sea = seaBird != null;
    let n;
    let x;
    let bigs;
    if (forced) {
      [n, x] = forced;
      bigs = bigsOverride || this.bigHuTypes(p, { ignoreMenqing, gang, fromSeat: from, sea });
    } else {
      x = 1;
      n = 2;
      bigs = this.bigHuTypes(p, { ignoreMenqing, gang, fromSeat: from, sea: seaBonus ? false : sea });
      if (bigs.length) { n = 8; x = bigs.length; }
      if (seaBonus) {
        x = bigs.length + 1;
        n = 8;
        if (!bigs.includes('海底')) bigs = bigs.concat(['海底']);
      }
    }
    const payers = from === null
      ? [...Array(this.rules.seats).keys()].filter((s) => s !== seat)
      : [from];
    const birds = this.drawBirds(this.rules.birds, seaBird);
    const pay = {};
    for (const part of parts || [{ x }]) {
      const result = settleXu({ mode: this.rules.mode, n: n * this.rules.base, x: part.x,
        birdTiles: birds, winnerSeat: seat, payers, seatCount: this.rules.seats, cap: this.rules.cap });
      if (parts) part.total = result.total;
      for (const payer of payers) pay[payer] = (pay[payer] || 0) + result.pay[payer];
    }
    for (const [payer, amount] of Object.entries(pay)) {
      this.players[Number(payer)].score -= amount;
      p.score += amount;
    }
    this.phase = 'SETTLE';
    this.log.push({ ev: 'win', seat, from, tile: t, bigs: bigs.slice(), x, birds: birds.slice(), birdSlots:this.birdSlots?.slice()||[],
      pay, ...(parts ? { parts } : {}), sea_bird: seaBird, large: n === 8, rob });
  }

  drawBirds(n, seaBird = null) {
    this.birdSlots=[];
    const out = [];
    for (let i = 0; i < n; i++) {
      const t = seaBird == null ? this.wall.drawFront() : null;
      if (t == null) {
        const fallback = seaBird ?? out[out.length - 1];
        if (fallback != null) {
          this.log.push({ ev: 'bird_fill', count: n - i, tile: fallback });
          while (out.length < n) out.push(fallback);
        }
        break;
      }
      this.birdSlots.push(...this.wall.lastSlots);
      out.push(t);
    }
    return out;
  }

  bigHuTypes(p, { ignoreMenqing = false, gang = false, fromSeat = null, sea = false } = {}) {
    return this.bigHuTypesOn(p.hand, p.melds.length, {
      ignoreMenqing, gang, fromSeat, sea,
      hasChi: p.melds.some((m) => m.type === 'chi'),
      meldTiles: p.melds.flatMap((m) => m.tiles),
    });
  }

  bigHuTypesOn(c, melds, { ignoreMenqing = false, hasChi = false, gang = false,
    fromSeat = null, sea = false, meldTiles = [] } = {}) {
    const allTiles = meldTiles.slice();
    for (let t = 0; t < 27; t++) for (let k = 0; k < c[t]; k++) allTiles.push(t);
    const suits = new Set(allTiles.map((t) => Math.floor(t / 9)));
    const out = [];
    if (suits.size === 1) out.push('清一色');
    if (allTiles.every((t) => [2, 5, 8].includes(tileRank(t)))) out.push('将一色');
    const seven = melds === 0 && isSevenPairs(c);
    if (seven) {
      out.push('七小对');
      const quads = c.filter((v) => v >= 4).length;
      if (quads >= 1) out.push('豪华七小对');
      if (quads >= 2) out.push('嘉豪');
    }
    if (!seven && !hasChi && allTriplets(c)) out.push('大对胡');
    if (melds === 4 && sum(c) === 2) out.push('全求人');   // 四副露 + 手里只剩将（胡牌那一刻将已在手 → 2 张）
    if (gang) out.push('杠上花');
    if (sea) out.push('海底');
    if (melds === 0 && !ignoreMenqing && fromSeat === null) out.push('门清');
    return out;
  }

  // ------------------------------------------------------------ 导出（存档/回放）
  snapshot() {
    return JSON.parse(JSON.stringify({
      rules: this.rules, seed: this.seed, wallSide:this.wallSide, dealer: this.dealer, players: this.players,
      wall: { piles: this.wall.piles, taken: this.wall.taken, front: this.wall.front,
        backPile: this.wall.backPile, remaining: this.wall.count },
      current: this.current, phase: this.phase, lastDiscard: this.lastDiscard,
      lastDiscarder: this.lastDiscarder, log: this.log, pending: this.pending,
      revealed: this.revealed, revealX: this.revealX, revealDice: this.revealDice,
      revealStage: this.revealStage,
      dealExtra: this.dealExtra, seaTile: this.seaTile, seaOrder: this.seaOrder,
      seaIndex: this.seaIndex, seaUsed: this.seaUsed, gangDraw: this.gangDraw,
      passedSelfAt:this.passedSelfAt,locked: this.locked, lastDrawn: this.lastDrawn,
    }));
  }

  static fromSnapshot(snap) {
    snap = JSON.parse(JSON.stringify(snap));
    const g = new Game({ rules: {lockAfterGang:false,...snap.rules}, seed: snap.seed, dealer: snap.dealer });
    g.wallSide=snap.wallSide??g.wallSide;
    g.players = snap.players;
    const w = new Wall(snap.wall.piles.flat());
    w.taken = snap.wall.taken.map((x) => x.slice());
    w.front = snap.wall.front;
    w.backPile = snap.wall.backPile;
    w.count = snap.wall.remaining;
    g.wall = w;
    g.current = snap.current;
    g.phase = snap.phase;
    g.lastDiscard = snap.lastDiscard;
    g.lastDiscarder = snap.lastDiscarder;
    g.log = snap.log;
    g.pending = snap.pending;
    g.revealed = snap.revealed;
    g.revealX = snap.revealX;
    g.revealDice = snap.revealDice;
    g.revealStage = snap.revealStage;
    g.dealExtra = snap.dealExtra;
    g.seaTile = snap.seaTile;
    g.seaOrder = snap.seaOrder;
    g.seaIndex = snap.seaIndex;
    g.seaUsed = snap.seaUsed;
    g.gangDraw = snap.gangDraw;
    g.passedSelfAt=snap.passedSelfAt;
    g.locked = snap.locked;
    g.lastDrawn = snap.lastDrawn;
    return g;
  }
}

export function chiOptions(hand, t) {
  const rank = tileRank(t);
  const suit = Math.floor(t / 9);
  const opts = [];
  for (const [x, y] of [[-2, -1], [-1, 1], [1, 2]]) {
    const r1 = rank + x;
    const r2 = rank + y;
    if (r1 >= 1 && r1 <= 9 && r2 >= 1 && r2 <= 9) {
      const a = suit * 9 + (r1 - 1);
      const b = suit * 9 + (r2 - 1);
      if (hand[a] > 0 && hand[b] > 0) opts.push([a, b, t]);
    }
  }
  return opts;
}

function isSevenPairs(c) {
  return sum(c) === 14 && c.every((v) => v % 2 === 0) && c.reduce((a, v) => a + v / 2, 0) === 7;
}

function allTriplets(c) {
  for (let p = 0; p < 27; p++) {
    if (c[p] >= 2) {
      const rest = c.slice();
      rest[p] -= 2;
      if (rest.every((v) => v % 3 === 0)) return true;
    }
  }
  return false;
}
