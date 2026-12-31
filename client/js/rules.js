// 长沙麻将 · 规则核心（由已验证的 Python 引擎 1:1 移植）
// 牌编码 0..26：suit = t / 9（0 万 1 筒 2 条），rank = t % 9 + 1

export const TILE_KINDS = 27;
// 前三圈每人两墩。最后庄家跳取第 1、3 墩上张，闲家依次取余下三张。
// slot 是从开牌口算起的物理槽号，偶数在上。
export function openingPick(slot,dealer){
  const batch=slot<48?Math.floor(slot/4):slot===52?12:12+slot-48;
  const column=slot<48?Math.floor(slot/16)*4+slot%4:slot===52?13:12;
  return {seat:(dealer+batch)%4,batch,column};
}
// 只取本座已发到的牌。保持从墙上拿起的先后顺序，末张为庄家跳取的额外牌。
export function openingTiles(game,seat){
  const {rules,dealer,wall}=game;
  const tiles=[];
  for(let i=0;i<13*rules.seats;i++){
    const owner=rules.dealFour&&rules.seats===4?openingPick(i,dealer).seat:i%rules.seats;
    if(owner===seat)tiles.push(wall.tiles[i]);
  }
  if(seat===dealer)tiles.push(game.dealExtra);
  return tiles;
}
export const SUITS = ['万', '筒', '条'];

export const tile = (suit, rank) => suit * 9 + (rank - 1);
export const empty = () => new Array(TILE_KINDS).fill(0);
export const countsFrom = (tiles) => {
  const c = empty();
  for (const t of tiles) c[t] += 1;
  return c;
};
export const tileSuit = (t) => Math.floor(t / 9);
export const tileRank = (t) => (t % 9) + 1;
export const tileName = (t) => (t == null ? '?' : (t >= 27 ? `${tileRank(t)}点` : `${tileRank(t)}${SUITS[tileSuit(t)]}`));
export const isYao = (t) => [2, 5, 8].includes(tileRank(t));
export const sum = (arr) => arr.reduce((a, b) => a + b, 0);

