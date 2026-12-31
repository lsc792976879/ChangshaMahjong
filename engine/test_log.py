"""完整日志 + 清空/导出按钮的测试（无界面：窗口 withdraw）。"""

import os
import tempfile
import tkinter as tk

import gui
from bots import pick_discard


def drive(app, g, max_steps=400):
    """不依赖 after()，直接推状态机到 SETTLE，每次动作后刷新界面。"""
    for _ in range(max_steps):
        if g.phase in ("SETTLE", "OVER"):
            return
        if g.phase == "TURN":
            seat = g.current
            if seat == gui.HUMAN and sum(g.players[seat].hand) % 3 != 2:
                # 11 张：碰后还没摸牌，不该发生
                raise AssertionError("human turn without 14 tiles")
            t = pick_discard(g, seat)
            g.discard(t)
        elif g.phase == "CLAIM":
            g.pass_claims()
        elif g.phase == "ROBBING":
            g.resolve_robbing(None)
        elif g.phase == "REVEAL_CLAIM":
            g.pass_reveal()
        elif g.phase == "SEA":
            g.sea_pass()
        else:
            raise AssertionError(g.phase)
        app.refresh()
    raise AssertionError("no settle in 400 steps")


def main():
    gui.messagebox.showinfo = lambda *a, **k: None
    gui.messagebox.showerror = lambda *a, **k: None

    root = tk.Tk()
    root.withdraw()
    app = gui.App(root)

    # 1) 一局打完整：事件一条不落
    g = app.g
    drive(app, g)
    app._settle_ui()
    text = "\n".join(app.session_log)
    for word in ("════ 第 1 局", "摸 ", "打出 ", "结算：", "累计："):
        assert word in text, f"日志缺少「{word}」\n{text[:800]}"
    assert app.log_cursor == len(g.log), (app.log_cursor, len(g.log))
    assert "胡牌" in text or "流局" in text
    assert os.path.exists(app.autosave_path), "结算后应自动保存日志"

    # 2) 第二局接着写，不清屏
    before = len(app.session_log)
    app.new_round()
    drive(app, app.g)
    app._settle_ui()
    assert len(app.session_log) > before + 10, "第二局日志没写进去"
    assert "════ 第 2 局" in "\n".join(app.session_log)

    # 3) 清空按钮
    app.clear_log()
    assert app.session_log == []
    assert app.log.get("1.0", "end").strip() == ""
    # 清空后新事件仍会显示
    app.new_round()
    drive(app, app.g)
    app._settle_ui()
    assert app.session_log and "结算：" in "\n".join(app.session_log)

    # 4) 导出按钮
    app.export_log()
    last = app.session_log[-1]
    assert "日志已导出" in last, last
    path = last.split("：", 1)[1].strip()
    assert os.path.exists(path), path
    with open(path, encoding="utf-8-sig") as f:
        assert "结算：" in f.read()
    os.remove(path)

    root.destroy()
    print("LOG_TESTS_OK", len(app.session_log), "lines")


if __name__ == "__main__":
    main()
