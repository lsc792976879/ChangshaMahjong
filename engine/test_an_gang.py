"""D25 暗杠（大四喜）测试。"""

from __future__ import annotations

import mahjong
import table

T = mahjong.tile


def test_an_gang():
    g = table.Game(table.Rules(birds=2), seed=3, dealer=0)
    g.start()
    p = g.players[0]
    # 手里 4 张 1 万 + 一堆散牌，共 14 张
    p.hand = mahjong.counts_from(
        [T(0, 1)] * 4 + [T(0, 3), T(0, 5), T(0, 7), T(1, 2), T(1, 4),
                         T(1, 6), T(2, 1), T(2, 3), T(2, 7), T(2, 9)])
    p.melds = []
    g.current, g.phase = 0, "TURN"
    g._refresh_ting()

    acts = g.available(0)
    assert "an_gang:0" in acts, acts            # T(0,1) = 0 号牌（1万）
    assert f"bu:0" in acts and acts.count("discard") == 1

    before = [x.score for x in g.players]
    g.declare("an_gang", 0)

    assert p.hand[0] == 4, "暗杠不扣手牌（4 张仍在手里，只亮出来）"
    assert sum(p.hand) == 14
    assert p.an_gang == [0]
    ev = [e for e in g.log if e["ev"] == "an_gang"][-1]
    # 暗杠真·摇骰（_roll_dice_birds，不复用定庄骰）：seed=3 时点数 = 1、2 → 鸟牌面数字 1、2；
    # 手里已有 4 张 1万，鸟牌不能再是 1万，只能取同为数字 1 的其他花色
    assert [d % 9 + 1 for d in ev["dice"]] == [1, 2], ev
    assert ev["dice"][0] != T(0, 1), ev
    # 1 点 → 自己（抓所有人）、2 点 → 下家（seat 1）
    # 底 2：下家 2×2(自己中鸟抓所有人)×2(下家中鸟)=8，其余两家 2×2=4
    assert ev["pay"] == {1: 8, 2: 4, 3: 4}, ev["pay"]
    assert p.score == 16, p.score
    assert sum(x.score for x in g.players) == 0
    assert g.phase == "TURN", "暗杠之后还要打一张"

    # 同一张不能暗杠第二次
    try:
        g.declare("an_gang", 0)
    except AssertionError as exc:
        assert "已经暗杠过" in str(exc)
    else:
        raise AssertionError("应该拒绝重复暗杠")

    # 暗杠之后这 4 张仍可「补」或「开杠」
    acts = g.available(0)
    assert "bu:0" in acts
    print("  ok 暗杠：收一次小胡 + 摇骰抓鸟、牌留在手里、可再补/开杠")


def test_an_gang_needs_four():
    g = table.Game(table.Rules(), seed=4, dealer=0)
    g.start()
    p = g.players[0]
    p.hand = mahjong.counts_from(
        [T(0, 1)] * 3 + [T(0, 3), T(0, 5), T(0, 7), T(1, 2), T(1, 4),
                         T(1, 6), T(2, 1), T(2, 3), T(2, 7), T(2, 9), T(2, 8)])
    p.melds = []
    g.current, g.phase = 0, "TURN"
    acts = g.available(0)
    assert not any(a.startswith("an_gang:") for a in acts), acts
    try:
        g.declare("an_gang", 0)
    except AssertionError:
        pass
    else:
        raise AssertionError("3 张不能暗杠")
    print("  ok 只有 3 张时没有「暗杠」按钮")


def main():
    test_an_gang()
    test_an_gang_needs_four()
    print("AN_GANG_TESTS_OK")


if __name__ == "__main__":
    main()
