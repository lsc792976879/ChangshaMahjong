"""胡牌合法性：小胡必须 258 将（用户反馈的 bug 回归测试）。"""

from __future__ import annotations

from mahjong import counts_from, tile as T
from table import Rules
from test_table import manual_game

PENG = {"type": "peng", "tiles": [T(2, 1)] * 3}       # 碰 1 条（一条副露）


def _game(yao_jiang: bool = False):
    g = __import__("table").Game(Rules(seats=4, birds=2, cap=56, yao_jiang=yao_jiang), seed=1)
    g.players = [__import__("table").Player(seat=i) for i in range(4)]
    return g


def _hand(pair: int, meld: bool) -> list[int]:
    """3 个面子（万345 / 筒345 / 条34）+ 一对 pair；meld=True 时额外碰 1 条。"""
    tiles = [T(0, 3), T(0, 4), T(0, 5),
             T(1, 3), T(1, 4), T(1, 5),
             T(2, 3), T(2, 4)]
    if meld:
        return tiles + [pair, pair] + [T(2, 5)]
    return tiles + [T(2, 5), T(0, 3), T(0, 4), T(0, 5)] + [pair, pair]


def test_bad_pair_with_meld() -> None:
    g = _game()
    p = g.players[1]
    p.melds = [dict(PENG)]
    p.hand = counts_from(_hand(T(0, 1), meld=True))        # 1万做将
    assert not g.can_win_with(p, p.hand), "1 万做将的小胡不该能胡"
    p.hand = counts_from(_hand(T(0, 5), meld=True))        # 5万做将
    assert g.can_win_with(p, p.hand), "258 做将该能胡"
    print("  ok   有副露：1万将不胡，5万将才胡")


def test_ting_follows_same_rule() -> None:
    g = _game()
    p = g.players[1]
    p.melds = [dict(PENG)]
    # 10 张 = 3 面子 + 单张；单张 5万 → 听 5万（258），单张 1万 → 不该显示听牌
    base = [T(0, 3), T(0, 4), T(0, 5), T(1, 3), T(1, 4), T(1, 5), T(2, 3), T(2, 4), T(2, 5)]
    p.hand = counts_from(base + [T(0, 5)])
    g._refresh_ting()
    assert p.ting, "吊 5 万应该算听牌"
    p.hand = counts_from(base + [T(0, 1)])
    g._refresh_ting()
    assert not p.ting, "吊 1 万做将不算听牌"
    print("  ok   听牌与胡牌同一套判定（吊 1 万不算听）")


def test_menqing_any_pair() -> None:
    g = _game()
    p = g.players[1]
    p.melds = []
    p.hand = counts_from(_hand(T(0, 1), meld=False))       # 门清 + 1万将
    assert g.can_win_with(p, p.hand), "门清是大胡，将不限"
    print("  ok   门清（大胡）1 万将可以胡")


def test_qingyise_any_pair() -> None:
    g = _game()
    p = g.players[1]
    p.melds = [{"type": "peng", "tiles": [T(0, 9)] * 3}]   # 9万碰，整手仍是万子清一色
    hand = [T(0, 1), T(0, 1),                      # 1万将
            T(0, 3), T(0, 4), T(0, 5),
            T(0, 6), T(0, 7), T(0, 8),
            T(0, 2), T(0, 2)]                      # + 2万 凑第 3 个面子
    p.hand = counts_from(hand + [T(0, 2)])
    assert g.can_win_with(p, p.hand), "清一色是大胡，将不限"
    print("  ok   清一色（大胡）1 万将可以胡")


def test_switch_forces_258_for_menqing() -> None:
    g = _game(yao_jiang=True)
    p = g.players[1]
    p.melds = []
    p.hand = counts_from(_hand(T(0, 1), meld=False))
    assert not g.can_win_with(p, p.hand), "开关打开时门清也要 258 将"
    print("  ok   开关打开：门清 1 万将也不胡")


def test_hand_counts_sane() -> None:
    """跑 100 局，检查任何时刻手牌张数都合法、胡家总张数 = 14（每杠 +1）。"""
    from test_table import wall_with_tail
    from mahjong import Wall

    import random
    for n in range(100):
        g = __import__("table").Game(Rules(seats=4, birds=2, cap=56), seed=n + 1)
        g.start()
        steps = 0
        while g.phase not in ("SETTLE", "OVER") and steps < 900:
            steps += 1
            for p in g.players:
                assert 0 <= sum(p.hand) <= 14, (n, p.seat, sum(p.hand), g.phase)
            if g.phase == "TURN":
                from bots import pick_discard
                g.discard(pick_discard(g, g.current))
            elif g.phase == "CLAIM":
                g.pass_claims()
            elif g.phase == "ROBBING":
                g.resolve_robbing(None)
            elif g.phase == "REVEAL_CLAIM":
                g.pass_reveal()
            else:
                break
    print("  ok   100 局随机对局：手牌张数始终合法")


def test_jiang_yise_no_structure() -> None:
    """将一色：所有牌都是 2/5/8 且总张数 = 14 + 杠数，不要求结构（用户反馈的 bug 回归）。"""
    g = _game()
    p = g.players[1]
    # 14 张全将、无结构（4+4+3+3）：2万×4 5万×4 8万×3 2筒×3
    p.melds = []
    p.hand = counts_from([T(0, 2)] * 4 + [T(0, 5)] * 4 + [T(0, 8)] * 3 + [T(1, 2)] * 3)
    assert g.can_win_with(p, p.hand), "将一色 14 张全将（无结构）应该能胡"
    # 13 将 + 1 非将（1万）→ 不胡
    p.hand = counts_from([T(0, 2)] * 4 + [T(0, 5)] * 4 + [T(0, 8)] * 3 + [T(1, 2)] * 2 + [T(0, 1)])
    assert not g.can_win_with(p, p.hand), "将一色混入 1 万不该胡"
    # 15 将（1 杠）→ 胡
    p.melds = [{"type": "kai_gang", "tiles": [T(0, 5)] * 4}]
    p.hand = counts_from([T(0, 2)] * 3 + [T(0, 8)] * 3 + [T(1, 2)] * 3 + [T(1, 5)] * 3 + [T(2, 2)])
    assert g.can_win_with(p, p.hand), "将一色 15 张（1 杠）应该能胡"
    print("  ok   将一色：全将 + 张数（14+杠数），不要求结构")


if __name__ == "__main__":
    test_bad_pair_with_meld()
    test_ting_follows_same_rule()
    test_menqing_any_pair()
    test_qingyise_any_pair()
    test_switch_forces_258_for_menqing()
    test_hand_counts_sane()
    test_jiang_yise_no_structure()
    print("HU_RULE_TESTS_OK")
