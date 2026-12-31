"""临时演示：自动打一段，把日志撑满，供截图核对（不打包，不进发布）。"""

import tkinter as tk

import gui
from bots import pick_discard


def main() -> None:
    root = tk.Tk()
    app = gui.App(root)

    def tick(n: int = 0) -> None:
        if n > 90:
            return
        g = app.g
        if g.phase in ("SETTLE", "OVER"):
            app._settle_ui()
            return
        if g.phase == "TURN" and g.current == gui.HUMAN and app._human_must_discard():
            app.on_discard(pick_discard(g, gui.HUMAN))
        elif app.pending_claim:
            app.on_pass()
        elif app.reveal_claim_choices:
            app.on_pass()
        root.after(60, lambda: tick(n + 1))

    tick()
    root.mainloop()


if __name__ == "__main__":
    main()
