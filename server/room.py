"""一个房间 = 一桌牌：座位、连接、一局一局的游戏循环。

服务端权威：游戏状态在 `table.Game` 里，客户端只能提交「意图」，
每次变化后给每个座位推一份「你这个视角」的完整状态（state）。
"""

from __future__ import annotations

import asyncio
import random
import secrets
import time
from typing import Any, Dict, List, Optional

import bots as bots_mod
from table import Game, Rules

from . import protocol as P

CLAIM_WINDOW = 8.0      # 认领/亮牌/抢杠每个询问的窗口
TURN_WINDOW = 25.0      # 自己回合不出牌
SEA_WINDOW = 8.0
BOT_DELAY = 0.35        # 机器人思考时间（让人看得见节奏）
NEXT_AFTER_SETTLE = 15.0  # 结算后自动开下一局（房主可提前点）

LOG_KEEP = 80


class Seat:
    __slots__ = ("idx", "pid", "name", "token", "ws", "online", "ready",
                 "trustee", "bot", "total", "last_seen")

    def __init__(self, idx: int) -> None:
        self.idx = idx
        self.pid: Optional[str] = None
        self.name = ""
        self.token: Optional[str] = None
        self.ws = None
        self.online = False
        self.ready = False
        self.trustee = False
        self.bot = False
        self.total = 0
        self.last_seen = 0.0

    @property
    def taken(self) -> bool:
        return self.pid is not None


