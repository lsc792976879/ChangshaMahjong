"""亮牌认领的优先级（D37）：一档一档来，高级档的人赢，低档的人不许动。"""

from mahjong import counts_from, tile as T
from table import Game, Rules


def build() -> Game:
    g = Game(Rules(birds=2), seed=7, dealer=0)
    g.start()
    for p in g.players:
        p.hand = [0] * 27
        p.melds = []
        p.discards = []
    g.revealed = []
    g.current = 0
    return g


def tenpai_9() -> list:
    """1万×3 + 234 + 567 + 888 + 9万：听 9 万（成对）。"""
    return counts_from([T(0, 1)] * 3 + [T(0, 2), T(0, 3), T(0, 4)] +
                       [T(0, 5), T(0, 6), T(0, 7)] + [T(0, 8)] * 3 + [T(0, 9)])


def test_owner_hu_blocks_others() -> None:
    g = build()
    g.players[0].hand = tenpai_9()
    g.players[2].hand = tenpai_9()          # 对家也听同一张 9 万
    g.revealed = [T(0, 9), T(1, 1)]
    claims = g.reveal_claimers()
    assert claims, "开杠者应该能胡 9 万"
    assert all(c["seat"] == 0 and c["kind"] == "hu" for c in claims), claims
    print("  ok 自己胡优先，别人不能胡：", [(c["seat"], c["kind"], c["tile"]) for c in claims])


JUNK = [T(0, 1), T(0, 3), T(0, 5), T(0, 7), T(0, 9), T(1, 1), T(1, 3), T(1, 5),
        T(1, 7), T(1, 9), T(2, 1), T(2, 3), T(2, 5), T(2, 7)]


def junk(n: int) -> list:
    return JUNK[:n]


def test_owner_gang_blocks_peng_chi() -> None:
    g = build()
    # 1万×3 + 10 张听牌型（234/567/888 筒 + 2筒 单吊）→ 摸到第 4 张 1 万后可开杠
    g.players[0].hand = counts_from(
        [T(0, 1)] * 3 + [T(0, 2), T(0, 3), T(0, 4)] + [T(0, 5), T(0, 6), T(0, 7)] +
        [T(0, 8)] * 3 + [T(1, 2)])
    g.players[2].hand = counts_from([T(0, 1)] * 2 + junk(11))   # 对家能碰 1 万
    g.players[1].hand = counts_from([T(0, 7), T(0, 8)] + junk(11))  # 下家能吃 9 万
    g.revealed = [T(0, 1), T(0, 9)]
    claims = g.reveal_claimers()
    assert all(c["kind"] == "continue_gang" and c["seat"] == 0 for c in claims), claims
    print("  ok 自己能杠，别人不能杠/碰/吃：", [(c["seat"], c["kind"], c["tile"]) for c in claims])


def _owner_cannot_win() -> list:
    """1万×3 + 5万×3 + 1筒×3 + 1条×3 + 2筒：摸 4 万 / 9 筒 都不成对。"""
    return counts_from([T(0, 1)] * 3 + [T(0, 5)] * 3 + [T(1, 1)] * 3 +
                       [T(2, 1)] * 3 + [T(1, 2)])


def test_peng_beats_chi() -> None:
    g = build()
    g.players[0].hand = _owner_cannot_win()
    g.players[2].hand = counts_from([T(0, 4)] * 2 + junk(11))   # 对家能碰 4 万
    g.players[1].hand = counts_from([T(0, 3), T(0, 5)] + junk(11))  # 下家能吃 4 万
    g.revealed = [T(0, 4), T(1, 9)]
    claims = g.reveal_claimers()
    assert claims and claims[0]["kind"] == "peng" and claims[0]["seat"] == 2, claims
    assert not any(c["kind"] == "chi" for c in claims), claims
    print("  ok 无人胡/杠时 碰优先于吃：", [(c["seat"], c["kind"], c["tile"]) for c in claims])


def test_chi_only_from_next_seat() -> None:
    g = build()
    g.players[0].hand = _owner_cannot_win()
    g.players[2].hand = counts_from([T(0, 3), T(0, 5)] + junk(11))  # 对家（非下家）3/5 万
    # 下家 13 张散牌，故意不含 2/3/5/6 万，吃不了 4 万
    g.players[1].hand = counts_from([T(0, 7), T(0, 9), T(1, 1), T(1, 3), T(1, 5), T(1, 7),
                                     T(1, 9), T(2, 1), T(2, 3), T(2, 5), T(2, 7), T(2, 9),
                                     T(0, 1)])
    g.revealed = [T(0, 4), T(1, 9)]
    claims = g.reveal_claimers()
    assert not claims, f"只有下家能吃，对家不能吃：{claims}"
    print("  ok 对家不能吃开杠亮出的牌")


def main() -> None:
    test_owner_hu_blocks_others()
    test_owner_gang_blocks_peng_chi()
    test_peng_beats_chi()
    test_chi_only_from_next_seat()
    print("REVEAL_PRIORITY_OK 4 items")


if __name__ == "__main__":
    main()
