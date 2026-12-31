import random

import tkinter as tk

import gui
import _gui_smoke as smoke


def main():
    random.seed(11)
    root = tk.Tk()
    root.withdraw()
    app = gui.App(root)
    root.after = lambda ms, fn=None, *a: None
    app.new_round()          # 第 2 局（上一局没结算完 → 庄家不动）
    assert app.round_no == 2 and app.dealer == 0, (app.round_no, app.dealer)
    assert app.totals == [0, 0, 0, 0]

    # 跑完一局 → 结算 → 再来一局
    for it in range(1500):
        g = app.g
        if g.phase in ("SETTLE", "OVER"):
            break
        if g.phase == "TURN" and g.current == gui.HUMAN:
            if "hu" in g.available(gui.HUMAN):
                app.on_hu(None)
                continue
            if app._human_must_discard():
                app.on_discard(smoke.choose_tile(g, gui.HUMAN))
                continue
        if g.phase == "CLAIM" and app.pending_claim:
            app.on_pass()
            continue
        if g.phase == "REVEAL_CLAIM" and app.reveal_claim_choices:
            app.on_pass()
            continue
        if g.phase == "SEA" and g.sea_asker() == gui.HUMAN:
            app.on_pass()              # 人类一律不抢海底
            continue
        app.step()
    assert app.g.phase == "SETTLE", app.g.phase
    app.step()               # 触发 _settle_ui
    totals = list(app.totals)
    assert sum(totals) == 0, totals
    assert app._settled

    dealer_before = app.dealer
    want = app.g.next_dealer          # 多响 → 点炮者；流局 → 连庄；单响胡家
    app.new_round()
    assert app.round_no == 3
    assert app.dealer == want, (app.dealer, want, dealer_before)
    assert app.dealer == dealer_before or app.g.next_dealer != dealer_before
    assert app.totals == totals, "累计分被清空"
    assert not app._settled
    # 新局如果起手胡，会立刻结算（分数不为 0，但总和仍为 0）
    assert sum(p.score for p in app.g.players) == 0, [p.score for p in app.g.players]
    root.update()
    root.destroy()
    print("ROUNDS_OK", totals)


if __name__ == "__main__":
    main()
