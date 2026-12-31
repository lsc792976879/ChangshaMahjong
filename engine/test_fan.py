"""番型识别测试：大对胡 / 七小对 / 清一色 / 将一色 组合。"""

from __future__ import annotations

import mahjong
import table

T = mahjong.tile


def types_of(hand, melds=None, chi=False, gang=False, from_seat=None, sea=False):
    g = table.Game(table.Rules(), seed=1, dealer=0)
    g.start()
    p = g.players[0]
    p.hand = mahjong.counts_from(hand)
    p.melds = melds or []
    return g._big_hu_types(p, gang=gang, from_seat=from_seat, sea=sea)


def test_da_dui_hu():
    # 4 个刻子 + 一对将，门清
    hand = [T(0, 1)] * 3 + [T(0, 4)] * 3 + [T(1, 2)] * 3 + [T(2, 7)] * 3 + [T(0, 9)] * 2
    ts = types_of(hand)
    assert "大对胡" in ts, ts
    assert "七小对" not in ts, ts
    print("  ok 大对胡：", ts)


def test_da_dui_hu_with_peng():
    peng = {"type": "peng", "tiles": [T(1, 5)] * 3}
    hand = [T(0, 1)] * 3 + [T(0, 4)] * 3 + [T(2, 7)] * 3 + [T(0, 9)] * 2
    ts = types_of(hand, melds=[peng])
    assert "大对胡" in ts, ts
    assert "门清" not in ts, ts
    print("  ok 大对胡（带碰，非门清）：", ts)


def test_not_da_dui_hu_with_chi():
    chi = {"type": "chi", "tiles": [T(1, 5), T(1, 6), T(1, 7)]}
    hand = [T(0, 1)] * 3 + [T(0, 4)] * 3 + [T(2, 7)] * 3 + [T(0, 9)] * 2
    ts = types_of(hand, melds=[chi])
    assert "大对胡" not in ts, ts
    print("  ok 有吃就不算大对胡：", ts)


def test_qi_xiao_dui():
    hand = []
    for t in (T(0, 1), T(0, 3), T(0, 5), T(0, 7), T(1, 2), T(1, 6), T(2, 9)):
        hand += [t, t]
    ts = types_of(hand)
    assert "七小对" in ts, ts
    assert "大对胡" not in ts, ts
    print("  ok 七小对：", ts)


def test_not_triplets():
    hand = [T(0, 1), T(0, 2), T(0, 3)] + [T(0, 4)] * 3 + [T(1, 2)] * 3 + \
        [T(2, 7)] * 3 + [T(0, 9)] * 2
    ts = types_of(hand)
    assert "大对胡" not in ts, ts
    print("  ok 顺子手不算大对胡：")


def test_combos():
    # 清一色 + 大对胡 + 门清（自摸）
    hand = [T(0, 1)] * 3 + [T(0, 4)] * 3 + [T(0, 7)] * 3 + [T(0, 2)] * 3 + [T(0, 9)] * 2
    ts = types_of(hand)
    for want in ("清一色", "大对胡", "门清"):
        assert want in ts, ts
    print("  ok 清一色+大对胡+门清 =", ts)
    # D41：门清必须自摸，点炮同牌型不给门清（清一色/大对胡照旧叠加）
    ts2 = types_of(hand, from_seat=2)
    assert "门清" not in ts2, ts2
    assert "清一色" in ts2 and "大对胡" in ts2, ts2
    print("  ok 点炮不给门清，但仍叠加其他番型 =", ts2)


def test_hu_still_valid():
    """加了番型之后，胡牌判定不能把本来能胡的判成不能胡。"""
    g = table.Game(table.Rules(), seed=2, dealer=0)
    g.start()
    p = g.players[0]
    p.hand = mahjong.counts_from(
        [T(0, 1)] * 3 + [T(0, 4)] * 3 + [T(1, 2)] * 3 + [T(2, 7)] * 3 + [T(0, 9)] * 2)
    p.melds = []
    assert g.can_win_with(p, p.hand), "大对胡应该能胡"
    print("  ok 大对胡手牌 can_win_with = True")


