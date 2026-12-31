"""演示：开场就开托管，让它自己打，供截图核对。"""

import tkinter as tk

import gui


def main() -> None:
    root = tk.Tk()
    app = gui.App(root)
    app.trustee.set(True)
    app._toggle_trustee()
    root.mainloop()


if __name__ == "__main__":
    main()
