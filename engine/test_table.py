"""状态机冒烟测试：起手胡结算 + 亮牌 + 亮牌到期 + 整局自动跑通。"""

import sys

from mahjong import counts_from, tile
from table import Game, Player, Rules


def T(suit, rank):
    return tile(suit, rank)


def make_deal_hu_game():
    """构造：庄家（0 号）起手缺万子 + 2 刻 + 1 个 4 张 = 3 个起手胡。"""
    g = Game(Rules(seats=4, birds=2), seed=1)
    g.players = [Player(seat=i) for i in range(4)]
    g.players[0].hand = counts_from(
        [T(1, 1)] * 4 + [T(1, 2)] * 3 + [T(1, 3)] * 3 + [T(2, 2)] * 2 + [T(2, 5)] * 2
    )
    g.players[1].hand = counts_from([T(0, 1), T(0, 4), T(0, 7), T(1, 2), T(1, 5), T(1, 8),
                                     T(2, 3), T(2, 6), T(2, 9), T(0, 2), T(0, 3), T(1, 4), T(2, 5)])
    g.players[2].hand = counts_from([T(1, 1), T(1, 4), T(1, 7), T(2, 2), T(2, 5), T(2, 8),
                                     T(0, 3), T(0, 6), T(0, 9), T(1, 2), T(1, 3), T(2, 4), T(0, 5)])
    g.players[3].hand = counts_from([T(2, 1), T(2, 4), T(2, 7), T(0, 2), T(0, 5), T(0, 8),
                                     T(1, 3), T(1, 6), T(1, 9), T(2, 3), T(2, 5), T(0, 4), T(1, 1)])
    g.wall = None
    return g


def test_deal_hu():
    print("[起手胡] 3 个番型分别结算 + 亮牌")
    g = make_deal_hu_game()
    g._dice = [3, 5]
    g._settle_deal_hu()

    p0 = g.players[0]
    assert p0.deal_hu == ["缺一色", "六六顺", "大四喜"], p0.deal_hu
    assert p0.reveal is not None
    assert p0.reveal["until"] == "nextDraw"
    # 缺一色 → 整手 14 张
    assert len(p0.reveal["tiles"]) == 14, len(p0.reveal["tiles"])
    # 骰 3 点→对家(2)，5 点→自己 → 每次 对家8/上家4/下家4，共 3 次
    assert g.players[2].score == -24, g.players[2].score
    assert g.players[1].score == -12
    assert g.players[3].score == -12
    assert p0.score == 48
    print("  ok   番型/亮牌/结算")


def test_reveal_off():
    print("[亮牌 D30] 亮到自己下一次摸牌")
    from mahjong import Wall
    import random

    g = make_deal_hu_game()
    g._dice = [3, 5]
    g._settle_deal_hu()
    g.wall = Wall([t for t in range(27) for _ in range(4)])
    g.dealer = 0
    g.current = 0

    # 别人摸牌 → 庄家亮牌还在
    g.draw(seat=1)
    assert g.players[0].reveal is not None
    # 庄家自己摸牌 → 亮牌扣回
    g.draw(seat=0)
    assert g.players[0].reveal is None
    print("  ok   仅在本人摸牌时扣回")


def wall_with_tail(tail):
    """构造牌墙：最后 4 张 = tail（对应说明书编号 105–108，即最后两墩）。"""
    pool = [t for t in range(27) for _ in range(4)]
    for t in tail:
        pool.remove(t)
    return pool + list(tail)


def manual_game(hands, tail, dice=None, reveal_dice=None):
    from mahjong import Wall

    g = Game(Rules(seats=4, birds=2, cap=56, gang_reveal=2), seed=3)
    g.players = [Player(seat=i) for i in range(4)]
    for i, h in enumerate(hands):
        g.players[i].hand = counts_from(h) if isinstance(h, list) else h
    g.wall = Wall(wall_with_tail(tail))
    g.current, g.phase = 0, "TURN"
    g._dice = dice
    g._reveal_dice = reveal_dice
    return g


def hand_count(p):
    return sum(p.hand)


