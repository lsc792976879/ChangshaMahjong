"""澧县狂欢麻将 · 单机试玩界面（Tkinter）

- 你 = 0 号位（庄家），对面 2 号，右 1 号，左 3 号。
- 其他三家是机器人：自动摸打，会自己吃/碰/杠/胡你的牌，摸到什么打什么（优先打掉进张）。
- 起手胡自动结算（D29），你自己的 开杠/补/胡/碰/吃/过 仍由你手动选择。
- 机器人手牌默认摊开显示，方便喂牌测试（顶栏可关）。

运行：python gui.py
"""

from __future__ import annotations

import os
import random
import sys
import tempfile
import time
import tkinter as tk
from tkinter import font as tkfont
from tkinter import messagebox

from bots import CLAIM_ORDER, pick_claim, pick_discard, wants_sea
from mahjong import tile
from table import Game, Rules

APP_TITLE = "澧县狂欢麻将 · 单机试玩 v0.9.12"
HUMAN = 0


def resource(name: str) -> str:
    """PyInstaller 打包后用 _MEIPASS，源码运行时用脚本目录。"""
    base = getattr(sys, "_MEIPASS", os.path.dirname(os.path.abspath(__file__)))
    return os.path.join(base, name)


def app_dir() -> str:
    """exe 所在目录（打包后）或 gui.py 所在目录（源码运行时）。"""
    if getattr(sys, "frozen", False):
        return os.path.dirname(os.path.abspath(sys.executable))
    return os.path.dirname(os.path.abspath(__file__))


def writable_dir() -> str:
    """优先用 exe 同目录放日志；不可写（比如装在 Program Files）才退回临时目录。"""
    d = app_dir()
    probe = os.path.join(d, ".mahjong-write-test")
    try:
        with open(probe, "w", encoding="utf-8") as f:
            f.write("ok")
        os.remove(probe)
        return d
    except OSError:
        return tempfile.gettempdir()

SUITS = ("万", "筒", "条")
SEAT_NAME = ("你", "下家", "对家", "上家")
COLORS = ("#b03030", "#1a5fa8", "#1a7a3c")
BG = "#1f3a2e"
PANEL = "#2b4d3d"
INK = "#efe6d2"


def tname(t: int) -> str:
    if t >= 27:
        return f"{t % 9 + 1}点"
    return f"{t % 9 + 1}{SUITS[t // 9]}"


