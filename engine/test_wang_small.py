"""兴小色（D36）：骰子点数和数点过去那一墩已被摸空时，改用两个骰子中较小的数。"""

from mahjong import Wall, tile
from table import Game, Rules


def build(seed: int = 3) -> Game:
    g = Game(Rules(birds=2), seed=seed)
    g.start()
    return g


def test_no_fallback_when_pile_exists() -> None:
    g = build()
    # 骰子 3+3=6，倒数第 6 墩 = 索引 48，完好 → 不动
    g._reveal_dice = [3, 3]
    g._do_reveal(0)
    assert g.reveal_x == 6, g.reveal_x
    assert not any(e["ev"] == "reveal_small" for e in g.log)


def test_fallback_to_small_dice() -> None:
    g = build()
    # 先手工把「倒数第 12 墩」= 索引 42 摸空
    g.wall.take_pile(42)
    g._reveal_dice = [6, 6]           # 和 12 → 索引 42（已空）；小值 6 → 索引 48
    g._do_reveal(0)
    assert g.reveal_x == 6, g.reveal_x
    assert g.wall.taken[42][0] and g.wall.taken[42][1]
    small = [e for e in g.log if e["ev"] == "reveal_small"]
    assert small and small[0]["sum"] == 12 and small[0]["x"] == 6
    assert g.revealed, "按 6 找墩应该亮出牌"


def test_fallback_logged_with_sum() -> None:
    g = build()
    g.wall.take_pile(54 - 9)   # 骰子 4+5=9 → 索引 45 摸空
    g._reveal_dice = [4, 5]
    g._do_reveal(0)
    assert g.reveal_x == 4, g.reveal_x
    ev = [e for e in g.log if e["ev"] == "reveal_gang"][-1]
    assert ev.get("sum") == 9 and ev["x"] == 4, ev


def test_no_fallback_when_small_pile_also_empty() -> None:
    g = build()
    g.wall.take_pile(54 - 12) and None
    g.wall.take_pile(54 - 6)
    g._reveal_dice = [6, 6]
    g._do_reveal(0)
    # 小值那墩也空 → 保持原和数（取空后转补牌），不硬改点数
    assert g.reveal_x == 12, g.reveal_x
    assert any(e["ev"] in ("reveal_empty", "reveal_gang") for e in g.log)


def main() -> None:
    test_no_fallback_when_pile_exists()
    test_fallback_to_small_dice()
    test_fallback_logged_with_sum()
    test_no_fallback_when_small_pile_also_empty()
    print("WANG_SMALL_TESTS_OK 4 items")


if __name__ == "__main__":
    main()