/** 可复现的随机数（mulberry32），替代 Python random.Random(seed)。 */
export class Rng {
  constructor(seed = 0) {
    this.s = seed >>> 0 || 1;
  }
  next() {
    this.s = (this.s + 0x6d2b79f5) >>> 0;
    let t = this.s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  int(n) {
    return Math.floor(this.next() * n);
  }
  shuffle(arr) {
    for (let i = arr.length - 1; i > 0; i--) {
      const j = this.int(i + 1);
      [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
  }
}

/** 108 张 = 54 墩 × 2 张（上层/下层）。前端顺序摸，后端按 107→108→105→106 补。 */
export class Wall {
  constructor(tiles) {
    if (!tiles || tiles.length !== 108) {
      throw new Error(`牌墙必须是 108 张，实际 ${tiles ? tiles.length : 0}`);
    }
    this.tiles = tiles.slice();
    this.piles = [];
    for (let i = 0; i < 54; i++) this.piles.push([tiles[2 * i], tiles[2 * i + 1]]);
    this.taken = Array.from({ length: 54 }, () => [false, false]);
    this.front = 0;
    this.backPile = 53;
    this.count = 108;
    this.lastSlots = [];
  }
  remaining() {
    return this.count;
  }
  hasFront() {
    return this.count > 0;
  }
  isTaken(idx) {
    return this.taken[Math.floor(idx / 2)][idx % 2];
  }
  drawFront() {
    this.lastSlots=[];
    while (this.front < 108 && this.isTaken(this.front)) this.front += 1;
    if (this.front >= 108) return null;
    const idx = this.front;
    this.lastSlots.push(idx);
    this.taken[Math.floor(idx / 2)][idx % 2] = true;
    this.front += 1;
    this.count -= 1;
    return this.tiles[idx];
  }
  drawBack() {
    this.lastSlots=[];
    while (this.backPile >= 0) {
      const pile = this.piles[this.backPile];
      const slots = this.taken[this.backPile];
      for (const slot of [0, 1]) {
        if (!slots[slot]) {
          slots[slot] = true;
          this.lastSlots.push(this.backPile*2+slot);
          this.count -= 1;
          return pile[slot];
        }
      }
      this.backPile -= 1;
    }
    return null;
  }
  takePile(pileIndex) {
    const out = [];
    for (const slot of [0, 1]) {
      if (!this.taken[pileIndex][slot]) {
        this.taken[pileIndex][slot] = true;
        this.lastSlots.push(pileIndex*2+slot);
        this.count -= 1;
        out.push(this.piles[pileIndex][slot]);
      }
    }
    return out;
  }
  lastIndex() {
    for (let idx = 107; idx >= 0; idx--) if (!this.isTaken(idx)) return idx;
    return null;
  }
  peekLast() {
    const idx = this.lastIndex();
    return idx == null ? null : this.tiles[idx];
  }
  drawLast() {
    this.lastSlots=[];
    const idx = this.lastIndex();
    if (idx == null) return null;
    this.lastSlots.push(idx);
    this.taken[Math.floor(idx / 2)][idx % 2] = true;
    this.count -= 1;
    return this.tiles[idx];
  }
  pileAvailable(pileIndex) {
    if (!(pileIndex >= 0 && pileIndex < 54)) return false;
    return !(this.taken[pileIndex][0] && this.taken[pileIndex][1]);
  }
  revealFromBack(x, count = 2) {
    this.lastSlots=[];
    if (x < 1) x = 1;
    const pile = 54 - x;
    if (!this.pileAvailable(pile)) return [];
    const out = this.takePile(pile);
    // 规则 §4.2 只取指定墩和相邻的倒数第 x−1 墩，不跳墩补张。
    if (count === 4 && this.pileAvailable(pile + 1)) out.push(...this.takePile(pile + 1));
    return out;
  }
}

// ---------------------------------------------------------------- 胡牌
function canSplit(c, setsNeeded, needPair) {
  if (setsNeeded === 0 && !needPair) return true;
  let i = -1;
  for (let k = 0; k < c.length; k++) if (c[k] > 0) { i = k; break; }
  if (i < 0) return setsNeeded === 0 && !needPair;

  if (needPair && c[i] >= 2) {
    c[i] -= 2;
    if (canSplit(c, setsNeeded, false)) { c[i] += 2; return true; }
    c[i] += 2;
  }
  if (setsNeeded > 0 && c[i] >= 3) {
    c[i] -= 3;
    if (canSplit(c, setsNeeded - 1, needPair)) { c[i] += 3; return true; }
    c[i] += 3;
  }
  if (setsNeeded > 0 && i % 9 <= 6 && c[i + 1] > 0 && c[i + 2] > 0) {
    c[i] -= 1; c[i + 1] -= 1; c[i + 2] -= 1;
    if (canSplit(c, setsNeeded - 1, needPair)) { c[i] += 1; c[i + 1] += 1; c[i + 2] += 1; return true; }
    c[i] += 1; c[i + 1] += 1; c[i + 2] += 1;
  }
  return false;
}

function isSevenPairsCount(c) {
  return sum(c) === 14 && c.every((v) => v % 2 === 0) && c.reduce((a, v) => a + v / 2, 0) === 7;
}

export function isWin(c, setsNeeded = 4, rules = {}) {
  if (setsNeeded === 4 && isSevenPairsCount(c)) return true;
  if (rules.yao_jiang) return isWinYaoJiang(c.slice(), setsNeeded);
  return canSplit(c.slice(), setsNeeded, true);
}

export function isWinYaoJiang(c, setsNeeded = 4) {
  for (let i = 0; i < TILE_KINDS; i++) {
    if (c[i] >= 2 && isYao(i)) {
      c[i] -= 2;
      const ok = canSplit(c.slice(), setsNeeded, false);
      c[i] += 2;
      if (ok) return true;
    }
  }
  return false;
}

/** 将一色：所有牌都是 2/5/8，且总张数 = 14 + 杠数（杠 4 张比普通刻子多 1 张）。不要求结构。 */
export function isJiangYise(c, meldTiles = [], gangCount = 0) {
  for (let i = 0; i < TILE_KINDS; i++) if (c[i] > 0 && !isYao(i)) return false;
  for (const t of meldTiles) if (!isYao(t)) return false;
  return sum(c) + meldTiles.length === 14 + gangCount;
}

/** 小胡：将必须是 2/5/8（七小对没有将，仍算胡）。 */
export function isWin258(c, setsNeeded = 4) {
  if (setsNeeded === 4 && isSevenPairsCount(c)) return true;
  return isWinYaoJiang(c.slice(), setsNeeded);
}

export function isTing(c, setsNeeded = 4, rules = {}) {
  for (let t = 0; t < TILE_KINDS; t++) {
    if (c[t] >= 4) continue;
    c[t] += 1;
    const ok = isWin(c, setsNeeded, rules);
    c[t] -= 1;
    if (ok) return true;
  }
  return false;
}

/** D19 开杠资格：扣掉 4 张（碰后摸到第 4 张则扣 1 张）后，剩下的牌还要听牌。 */
export function canKaiGang(hand, t, rules = {}, melds = 0, fromPeng = false) {
  if (fromPeng) {
    if (hand[t] < 1) return false;
    const s = 4 - melds;
    hand[t] -= 1;
    try { return s >= 0 && isTing(hand, s, rules); } finally { hand[t] += 1; }
  }
  const remove = hand[t] >= 4 ? 4 : 3;
  if (hand[t] < remove) return false;
  const s = 4 - melds - 1;
  hand[t] -= remove;
  try { return s >= 0 && isTing(hand, s, rules); } finally { hand[t] += remove; }
}

// ---------------------------------------------------------------- 抓鸟
export function birdTarget(birdTile, selfSeat, seatCount = 4) {
  const offset = (tileRank(birdTile) - 1) % seatCount;
  return (selfSeat + offset) % seatCount;
}

export function birdCounts(birdTiles, selfSeat, seatCount = 4) {
  const k = new Array(seatCount).fill(0);
  for (const b of birdTiles) k[birdTarget(b, selfSeat, seatCount)] += 1;
  return k;
}

// ---------------------------------------------------------------- 计分
export function payOne(n, x, mode, kPayer, kWinner, cap) {
  let v;
  if (mode === 'mul') v = n * 2 ** (x - 1) * 2 ** kPayer * 2 ** kWinner;
  else if (mode === 'add') v = n * (x + kPayer);
  else throw new Error(`未知计分模式 ${mode}`);
  return cap ? Math.min(v, cap) : v;
}

/** 一次结算：n=底分(小胡2/大胡8)，x=重数；鸟指向胡家自己 = 抓所有人。 */
export function settleXu({ mode, n, x, birdTiles, winnerSeat, payers, seatCount = 4, cap = null, birdSeat = winnerSeat }) {
  const k = birdCounts(birdTiles, birdSeat, seatCount);
  const kSelf = k[winnerSeat];
  const pay = {};
  for (const p of payers) pay[p] = payOne(n, x, mode, k[p] + kSelf, 0, cap);
  const total = Object.values(pay).reduce((a, b) => a + b, 0);
  return { n, x, pay, total };
}

/** 把「封顶档位」解析成数值封顶（已含底分缩放）。
 *  cap 档位：'full'=2大胡+2鸟 / 'big2'=2大胡 / 'none'|0=不封顶；兼容旧的数值 56/28。
 *  base 为底分（1/2/5），封顶与牌型分同比例缩放。 */
export function capOf(cap, mode = 'mul', base = 1) {
  if (cap === 0 || cap === 'none' || cap == null) return 0;
  if (cap === 'big2' || cap === 28) return base * 16;              // 2 大胡：乘算 8×2、加算 8×2，都是 16
  // 'full' 或旧值 56：2 大胡 + 2 鸟
  return mode === 'add' ? base * 32 : base * 64;
}

// ---------------------------------------------------------------- 起手胡
export function dealHuTypes(c) {
  const out = [];
  const suits = [0, 1, 2].map((s) => sum(c.slice(s * 9, s * 9 + 9)));
  if (suits.filter((v) => v === 0).length === 1) out.push('缺一色');
  if (c.filter((n) => n >= 3).length >= 2) out.push('六六顺');
  if (c.some((n) => n >= 4)) out.push('大四喜');
  if (!c.some((n, i) => n > 0 && isYao(i))) out.push('板板胡');
  return out;
}
