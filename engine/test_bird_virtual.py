import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import table
from mahjong import bird_target, tile as T


def test_dice_bird_virtual():
    g = table.Game(table.Rules(birds=4), seed=3, dealer=0)
    g.start()
    p = g.players[0]
    p.hand = [0] * 27
    for t in (T(0, 2), T(1, 2), T(2, 2)):
        p.hand[t] = 4
    for d in (1, 2, 3, 6, 9):
        b = g._dice_bird_tile(d)
        assert b >= 27, b
        assert b % 9 + 1 == d, (b, d)
    birds = g._roll_dice_birds()
    assert len(birds) == 4
    assert all(b >= 27 for b in birds), birds
    # 中鸟映射只看数字：虚拟 2 点 → 下家（座位 1）
    assert bird_target(g._dice_bird_tile(2), 0) == 1
    # 虚拟鸟不进入实体牌统计，不改变任何玩家手牌
    assert sum(p.hand) == 12
    print("BIRD_VIRTUAL_OK")


if __name__ == "__main__":
    test_dice_bird_virtual()