def _table_for_rob():
    """庄家 1 筒×3 或 ×4；下家 2 筒 3 筒 听 1 筒（小胡）。"""
    p0 = [T(1, 1)] * 4 + [T(0, 1), T(0, 2), T(0, 3)] + [T(0, 4), T(0, 5), T(0, 6)] \
        + [T(2, 1), T(2, 2), T(2, 3)] + [T(1, 5)]
    p1 = [T(1, 2), T(1, 3)] + [T(0, 1), T(0, 2), T(0, 3)] + [T(0, 4), T(0, 5), T(0, 6)] \
        + [T(2, 1), T(2, 2), T(2, 3)] + [T(2, 9), T(2, 9)]
    p2 = [T(0, 7), T(0, 8), T(0, 9), T(1, 4), T(1, 5), T(1, 6), T(2, 4),
          T(2, 5), T(2, 6), T(0, 1), T(0, 4), T(2, 7), T(2, 8)]
    p3 = [T(1, 7), T(1, 8), T(1, 9), T(2, 1), T(2, 2), T(2, 3), T(0, 2),
          T(0, 5), T(0, 8), T(2, 4), T(1, 2), T(1, 3), T(2, 9)]
    return manual_game([p0, p1, p2, p3], [T(0, 9), T(0, 9), T(1, 9), T(0, 8)], dice=[1, 1])


def _table_after_peng():
    g = _table_for_rob()
    g.players[0].hand[T(1, 1)] = 1
    g.players[0].melds = [{"type": "peng", "tiles": [T(1, 1)] * 3}]
    return g


def test_concealed_no_rob():
    for kind in ("bu", "kai_gang"):
        g = _table_for_rob()
        g.players[1].hand[T(2, 9)] = 0
        g.players[1].hand[T(2, 8)] = 2
        g.declare("an_gang", T(1, 1))
        g.declare(kind, T(1, 1))
        assert g.robbers() == []
        g.resolve_robbing()
        assert g.players[0].melds[0]["concealed"]
        assert not any(e["ev"] == "rob" for e in g.log)


def test_bu_robbable_small():
    print("[补被抢] 补 可被抢，被抢算小胡（2 分）")
    from table import Rules
    g = _table_after_peng()
    g.rules = Rules(seats=4, birds=0, cap=56)
    g.declare("bu", T(1, 1))
    assert g.phase == "ROBBING", g.phase
    assert g.robbers() == [], "抢补不能以门清为由用九条作将"
    g.players[1].hand[T(2, 9)] = 0
    g.players[1].hand[T(2, 8)] = 2
    assert g.robbers() == [1], g.robbers()
    g.resolve_robbing(1)
    assert g.phase == "SETTLE"
    win = [e for e in g.log if e["ev"] == "win"][-1]
    assert win["x"] == 1 and win["from"] == 0
    assert g.players[1].score == 2, g.players[1].score   # 小胡 2 分
    assert g.players[0].score == -2, g.players[0].score
    print("  ok   补被抢=小胡 2 分")


def test_bu_no_robber():
    print("[补无人抢] 无人抢补 → 直接补 1 张，回到 TURN")
    from table import Rules
    g = _table_for_rob()
    g.rules = Rules(seats=4, birds=0, cap=56)
    # 下家手里没有 2筒3筒，不再听 1筒
    g.players[1].hand = counts_from([T(0, 1), T(0, 2), T(0, 3), T(0, 4), T(0, 5),
                                     T(0, 6), T(0, 7), T(0, 8), T(1, 2), T(1, 3),
                                     T(2, 1), T(2, 2), T(2, 3)])
    g.declare("bu", T(1, 1))
    assert g.phase == "ROBBING" and g.robbers() == [], g.robbers()
    g.resolve_robbing()
    assert g.phase == "TURN", g.phase
    assert [e["ev"] for e in g.log].count("rob") == 0
    assert hand_count(g.players[0]) == 11, hand_count(g.players[0])  # 14→4 亮出→补 1→11
    print("  ok   补无人抢 → 补 1 张，手牌 14→4→11")


