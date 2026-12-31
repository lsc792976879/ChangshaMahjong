"""机器人行为测试：摸什么打什么、自动吃碰杠胡、手牌可见。"""

from __future__ import annotations

import tkinter as tk

import gui
from bots import CLAIM_ORDER, drawn_tile, pick_claim, pick_discard
from mahjong import tile as T
from test_table import manual_game


def test_draw_preference() -> None:
    g = manual_game([[], [], [], []], tail=[])
    g.current, g.phase = 1, "TURN"
    g.players[1].hand[T(0, 5)] += 1
    g.log.append({"ev": "draw", "seat": 1, "tile": T(0, 5)})
    assert drawn_tile(g, 1) == T(0, 5)
    assert pick_discard(g, 1) == T(0, 5), "有进张就该打进张"
    print("  ok   优先打掉进张")


def test_claim_priority() -> None:
    claims = [{"seat": 1, "kind": "chi", "tiles": [T(0, 1), T(0, 2), T(0, 3)]},
              {"seat": 2, "kind": "peng"},
              {"seat": 3, "kind": "hu"}]
    assert pick_claim(claims)["kind"] == "hu"
    assert pick_claim(claims[1:])["kind"] == "hu"
    assert pick_claim(claims[:2])["kind"] == "peng"
    assert pick_claim([]) is None
    assert CLAIM_ORDER["hu"] < CLAIM_ORDER["gang"] < CLAIM_ORDER["peng"] < CLAIM_ORDER["chi"]
    print("  ok   认领优先级 胡>杠>碰>吃")


def _app_with(hands, tail=()) -> tuple[tk.Tk, gui.App]:
    root = tk.Tk()
    root.withdraw()
    app = gui.App(root)
    g = manual_game(hands, tail=list(tail))
    app.g = g
    app.pending_claim, app.reveal_claim_choices = [], []
    app.log_cursor = len(g.log)
    return root, app


def test_robot_peng() -> None:
    human = [T(0, 5)] + [T(2, 9)] * 4 + [T(1, 7)] * 4 + [T(1, 6)] * 3 + [T(0, 2)] * 2
    # 机器人：两张 5 万 + 一堆散牌（不是听牌，只能碰）
    robot = [T(0, 5)] * 2 + [T(0, 1), T(0, 9), T(0, 3), T(0, 7),
                             T(1, 1), T(1, 4), T(1, 8),
                             T(2, 2), T(2, 5), T(2, 9), T(2, 4)]
    root, app = _app_with([human, robot, [], []], tail=[])
    g = app.g
    g.discard(T(0, 5), seat=0)
    app.step()
    got = [e for e in g.log if e["ev"] == "claim" and e["seat"] == 1]
    assert got and got[0]["kind"] == "peng", g.log[-3:]
    assert sum(g.players[1].hand) == 11, "碰完 11 张要打一张"
    root.destroy()
    print("  ok   喂一张，机器人自动碰")


def test_robot_hu() -> None:
    human = [T(0, 9)] * 1 + [T(1, 2)] * 1 + [T(2, 1)] * 4 + [T(2, 2)] * 4 + [T(2, 3)] * 4
    # 万 1-9 + 筒 1,1,1 + 筒 2 → 听筒 2
    robot = [T(0, r) for r in range(1, 10)] + [T(1, 1)] * 3 + [T(1, 2)]
    root, app = _app_with([human, robot, [], []], tail=[T(2, 9)] * 4)
    g = app.g
    g.discard(T(1, 2), seat=0)
    app.step()
    win = [e for e in g.log if e["ev"] == "win"]
    assert win and win[0]["seat"] == 1, g.log[-3:]
    assert g.players[1].score > 0
    root.destroy()
    print("  ok   喂一张，机器人自动胡")


def test_bot_hands_visible() -> None:
    root, app = _app_with([[T(0, 1)] * 14, [T(0, 2)] * 13, [], []], tail=[])
    app.refresh()
    txt = app.seat_vars[1]["tiles"].get()
    assert "2万" in txt, txt
    app.show_bots.set(False)
    app.refresh()
    assert "2万" not in app.seat_vars[1]["tiles"].get()
    root.destroy()
    print("  ok   机器人手牌可显示/可隐藏")


if __name__ == "__main__":
    test_draw_preference()
    test_claim_priority()
    test_robot_peng()
    test_robot_hu()
    test_bot_hands_visible()
    print("BOTS_TESTS_OK")
