"""一炮多响（双响/三响）测试，D17 / D23。"""

from __future__ import annotations

import mahjong
import table

T = mahjong.tile
WAN = [T(0, 1), T(0, 2), T(0, 3), T(0, 4), T(0, 5), T(0, 6), T(0, 7), T(0, 8), T(0, 9)]
TIAO = [T(2, 1), T(2, 2), T(2, 3), T(2, 4), T(2, 5), T(2, 6), T(2, 7), T(2, 8), T(2, 9)]


def waiting_hand(suit_base, wait_mid):
    """9 张顺子 + 一对将 + 两面搭子，听 5筒（3筒/4筒 两面）。"""
    melds = [T(suit_base, 1), T(suit_base, 2), T(suit_base, 3),
             T(suit_base, 4), T(suit_base, 5), T(suit_base, 6),
             T(suit_base, 7), T(suit_base, 8), T(suit_base, 9)]
    pair = [T(1, 2), T(1, 2)]          # 2筒 将
    tail = [T(1, 3), T(1, 4)]          # 3筒 4筒 → 听 2筒 / 5筒
    return melds + pair + tail, T(1, 5)


def setup_two_winners():
    g = table.Game(table.Rules(birds=2), seed=7, dealer=0)
    g.start()
    hand1, win_tile = waiting_hand(0, T(1, 5))     # 万 9 张
    hand2, _ = waiting_hand(2, T(1, 5))            # 条 9 张
    for seat, hand in ((1, hand1), (2, hand2)):
        p = g.players[seat]
        p.hand = mahjong.counts_from(hand)
        p.melds = []
    p3 = g.players[3]
    p3.hand = mahjong.counts_from(
        [win_tile] + [T(1, 1), T(1, 1), T(1, 6), T(1, 7), T(1, 8),
                      T(0, 7), T(0, 8), T(0, 9), T(0, 1), T(0, 1), T(0, 2), T(0, 3), T(0, 4)])
    p3.melds = []
    g.current, g.phase = 3, "TURN"
    g._refresh_ting()
    return g, win_tile


def test_multi_win():
    g, win_tile = setup_two_winners()
    assert g.players[1].ting and g.players[2].ting, "两家都应听牌"
    before = [p.score for p in g.players]

    g.discard(win_tile, 3)
    assert g.phase == "CLAIM", g.phase
    claims = g.claimers()
    hu_seats = sorted(c["seat"] for c in claims if c["kind"] == "hu")
    assert hu_seats == [1, 2], claims

    def total(birds: int) -> int:
        d = sum(sum(p.hand) + sum(len(m["tiles"]) for m in p.melds) + len(p.discards)
                for p in g.players)
        return d + g.wall.remaining() + len(g.revealed) + birds

    tiles_before = total(0)           # 点炮之后、双响之前
    g.do_multi_win(hu_seats)
    wins = [e for e in g.log if e["ev"] == "win"]
    assert len(wins) == 2, wins
    assert {w["seat"] for w in wins} == {1, 2}
    assert all(w["from"] == 3 and w["multi"] == 2 for w in wins)

    # 只有点炮者一个人付钱
    for w in wins:
        assert set(w["pay"]) == {3}, w["pay"]
    paid = sum(w["pay"][3] for w in wins)
    assert g.players[3].score == before[3] - paid, (g.players[3].score, before[3], paid)
    assert g.players[1].score == before[1] + wins[0]["pay"][3]
    assert g.players[2].score == before[2] + wins[1]["pay"][3]
    assert sum(p.score for p in g.players) == 0
    assert g.phase == "SETTLE"
    # 一张牌只能真的进一个人手里（D41）：第一个胡家收下，其余胡家不重复收牌
    assert g.players[1].hand[win_tile] == 1, g.players[1].hand[win_tile]
    assert g.players[2].hand[win_tile] == 0, "第二个胡家不该把同一张牌再收一次"
    assert [w["took"] for w in wins] == [True, False], [w.get("took") for w in wins]
    # 一炮多响之后牌不能变多（D41）：双响前后总数必须一样
    birds_n = len(wins[0]["birds"])
    assert total(birds_n) == tiles_before, (tiles_before, total(birds_n))
    print(f"  ok 双响：两家各收一份（{wins[0]['pay'][3]} / {wins[1]['pay'][3]}），"
          f"点炮者共付 {paid}，牌数守恒 108")


def test_multi_win_birds():
    """鸟由点炮者抓一次，两家共用这一套结果。"""
    g, win_tile = setup_two_winners()
    g._dice = None
    g.discard(win_tile, 3)
    g.do_multi_win([1, 2])
    wins = [e for e in g.log if e["ev"] == "win"]
    assert wins[0]["birds"] == wins[1]["birds"], "两家应共用同一套鸟"
    print("  ok 双响共用同一套鸟：", wins[0]["birds"])


def main():
    test_multi_win()
    test_multi_win_birds()
    print("MULTI_TESTS_OK")


if __name__ == "__main__":
    main()