def test_quan_qiu_ren():
    m = [{"type": "peng", "tiles": [T(0, 1)] * 3},
         {"type": "peng", "tiles": [T(0, 4)] * 3},
         {"type": "chi", "tiles": [T(1, 2), T(1, 3), T(1, 4)]},
         {"type": "peng", "tiles": [T(2, 7)] * 3}]
    ts = types_of([T(0, 9), T(0, 9)], melds=m, from_seat=2)
    assert "全求人" in ts, ts
    # D40：自摸也算全求人（胡牌那一刻手里同样是 2 张）
    ts2 = types_of([T(0, 9), T(0, 9)], melds=m, from_seat=None)
    assert "全求人" in ts2, ts2
    print("  ok 全求人：点炮、自摸都算：", ts, "/", ts2)


def test_gang_shang_hua():
    hand = [T(0, 1)] * 3 + [T(0, 4)] * 3 + [T(1, 2)] * 3 + [T(2, 7)] * 3 + [T(0, 9)] * 2
    ts = types_of(hand, gang=True)
    assert "杠上花" in ts, ts
    ts2 = types_of(hand, gang=False)
    assert "杠上花" not in ts2, ts2
    print("  ok 杠上花：", ts)


def test_hai_di():
    hand = [T(0, 1)] * 3 + [T(0, 4)] * 3 + [T(1, 2)] * 3 + [T(2, 7)] * 3 + [T(0, 9)] * 2
    ts = types_of(hand, sea=True)
    assert "海底" in ts, ts
    print("  ok 海底：", ts)


def test_hao_hua_qi_xiao_dui():
    """豪华七小对：七对里有一组 4 张相同 → 七小对 + 豪华 = 2 重。"""
    hand = []
    for t in (T(0, 1), T(0, 3), T(1, 2), T(1, 6), T(2, 9)):
        hand += [t, t]
    hand += [T(0, 5)] * 4
    ts = types_of(hand)
    assert ts.count("七小对") == 1, ts
    assert "豪华七小对" in ts, ts
    assert "嘉豪" not in ts, ts
    assert set(ts) == {"七小对", "豪华七小对", "门清"}, ts   # 门清本身也是 1 重
    print("  ok 豪华七小对 =", ts)


def test_jia_hao():
    """嘉豪：七对里有两组 4 张相同 → 七小对 + 豪华 + 嘉豪 = 3 重。"""
    hand = [T(0, 5)] * 4 + [T(1, 8)] * 4 + [T(0, 1), T(0, 1)] + [T(2, 9), T(2, 9)] + [T(1, 2), T(1, 2)]
    ts = types_of(hand)
    assert "豪华七小对" in ts and "嘉豪" in ts, ts
    assert set(ts) == {"七小对", "豪华七小对", "嘉豪", "门清"}, ts
    print("  ok 嘉豪 =", ts)


def test_plain_qi_xiao_dui_not_luxury():
    hand = []
    for t in (T(0, 1), T(0, 3), T(0, 5), T(0, 7), T(1, 2), T(1, 6), T(2, 9)):
        hand += [t, t]
    ts = types_of(hand)
    assert "豪华七小对" not in ts and "嘉豪" not in ts, ts
    assert set(ts) == {"七小对", "门清"}, ts
    print("  ok 普通七小对不算豪华：", ts)


def main():
    test_da_dui_hu()
    test_da_dui_hu_with_peng()
    test_not_da_dui_hu_with_chi()
    test_qi_xiao_dui()
    test_hao_hua_qi_xiao_dui()
    test_jia_hao()
    test_plain_qi_xiao_dui_not_luxury()
    test_not_triplets()
    test_combos()
    test_hu_still_valid()
    test_quan_qiu_ren()
    test_gang_shang_hua()
    test_hai_di()
    print("FAN_TESTS_OK")


if __name__ == "__main__":
    main()