def test_rob_kai_gang():
    print("[抢杠] 开杠被抢=大胡；D4 只拦补(小胡)不拦杠(大胡)")
    from table import Rules

    # 1) 开杠被抢 = 大胡（8 分），即使抢者只是门清小胡手牌
    g = _table_after_peng()
    g.rules = Rules(seats=4, birds=0, cap=56)
    g.declare("kai_gang", T(1, 1))
    assert g.phase == "ROBBING"
    assert g.robbers() == [1], g.robbers()
    g.resolve_robbing(1)
    assert g.phase == "SETTLE"
    assert g.players[1].score > 0 and g.players[0].score < 0
    assert g.players[1].score + g.players[0].score == 0
    win = [e for e in g.log if e["ev"] == "win"][-1]
    assert win["x"] == 1 and win["from"] == 0
    assert g.players[1].score == 8, g.players[1].score   # 大胡 8 分
    print("  ok   开杠被抢=大胡 8 分（门清抢者也按大胡）")

    # 2) D4 开：开杠（大胡）仍可抢
    g2 = _table_after_peng()
    g2.rules = Rules(seats=4, birds=0, cap=56, self_draw_only=True)
    g2.declare("kai_gang", T(1, 1))
    assert g2.robbers() == [1], g2.robbers()
    g2.resolve_robbing(1)
    assert g2.players[1].score == 8, g2.players[1].score
    print("  ok   D4 开：开杠(大胡)仍可抢")

    # 3) D4 开：补（小胡）不能抢
    g3 = _table_after_peng()
    g3.rules = Rules(seats=4, birds=0, cap=56, self_draw_only=True)
    g3.declare("bu", T(1, 1))
    assert g3.robbers() == [], g3.robbers()
    g3.resolve_robbing()
    assert g3.phase == "TURN", g3.phase
    print("  ok   D4 开：补(小胡)不能被抢，直接补牌")


def test_kai_gang_reveal():
    print("[开杠 D1] 摇骰亮墩 → 无人认领 → 弃牌，下家摸牌")
    p0 = [T(1, 1)] * 4 + [T(0, 1), T(0, 2), T(0, 3)] + [T(0, 4), T(0, 5), T(0, 6)] \
        + [T(2, 1), T(2, 2), T(2, 3)] + [T(1, 5)]
    p1 = [T(2, 2), T(2, 3), T(1, 2), T(1, 3), T(1, 5), T(1, 6), T(2, 4),
          T(2, 5), T(1, 7), T(1, 8), T(2, 6), T(2, 7), T(2, 8)]
    p2 = [T(0, 1), T(0, 4), T(0, 7), T(1, 1), T(1, 4), T(1, 7), T(2, 1),
          T(2, 4), T(2, 7), T(0, 2), T(0, 5), T(1, 2), T(1, 5)]
    p3 = [T(0, 3), T(0, 6), T(1, 3), T(1, 6), T(2, 2), T(2, 3), T(0, 9),
          T(1, 9), T(2, 5), T(2, 6), T(1, 8), T(0, 8), T(2, 8)]
    g = manual_game([p0, p1, p2, p3], [T(0, 9), T(0, 9), T(1, 9), T(2, 9)], dice=[1, 1], reveal_dice=[1, 1])

    g.declare("kai_gang", T(1, 1))
    assert g.phase == "ROBBING" and g.robbers() == []
    g.resolve_robbing()
    assert g.phase == "REVEAL_CLAIM", g.phase
    assert g.reveal_x == 2
    assert sorted(g.revealed) == [T(0, 9), T(0, 9)], g.revealed
    assert g.reveal_claimers() == [], g.reveal_claimers()
    assert hand_count(g.players[0]) == 10
    g.pass_reveal()
    assert g.phase == "TURN"
    assert hand_count(g.players[0]) == 10
    assert g.current == 1
    evs = [e["ev"] for e in g.log]
    assert "reveal_discard" in evs and "bu_draw" not in evs
    print("  ok   亮牌无人认领，下家摸牌")

