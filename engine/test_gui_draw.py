# -*- coding: utf-8 -*-
"""检查界面：摸到的牌单列在右边；打出一张后并回手牌。"""
import tkinter as tk

import gui


def tiles_in_hand(app):
    out = []
    for w in app.hand_frame.winfo_children():
        if isinstance(w, tk.Button):
            out.append(w.cget("text"))
        elif isinstance(w, tk.Frame):
            for c in w.winfo_children():
                if isinstance(c, tk.Button):
                    out.append("摸:" + c.cget("text"))
    return out


root = tk.Tk()
root.withdraw()
app = gui.App(root)
root.update()

drawn = app._human_drawn()
print("摸到的牌 =", drawn, gui.tname(drawn) if drawn is not None else None)
tiles = tiles_in_hand(app)
print("手牌行 =", tiles)
assert tiles[-1].startswith("摸:"), tiles
assert len([t for t in tiles if not t.startswith("摸:")]) == 13, len(tiles)

tile = drawn
app.on_discard(tile)
root.update()
print("打出后阶段 =", app.g.phase)
print("手牌行 =", tiles_in_hand(app))
assert not any(t.startswith("摸:") for t in tiles_in_hand(app))
root.destroy()

# 再开一局：打掉一张别的牌，摸到的那张要按顺序并回手牌
root = tk.Tk()
root.withdraw()
app = gui.App(root)
root.update()
drawn = app._human_drawn()
assert drawn is not None
other = next(t for t in range(27) if app.g.players[0].hand[t] > 0 and t != drawn)
app.on_discard(other)
root.update()
tiles = tiles_in_hand(app)
print("打掉别的牌后 =", tiles)
assert not any(t.startswith("摸:") for t in tiles)
assert len(tiles) == 13, len(tiles)
assert gui.tname(drawn) in tiles, (gui.tname(drawn), tiles)
root.destroy()
print("UI_CHECK_OK")
