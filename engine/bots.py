"""机器人：能自己吃、碰、杠、胡，但打法很"稳"——摸什么打什么。

- 摸到的那张**优先打掉**（进张），手牌结构保持不变，方便你连续喂同一种牌。
- 认领（别人打出的牌）按 胡 > 杠 > 碰 > 吃 的优先级自动决定，
  这样你可以专门喂牌给机器人做测试。
"""

from __future__ import annotations

from typing import List, Optional

from table import Game

CLAIM_ORDER = {"hu": 0, "gang": 1, "bu": 2, "peng": 3, "chi": 4}


def usefulness(hand: List[int], t: int) -> int:
    """越大越有用：对子/刻子、连张都加分。"""
    suit, rank = t // 9, t % 9 + 1
    score = hand[t] * 3
    for d in (-2, -1, 1, 2):
        r = rank + d
        if 1 <= r <= 9:
            score += hand[suit * 9 + (r - 1)]
    return score


def drawn_tile(g: Game, seat: int) -> Optional[int]:
    """该座位刚摸到、还没打出去的那张（倒序扫日志）。"""
    for e in reversed(g.log):
        ev = e["ev"]
        if ev in ("draw", "bu_draw") and e.get("seat") == seat:
            return e["tile"]
        if (ev == "discard" and e.get("seat") == seat) or \
                (ev in ("claim", "reveal_claim") and e.get("seat") == seat):
            return None
    extra = getattr(g, "deal_extra", None)
    if seat == g.dealer and extra is not None and g.players[seat].hand[extra] > 0:
        return extra
    return None


def pick_discard(g: Game, seat: int) -> int:
    """优先打掉刚摸到的那张；没有摸牌记录时打最没用的那张。"""
    hand = g.players[seat].hand
    d = drawn_tile(g, seat)
    if d is not None and hand[d] > 0:
        return d
    tiles = [t for t in range(27) if hand[t] > 0]
    assert tiles, "手里没有牌"
    return min(tiles, key=lambda t: (usefulness(hand, t), t))


def pick_claim(claims: List[dict]) -> Optional[dict]:
    """从可认领列表里挑优先级最高的一条（胡 > 杠 > 碰 > 吃）。"""
    if not claims:
        return None
    return min(claims, key=lambda c: CLAIM_ORDER.get(c["kind"], 9))


def wants_sea(g: Game, seat: int) -> bool:
    """抢海底（D24）：只有听牌、且这张海底牌真能胡，机器人才抢。"""
    if g.sea_tile is None:
        return False
    p = g.players[seat]
    if not p.ting:
        return False
    c = list(p.hand)
    c[g.sea_tile] += 1
    return g.can_win_with(p, c)