def test_continue_gang():
    print("[继续杠 D13] 收亮牌进手 → 再摇骰")
    p0 = [T(1, 1)] * 4 + [T(0, 1), T(0, 2), T(0, 3)] + [T(0, 4), T(0, 5), T(0, 6)] \
        + [T(2, 9)] * 3 + [T(2, 8)]
    p1 = [T(0, 7), T(0, 8), T(1, 2), T(1, 3), T(1, 5), T(1, 6), T(2, 4),
          T(2, 5), T(1, 7), T(1, 8), T(2, 6), T(2, 7), T(2, 3)]
    p2 = [T(0, 1), T(0, 4), T(0, 7), T(1, 1), T(1, 4), T(1, 7), T(2, 1),
          T(2, 4), T(2, 7), T(0, 2), T(0, 5), T(1, 2), T(1, 5)]
    p3 = [T(0, 3), T(0, 6), T(1, 3), T(1, 6), T(2, 2), T(2, 3), T(0, 9),
          T(1, 9), T(2, 5), T(2, 6), T(1, 8), T(0, 8), T(2, 8)]
    g = manual_game([p0, p1, p2, p3], [T(2, 9), T(2, 9), T(1, 9), T(0, 8)], dice=[1, 1], reveal_dice=[1, 1])

    g.declare("kai_gang", T(1, 1))
    g.resolve_robbing()
    cs = g.reveal_claimers()
    assert cs and cs[0]["kind"] == "continue_gang" and cs[0]["seat"] == 0, cs
    g.do_reveal_claim(0, "continue_gang", T(2, 9))
    kongs = [m for m in g.players[0].melds if m["type"] == "kai_gang"]
    assert len(kongs) == 2, kongs
    assert g.players[0].hand[T(2, 9)] == 0
    print("  ok   继续杠成立，手牌已收编")



def test_gang_requires_ting():
    print("[开杠校验 D19] 没听牌不给杠：手里 4 张 / 碰后再摸 / 直杠")
    p0 = [T(1, 1)] * 4 + [T(0, 2), T(0, 3), T(0, 4)] + [T(0, 5), T(0, 6), T(0, 7)] \
        + [T(2, 2), T(2, 3)] + [T(2, 8), T(2, 9)]
    p1 = [T(1, 2)] * 3 + [T(1, 3), T(1, 4), T(1, 5)]
    p2 = [T(0, 1), T(0, 8), T(0, 9)]
    p3 = [T(1, 6), T(1, 7), T(1, 8)]
    g = manual_game([p0, p1, p2, p3], [T(0, 9)] * 4, dice=[1, 1])
    assert len(p0) == 14
    acts = g.available(0)
    assert not any(a.startswith("kai_gang:") for a in acts), acts
    assert any(a.startswith("bu:") for a in acts), "补 不受听牌限制"
    try:
        g.declare("kai_gang", T(1, 1))
    except AssertionError as e:
        assert "未听牌" in str(e), e
    else:
        raise AssertionError("手里 4 张、没听牌却允许开杠")
    print("  ok   手里 4 张没听牌：只有「补」，开杠被拒")

    # 碰了 1 筒、又摸到第 4 张，但手牌没听 → 也不给开杠
    g2 = manual_game([p0, p1, p2, p3], [T(0, 9)] * 4, dice=[1, 1])
    g2.players[0].hand = counts_from(
        [T(1, 1), T(0, 2), T(0, 3), T(0, 4), T(0, 5), T(0, 6), T(0, 7),
         T(2, 2), T(2, 3), T(2, 8), T(2, 9)])
    g2.players[0].melds = [{"type": "peng", "tiles": [T(1, 1)] * 3}]
    acts2 = g2.available(0)
    assert not any(a.startswith("kai_gang:") for a in acts2), acts2
    try:
        g2.declare("kai_gang", T(1, 1))
    except AssertionError as e:
        assert "未听牌" in str(e), e
    else:
        raise AssertionError("碰后没听牌却允许开杠")
    print("  ok   碰后摸第 4 张、没听牌：不给开杠")

    # 碰后摸第 4 张，且扣掉后还听牌 → 给开杠
    g2b = manual_game([p0, p1, p2, p3], [T(0, 9)] * 4, dice=[1, 1])
    g2b.players[0].hand = counts_from(
        [T(1, 1), T(0, 2), T(0, 3), T(0, 4), T(0, 5), T(0, 6), T(0, 7),
         T(2, 2), T(2, 2), T(2, 5), T(2, 5)])
    g2b.players[0].melds = [{"type": "peng", "tiles": [T(1, 1)] * 3}]
    acts2b = g2b.available(0)
    assert "kai_gang:%d" % T(1, 1) in acts2b, acts2b
    print("  ok   碰后摸第 4 张、仍听牌：可以开杠")

    # 别人打出第 4 张（直杠），没听牌 → 认领列表里没有「杠」
    g3 = manual_game([p0, p1, p2, p3], [T(0, 9)] * 4, dice=[1, 1])
    g3.players[1].hand = counts_from(
        [T(1, 2)] * 3 + [T(0, 2), T(0, 3), T(0, 4), T(0, 5), T(0, 6),
                         T(0, 7), T(2, 2), T(2, 3), T(2, 8), T(2, 9)])
    g3.last_discard, g3.last_discarder, g3.phase = T(1, 2), 0, "CLAIM"
    kinds = [c["kind"] for c in g3.claimers() if c["seat"] == 1]
    assert "gang" not in kinds, kinds
    print("  ok   直杠没听牌：认领列表里没有「杠」")


