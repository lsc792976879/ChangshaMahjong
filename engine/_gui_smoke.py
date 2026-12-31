import random
import sys
import tkinter as tk

import gui


def choose_tile(g, seat):
    p = g.players[seat]
    tiles = [t for t in range(27) for _ in range(p.hand[t])]
    return random.choice(tiles)


def run(seed):
    random.seed(seed)
    root = tk.Tk()
    root.withdraw()
    app = gui.App(root)
    # 关掉 after 驱动的自动推进，改由本脚本同步驱动，避免重入
    root.after = lambda ms, fn=None, *a: None

    clicked = False
    for it in range(1500):
        g = app.g
        assert g is not None
        if g.phase in ("SETTLE", "OVER"):
            break
        if it % 40 == 0:
            root.update()
        if g.phase == "TURN" and g.current == gui.HUMAN:
            acts = g.available(gui.HUMAN)
            if "hu" in acts:
                app.on_hu(None)
                continue
            if app._human_must_discard():
                if not clicked:
                    # 真点一次界面按钮，验证 command 绑定
                    btns = [w for w in app.hand_frame.winfo_children() if isinstance(w, tk.Button)]
                    assert btns, "手牌按钮没有画出来"
                    btns[0].invoke()
                    clicked = True
                else:
                    app.on_discard(choose_tile(g, gui.HUMAN))
                continue
        if g.phase == "CLAIM":
            if app.pending_claim:
                if random.random() < 0.35:
                    app.on_claim(random.randrange(len(app.pending_claim)))
                else:
                    app.on_pass()
                continue
        if g.phase == "REVEAL_CLAIM":
            if app.reveal_claim_choices:
                if random.random() < 0.35:
                    app.on_reveal_claim(random.randrange(len(app.reveal_claim_choices)))
                else:
                    app.on_pass()
                continue
        if g.phase == "SEA" and g.sea_asker() == gui.HUMAN:
            if "sea_take" in g.sea_available(gui.HUMAN) and random.random() < 0.5:
                app.on_sea_take()
            else:
                app.on_pass()
            continue
        app.step()

    assert app.g.phase == "SETTLE", f"未跑完，停在 {app.g.phase} / it={it}"
    total = sum(p.score for p in app.g.players)
    assert total == 0, f"分数不守恒 {total}"
    assert clicked, "没有点到界面按钮"
    root.update()
    root.destroy()
    return it


if __name__ == "__main__":
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 5
    for s in range(n):
        it = run(s)
        print(f"局 {s}: ok, {it} 步")
    print("GUI_SMOKE_OK")
