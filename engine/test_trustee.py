"""托管（AI 替玩家打）测试：连着跑多局，确认不会卡住、分数守恒。"""

from __future__ import annotations

import tkinter as tk

import gui


def run_games(n: int = 20) -> None:
    root = tk.Tk()
    root.withdraw()
    app = gui.App(root)
    app.trustee.set(True)

    finished = 0
    steps = 0
    while finished < n and steps < 20000:
        g = app.g
        assert g is not None
        if g.phase == "SETTLE":
            app.step()                     # 触发一次结算
            assert sum(p.score for p in g.players) == 0, "结算后分数和必须为 0"
            assert all(0 <= sum(p.hand) <= 14 for p in g.players), "手牌张数异常"
            finished += 1
            if finished < n:
                app.new_round()
            continue
        before = (g.phase, g.current, len(g.log))
        app.step()
        steps += 1
        after = (g.phase, g.current, len(g.log))
        if before == after:
            # 一两次可能只是刷新，连续多次不动就是卡住了
            app.step()
            assert (g.phase, g.current, len(g.log)) != before, f"托管卡住：{before}"
    assert finished == n, f"只跑完 {finished} 局"
    root.destroy()
    print(f"  ok 托管连跑 {n} 局，{steps} 步，分数守恒、张数合法")


def test_trustee_acts_for_human() -> None:
    root = tk.Tk()
    root.withdraw()
    app = gui.App(root)
    app.trustee.set(True)
    g = app.g
    assert g is not None
    for _ in range(400):
        if g.phase == "SETTLE":
            break
        app.step()
    his = [e for e in g.log if e.get("seat") == gui.HUMAN and e["ev"] in ("draw", "discard", "claim")]
    assert his, "托管期间人类座位应该有摸打记录"
    root.destroy()
    print(f"  ok 托管替人类摸打了 {len(his)} 次")


def test_trustee_off_waits() -> None:
    root = tk.Tk()
    root.withdraw()
    app = gui.App(root)
    app.trustee.set(False)
    g = app.g
    assert g is not None
    for _ in range(60):
        app.step()
        if g.phase == "TURN" and g.current == gui.HUMAN and app._human_must_discard():
            break
    if g.phase == "TURN" and g.current == gui.HUMAN:
        log_before = len(g.log)
        app.step()
        assert len(g.log) == log_before, "没开托管时不应该替人类出牌"
    root.destroy()
    print("  ok 不开托管时轮到你就不动")


def main() -> None:
    test_trustee_acts_for_human()
    test_trustee_off_waits()
    run_games(20)
    print("TRUSTEE_TESTS_OK")


if __name__ == "__main__":
    main()