def test_full_round():
    print("[整局] 随机牌墙自动跑一局（直到有人胡或流局）")
    g = Game(Rules(seats=4, birds=2, cap=56), seed=7)
    g.start()

    steps = 0
    while g.phase not in ("SETTLE",) and steps < 500:
        if g.phase == "TURN":
            p = g.players[g.current]
            acts = g.available(g.current)
            if "hu" in acts:
                g._win(g.current)
                break
            t = next(t for t in range(27) if p.hand[t] > 0)
            g.discard(t)
        elif g.phase == "CLAIM":
            cs = g.claimers()
            pick = next((c for c in cs if c["kind"] in ("hu", "gang", "peng")), None)
            if pick:
                g.do_claim(pick["seat"], pick["kind"])
            else:
                g.pass_claims()
        elif g.phase == "SEA":
            asker = g.sea_asker()
            if asker is not None and "sea_take" in g.sea_available(asker):
                g.sea_take()
            else:
                g.sea_pass()
        else:
            raise AssertionError(f"意外状态 {g.phase}")
        steps += 1

    assert g.phase == "SETTLE", g.phase
    kinds = [e["ev"] for e in g.log]
    print(f"  ok   运行 {steps} 步结束，事件 {len(kinds)} 条：", end="")
    from collections import Counter

    print(dict(Counter(kinds)))
    wins = [e for e in g.log if e["ev"] == "win"]
    liuju = [e for e in g.log if e["ev"] == "liuju"]
    assert wins or liuju, "必须有人胡或流局"
    # 分数守恒
    total = sum(p.score for p in g.players)
    assert total == 0, f"分数不守恒：{total}"
    print("  ok   分数守恒（总和 0）")


