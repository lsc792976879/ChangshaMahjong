"""规则引擎回归测试：把用户确认过的场景固化成断言。

运行：python test_rules.py
"""

import sys

from mahjong import (
    Wall,
    bird_target,
    settle_xu,
    pay_one,
    is_win,
    is_ting,
    can_kai_gang,
    counts_from,
    deal_hu_types,
    tile,
)

PASS = FAIL = 0
FAILS = []


def eq(name, got, want):
    global PASS, FAIL
    if got == want:
        PASS += 1
        print(f"  ok   {name}")
    else:
        FAIL += 1
        FAILS.append(f"{name}: got {got}, want {want}")
        print(f"  FAIL {name}: got {got}, want {want}")


def T(suit, rank):
    return tile(suit, rank)


# ------------------------------------------------------------------ 牌墙
def test_wall():
    print("[牌墙 §1] 补牌顺序 107→108→105→106")
    w = Wall(list(range(108)))
    got = [w.draw_back() for _ in range(6)]
    # 说明书编号 = 下标 + 1；tiles[i] == i
    eq("补牌顺序", [g + 1 for g in got], [107, 108, 105, 106, 103, 104])
    eq("剩余张数", w.remaining(), 108 - 6)
    w2 = Wall(list(range(108)))
    eq("前端发牌", [w2.draw_front() for _ in range(3)], [0, 1, 2])
    eq("前后端不撞", w2.remaining(), 105)


# ------------------------------------------------------------------ 抓鸟
def test_bird():
    print("[抓鸟 §4.6] 1/5/9=自己 2/6=下家 3/7=对家 4/8=上家")
    for rank, want in [(1, 0), (2, 1), (3, 2), (4, 3), (5, 0), (6, 1), (7, 2), (8, 3), (9, 0)]:
        eq(f"{rank} 点 → 座位 {want}", bird_target(T(0, rank), 0), want)
    eq("3 人局 4 点 → 自己（循环节变短，(4-1)%3=0）", bird_target(T(0, 4), 0, 3), 0)
    eq("3 人局 3 点 → 上家(座位 2)", bird_target(T(0, 3), 0, 3), 2)


# ------------------------------------------------------------------ 计分
def test_scoring():
    print("[计分 §6] 用户验算过的场景")
    # a) 小胡自摸 0 鸟 → 每家 2
    r = settle_xu("mul", 2, 1, [], 0, [1, 2, 3], cap=56)
    eq("小胡自摸0鸟", r["pay"], {1: 2, 2: 2, 3: 2})

    # b) 1 重大胡点炮 0 鸟 = 8
    r = settle_xu("mul", 8, 1, [], 0, [1], cap=56)
    eq("1重0鸟点炮", r["pay"], {1: 8})

    # c) 1 重，2 鸟都指 A（点炮者，seat 2）→ A 付 32
    r = settle_xu("mul", 8, 1, [T(0, 3), T(0, 3)], 0, [2], cap=56)
    eq("1重2鸟都指A", r["pay"], {2: 32})

    # d) 2 重，1 鸟指 A → 8×2×2 = 32
    r = settle_xu("mul", 8, 2, [T(0, 3)], 0, [2], cap=56)
    eq("2重1鸟指A", r["pay"], {2: 32})

    # e) 自摸 2 鸟都指自己 → 三家各 8×2×2 = 32
    r = settle_xu("mul", 8, 1, [T(0, 5), T(0, 1)], 0, [1, 2, 3], cap=56)
    eq("自摸2鸟指自己", r["pay"], {1: 32, 2: 32, 3: 32})

    # f) 自摸 2 鸟都指 A（seat 1）→ A 32，其余各 8
    r = settle_xu("mul", 8, 1, [T(0, 2), T(0, 2)], 0, [1, 2, 3], cap=56)
    eq("自摸2鸟指A", r["pay"], {1: 32, 2: 8, 3: 8})

    # g) 封顶 56：2 重 + 付钱人 2 鸟 = 8×2×4 = 64 → 封顶 56
    eq("封顶56", pay_one(8, 2, "mul", 2, 0, 56), 56)
    eq("超封顶按封顶付", pay_one(8, 2, "mul", 3, 0, 56), 56)

    # h) 兴加 2 重 + 2 鸟 = 8×(2+2) = 32 → 封顶 28
    eq("兴加2重2鸟", pay_one(8, 2, "add", 2, 0, 28), 28)


# ------------------------------------------------------------------ 起手胡
def test_deal_hu():
    print("[起手胡 §5.4] 缺万子 + 2 刻子 + 1 个 4 张 = 3 次小胡，共用一套骰子鸟")
    hand = counts_from(
        [T(1, 1)] * 4  # 1 筒 ×4（大四喜）
        + [T(1, 2)] * 3  # 2 筒 ×3（六六顺）
        + [T(1, 3)] * 3  # 3 筒 ×3（六六顺）
        + [T(2, 2)] * 2  # 2 条 ×2
        + [T(2, 5)] * 2  # 5 条 ×2
    )
    eq("起手胡番型", deal_hu_types(hand), ["缺一色", "六六顺", "大四喜"])

    # 骰子 3 点、5 点（房间抓 2 鸟）：3→对家，5→自己
    dice = [T(0, 3), T(0, 5)]
    per = settle_xu("mul", 2, 1, dice, 0, [1, 2, 3], cap=56)["pay"]
    eq("起手胡 单次结算", per, {1: 4, 2: 8, 3: 4})
    eq("起手胡 3 次合计", {s: per[s] * 3 for s in per}, {1: 12, 2: 24, 3: 12})