class Room:
    def __init__(self, code: str, rules: Rules) -> None:
        self.code = code
        self.rules = rules
        self.seats: List[Seat] = [Seat(i) for i in range(rules.seats)]
        self.game: Optional[Game] = None
        self.dealer = 0
        self.round_no = 0
        self.seq = 0
        self.host_pid: Optional[str] = None
        self.inbox: asyncio.Queue = asyncio.Queue()
        self.next_event = asyncio.Event()
        self.task: Optional[asyncio.Task] = None
        self.created = time.time()
        self.snapshot: Optional[dict] = None
        self.over_payload: Optional[dict] = None

    # ------------------------------------------------------------ 座位
    def free_seat(self) -> Optional[int]:
        for s in self.seats:
            if not s.taken:
                return s.idx
        return None

    def seat_of(self, pid: Optional[str]) -> Optional[Seat]:
        if pid is None:
            return None
        for s in self.seats:
            if s.pid == pid:
                return s
        return None

    def humans(self) -> List[Seat]:
        return [s for s in self.seats if s.taken and not s.bot]

    def seated_count(self) -> int:
        return sum(1 for s in self.seats if s.taken)

    def can_start(self) -> bool:
        humans = self.humans()
        return bool(humans) and all(s.ready for s in humans)

    # ------------------------------------------------------------ 进/出
    def add_player(self, pid: str, name: str) -> Seat:
        """找一个空位坐下；返回座位。"""
        seat = self.free_seat()
        if seat is None:
            raise RuntimeError("room_full")
        s = self.seats[seat]
        s.pid, s.name = pid, name or f"玩家{seat + 1}"
        s.token = secrets.token_hex(8)
        if self.host_pid is None:
            self.host_pid = pid
        return s

    def resume(self, token: str) -> Optional[Seat]:
        for s in self.seats:
            if s.token and s.token == token:
                return s
        return None

    # ------------------------------------------------------------ 视图
    def _view_for(self, seat_idx: int) -> dict:
        g = self.game
        seats_view = []
        for s in self.seats:
            p = g.players[s.idx] if g is not None and s.idx < len(g.players) else None
            hand = None
            count = 0
            melds: List[List[int]] = []
            river: List[int] = []
            ting = False
            deal_hu: List[str] = []
            an_gang: List[int] = []
            score = 0
            if p is not None:
                count = sum(p.hand)
                melds = [list(m["tiles"]) for m in p.melds]
                river = list(p.discards)
                ting = p.ting
                deal_hu = list(p.deal_hu)
                an_gang = list(p.an_gang)
                score = p.score
                if s.idx == seat_idx:
                    hand = [t for t in range(27) for _ in range(p.hand[t])]
            seats_view.append({
                "seat": s.idx, "name": s.name, "bot": s.bot, "online": s.online,
                "ready": s.ready, "trustee": s.trustee, "host": s.pid == self.host_pid,
                "owner": s.pid is not None,
                "score": score, "total": s.total, "count": count, "ting": ting,
                "deal_hu": deal_hu, "an_gang": an_gang,
                "hand": hand, "melds": melds, "river": river,
            })

        g_view: dict = {"phase": "IDLE", "current": None, "wall_left": 0,
                        "last_discard": None, "last_discarder": None,
                        "revealed": {"owner": None, "tiles": []},
                        "dice": [], "sea": None}
        ask = None
        if g is not None:
            g_view.update({
                "phase": g.phase,
                "current": g.current,
                "wall_left": g.wall.remaining() if g.wall is not None else 0,
                "last_discard": g.last_discard,
                "last_discarder": g.last_discarder,
                "revealed": {"owner": g.current if g.revealed else None,
                             "tiles": list(g.revealed)},
                "dice": list(g.reveal_dice),
                "sea": ({"asker": g.sea_asker(), "tile": g.sea_tile}
                        if g.phase == "SEA" else None),
            })
            ask = self._ask_for(seat_idx, g)

        log = list(g.log[-LOG_KEEP:]) if g is not None else []
        return {
            "t": P.STATE, "seq": self.seq, "code": self.code, "you": seat_idx,
            "dealer": self.dealer, "round_no": self.round_no,
            "seats": seats_view, "game": g_view, "ask": ask, "log": log,
            "over": self.over_payload,
        }

    def _ask_for(self, seat_idx: int, g: Game) -> Optional[dict]:
        seat = self.seats[seat_idx]
        if seat.bot or seat.trustee:
            return None
        phase = g.phase
        if phase == "TURN" and g.current == seat_idx:
            acts = [a for a in g.available(seat_idx) if a == "discard" or ":" in a]
            return {"kind": "turn", "actions": acts, "hu": "hu" in g.available(seat_idx)}
        if phase == "CLAIM":
            mine = [c for c in g.claimers() if c["seat"] == seat_idx]
            if not mine:
                return None
            if any(c["kind"] == "hu" for c in mine):
                mine = [c for c in mine if c["kind"] == "hu"]
            return {"kind": "claim", "claims": mine, "tile": g.last_discard}
        if phase == "ROBBING" and seat_idx in g.robbers():
            return {"kind": "rob", "tile": g.pending["tile"] if g.pending else None}
        if phase == "REVEAL_CLAIM":
            mine = [c for c in g.reveal_claimers() if c["seat"] == seat_idx]
            if not mine:
                return None
            return {"kind": "reveal_claim", "claims": mine, "tiles": list(g.revealed)}
        if phase == "SEA" and g.sea_asker() == seat_idx:
            return {"kind": "sea", "actions": g.sea_available(seat_idx),
                    "tile": g.sea_tile}
        return None

    async def broadcast(self) -> None:
        self.seq += 1
        for s in self.seats:
            if s.ws is None or not s.online:
                continue
            try:
                await s.ws.send(_dumps(self._view_for(s.idx)))
            except Exception:
                s.online = False

    # ------------------------------------------------------------ 提交动作
    async def submit(self, seat_idx: int, action: dict) -> None:
        await self.inbox.put((seat_idx, action))

    # ------------------------------------------------------------ 开局
    def start(self) -> None:
        if self.task is not None and not self.task.done():
            raise RuntimeError("game_running")
        for s in self.seats:
            if not s.taken:
                s.bot = True
                s.name = s.name or f"机器人{self.seats.index(s) + 1}"
                s.ready = True
        self.round_no = 0
        self.over_payload = None
        self.task = asyncio.ensure_future(self._driver())

    async def next_round(self) -> None:
        self.next_event.set()

    # ------------------------------------------------------------ 驱动
    async def _driver(self) -> None:
        try:
            while True:
                await self._play_round()
                self.next_event.clear()
                try:
                    await asyncio.wait_for(self.next_event.wait(), NEXT_AFTER_SETTLE)
                except asyncio.TimeoutError:
                    pass
                self.dealer = self.game.next_dealer
                self.round_no += 1
                # 断线太久的座位转托管（会话结束仍可重连）
        finally:
            pass

    async def _play_round(self) -> None:
        g = Game(rules=self.rules, dealer=self.dealer)
        self.game = g
        g.start()
        self.over_payload = None
        await self.broadcast()
        while True:
            phase = g.phase
            if phase == "TURN":
                await self._phase_turn()
            elif phase == "CLAIM":
                await self._phase_claim()
            elif phase == "ROBBING":
                await self._phase_robbing()
            elif phase == "REVEAL_CLAIM":
                await self._phase_reveal_claim()
            elif phase == "SEA":
                await self._phase_sea()
            elif phase == "SETTLE":
                self._finish_round()
                await self.broadcast()
                return
            else:
                await self.broadcast()
                return
            await self.broadcast()

    # ------------------------------------------------------------ 各阶段
    def _auto(self, seat_idx: int) -> bool:
        s = self.seats[seat_idx]
        return s.bot or s.trustee or not s.online

    async def _phase_turn(self) -> None:
        g = self.game
        seat = g.current
        if self._auto(seat) or not self.seats[seat].taken:
            await asyncio.sleep(BOT_DELAY)
            self._bot_turn(seat)
            return
        while True:
            act = await self._wait(seat, TURN_WINDOW, g)
            if act is None:
                # 超时：转托管，让 AI 代打
                self.seats[seat].trustee = True
                self._bot_turn(seat)
                return
            if self._apply_turn(seat, act):
                return

    def _apply_turn(self, seat: int, act: dict) -> bool:
        g = self.game
        k = act.get("k")
        try:
            if k == "discard":
                t = int(act.get("tile", -1))
                if not (0 <= t < 27) or g.players[seat].hand[t] <= 0:
                    return False
                g.discard(t)
                return True
            if k == "hu":
                if "hu" not in g.available(seat):
                    return False
                g._win(seat)
                return True
            if k in ("bu", "kai_gang", "an_gang"):
                t = int(act.get("tile", -1))
                if f"{k}:{t}" not in g.available(seat):
                    return False
                g.declare(k, t)
                return True
        except AssertionError:
            return False
        return False

    def _bot_turn(self, seat: int) -> None:
        g = self.game
        acts = g.available(seat)
        if "hu" in acts:
            g._win(seat)
            return
        for a in acts:
            if a.startswith(("an_gang:", "kai_gang:", "bu:")):
                kind, t = a.split(":")
                try:
                    g.declare(kind, int(t))
                    return
                except AssertionError:
                    continue
        t = bots_mod.pick_discard(g, seat)
        g.discard(t)

    async def _phase_claim(self) -> None:
        g = self.game
        claims = g.claimers()
        if not claims:
            g.pass_claims()
            return
        by_seat: Dict[int, List[dict]] = {}
        for c in claims:
            by_seat.setdefault(c["seat"], []).append(c)

        # 1) 胡（可一炮多响）
        hu_seats = [c["seat"] for c in claims if c["kind"] == "hu"]
        winners = []
        for s in hu_seats:
            if self._auto(s):
                winners.append(s)
                continue
            act = await self._wait(s, CLAIM_WINDOW, g)
            if act and act.get("k") == "claim" and act.get("kind") == "hu":
                winners.append(s)
        if winners:
            if len(winners) == 1:
                g.do_claim(winners[0], "hu")
            else:
                g.do_multi_win(winners)
            return
        # 2) 杠 / 3) 碰 / 4) 吃
        for kind in ("gang", "peng", "chi"):
            for s in sorted(by_seat):
                opts = [c for c in by_seat[s] if c["kind"] == kind]
                if not opts:
                    continue
                if self._auto(s):
                    if kind == "chi":
                        g.do_claim(s, "chi", opts[0]["tiles"])
                    else:
                        g.do_claim(s, kind)
                    return
                act = await self._wait(s, CLAIM_WINDOW, g)
                if act and act.get("k") == "claim" and act.get("kind") == kind:
                    if kind == "chi":
                        tiles = act.get("tiles") or opts[0]["tiles"]
                        g.do_claim(s, "chi", tiles)
                    else:
                        g.do_claim(s, kind)
                    return
        g.pass_claims()

    async def _phase_robbing(self) -> None:
        g = self.game
        robbers = g.robbers()
        if not robbers:
            g.resolve_robbing(None)
            return
        for s in robbers:
            if self._auto(s):
                g.resolve_robbing(s)
                return
            act = await self._wait(s, CLAIM_WINDOW, g)
            if act and act.get("k") in ("hu", "claim") and act.get("kind", "hu") == "hu":
                g.resolve_robbing(s)
                return
        g.resolve_robbing(None)

    async def _phase_reveal_claim(self) -> None:
        g = self.game
        claims = g.reveal_claimers()
        if not claims:
            g.pass_reveal()
            return
        # 同一档里按引擎给的顺序，谁先要就给谁
        for c in claims:
            s = c["seat"]
            if self._auto(s):
                g.do_reveal_claim(s, c["kind"], c.get("tile"), c.get("tiles"))
                return
            act = await self._wait(s, CLAIM_WINDOW, g)
            if act and act.get("k") == "reveal" and act.get("kind") == c["kind"]:
                kind = c["kind"]
                if kind == "chi":
                    tiles = act.get("tiles") or c.get("tiles")
                    g.do_reveal_claim(s, kind, c.get("tile"), tiles)
                elif kind in ("peng", "gang"):
                    g.do_reveal_claim(s, kind, c.get("tile"))
                else:  # hu / continue_gang
                    g.do_reveal_claim(s, kind, c.get("tile"))
                return
        g.pass_reveal()

    async def _phase_sea(self) -> None:
        g = self.game
        seat = g.sea_asker()
        if seat is None:
            g.phase = "SETTLE"
            return
        if self._auto(seat):
            if bots_mod.wants_sea(g, seat):
                g.sea_take()
            else:
                g.sea_pass()
            return
        act = await self._wait(seat, SEA_WINDOW, g)
        if act and act.get("k") == "sea" and act.get("how") == "take":
            g.sea_take()
        else:
            g.sea_pass()

    # ------------------------------------------------------------ 等待一个动作
    async def _wait(self, seat: int, timeout: float, g: Game) -> Optional[dict]:
        """等 seat 的动作；超时返回 None。不相关的动作直接丢弃。"""
        deadline = asyncio.get_event_loop().time() + timeout
        while True:
            left = deadline - asyncio.get_event_loop().time()
            if left <= 0:
                return None
            try:
                s, act = await asyncio.wait_for(self.inbox.get(), left)
            except asyncio.TimeoutError:
                return None
            if s != seat:
                continue
            if act.get("k") == "trustee":
                self.seats[seat].trustee = bool(act.get("on"))
                continue
            return act

    # ------------------------------------------------------------ 结算
    def _finish_round(self) -> None:
        g = self.game
        if g is None:
            return
        scores = [p.score for p in g.players]
        for s in self.seats:
            s.total += scores[s.idx]
        hu_events = [e for e in g.log if e.get("ev") == "win"]
        self.over_payload = {
            "round": self.round_no + 1,
            "scores": scores,
            "totals": [s.total for s in self.seats],
            "hu": hu_events,
            "dealer": self.dealer,
        }


def _dumps(payload: dict) -> str:
    import json
    return json.dumps(payload, ensure_ascii=False, separators=(",", ":"))