def test_self_draw_only_claim():
    print("[点炮 D4] 小胡必须自摸：开则点炮只能胡大胡")
    from mahjong import Wall

    # 场景 A：门清 258 将（5筒5筒）听 1 筒 → 点炮只能是「小胡」（D40 门清点炮不算大胡）
    g = _table_for_rob()
    g.players[1].hand = counts_from(
        [T(1, 2), T(1, 3),          # 2筒3筒 听1筒
         T(0, 1), T(0, 2), T(0, 3),  # 1万2万3万
         T(0, 4), T(0, 5), T(0, 6),  # 4万5万6万
         T(0, 7), T(0, 8), T(0, 9),  # 7万8万9万
         T(1, 5), T(1, 5)])          # 5筒5筒（258 将）
    g.players[1].melds = []                      # 纯门清，无其他番型
    g.last_discard, g.last_discarder, g.phase = T(1, 1), 0, "CLAIM"
    g.rules = Rules(seats=4, birds=2, cap=56, self_draw_only=False)
    kinds = [c["kind"] for c in g.claimers() if c["seat"] == 1]
    assert "hu" in kinds, kinds
    g.rules = Rules(seats=4, birds=2, cap=56, self_draw_only=True)
    kinds = [c["kind"] for c in g.claimers() if c["seat"] == 1]
    assert "hu" not in kinds, kinds
    print("  ok   开关关：小胡可点炮；开关开：小胡不能点炮")

    # 场景 B：清一色（真大胡）听 9 条 → 开关开也能点炮
    p1_qys = counts_from(
        [T(1, 1), T(1, 2), T(1, 3), T(1, 2), T(1, 3), T(1, 4),
         T(1, 5), T(1, 6), T(1, 7), T(1, 8), T(1, 8), T(1, 8), T(1, 9)])
    g2 = _table_for_rob()
    g2.players[1].hand = p1_qys
    g2.players[1].melds = []
    g2.last_discard, g2.last_discarder, g2.phase = T(1, 9), 0, "CLAIM"
    g2.rules = Rules(seats=4, birds=2, cap=56, self_draw_only=True)
    kinds = [c["kind"] for c in g2.claimers() if c["seat"] == 1]
    assert "hu" in kinds, kinds
    g2.do_claim(1, "hu")
    win = [e for e in g2.log if e["ev"] == "win"][-1]
    assert "清一色" in win["bigs"], win["bigs"]
    print("  ok   开关开：清一色照样能点炮，番型", win["bigs"])


def test_menqing_must_selfdraw():
    print("[门清 D40] 门清必须自摸：非258将的门清，点炮不能胡、自摸能胡")
    # 用户 m14300 场景：六万七万九万九万 + 123456789条，门清听58万（9万做将，非258）
    hand = counts_from(
        [T(0, 6), T(0, 7), T(0, 9), T(0, 9)] +        # 6万7万9万9万
        [T(2, 1), T(2, 2), T(2, 3), T(2, 4), T(2, 5), T(2, 6), T(2, 7), T(2, 8), T(2, 9)])  # 1-9条
    g = _table_for_rob()
    g.players[1].hand = hand
    g.players[1].melds = []
    g.rules = Rules(seats=4, birds=2, cap=56, self_draw_only=False)

    # 1) 点炮 5万：不能胡（门清必须自摸 + 9万将非258，小胡也不成立）
    g.last_discard, g.last_discarder, g.phase = T(0, 5), 0, "CLAIM"
    kinds = [c["kind"] for c in g.claimers() if c["seat"] == 1]
    assert "hu" not in kinds, kinds
    print("  ok   点炮5万不能胡（9万将非258 + 门清必须自摸）")

    # 2) 点炮 8万：同样不能胡
    g.last_discard = T(0, 8)
    kinds = [c["kind"] for c in g.claimers() if c["seat"] == 1]
    assert "hu" not in kinds, kinds
    print("  ok   点炮8万同样不能胡")

    # 3) 自摸 5万：能胡（门清大胡）
    c = list(g.players[1].hand)
    c[T(0, 5)] += 1
    assert g.can_win_with(g.players[1], c), "自摸5万应能胡（门清大胡）"
    print("  ok   自摸5万能胡（门清大胡）")


def test_available():
    print("[按钮] 摸牌后可胡 / 可补 / 可开杠")
    g = make_deal_hu_game()
    g._dice = [3, 5]
    g._settle_deal_hu()
    g.current = 0
    g.phase = "TURN"
    acts = g.available(0)
    assert "discard" in acts
    assert any(a.startswith("bu:") for a in acts), acts
    print("  ok   可操作列表", acts)


if __name__ == "__main__":
    test_deal_hu()
    test_reveal_off()
    test_available()
    test_rob_kai_gang()
    test_concealed_no_rob()
    test_bu_robbable_small()
    test_bu_no_robber()
    test_kai_gang_reveal()
    test_continue_gang()
    test_gang_requires_ting()
    test_self_draw_only_claim()
    test_menqing_must_selfdraw()
    test_full_round()
    print("\nALL PASS")
