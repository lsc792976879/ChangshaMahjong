"""庄家轮转测试（Q16 的部分已定项）：多响点炮者当庄、流局连庄、单响胡家坐庄。"""

from __future__ import annotations

import mahjong
import table

T = mahjong.tile


def _game(seed: int = 1) -> table.Game:
    g = table.Game(table.Rules(), seed=seed, dealer=0)
    g.start()
    return g


def test_multi_win_goes_to_discarder() -> None:
    g = _game()
    # 手工造一个「两家都能胡 5筒」的局面，点炮者是 3 号位
    g.players[3].hand = mahjong.counts_from([T(1, 5)])
    g.players[1].hand = mahjong.counts_from(
        [T(0, 1)] * 3 + [T(0, 4)] * 3 + [T(1, 2), T(1, 2)] + [T(1, 3), T(1, 4)])
    g.players[2].hand = mahjong.counts_from(
        [T(2, 1)] * 3 + [T(2, 4)] * 3 + [T(1, 2), T(1, 2)] + [T(1, 3), T(1, 4)])
    g.last_discard, g.last_discarder = T(1, 5), 3
    g.phase = "CLAIM"
    g.do_multi_win([1, 2])
    assert g.phase == "SETTLE"
    assert g.next_dealer == 3, g.next_dealer
    print("  ok 双响 → 点炮者当庄")


def test_liuju_keeps_dealer() -> None:
    g = _game()
    g.players[0].score = 0
    g.log.append({"ev": "liuju", "reason": "sea"})
    g.phase = "SETTLE"
    assert g.next_dealer == 0, g.next_dealer
    print("  ok 流局 → 庄家连庄")


def test_single_win_goes_to_winner() -> None:
    g = _game()
    g.players[2].hand = mahjong.counts_from(
        [T(0, 1)] * 3 + [T(0, 4)] * 3 + [T(0, 7)] * 3 + [T(1, 2)] * 2 + [T(2, 9), T(2, 9)])
    g._win(2, from_seat=0, tile=T(1, 2))
    assert g.phase == "SETTLE"
    assert g.next_dealer == 2, g.next_dealer
    print("  ok 单响 → 胡家坐庄")


def test_not_settled_returns_dealer() -> None:
    g = _game()
    assert g.next_dealer == 0
    print("  ok 没结算时返回当前庄家")


def main() -> None:
    test_multi_win_goes_to_discarder()
    test_liuju_keeps_dealer()
    test_single_win_goes_to_winner()
    test_not_settled_returns_dealer()
    print("DEALER_TESTS_OK")


if __name__ == "__main__":
    main()
