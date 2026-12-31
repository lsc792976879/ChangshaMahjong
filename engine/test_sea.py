"""D24 抢海底测试。"""

from __future__ import annotations

import mahjong
import table

T = mahjong.tile


def force_last(g, t):
    """把牌墙压成只剩最后一张 t（其余全部标记为已取走）。"""
    w = g.wall
    idx = next((i for i in range(108) if w.tiles[i] == t and not w._is_taken(i)), None)
    assert idx is not None, f"牌墙里找不到 {t}"
    for i in range(108):
        if i != idx and not w._is_taken(i):
            w.taken[i // 2][i % 2] = True
            w._remaining -= 1
    w.front = 0
    assert w.remaining() == 1
    return idx


def tenpai_hand(wait=T(2, 8)):
    """碰了一个刻子在外，手里 10 张，吊 wait（258 将）的小胡牌型。"""
    h = mahjong.empty()
    for t in (T(0, 3), T(0, 4), T(0, 5)):     # 3万4万5万
        h[t] += 1
    for t in (T(1, 1), T(1, 2), T(1, 3)):     # 1筒2筒3筒
        h[t] += 1
    for t in (T(2, 3), T(2, 4), T(2, 5)):     # 3条4条5条
        h[t] += 1
    h[wait] += 1                               # 单张，等它做将
    return h


def make(rules=None):
    g = table.Game(rules or table.Rules(birds=2), seed=5, dealer=0)
    g.start()
    return g


def test_sea_flow():
    g = make()
    p0 = g.players[0]
    p0.hand = tenpai_hand()
    p0.melds = [{"type": "peng", "tiles": [T(0, 1)] * 3}]
    p0.discards = []
    # 其余三家随便给几手牌，别让他们听
    for s in (1, 2, 3):
        g.players[s].hand = mahjong.counts_from(
            [T(0, 1), T(0, 2), T(0, 3), T(0, 6), T(0, 7), T(0, 9),
             T(1, 4), T(1, 5), T(1, 6), T(2, 1), T(2, 2), T(2, 6), T(2, 7)])
        g.players[s].melds = []
    g.current = 0
    g._refresh_ting()
    assert p0.ting, "0 号位应已听 8条"

    force_last(g, T(2, 8))
    g.sea_used = False
    g.draw()                                   # 触发抢海底
    assert g.phase == "SEA", g.phase
    assert g.sea_asker() == 0
    assert g.sea_available(0) == ["sea_take", "sea_pass"]

    g.sea_take()
    assert g.phase == "SETTLE"
    win = [e for e in g.log if e["ev"] == "win"][-1]
    assert win["seat"] == 0 and win["from"] is None, win       # 自摸
    assert win["x"] == 1, win                                   # 小胡 +1 重 = 1 重大胡
    assert win["birds"][0] == T(2, 8), win                      # 海底牌当鸟
    assert sum(p.score for p in g.players) == 0
    print("  ok 抢海底自己胡：自摸、+1 重、海底牌当鸟")


def test_sea_pass_all():
    g = make()
    for s in range(4):
        g.players[s].hand = mahjong.counts_from(
            [T(0, 1), T(0, 2), T(0, 3), T(0, 6), T(0, 7), T(0, 9),
             T(1, 4), T(1, 5), T(1, 6), T(2, 1), T(2, 2), T(2, 6), T(2, 7)])
        g.players[s].melds = []
    g.current = 1
    g._refresh_ting()
    force_last(g, T(2, 8))
    g.sea_used = False
    score_before = [p.score for p in g.players]
    g.draw()
    assert g.phase == "SEA"
    for _ in range(4):
        assert g.phase == "SEA"
        g.sea_pass()
    assert g.phase == "SETTLE"
    assert [p.score for p in g.players] == score_before, "没人抢不该有输赢"
    assert any(e["ev"] == "liuju" for e in g.log[-2:])
    print("  ok 没人抢：流局、分数不变")


def test_sea_take_not_win():
    g = make()
    # 0 号位听 8条（会抢），但给他一张不能胡的：让他听牌但抢的这张胡不了 → 用 5条 替换
    p0 = g.players[0]
    p0.hand = tenpai_hand()
    p0.melds = [{"type": "peng", "tiles": [T(0, 1)] * 3}]
    for s in (1, 2, 3):
        g.players[s].hand = mahjong.counts_from(
            [T(0, 1), T(0, 2), T(0, 3), T(0, 6), T(0, 7), T(0, 9),
             T(1, 4), T(1, 5), T(1, 6), T(2, 1), T(2, 2), T(2, 6), T(2, 7)])
        g.players[s].melds = []
    g.current = 0
    g._refresh_ting()
    force_last(g, T(1, 7))                      # 7筒：胡不了，别人也胡不了
    g.sea_used = False
    g.draw()
    assert g.phase == "SEA" and g.sea_available(0) == ["sea_take", "sea_pass"]
    g.sea_take()
    assert g.phase == "SETTLE"
    assert g.players[0].discards[-1] == T(1, 7), "没胡的牌要打进牌河"
    assert not any(e["ev"] == "win" for e in g.log)
    print("  ok 抢了但没胡：海底牌进牌河、流局")


def test_sea_hits_other():
    g = make()
    p0 = g.players[0]
    p0.hand = tenpai_hand(wait=T(2, 9))        # 0 号位听 9条（抢 8条 胡不了）
    p0.melds = [{"type": "peng", "tiles": [T(0, 1)] * 3}]
    # 1 号位听 8条
    g.players[1].hand = tenpai_hand(wait=T(2, 8))
    g.players[1].melds = [{"type": "peng", "tiles": [T(1, 9)] * 3}]
    for s in (2, 3):
        g.players[s].hand = mahjong.counts_from(
            [T(0, 1), T(0, 2), T(0, 3), T(0, 6), T(0, 7), T(0, 9),
             T(1, 4), T(1, 5), T(1, 6), T(2, 1), T(2, 2), T(2, 6), T(2, 7)])
    g.current = 0
    g._refresh_ting()
    force_last(g, T(2, 8))
    g.sea_used = False
    g.draw()
    g.sea_take()                                # 0 号位抢，但自己这张胡不了 → 别人胡
    win = [e for e in g.log if e["ev"] == "win"][-1]
    assert win["seat"] == 1 and win["from"] == 0, win
    assert win["x"] >= 1
    assert sum(p.score for p in g.players) == 0
    # 海底牌只应该存在一份：胡家手里 1 张，抢者手里不应该还留着（v0.9.9 前的 bug）
    assert g.players[0].hand[T(2, 8)] == 0, "抢者手里还留着海底牌"
    assert g.players[1].hand[T(2, 8)] == 2, "胡家手里应有原等的那张 + 海底这张"
    print("  ok 抢海底点炮：算抢者点炮、胡家 +1 重、海底牌不重复")


def main():
    test_sea_flow()
    test_sea_pass_all()
    test_sea_take_not_win()
    test_sea_hits_other()
    print("SEA_TESTS_OK")


if __name__ == "__main__":
    main()