# ------------------------------------------------------------------ 开杠校验
def test_kai_gang():
    print("[开杠校验 D19] 4 张扣掉后剩 10 张必须听牌")
    hand13 = counts_from(
        [T(1, 2)] * 4 + [T(1, 5)] * 3 + [T(1, 8)] * 3 + [T(2, 2)] * 3
    )
    eq("13 张总张数", sum(hand13), 13)
    eq("13 张不听", is_ting(hand13, 4), False)

    hand14 = list(hand13)
    hand14[T(2, 5)] += 1  # 摸 5 条 → 14 张
    eq("14 张可开杠（扣 4 张后吊 5 条）", can_kai_gang(hand14, T(1, 2)), True)

    # 反例：扣掉 4 张后剩 10 张散牌，不听 → 不给开杠
    bad = counts_from(
        [T(0, 1)] * 4
        + [T(0, 2), T(0, 4), T(0, 5), T(0, 7), T(0, 8)]
        + [T(1, 2), T(1, 3), T(1, 5), T(1, 6), T(2, 9)]
    )
    eq("反例总张数", sum(bad), 14)
    eq("反例不给开杠", can_kai_gang(bad, T(0, 1)), False)


# ------------------------------------------------------------------ 抢海底
def test_haidi():
    print("[抢海底 D24] 5 万当鸟指自己 → 1 重 +1 重 = 2 重，三家各付 8×2×2=32")
    r = settle_xu("mul", 8, 2, [T(0, 5)], 0, [1, 2, 3], cap=56)
    eq("抢海底自摸", r["pay"], {1: 32, 2: 32, 3: 32})


# ------------------------------------------------------------------ 兴加/兴乘
def test_add_mode_birds():
    print("[兴加 D35] 收钱人中鸟也算：8 底 2 重，鸟 2 张指胡家 + 1 张指下家")
    # bird_target：1万/5万 → 自己(0)，2万 → 下家(1)
    birds = [T(0, 1), T(0, 5), T(0, 2)]
    r = settle_xu("add", 8, 2, birds, 0, [1, 2, 3], cap=None)
    eq("兴加：下家付 8×(2+1+2)=40", r["pay"][1], 40)
    eq("兴加：对家付 8×(2+0+2)=32", r["pay"][2], 32)
    eq("兴加：上家付 8×(2+0+2)=32", r["pay"][3], 32)
    r2 = settle_xu("add", 8, 2, birds, 0, [1, 2, 3], cap=28)
    eq("兴加：封顶后一律 28", r2["pay"], {1: 28, 2: 28, 3: 28})


# ------------------------------------------------------------------ 胡牌
def test_win():
    print("[胡牌 §5] 基本牌型 + 258 将开关")
    win = counts_from(
        [T(1, 1), T(1, 2), T(1, 3), T(1, 4), T(1, 5), T(1, 6),
         T(2, 1), T(2, 1), T(2, 1), T(2, 9), T(2, 9), T(2, 9),
         T(0, 2), T(0, 2)]
    )
    eq("4 面子 + 258 雀头", is_win(win, 4), True)
    eq("258 将开关打开仍胡", is_win(win, 4, {"yao_jiang": True}), True)

    bad_jiang = counts_from(
        [T(1, 1), T(1, 2), T(1, 3), T(1, 4), T(1, 5), T(1, 6),
         T(2, 1), T(2, 1), T(2, 1), T(2, 9), T(2, 9), T(2, 9),
         T(0, 1), T(0, 1)]
    )
    eq("雀头 1 万，开关关：胡", is_win(bad_jiang, 4), True)
    eq("雀头 1 万，开关开：不胡", is_win(bad_jiang, 4, {"yao_jiang": True}), False)

    seven = counts_from([T(0, 1), T(0, 1), T(0, 2), T(0, 2), T(0, 3), T(0, 3),
                         T(0, 4), T(0, 4), T(0, 5), T(0, 5), T(0, 6), T(0, 6),
                         T(0, 7), T(0, 7)])
    eq("七小对", is_win(seven, 4), True)


if __name__ == "__main__":
    for fn in [test_wall, test_bird, test_scoring, test_deal_hu, test_kai_gang,
               test_haidi, test_add_mode_birds, test_win]:
        fn()
    print()
    print(f"PASS {PASS}  FAIL {FAIL}")
    if FAILS:
        for f in FAILS:
            print("  -", f)
        sys.exit(1)