class App:
    def __init__(self, root: tk.Tk) -> None:
        self.root = root
        root.title(APP_TITLE)
        root.configure(bg=BG)
        try:
            root.iconbitmap(resource("icon.ico"))
        except Exception:
            pass
        root.geometry("1360x900")
        root.minsize(1120, 780)

        self.base = tkfont.nametofont("TkDefaultFont")
        self.base.configure(family="Microsoft YaHei UI", size=12)
        self.big = tkfont.Font(family="Microsoft YaHei UI", size=14, weight="bold")
        self.huge = tkfont.Font(family="Microsoft YaHei UI", size=16, weight="bold")

        self.seat_vars = {
            s: {"title": tk.StringVar(), "info": tk.StringVar(),
                "tiles": tk.StringVar(), "meld": tk.StringVar(), "river": tk.StringVar()}
            for s in range(4)
        }
        self.show_bots = tk.BooleanVar(value=True)
        self.trustee = tk.BooleanVar(value=False)      # 托管：替玩家自动出牌
        self.status = tk.StringVar(value="点「新的一局」开始")
        self.pending_claim: list[dict] = []
        self.reveal_claim_choices: list[dict] = []
        self.g: Game | None = None
        self.dealer = 0
        self.round_no = 0
        self.totals = [0, 0, 0, 0]
        self._settled = False
        self.session_log: list[str] = []
        self.log_cursor = 0
        self.log_dir = writable_dir()          # 默认就是 exe 同目录
        self.autosave_path = os.path.join(self.log_dir, "mahjong-log-latest.txt")

        self._build()
        root.protocol("WM_DELETE_WINDOW", self._on_close)
        self.new_round()

    # ---------------------------------------------------------------- 界面
    def _build(self) -> None:
        top = tk.Frame(self.root, bg=BG)
        top.pack(fill="x", padx=10, pady=(8, 4))
        tk.Label(top, textvariable=self.status, bg=BG, fg=INK,
                 font=self.big, anchor="w").pack(side="left")
        tk.Button(top, text="新的一局", command=self.new_round).pack(side="right")
        tk.Button(top, text="清空日志", command=self.clear_log).pack(side="right", padx=(0, 6))
        tk.Button(top, text="导出日志", command=self.export_log).pack(side="right", padx=(0, 6))
        tk.Checkbutton(top, text="看机器人手牌", variable=self.show_bots,
                       command=self.refresh, bg=BG, fg=INK, selectcolor=PANEL,
                       activebackground=BG, activeforeground=INK).pack(side="right", padx=(0, 10))
        tk.Checkbutton(top, text="托管", variable=self.trustee,
                       command=self._toggle_trustee, bg=BG, fg="#ffd98a", selectcolor=PANEL,
                       activebackground=BG, activeforeground="#ffd98a").pack(side="right", padx=(0, 10))

        table = tk.Frame(self.root, bg=BG)
        table.pack(fill="both", expand=True, padx=10)

        self.oSeat = self._seat_panel(table, 2)
        self.oSeat.grid(row=0, column=0, columnspan=3, sticky="ew", pady=4)

        self.lSeat = self._seat_panel(table, 3)
        self.lSeat.grid(row=1, column=0, sticky="nsew", padx=(0, 6))

        center = tk.Frame(table, bg=PANEL, bd=1, relief="sunken")
        center.grid(row=1, column=1, sticky="nsew")
        tk.Label(center, text="牌河 / 战况", bg=PANEL, fg=INK).pack(anchor="w", padx=6)
        box = tk.Frame(center, bg=PANEL)
        box.pack(fill="both", expand=True, padx=6, pady=(0, 6))
        self.log = tk.Text(box, height=12, width=46, bg="#16302a", fg=INK,
                           insertbackground=INK, relief="flat", wrap="char",
                           font=tkfont.Font(family="Microsoft YaHei UI", size=11))
        sb = tk.Scrollbar(box, orient="vertical", command=self.log.yview)
        self.log.configure(yscrollcommand=sb.set)
        sb.pack(side="right", fill="y")
        self.log.pack(side="left", fill="both", expand=True)
        self.log.configure(state="disabled")

        self.rSeat = self._seat_panel(table, 1)
        self.rSeat.grid(row=1, column=2, sticky="nsew", padx=(6, 0))

        self.meSeat = self._seat_panel(table, 0)
        self.meSeat.grid(row=2, column=0, columnspan=3, sticky="ew", pady=4)

        table.columnconfigure(0, weight=1)
        table.columnconfigure(1, weight=2)
        table.columnconfigure(2, weight=1)
        table.rowconfigure(1, weight=1)

        self.hand_frame = tk.Frame(self.root, bg=BG)
        self.hand_frame.pack(fill="x", padx=10, pady=(6, 2))

        self.act_frame = tk.Frame(self.root, bg=BG)
        self.act_frame.pack(fill="x", padx=10, pady=(2, 10))

    def _seat_panel(self, parent: tk.Widget, seat: int) -> tk.Frame:
        f = tk.Frame(parent, bg=PANEL, bd=1, relief="sunken")
        tk.Label(f, textvariable=self.seat_vars[seat]["title"], bg=PANEL, fg="#ffd98a",
                 font=self.big).pack(anchor="w", padx=6, pady=(4, 0))
        tk.Label(f, textvariable=self.seat_vars[seat]["info"], bg=PANEL, fg=INK,
                 justify="left", anchor="w").pack(fill="x", padx=6)
        tk.Label(f, textvariable=self.seat_vars[seat]["tiles"], bg=PANEL, fg="#ffe9a8",
                 justify="left", anchor="w", wraplength=460).pack(fill="x", padx=6)
        tk.Label(f, textvariable=self.seat_vars[seat]["meld"], bg=PANEL, fg="#9fe0b0",
                 justify="left", anchor="w", wraplength=420).pack(fill="x", padx=6)
        tk.Label(f, textvariable=self.seat_vars[seat]["river"], bg=PANEL, fg="#d8cfae",
                 justify="left", anchor="w", wraplength=420).pack(fill="x", padx=6, pady=(0, 4))
        return f

    # ---------------------------------------------------------------- 新的一局
    def new_round(self) -> None:
        if self.round_no and self.g is not None:
            # 庄家按上一局的结果走：多响 → 点炮者当庄；流局 → 连庄；单响胡家坐庄
            self.dealer = self.g.next_dealer
        self.g = Game(Rules(seats=4, birds=2, cap=64), seed=random.randrange(1 << 30),
                      dealer=self.dealer)
        self.g.start()
        self.round_no += 1
        self._settled = False
        self.pending_claim, self.reveal_claim_choices = [], []
        self.log_cursor = 0
        self.say(f"════ 第 {self.round_no} 局（{SEAT_NAME[self.dealer]}坐庄，牌墙 "
                 f"{self.g.wall.remaining()} 张）════")
        opening = self.g.players[HUMAN].hand
        self.say("  你的起手：" + " ".join(tname(t) for t in range(27) for _ in range(opening[t])))
        self.refresh()
        self.step()

    # ---------------------------------------------------------------- 日志
    def say(self, text: str) -> None:
        """往屏幕日志追加一行，同时进内存日志。"""
        self.session_log.append(text)
        self.log.configure(state="normal")
        self.log.insert("end", text + "\n")
        self.log.see("end")
        self.log.configure(state="disabled")

    def sync_log(self) -> None:
        """把 g.log 里还没显示过的事件逐条渲染出来（完整日志）。"""
        if self.g is None:
            return
        events = self.g.log[self.log_cursor:]
        self.log_cursor = len(self.g.log)
        for e in events:
            line = self._fmt_event(e)
            if line:
                self.say(line)

    def _fmt_event(self, e: dict) -> str | None:
        ev = e.get("ev")
        seat = e.get("seat", 0)
        who = SEAT_NAME[seat] if seat is not None else ""
        if ev == "draw":
            return f"  {who} 摸 {tname(e['tile'])}"
        if ev == "bu_draw":
            return f"  {who} 补 {tname(e['tile'])}（牌墙后端）"
        if ev == "discard":
            return f"  {who} 打出 {tname(e['tile'])}"
        if ev == "claim":
            word = {"chi": "吃", "peng": "碰", "gang": "明杠"}.get(e["kind"], e["kind"])
            tiles = " ".join(tname(x) for x in e.get("tiles") or [])
            return f"  {who} {word} {tiles}"
        if ev == "declare":
            word = "补" if e["kind"] == "bu" else "开杠"
            return f"  {who} {word} {tname(e['tile'])}"
        if ev == "rob":
            return (f"  {who} 抢杠：从 {SEAT_NAME[e['from']]} 手里抢走 {tname(e['tile'])}")
        if ev == "reveal_gang":
            d = e.get("dice") or []
            dice = "+".join(str(x) for x in d)
            tiles = " ".join(tname(t) for t in e.get("tiles") or [])
            tail = f"（兴小色 {e['sum']}→{e['x']}）" if "sum" in e else ""
            return f"  {who} 摇骰 {dice}={e.get('x')}{tail} → 亮出 {tiles or '（空）'}"
        if ev == "reveal_small":
            return (f"  {who} 摇骰 {e['dice'][0]}+{e['dice'][1]}={e['sum']}，"
                    f"那一墩已摸空 → 兴小色，按 {e['x']} 找墩")
        if ev == "reveal_empty":
            return f"  {who} 亮墩位置已经摸空 → 转为补 1 张"
        if ev == "continue_gang":
            return f"  {who} 继续杠 {tname(e['tile'])}"
        if ev == "reveal_claim":
            word = {"chi": "吃", "peng": "碰", "gang": "杠", "hu": "胡",
                    "continue_gang": "继续杠"}.get(e["kind"], e["kind"])
            if e.get("tiles"):
                detail = " ".join(tname(x) for x in e["tiles"])
            elif e.get("tile") is not None:
                detail = tname(e["tile"])
            else:
                detail = ""
            return f"  {who} 认领亮牌：{word} {detail}"
        if ev == "reveal_discard":
            tiles = " ".join(tname(t) for t in e.get("tiles") or [])
            return f"  {who} 亮牌无人认领 → {tiles} 弃入牌河"
        if ev == "reveal_off":
            return f"  {who} 起手胡亮牌收回"
        if ev == "deal_hu":
            dice = " ".join(tname(d) for d in e.get("dice") or [])
            pay = " ".join(f"{SEAT_NAME[k]}{-v:+d}" for k, v in e["pay"].items())
            return f"  {who} 起手胡 {e['type']}（骰 {dice}）→ {pay}"
        if ev == "reveal":
            tiles = " ".join(tname(x) for x in e.get("tiles") or [])
            return f"  {who} 亮牌：{'、'.join(e.get('types') or [])} | {tiles}"
        if ev == "win":
            bigs = "、".join(e.get("bigs") or []) or "小胡"
            src = "自摸" if e.get("from") is None else f"{SEAT_NAME[e['from']]}点炮"
            n_multi = e.get("multi") or 1
            if n_multi > 1:
                src += f"，一炮{['','','双','三'][min(n_multi, 3)]}响"
            birds = " ".join(tname(b) for b in e.get("birds") or [])
            pay = " ".join(f"{SEAT_NAME[k]}{-v:+d}" for k, v in e["pay"].items())
            return (f"  {who} 胡牌（{src}）{bigs} ×{e.get('x', 1)}"
                    f" 鸟 {birds or '（无）'} → {pay}")
        if ev == "liuju":
            if e.get("reason") == "sea":
                return "  流局：没人抢海底，下一局庄家连庄"
            return "  流局：牌墙摸空，不计分"
        if ev == "sea_start":
            return f"  牌墙只剩 1 张（海底 {tname(e['tile'])}），从 {who} 开始问抢不抢"
        if ev == "sea_pass":
            return f"  {who} 不抢"
        if ev == "sea_take":
            return f"  {who} 抢海底 {tname(e['tile'])}"
        if ev == "sea_discard":
            return f"  {who} 抢了海底 {tname(e['tile'])} 但没人胡 → 打进牌河"
        if ev == "an_gang":
            dice = " ".join(tname(d) for d in e.get("dice") or [])
            pay = " ".join(f"{SEAT_NAME[k]}{-v:+d}" for k, v in e["pay"].items())
            return f"  {who} 暗杠 {tname(e['tile'])}×4（骰 {dice}）→ {pay}"
        return None

    def clear_log(self) -> None:
        self.session_log.clear()
        self.log.configure(state="normal")
        self.log.delete("1.0", "end")
        self.log.configure(state="disabled")
        self.log_cursor = len(self.g.log) if self.g else 0

    def export_log(self) -> None:
        stamp = time.strftime("%Y%m%d-%H%M%S")
        path = os.path.join(self.log_dir, f"mahjong-log-{stamp}.txt")
        n = 2
        while os.path.exists(path):                      # 同一秒点两次不覆盖
            path = os.path.join(self.log_dir, f"mahjong-log-{stamp}-{n}.txt")
            n += 1
        try:
            with open(path, "w", encoding="utf-8-sig") as f:
                f.write("\n".join(self.session_log) + "\n")
        except OSError as exc:
            messagebox.showerror("导出日志失败", str(exc))
            return
        self.say(f"  日志已导出：{path}")
        messagebox.showinfo("日志已导出", path)

    def _autosave_log(self) -> None:
        try:
            with open(self.autosave_path, "w", encoding="utf-8-sig") as f:
                f.write("\n".join(self.session_log) + "\n")
        except OSError:
            pass

    def _on_close(self) -> None:
        self._autosave_log()
        self.root.destroy()

    # ---------------------------------------------------------------- 刷新
    def refresh(self) -> None:
        g = self.g
        assert g is not None
        self.sync_log()
        for s in range(4):
            p = g.players[s]
            mark = " ▶" if (g.phase in ("TURN", "CLAIM", "ROBBING", "REVEAL_CLAIM")
                            and g.current == s) else ""
            self.seat_vars[s]["title"].set(f"{SEAT_NAME[s]}（{s} 号位）{mark}")
            meld_tiles = sum(len(m["tiles"]) for m in p.melds)
            hand_n = sum(p.hand)
            total_txt = f"（副露 {meld_tiles}，共 {hand_n + meld_tiles}）" if p.melds else ""
            self.seat_vars[s]["info"].set(
                f"分数 {p.score:+d}（累计 {self.totals[s] + (p.score if not self._settled else 0):+d}）"
                f"    手牌 {hand_n} 张{total_txt}    {'听牌' if p.ting else ''}"
            )
            melds = []
            for m in p.melds:
                kind = {"peng": "碰", "chi": "吃", "gang": "明杠",
                        "bu": "补", "kai_gang": "杠"}.get(m["type"], m["type"])
                melds.append(f"{kind} " + " ".join(tname(x) for x in m["tiles"]))
            if p.deal_hu:
                melds.insert(0, "起手胡：" + "、".join(p.deal_hu))
            for t in getattr(p, "an_gang", []):
                melds.append(f"暗杠 {tname(t)}×4")
            self.seat_vars[s]["meld"].set("  ".join(melds))
            shown = self.show_bots.get()
            if s == HUMAN:
                self.seat_vars[s]["tiles"].set("")          # 自己的牌就是下面那排按钮
            elif shown:
                hand_txt = " ".join(tname(t) for t in range(27) for _ in range(p.hand[t]))
                self.seat_vars[s]["tiles"].set("手牌：" + (hand_txt or "—"))
            else:
                self.seat_vars[s]["tiles"].set("手牌：" + "□ " * sum(p.hand))
            self.seat_vars[s]["river"].set(
                "牌河：" + (" ".join(tname(x) for x in p.discards[-14:]) or "—")
            )
        self.status.set(f"牌墙剩 {g.wall.remaining()} 张   " + self._phase_hint())
        self._draw_hand()
        self._draw_actions()

    def _phase_hint(self) -> str:
        g = self.g
        assert g is not None
        if g.phase == "SETTLE":
            return "本局结束"
        if g.phase == "TURN":
            return "轮到你了，请打一张" if g.current == HUMAN else f"等 {SEAT_NAME[g.current]} 出牌…"
        if g.phase == "CLAIM":
            return "可以吃/碰/杠/胡"
        if g.phase == "ROBBING":
            return "抢杠询问中（机器人只会过）"
        if g.phase == "REVEAL_CLAIM":
            return "开杠亮牌，可以认领"
        if g.phase == "SEA":
            who = g.sea_asker()
            return ("海底牌：抢不抢？" if who == HUMAN else f"海底牌：等 {SEAT_NAME[who]} 决定…")
        return g.phase

    def _human_drawn(self):
        """人类刚摸到、还没打出去的那张牌（单独摆在最右边，打完就并回手牌）。"""
        g = self.g
        assert g is not None
        if g.phase != "TURN" or g.current != HUMAN:
            return None
        for e in reversed(g.log):
            ev = e["ev"]
            if ev in ("draw", "bu_draw") and e["seat"] == HUMAN:
                return e["tile"]
            if (ev == "discard" and e["seat"] == HUMAN) or \
                    (ev in ("claim", "reveal_claim") and e.get("seat") == HUMAN):
                return None
        # 庄家第一手：第 1 张是发牌时直接发的，没有 draw 事件
        extra = getattr(g, "deal_extra", None)
        if extra is not None and g.players[HUMAN].hand[extra] > 0:
            return extra
        return None

    def _draw_hand(self) -> None:
        for w in self.hand_frame.winfo_children():
            w.destroy()
        g = self.g
        assert g is not None
        p = g.players[HUMAN]
        can_discard = self._human_must_discard() and not self.trustee.get()
        drawn = self._human_drawn()
        rest = list(p.hand)
        if drawn is not None and rest[drawn] > 0:
            rest[drawn] -= 1
        for t in range(27):
            for _ in range(rest[t]):
                fg = COLORS[t // 9]
                bg = "#fffaf0" if can_discard else "#d9d2c0"
                b = tk.Button(self.hand_frame, text=tname(t), fg=fg, bg=bg,
                              font=self.big, width=4, relief="raised", bd=2,
                              command=lambda tt=t: self.on_discard(tt))
                b.pack(side="left", padx=2)
                if not can_discard:
                    b.configure(state="disabled")
        if drawn is None:
            return
        box = tk.Frame(self.hand_frame, bg=BG)
        box.pack(side="left", padx=(26, 2))
        tk.Label(box, text="摸到", font=self.base, fg="#ffd98a", bg=BG).pack(side="left", padx=(0, 6))
        b = tk.Button(box, text=tname(drawn), fg=COLORS[drawn // 9], bg="#ffe9a8",
                      font=self.big, width=4, relief="solid", bd=3,
                      activebackground="#ffd98a",
                      command=lambda tt=drawn: self.on_discard(tt))
        b.pack(side="left")
        if not can_discard:
            b.configure(state="disabled")

    def _draw_actions(self) -> None:
        for w in self.act_frame.winfo_children():
            w.destroy()
        g = self.g
        assert g is not None
        if g.phase == "SETTLE":
            tk.Button(self.act_frame, text="再来一局", font=self.big,
                      command=self.new_round).pack(side="left", padx=4)
            return
        if self.trustee.get():
            tk.Label(self.act_frame, text="⚙ 托管中：自动摸打 / 吃碰杠胡 / 抢海底（再点「托管」取消）",
                     font=self.base, bg="#16321f", fg="#ffd98a").pack(side="left", padx=8)
            return
        if g.phase == "TURN" and g.current == HUMAN:
            acts = g.available(HUMAN)
            if "hu" in acts:
                self._btn("自摸胡", lambda: self.on_hu(None))
            for a in acts:
                if a.startswith("bu:"):
                    t = int(a.split(":")[1])
                    self._btn(f"补 {tname(t)}", lambda tt=t: self.on_declare("bu", tt))
                if a.startswith("kai_gang:"):
                    t = int(a.split(":")[1])
                    self._btn(f"开杠 {tname(t)}", lambda tt=t: self.on_declare("kai_gang", tt))
                if a.startswith("an_gang:"):
                    t = int(a.split(":")[1])
                    self._btn(f"暗杠 {tname(t)}", lambda tt=t: self.on_declare("an_gang", tt))
            # 有 4 张但没听牌：解释为什么只有「补」
            hand = g.players[HUMAN].hand
            if any(hand[t] == 4 and f"kai_gang:{t}" not in acts for t in range(27)):
                tk.Label(self.act_frame, text="（没听牌：开杠要先听牌，现在只能「补」）",
                         font=self.base, bg="#16321f", fg="#ffd98a").pack(side="left", padx=8)
        if g.phase == "SEA" and g.sea_asker() == HUMAN:
            if "sea_take" in g.sea_available(HUMAN):
                self._btn(f"抢海底 {tname(g.sea_tile)}", self.on_sea_take)
            self._btn("过", self.on_pass)
        if g.phase == "CLAIM" and self.pending_claim:
            for i, c in enumerate(self.pending_claim):
                label = {"hu": "胡", "gang": "杠", "bu": "补", "peng": "碰",
                         "chi": "吃 " + " ".join(tname(x) for x in c.get("tiles", []))}[c["kind"]]
                self._btn(label, lambda i=i: self.on_claim(i))
            self._btn("过", self.on_pass)
        if g.phase == "REVEAL_CLAIM" and self.reveal_claim_choices:
            for i, c in enumerate(self.reveal_claim_choices):
                label = {"hu": "胡亮牌", "continue_gang": "继续杠", "gang": "杠亮牌",
                         "peng": "碰亮牌",
                         "chi": "吃亮牌"}[c["kind"]]
                self._btn(label, lambda i=i: self.on_reveal_claim(i))
            self._btn("过", self.on_pass)

    def _btn(self, text: str, cmd) -> None:
        tk.Button(self.act_frame, text=text, font=self.big, width=10, bg="#ffd98a",
                  command=cmd).pack(side="left", padx=4)

    def _toggle_trustee(self) -> None:
        g = self.g
        assert g is not None
        if self.trustee.get():
            self.say("  ⚙ 托管已开启：你的座位由程序代打（再点一次取消）")
        else:
            self.say("  ⚙ 托管已关闭：轮到你时恢复手动")
        self.refresh()
        if self.trustee.get() and g.phase not in ("SETTLE", "OVER"):
            self.root.after(200, self.step)

    def _human_must_discard(self) -> bool:
        g = self.g
        assert g is not None
        if g.phase != "TURN" or g.current != HUMAN:
            return False
        return sum(g.players[HUMAN].hand) % 3 == 2

    # ---------------------------------------------------------------- 托管
    def _auto_human(self) -> bool:
        """托管：替人类做一次决策。返回 True 表示这一步已经处理掉了。"""
        g = self.g
        assert g is not None
        if g.phase == "TURN" and g.current == HUMAN:
            if not self._human_must_discard():
                return False
            if "hu" in g.available(HUMAN):
                g._win(HUMAN)
                return True
            g.discard(pick_discard(g, HUMAN), HUMAN)
            return True
        if g.phase == "CLAIM":
            all_claims = g.claimers()
            if not all_claims:
                return False
            top = CLAIM_ORDER.get(all_claims[0]["kind"], 9)
            best = pick_claim([c for c in all_claims if c["seat"] == HUMAN])
            if best is None or CLAIM_ORDER.get(best["kind"], 9) != top:
                return False          # 别人的优先级更高，交给 step() 处理
            self.pending_claim = []
            if best["kind"] == "hu":
                others = [c["seat"] for c in all_claims
                          if c["kind"] == "hu" and c["seat"] != HUMAN]
                if others:
                    g.do_multi_win([HUMAN] + others)
                else:
                    g.do_claim(HUMAN, "hu", None)
            else:
                g.do_claim(HUMAN, best["kind"], best.get("tiles"))
            return True
        if g.phase == "REVEAL_CLAIM":
            all_claims = g.reveal_claimers()
            if not all_claims:
                return False
            top = CLAIM_ORDER.get(all_claims[0]["kind"], 9)
            best = pick_claim([c for c in all_claims if c["seat"] == HUMAN])
            if best is None or CLAIM_ORDER.get(best["kind"], 9) != top:
                return False
            self.reveal_claim_choices = []
            g.do_reveal_claim(HUMAN, best["kind"], best["tile"], best.get("tiles"))
            return True
        if g.phase == "SEA" and g.sea_asker() == HUMAN:
            if wants_sea(g, HUMAN):
                g.sea_take()
            else:
                g.sea_pass()
            return True
        return False

    # ---------------------------------------------------------------- 驱动
    def step(self) -> None:
        g = self.g
        assert g is not None
        if g.phase in ("SETTLE", "OVER"):
            self._settle_ui()
            return
        if self.trustee.get() and self._auto_human():
            self.refresh()
            self.root.after(260, self.step)
            return
        if g.phase == "TURN":
            if g.current == HUMAN:
                self.refresh()
                return
            self._robot_turn()
            return
        if g.phase == "CLAIM":
            claims = g.claimers()
            if not claims:
                self.pending_claim = []
                g.pass_claims()
                self.refresh()
                self.root.after(220, self.step)
                return
            best = CLAIM_ORDER.get(claims[0]["kind"], 9)
            human = [c for c in claims
                     if c["seat"] == HUMAN and CLAIM_ORDER.get(c["kind"], 9) == best]
            if human:
                first = not self.pending_claim
                self.pending_claim = human
                if first:
                    n_hu = sum(1 for c in claims if c["kind"] == "hu")
                    extra = f"，另有 {n_hu - 1} 家也能胡" if n_hu > 1 else ""
                    self.say(f"  → 你可以认领 {tname(g.last_discard)}（胡/杠/碰/吃/过）{extra}")
                self.refresh()
                return
            self.pending_claim = []
            hu = [c["seat"] for c in claims if c["kind"] == "hu"]
            if len(hu) > 1:
                g.do_multi_win(hu)
            else:
                c = claims[0]
                g.do_claim(c["seat"], c["kind"], c.get("tiles"))
            self.refresh()
            self.root.after(260, self.step)
            return
        if g.phase == "ROBBING":
            rob = [s for s in g.robbers() if s != HUMAN]
            if rob:
                g.resolve_robbing(rob[0])
            else:
                g.resolve_robbing(None)
            self.refresh()
            self.root.after(220, self.step)
            return
        if g.phase == "REVEAL_CLAIM":
            claims = g.reveal_claimers()
            if not claims:
                self.reveal_claim_choices = []
                g.pass_reveal()
                self.refresh()
                self.root.after(220, self.step)
                return
            best = CLAIM_ORDER.get(claims[0]["kind"], 9)
            human = [c for c in claims
                     if c["seat"] == HUMAN and CLAIM_ORDER.get(c["kind"], 9) == best]
            if human:
                first = not self.reveal_claim_choices
                self.reveal_claim_choices = human
                if first:
                    self.say("  → 你可以认领亮牌（选一张 / 过）")
                self.refresh()
                return
            self.reveal_claim_choices = []
            c = claims[0]
            g.do_reveal_claim(c["seat"], c["kind"], c["tile"], c.get("tiles"))
            self.refresh()
            self.root.after(260, self.step)
            return
        if g.phase == "SEA":
            asker = g.sea_asker()
            if asker is None:
                self.refresh()
                return
            if asker == HUMAN:
                self.refresh()
                return
            if wants_sea(g, asker):
                g.sea_take()
            else:
                g.sea_pass()
            self.refresh()
            self.root.after(300, self.step)
            return
        raise AssertionError(g.phase)

    def _robot_turn(self) -> None:
        g = self.g
        assert g is not None
        seat = g.current
        t = pick_discard(g, seat)
        g.discard(t)
        self.refresh()
        self.root.after(320, self.step)

    # ---------------------------------------------------------------- 操作
    def on_discard(self, t: int) -> None:
        g = self.g
        assert g is not None
        if not self._human_must_discard():
            return
        g.discard(t)
        self.pending_claim = []
        self.refresh()
        self.root.after(200, self.step)

    def on_hu(self, _) -> None:
        g = self.g
        assert g is not None
        g._win(HUMAN)
        self.refresh()
        self._settle_ui()

    def on_declare(self, kind: str, t: int) -> None:
        g = self.g
        assert g is not None
        g.declare(kind, t)
        self.refresh()
        self.root.after(220, self.step)

    def on_claim(self, idx: int) -> None:
        g = self.g
        assert g is not None
        c = self.pending_claim[idx]
        self.pending_claim = []
        if c["kind"] == "hu":
            # 一炮多响：我胡的时候，其他也能胡的一起算（D17/D23）
            others = [x["seat"] for x in g.claimers()
                      if x["kind"] == "hu" and x["seat"] != HUMAN]
            if others:
                g.do_multi_win([HUMAN] + others)
                self.refresh()
                self.root.after(220, self.step)
                return
        g.do_claim(HUMAN, c["kind"], c.get("tiles"))
        self.refresh()
        self.root.after(220, self.step)

    def on_reveal_claim(self, idx: int) -> None:
        g = self.g
        assert g is not None
        c = self.reveal_claim_choices[idx]
        self.reveal_claim_choices = []
        g.do_reveal_claim(HUMAN, c["kind"], c["tile"], c.get("tiles"))
        self.refresh()
        self.root.after(220, self.step)

    def on_sea_take(self) -> None:
        g = self.g
        assert g is not None
        if g.phase != "SEA":
            return
        g.sea_take()
        self.refresh()
        self.root.after(220, self.step)

    def on_pass(self) -> None:
        g = self.g
        assert g is not None
        if g.phase == "CLAIM":
            self.pending_claim = []
            g.pass_claims()
        elif g.phase == "REVEAL_CLAIM":
            self.reveal_claim_choices = []
            g.pass_reveal()
        elif g.phase == "SEA":
            g.sea_pass()
        self.refresh()
        self.root.after(200, self.step)

    # ---------------------------------------------------------------- 结算
    def _settle_ui(self) -> None:
        g = self.g
        assert g is not None
        if self._settled:
            self.refresh()
            return
        self._settled = True
        self.refresh()
        self.say("════ 本局结算 ════")
        self.say("结算：" + "  ".join(f"{SEAT_NAME[s]} {g.players[s].score:+d}" for s in range(4)))
        for s in range(4):
            self.totals[s] += g.players[s].score
        self.say("累计：" + "  ".join(f"{SEAT_NAME[s]} {self.totals[s]:+d}" for s in range(4)))
        self._autosave_log()
        self.refresh()


def main() -> None:
    root = tk.Tk()
    try:
        App(root)
        root.mainloop()
    except Exception:
        import tempfile
        import traceback

        log = os.path.join(tempfile.gettempdir(), "lixian_mahjong_error.log")
        try:
            with open(log, "w", encoding="utf-8") as f:
                f.write(traceback.format_exc())
        except Exception:
            pass
        try:
            from tkinter import messagebox

            messagebox.showerror("出错了", f"程序遇到错误，详细信息已写入：\n{log}")
        except Exception:
            pass
        raise


if __name__ == "__main__":
    main()

