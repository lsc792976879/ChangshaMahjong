"""澧县狂欢麻将 · 规则引擎核心（Python 验证版，对应 规则说明书-v1.0.md §14）

牌编码 0..26：suit = t // 9（0 万 1 筒 2 条），rank = t % 9 + 1
手牌统一用长度 27 的计数列表表示。
"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import List, Optional

TILE_KINDS = 27


def tile(suit: int, rank: int) -> int:
    """suit: 0万 1筒 2条；rank: 1..9"""
    return suit * 9 + (rank - 1)


def empty() -> List[int]:
    return [0] * TILE_KINDS


def counts_from(tiles) -> List[int]:
    c = empty()
    for t in tiles:
        c[t] += 1
    return c


# ---------------------------------------------------------------- 牌墙 §1
class Wall:
    """108 张牌墙 = 54 墩 × 2 张（上层 / 下层）。

    - 前端：发牌、抓鸟，按序号顺序取；
    - 后端：补牌，按 107→108→105→106…（先上层后下层，每墩往左移）；
    - 墩位固定（D14）：某墩被取走一半，另一张仍留在原墩，不与相邻墩拼。
    """

    def __init__(self, tiles: List[int]):
        assert len(tiles) == 108, f"牌墙必须是 108 张，实际 {len(tiles)}"
        self.tiles = list(tiles)
        self.piles = [[tiles[2 * i], tiles[2 * i + 1]] for i in range(54)]
        self.taken = [[False, False] for _ in range(54)]
        self.front = 0
        self.back_pile = 53
        self._remaining = 108

    def remaining(self) -> int:
        return self._remaining

    def has_front(self) -> bool:
        return self._remaining > 0

    def _is_taken(self, idx: int) -> bool:
        return self.taken[idx // 2][idx % 2]

    def draw_front(self) -> Optional[int]:
        while self.front < 108 and self._is_taken(self.front):
            self.front += 1
        if self.front >= 108:
            return None
        idx = self.front
        self.taken[idx // 2][idx % 2] = True
        self.front += 1
        self._remaining -= 1
        return self.tiles[idx]

    def draw_back(self) -> Optional[int]:
        """补牌：先上层，再下层，然后整墩左移（107→108→105→106…）。"""
        while self.back_pile >= 0:
            pile = self.piles[self.back_pile]
            slots = self.taken[self.back_pile]
            for slot in (0, 1):
                if not slots[slot]:
                    slots[slot] = True
                    self._remaining -= 1
                    return pile[slot]
            self.back_pile -= 1
        return None

    def take_pile(self, pile_index: int) -> List[int]:
        """取走整墩剩余的牌（开杠亮墩用）；已取走的位置不返回。"""
        out = []
        for slot in (0, 1):
            if not self.taken[pile_index][slot]:
                self.taken[pile_index][slot] = True
                self._remaining -= 1
                out.append(self.piles[pile_index][slot])
        return out

    def last_index(self) -> Optional[int]:
        """牌墙最后一张牌的序号（从 107 往前找第一张没被取走的）。"""
        for idx in range(107, -1, -1):
            if not self._is_taken(idx):
                return idx
        return None

    def peek_last(self) -> Optional[int]:
        idx = self.last_index()
        return None if idx is None else self.tiles[idx]

    def draw_last(self) -> Optional[int]:
        """取走最后一张（抢海底用）。"""
        idx = self.last_index()
        if idx is None:
            return None
        self.taken[idx // 2][idx % 2] = True
        self._remaining -= 1
        return self.tiles[idx]

    def pile_available(self, pile_index: int) -> bool:
        """这一墩还有牌吗（兴小色判定用）。"""
        if not (0 <= pile_index < 54):
            return False
        return not (self.taken[pile_index][0] and self.taken[pile_index][1])

    def reveal_from_back(self, x: int, count: int = 2) -> List[int]:
        """开杠亮墩（D1/D14）：取「倒数第 x 墩」，杠 4 张再加「倒数第 x−1 墩」。"""
        if x < 1:
            x = 1
        piles = [54 - x]
        if not self.pile_available(54 - x):
            return []
        if count >= 4 and x > 1:
            piles.append(55 - x)
        out: List[int] = []
        for p in piles:
            if 0 <= p < 54:
                out += self.take_pile(p)
        return out


# ---------------------------------------------------------------- 胡牌 §5
def _can_split(c: List[int], sets_needed: int, need_pair: bool) -> bool:
    """递归拆牌：恰好凑出 sets_needed 个面子（刻/顺），可选一个将。"""
    if sets_needed == 0 and not need_pair:
        return True
    i = next((k for k, n in enumerate(c) if n > 0), -1)
    if i < 0:
        return sets_needed == 0 and not need_pair

    if need_pair and c[i] >= 2:
        c[i] -= 2
        if _can_split(c, sets_needed, False):
            c[i] += 2
            return True
        c[i] += 2

    if sets_needed > 0 and c[i] >= 3:
        c[i] -= 3
        if _can_split(c, sets_needed - 1, need_pair):
            c[i] += 3
            return True
        c[i] += 3

    if sets_needed > 0 and i % 9 <= 6 and c[i + 1] > 0 and c[i + 2] > 0:
        c[i] -= 1
        c[i + 1] -= 1
        c[i + 2] -= 1
        if _can_split(c, sets_needed - 1, need_pair):
            c[i] += 1
            c[i + 1] += 1
            c[i + 2] += 1
            return True
        c[i] += 1
        c[i + 1] += 1
        c[i + 2] += 1
    return False


def _is_seven_pairs(c: List[int]) -> bool:
    total = sum(c)
    if total != 14:
        return False
    pairs = sum(1 for n in c if n == 2)
    quads = sum(1 for n in c if n == 4)
    return pairs + quads == 7 and all(n in (0, 2, 4) for n in c)


def is_win(c: List[int], sets_needed: int = 4, rules: Optional[dict] = None) -> bool:
    """c 为「已含全部手牌」的计数表；sets_needed 取决于已亮出的面子数（杠也算 1 个）。"""
    rules = rules or {}
    if sets_needed == 4 and _is_seven_pairs(c):
        return True
    if rules.get("yao_jiang"):
        return is_win_yao_jiang(list(c), sets_needed)
    return _can_split(list(c), sets_needed, True)


def is_win_yao_jiang(c: List[int], sets_needed: int = 4) -> bool:
    """门清要 258 将：将必须是 2/5/8，其余面子不限。"""
    for i in range(TILE_KINDS):
        if c[i] >= 2 and (i % 9 + 1) in (2, 5, 8):
            c[i] -= 2
            ok = _can_split(list(c), sets_needed, False)
            c[i] += 2
            if ok:
                return True
    return False


def is_win_258(c: List[int], sets_needed: int = 4) -> bool:
    """小胡：**将必须是 2/5/8**（七小对除外，七对没有将）。"""
    if sets_needed == 4 and _is_seven_pairs(c):
        return True
    return is_win_yao_jiang(list(c), sets_needed)


def is_jiang_yise(c: List[int], meld_tiles: Optional[List[int]] = None, gang_count: int = 0) -> bool:
    """将一色：所有牌都是 2/5/8，且总张数 = 14 + 杠数（杠 4 张比刻子多 1 张）。不要求结构。"""
    for t, n in enumerate(c):
        if n and (t % 9 + 1) not in (2, 5, 8):
            return False
    for t in (meld_tiles or []):
        if (t % 9 + 1) not in (2, 5, 8):
            return False
    return sum(c) + len(meld_tiles or []) == 14 + gang_count


def is_ting(c: List[int], sets_needed: int = 4, rules: Optional[dict] = None) -> bool:
    """听牌：只判牌型，不看牌墙余量（D27 听绝张也算听）。"""
    for t in range(TILE_KINDS):
        if c[t] >= 4:
            continue
        c[t] += 1
        ok = is_win(c, sets_needed, rules)
        c[t] -= 1
        if ok:
            return True
    return False


def can_kai_gang(hand: List[int], t: int, rules: Optional[dict] = None,
                 melds: int = 0, from_peng: bool = False) -> bool:
    """D19 开杠资格：**杠完剩下的手牌必须还听牌**。

    - 手里 4 张（或手里 3 张、第 4 张在别人打出的牌里 / 亮出的牌里）：
      扣掉 4 张（3 张）后剩 `3*(4-m-1)+1` 张，必须 `is_ting(S=4-m-1)`；
    - 碰了 t、又摸到第 4 张（`from_peng=True`）：只扣手里这 1 张，
      `S = 4-m`（碰的那一组本来就记在 melds 里）。

    补（`bu`）不走这个校验：任何凑齐 4 张都能补（D1）。
    """
    if from_peng:
        if hand[t] < 1:
            return False
        s = 4 - melds
        hand[t] -= 1
        try:
            return s >= 0 and is_ting(hand, s, rules)
        finally:
            hand[t] += 1

    remove = 4 if hand[t] >= 4 else 3
    if hand[t] < remove:
        return False
    s = 4 - melds - 1
    hand[t] -= remove
    try:
        return s >= 0 and is_ting(hand, s, rules)
    finally:
        hand[t] += remove


# ---------------------------------------------------------------- 抓鸟 §4.6
def bird_target(bird_tile: int, self_seat: int, seat_count: int = 4) -> int:
    """返回鸟指向的座位。偏移 0=自己 1=下家 2=对家 3=上家（D16）。"""
    n = bird_tile % 9 + 1
    offset = (n - 1) % seat_count
    return (self_seat + offset) % seat_count


def bird_counts(bird_tiles: List[int], self_seat: int, seat_count: int = 4) -> List[int]:
    """统计每个座位上落了几只鸟；指向胡家自己的鸟记为「所有人」。"""
    k = [0] * seat_count
    for b in bird_tiles:
        k[bird_target(b, self_seat, seat_count)] += 1
    return k


# ---------------------------------------------------------------- 计分 §6
def pay_one(n: int, x: int, mode: str, k_payer: int, k_winner: int, cap: Optional[int]) -> int:
    """n：底分（小胡 2 / 大胡 8）；x：重数（小胡取 1）。"""
    if mode == "mul":
        v = n * (2 ** (x - 1)) * (2 ** k_payer) * (2 ** k_winner)
    elif mode == "add":
        v = n * (x + k_payer)
    else:
        raise ValueError(mode)
    return min(v, cap) if cap else v


def settle_xu(
    mode: str,
    n: int,
    x: int,
    bird_tiles: List[int],
    winner_seat: int,
    payers: List[int],
    seat_count: int = 4,
    cap: Optional[int] = None,
    bird_seat: Optional[int] = None,
) -> dict:
    """兴乘/兴加的一次结算（自摸传三个付款人，点炮传一个）。

    n=2 小胡、n=8 大胡；x=重数（小胡 1，1 重大胡 1，2 重大胡 2…）。
    规则 D15/D22：每笔 = B × 2^(付钱人中鸟)；鸟指向胡家自己 = 抓所有人 → 每个付款人额外 +1 只。
    """
    k = bird_counts(bird_tiles, winner_seat if bird_seat is None else bird_seat, seat_count)
    k_self = k[winner_seat]
    result = {}
    for p in payers:
        kp = k[p] + k_self
        result[p] = pay_one(n, x, mode, kp, 0, cap)
    return {"n": n, "x": x, "pay": result, "total": sum(result.values())}


# ---------------------------------------------------------------- 起手胡 §5.4
def deal_hu_types(c: List[int], melds: int = 0) -> List[str]:
    """起手胡判定（只看手牌，无需再摸）。只有 4 种：缺一色 / 六六顺 / 大四喜 / 板板胡。"""
    out = []
    suits = [sum(c[s * 9:(s + 1) * 9]) for s in range(3)]
    if sum(1 for v in suits if v == 0) == 1:
        out.append("缺一色")
    ke = sum(1 for n in c if n >= 3)
    if ke >= 2:
        out.append("六六顺")
    if any(n >= 4 for n in c):
        out.append("大四喜")
    if not any(n for i, n in enumerate(c) if (i % 9 + 1) in (2, 5, 8)):
        out.append("板板胡")
    return out
