"""澧县狂欢麻将 · 局内状态机（Python 验证版）

一局的主流程：

    DEAL（发牌 13/14）
      → DEAL_HU（每人查起手胡：4 种；结算小胡 + 亮相关牌）
      → TURN（当前玩家：摸牌 / 打牌 / 补 / 开杠 / 自摸胡）
      → CLAIM（别人对打出的牌：胡 > 杠 > 碰 > 下家吃）
      → 下一家 TURN … 直到有人胡牌或牌墙摸空（流局）
      → SETTLE（结算 + 抓鸟）

亮牌（D30）：起手胡成立的玩家，把「构成番型的牌」亮出来，直到该玩家下一次摸牌时扣回。
"""

from __future__ import annotations

import copy
from dataclasses import dataclass, field
from typing import List, Optional

from mahjong import (
    Wall,
    counts_from,
    deal_hu_types,
    is_win,
    is_win_258,
    is_jiang_yise,
    is_ting,
    can_kai_gang,
    bird_target,
    settle_xu,
    tile,
)


# ---------------------------------------------------------------- 配置
@dataclass
class Rules:
    seats: int = 4
    birds: int = 2              # 抓鸟张数（2 或 4）
    mode: str = "mul"           # mul=兴乘 / add=兴加
    cap: Optional[int] = 64
    yao_jiang: bool = False     # 门清要 258 将
    self_draw_only: bool = False  # 小胡必须自摸
    gang_reveal: int = 4
    gang_small: bool = True
    deal_hu: bool = True


@dataclass
class Player:
    seat: int
    hand: List[int] = field(default_factory=lambda: [0] * 27)
    melds: List[dict] = field(default_factory=list)   # {type, tiles}
    discards: List[int] = field(default_factory=list)
    score: int = 0
    deal_hu: List[str] = field(default_factory=list)
    reveal: Optional[dict] = None                     # {types, tiles, until}
    ting: bool = False
    an_gang: List[int] = field(default_factory=list)  # 暗杠过（大四喜）的牌，牌仍留在手里（D25）


@dataclass
class Game:
    rules: Rules = field(default_factory=Rules)
    seed: int = 0
    dealer: int = 0
    players: List[Player] = field(default_factory=list)
    wall: Optional[Wall] = None
    current: int = 0
    phase: str = "IDLE"     # IDLE / TURN / CLAIM / SETTLE / OVER
    last_discard: Optional[int] = None
    last_discarder: Optional[int] = None
    log: List[dict] = field(default_factory=list)
    _dice: Optional[List[int]] = None
    _reveal_dice: Optional[List[int]] = None   # 测试用：固定开杠摇骰（默认 None = 每次真摇）
    pending: Optional[dict] = None       # 待处理的补/开杠：{kind, tile, seat}
    revealed: List[int] = field(default_factory=list)   # 开杠亮出的牌
    reveal_x: int = 0                    # 骰点数和 = 倒数第 x 墩
    reveal_dice: List[int] = field(default_factory=list)
    deal_extra: Optional[int] = None      # 庄家发牌时多拿的那张（界面单独摆最右边）
    sea_tile: Optional[int] = None        # 海底牌（牌墙最后一张）
    sea_order: List[int] = field(default_factory=list)   # 抢海底的询问顺序
    sea_index: int = 0
    sea_used: bool = False                # 海底牌是否已经处理过（防止重复触发）
    gang_draw: bool = False               # 刚摸的这张是否来自「补/开杠」（杠上花判定）

    # ------------------------------------------------------------ 发牌
    def start(self, wall_tiles: Optional[List[int]] = None, dice: Optional[List[int]] = None) -> None:
        assert self.rules.seats in (2, 3, 4)
        assert 0 <= self.dealer < self.rules.seats, f"庄家座位越界：{self.dealer}"
        self.players = [Player(seat=i) for i in range(self.rules.seats)]
        self.wall = Wall(wall_tiles if wall_tiles is not None else self._shuffled())
        self._dice = dice
        self.current = self.dealer

        # 每人 13 张，庄家多 1 张
        for _ in range(13):
            for p in self.players:
                p.hand[self.wall.draw_front()] += 1
        extra = self.wall.draw_front()
        self.players[self.dealer].hand[extra] += 1
        self.deal_extra = extra

        self.phase = "TURN"
        for p in self.players:
            p.an_gang = [t for t, n in enumerate(p.hand) if n == 4]
        if self.rules.deal_hu:
            self._settle_deal_hu()
        self._refresh_ting()

    def _shuffled(self) -> List[int]:
        import random

        tiles = [t for t in range(27) for _ in range(4)]
        random.Random(self.seed).shuffle(tiles)
        return tiles

    # ------------------------------------------------------------ 起手胡
    def _settle_deal_hu(self) -> None:
        """D29/D30：每人查起手胡，按番型逐个结算小胡（共用一套鸟），并亮出相关牌。"""
        for p in self.players:
            types = deal_hu_types(p.hand)
            if not types:
                continue
            p.deal_hu = types
            dice = self._roll_birds()
            payers = [s for s in range(self.rules.seats) if s != p.seat]
            for i, t in enumerate(types):
                r = settle_xu(self.rules.mode, 2, 1, dice, p.seat, payers,
                              self.rules.seats, self.rules.cap)
                for payer, amount in r["pay"].items():
                    self.players[payer].score -= amount
                    p.score += amount
                self.log.append({"ev": "deal_hu", "seat": p.seat, "type": t,
                                 "dice": dice, "pay": r["pay"], "seq": i})
            p.reveal = {
                "seat": p.seat,
                "types": types,
                "tiles": self._reveal_tiles(p, types),
                "until": "nextDraw",
            }
            self.log.append({"ev": "reveal", **p.reveal})

    def _dice_bird_tile(self, rank: int) -> int:
        """骰子鸟只表示点数（D16 只看数字），不映射成实体牌，避免出现第 5 张牌；
        虚拟编号 27..35：鸟牌数字 = (id % 9) + 1，仍等于骰子点数。"""
        return 27 + (rank - 1)

    def _roll_birds(self) -> List[int]:
        """起手胡：摇 n 枚骰，点数即鸟。测试可传 __dice__ 固定。"""
        import random

        if self._dice:
            return [self._dice_bird_tile(d) for d in self._dice[: self.rules.birds]]
        rnd = random.Random(self.seed ^ 0x5EED ^ len(self.log))
        return [self._dice_bird_tile(rnd.randint(1, 6)) for _ in range(self.rules.birds)]

    def _roll_dice_birds(self) -> List[int]:
        """D25 暗杠抓鸟：真·摇骰，点数 1–6，每次都重新摇（不复用定庄骰）。"""
        import random

        n = self.rules.birds
        rnd = random.Random(self.seed ^ 0xA116 ^ len(self.log))
        return [self._dice_bird_tile(rnd.randint(1, 6)) for _ in range(n)]

    def _reveal_tiles(self, p: Player, types: List[str]) -> List[int]:
        """起手胡亮牌：整手牌全部翻正（避免六六顺+大四喜重复计数、与看牌一致）。"""
        return [t for t in range(27) for _ in range(p.hand[t])]

    # ------------------------------------------------------------ 查询
    def available(self, seat: int) -> List[str]:
        """当前玩家可做的操作，客户端据此亮按钮。"""
        if self.phase != "TURN" or seat != self.current:
            return []
        p = self.players[seat]
        acts = ["discard"]
        melds = len(p.melds)
        if self._hand14(p)[0]:
            acts.append("hu")
        for t in range(27):
            if p.hand[t] == 4:
                if self._gang_tenpai_ok(seat, p.hand, t):
                    acts.append(f"kai_gang:{t}")
                acts.append(f"bu:{t}")
                if t not in p.an_gang:
                    acts.append(f"an_gang:{t}")     # D25：暗杠（大四喜），先收一次小胡
            elif p.hand[t] == 1 and any(m["type"] == "peng" and m["tiles"][0] == t
                                        for m in p.melds):
                # 碰了 t、又摸到第 4 张 → 也可以开杠（D5）
                if self._gang_tenpai_ok(seat, p.hand, t, from_peng=True):
                    acts.append(f"kai_gang:{t}")
                acts.append(f"bu:{t}")
        return acts

    def _hand14(self, p: Player):
        # 杠上那张：「杠上花」也要能自摸胡，所以把 gang 带上
        return self.can_win_with(p, p.hand, gang=self.gang_draw), None

    def can_win_with(self, p: Player, c, gang: bool = False,
                     from_seat: Optional[int] = None, sea: bool = False) -> bool:
        """这手牌（c 含刚进的那张）能不能胡。

        - 门清（没有吃碰明杠）**自摸** = 大胡 → 将不限（D40 门清必须自摸，
          点炮/抢杠/海底等 `from_seat` 非空时不判门清）；
        - 有副露的牌：**小胡必须 258 做将**；真大胡（清一色 / 将一色 / 七小对）不要将；
        - 房间开关「门清要 258 将」打开时，一律要求 258 将（D3/D10）。
        """
        S = 4 - len(p.melds)
        # 将一色：所有牌都是 2/5/8 且总张数 = 14 + 杠数，不要求结构（大胡之一）
        meld_tiles = [t for m in p.melds for t in m["tiles"]]
        gang_count = sum(1 for m in p.melds if len(m["tiles"]) == 4)
        if is_jiang_yise(list(c), meld_tiles, gang_count):
            return True
        if not is_win(list(c), S):
            return False
        if self.rules.yao_jiang:
            return is_win_258(list(c), S)
        if not p.melds and from_seat is None:
            return True
        if is_win_258(list(c), S):
            return True
        return bool(self._big_hu_types_on(
            c, len(p.melds), ignore_menqing=True,
            has_chi=any(m["type"] == "chi" for m in p.melds),
            gang=gang, from_seat=from_seat, sea=sea,
            meld_tiles=[t for m in p.melds for t in m["tiles"]]))

    def _refresh_ting(self) -> None:
        for p in self.players:
            p.ting = self._is_ting_for(p)

    def _is_ting_for(self, p: Player) -> bool:
        """听牌：与胡牌同一套合法性（D27 只判牌型，不看牌墙余量）。"""
        for t in range(27):
            if p.hand[t] >= 4:
                continue
            p.hand[t] += 1
            ok = self.can_win_with(p, p.hand)
            p.hand[t] -= 1
            if ok:
                return True
        return False

    def _gang_tenpai_ok(self, seat: int, hand, t: int, from_peng: bool = False) -> bool:
        """开杠资格（完整判定）：扣掉要杠的 4 张后，剩余手牌必须仍处于听牌状态（存在一张摸牌能胡）——结构 + 258 将 + 将一色 + 番型。

        之前用 can_kai_gang（纯结构 is_ting）会漏掉「258 将」约束造成假阳性，
        例如 13 将 + 1 非将 且 4 相同的牌，杠后小胡需 258 将 / 将一色又混入非将，
        实际无法胡却误给「杠」。这里直接模拟完整 can_win_with。
        """
        p = self.players[seat]
        saved_hand = p.hand
        saved_melds = p.melds
        c = list(hand)
        c[t] -= 1 if from_peng else (4 if c[t] == 4 else 3)
        p.melds = list(p.melds)
        if from_peng:
            idx = next((i for i, m in enumerate(p.melds)
                        if m["type"] == "peng" and m["tiles"][0] == t), -1)
            if idx >= 0:
                p.melds[idx] = {"type": "kai_gang", "tiles": [t, t, t, t]}
        else:
            p.melds.append({"type": "kai_gang", "tiles": [t, t, t, t]})
        p.hand = c
        try:
            for u in range(27):
                if c[u] >= 4:
                    continue
                p.hand[u] += 1
                ok = self.can_win_with(p, p.hand)
                p.hand[u] -= 1
                if ok:
                    return True
            return False
        finally:
            p.hand = saved_hand
            p.melds = saved_melds

    # ------------------------------------------------------------ 摸 / 打
    def draw(self, seat: Optional[int] = None) -> Optional[int]:
        seat = self.current if seat is None else seat
        p = self.players[seat]
        # 牌墙只剩最后一张 → 先问抢海底（D24）
        if not self.sea_used and self.wall is not None and self.wall.remaining() == 1:
            self._start_sea()
            return None
        # 亮牌到期：本人下一次摸牌时扣回（D30）
        if p.reveal and p.reveal["until"] == "nextDraw":
            self.log.append({"ev": "reveal_off", "seat": seat})
            p.reveal = None
        t = self.wall.draw_front()
        if t is None:
            self.phase = "SETTLE"
            self.log.append({"ev": "liuju"})
            return None
        p.hand[t] += 1
        self.phase = "TURN"
        self.gang_draw = False          # 正常摸牌，不是杠上
        self.log.append({"ev": "draw", "seat": seat, "tile": t})
        self._refresh_ting()
        return t

    def discard(self, t: int, seat: Optional[int] = None) -> None:
        seat = self.current if seat is None else seat
        p = self.players[seat]
        assert p.hand[t] > 0, "手里没有这张牌"
        assert sum(p.hand) % 3 == 2, f"出牌前手牌张数不对：{sum(p.hand)}"
        p.an_gang.extend(i for i, n in enumerate(p.hand) if n == 4 and i not in p.an_gang)
        p.hand[t] -= 1
        p.discards.append(t)
        self.last_discard, self.last_discarder = t, seat
        self.phase = "CLAIM"
        self.gang_draw = False
        self.log.append({"ev": "discard", "seat": seat, "tile": t})
        self._refresh_ting()

    # ------------------------------------------------------------ 认领
    def claimers(self) -> List[dict]:
        """对 last_discard 的可用认领，按优先级 胡 > 杠 > 碰 > 下家吃。"""
        out = []
        t = self.last_discard
        if t is None:
            return out
        for p in self.players:
            if p.seat == self.last_discarder:
                continue
            c = list(p.hand)
            c[t] += 1
            if self.can_win_with(p, c, from_seat=self.last_discarder) and (
                    not self.rules.self_draw_only or self._is_big_hu_with(p, t)):
                out.append({"seat": p.seat, "kind": "hu"})
            if p.hand[t] == 3:
                kind = "gang" if self._gang_tenpai_ok(p.seat, p.hand, t) else "bu"
                out.append({"seat": p.seat, "kind": kind})
            if p.hand[t] >= 2:
                out.append({"seat": p.seat, "kind": "peng"})
            if p.seat == (self.last_discarder + 1) % self.rules.seats:
                for a, b, tt in self._chi_options(p.hand, t):
                    out.append({"seat": p.seat, "kind": "chi", "tiles": [a, b, tt]})
        order = {"hu": 0, "gang": 1, "bu": 2, "peng": 3, "chi": 4}
        out.sort(key=lambda x: order[x["kind"]])
        return out

    @staticmethod
    def _chi_options(hand: List[int], t: int) -> List[tuple]:
        """t 的两张搭子：(t−2,t−1)、(t−1,t+1)、(t+1,t+2)，必须同花色且都在手里。"""
        suit, rank = t // 9, t % 9 + 1
        opts = []
        for x, y in ((-2, -1), (-1, 1), (1, 2)):
            r1, r2 = rank + x, rank + y
            if 1 <= r1 <= 9 and 1 <= r2 <= 9:
                a, b = suit * 9 + (r1 - 1), suit * 9 + (r2 - 1)
                if hand[a] > 0 and hand[b] > 0:
                    opts.append((a, b, t))
        return opts

    def do_claim(self, seat: int, kind: str, tiles: Optional[List[int]] = None) -> None:
        p = self.players[seat]
        t = self.last_discard
        if kind == "hu":
            # 点炮胡：这张牌从对方牌河移到胡家手里，不能两边都算（否则一张牌变两张）
            if self.last_discarder is not None and self.players[self.last_discarder].discards \
                    and self.players[self.last_discarder].discards[-1] == t:
                self.players[self.last_discarder].discards.pop()
            self._win(seat, from_seat=self.last_discarder, tile=t)
            return
        need_bu = False
        if kind == "peng":
            p.hand[t] -= 2
            p.melds.append({"type": "peng", "tiles": [t, t, t]})
        elif kind in ("gang", "bu"):
            assert kind == "bu" or self._gang_tenpai_ok(seat, p.hand, t), "未听牌不能开杠（D19）"
            p.hand[t] -= 3
            p.melds.append({"type": "gang", "tiles": [t, t, t, t]})
            need_bu = True
        elif kind == "chi":
            assert tiles and t in tiles, "吃牌必须包含打出的那张"
            for x in tiles:
                if x != t:
                    p.hand[x] -= 1
            p.melds.append({"type": "chi", "tiles": list(tiles)})
        else:
            raise ValueError(kind)
        self.players[self.last_discarder].discards.pop()
        self.last_discard, self.last_discarder = None, None
        self.current = seat
        self.log.append({"ev": "claim", "seat": seat, "kind": kind,
                         "tiles": p.melds[-1]["tiles"]})
        if need_bu:
            self.pending = {"kind": "kai_gang" if kind == "gang" else "bu", "tile": t, "seat": seat}
            self.phase = "ROBBING"
            return
        self.phase = "TURN"
        self._refresh_ting()

    @staticmethod
    def _with_tile(p: Player, t: int) -> Player:
        """浅拷贝一个玩家并把 t 加进手牌。

        一炮多响时同一张牌只能真的进一个人手里，其余胡家判定番型要按「含这张牌」算，
        但不能改真实手牌，否则牌数就不守恒了（D17 修正）。
        """
        q = copy.copy(p)
        q.hand = list(p.hand)
        q.hand[t] += 1
        return q

    def do_multi_win(self, seats: List[int]) -> None:
        """一炮多响（D17/D23）：点炮者付给每个胡家一份；鸟由点炮者抓一次，按落点分给各家。"""
        disc = self.last_discard
        dealer = self.last_discarder
        assert disc is not None and dealer is not None, "没有可胡的弃牌"
        winners = [s for s in seats if s != dealer]
        assert winners, "没有胡家"
        if self.rules.self_draw_only:
            # D4：小胡必须自摸，点炮只能胡大胡（防御性过滤，正常应已被 claimers 拦住）
            winners = [s for s in winners if self._big_hu_types(
                self._with_tile(self.players[s], disc), from_seat=dealer)]
            assert winners, "小胡不能点炮（D4）"
        dp = self.players[dealer]
        if dp.discards and dp.discards[-1] == disc:
            dp.discards.pop()
        birds = self._draw_birds(self.rules.birds)
        first = True
        for seat in winners:
            p = self.players[seat]
            # 一张牌只能真的进一个人手里：第一个胡家收下，其余胡家按「胡了这张」记分，
            # 手牌保持 13 张（否则同一张牌会被复制成好几张，牌数就不守恒了）
            took = first
            if took:
                p.hand[disc] += 1
            bigs = self._big_hu_types(p if took else self._with_tile(p, disc), from_seat=dealer)
            n, x = (8, len(bigs)) if bigs else (2, 1)
            r = settle_xu(self.rules.mode, n, x, birds, seat, [dealer],
                          self.rules.seats, self.rules.cap, dealer if len(winners) > 1 else seat)
            for payer, amount in r["pay"].items():
                self.players[payer].score -= amount
                p.score += amount
            self.log.append({"ev": "win", "seat": seat, "from": dealer, "tile": disc,
                             "bigs": bigs, "x": x, "birds": birds,
                             "pay": r["pay"], "multi": len(winners), "took": took})
            first = False
        self.phase = "SETTLE"
        self.last_discard, self.last_discarder = None, None
        self._refresh_ting()

    def pass_claims(self) -> None:
        self.current = (self.last_discarder + 1) % self.rules.seats
        self.phase = "TURN"
        self.last_discard, self.last_discarder = None, None
        self.draw()

    # ------------------------------------------------------------ 下一局庄家
    @property
    def next_dealer(self) -> int:
        """下一局坐庄规则

        - 一炮多响（双响/三响）：**点炮者**当庄（D17）；
        - 流局（含抢海底没人抢）：**庄家连庄**（§9）；
        - 单家自摸或接炮由胡家坐庄。
        """
        if self.phase not in ("SETTLE", "OVER"):
            return self.dealer
        for e in reversed(self.log):
            if e["ev"] == "liuju":
                return self.dealer
            if e["ev"] == "win":
                if e.get("multi", 1) >= 2 and e.get("from") is not None:
                    return int(e["from"])
                return int(e.get('seat', self.dealer))
        return self.dealer

    # ------------------------------------------------------------ 断线重连快照
    def to_snapshot(self) -> dict:
        """把整局状态导成纯 JSON 数据（联机时断线重连用）。

        不包含 `_dice`（测试用的固定骰子），也不包含任何对象引用。
        """
        from dataclasses import asdict

        return {
            "rules": asdict(self.rules),
            "seed": self.seed,
            "dealer": self.dealer,
            "players": [asdict(p) for p in self.players],
            "wall": {
                "piles": [list(x) for x in self.wall.piles],
                "taken": [list(x) for x in self.wall.taken],
                "front": self.wall.front,
                "back_pile": self.wall.back_pile,
                "remaining": self.wall.remaining(),
            },
            "current": self.current,
            "phase": self.phase,
            "last_discard": self.last_discard,
            "last_discarder": self.last_discarder,
            "log": [dict(e) for e in self.log],
            "pending": dict(self.pending) if self.pending else None,
            "revealed": list(self.revealed),
            "reveal_x": self.reveal_x,
            "reveal_dice": list(self.reveal_dice),
            "deal_extra": self.deal_extra,
            "sea_tile": self.sea_tile,
            "sea_order": list(self.sea_order),
            "sea_index": self.sea_index,
            "sea_used": self.sea_used,
            "gang_draw": self.gang_draw,
        }

    @classmethod
    def from_snapshot(cls, snap: dict) -> "Game":
        """从 `to_snapshot()` 的数据恢复一局（不重新发牌、不重新结算）。"""
        g = cls(rules=Rules(**snap["rules"]), seed=snap["seed"], dealer=snap["dealer"])
        g.players = [Player(**p) for p in snap["players"]]
        w = snap["wall"]
        wall = Wall([t for pile in w["piles"] for t in pile])
        wall.taken = [list(x) for x in w["taken"]]
        wall.front = w["front"]
        wall.back_pile = w["back_pile"]
        wall._remaining = w["remaining"]
        g.wall = wall
        g.current = snap["current"]
        g.phase = snap["phase"]
        g.last_discard = snap["last_discard"]
        g.last_discarder = snap["last_discarder"]
        g.log = [dict(e) for e in snap["log"]]
        g.pending = dict(snap["pending"]) if snap["pending"] else None
        g.revealed = list(snap["revealed"])
        g.reveal_x = snap["reveal_x"]
        g.reveal_dice = list(snap["reveal_dice"])
        g.deal_extra = snap["deal_extra"]
        g.sea_tile = snap["sea_tile"]
        g.sea_order = list(snap["sea_order"])
        g.sea_index = snap["sea_index"]
        g.sea_used = snap["sea_used"]
        g.gang_draw = snap["gang_draw"]
        return g

    # ------------------------------------------------------------ 抢海底（D24）
    def _start_sea(self) -> None:
        """牌墙只剩最后一张：从「该摸牌的人」开始按座位序逐个问要不要抢。"""
        t = self.wall.peek_last()
        if t is None:
            self.phase = "SETTLE"
            self.log.append({"ev": "liuju"})
            return
        self.sea_tile = t
        self.sea_order = [(self.current + i) % self.rules.seats
                          for i in range(self.rules.seats)]
        self.sea_index = 0
        self.phase = "SEA"
        self.log.append({"ev": "sea_start", "seat": self.current, "tile": t})

    def sea_asker(self) -> Optional[int]:
        if self.phase != "SEA" or not self.sea_order:
            return None
        return self.sea_order[self.sea_index]

    def sea_available(self, seat: int) -> List[str]:
        """轮到谁、能做什么：只有听牌的人能「抢」，其他人只能「过」。"""
        if self.phase != "SEA" or seat != self.sea_asker():
            return []
        p = self.players[seat]
        return ["sea_take", "sea_pass"] if p.ting else ["sea_pass"]

    def sea_pass(self) -> None:
        assert self.phase == "SEA" and self.sea_order, "当前不是抢海底阶段"
        seat = self.sea_order[self.sea_index]
        self.log.append({"ev": "sea_pass", "seat": seat})
        self.sea_index += 1
        if self.sea_index >= len(self.sea_order):
            self.sea_used = True
            self.sea_tile = None
            self.phase = "SETTLE"
            self.log.append({"ev": "liuju", "reason": "sea"})

    def sea_take(self) -> None:
        """抢海底：自己胡算自摸，番数 +1 重；别人胡这张算抢者点炮，胡家同样 +1 重。

        这张海底牌同时当鸟（D18）。抢了自己没胡、也没别人胡 → 打进牌河流局。
        """
        assert self.phase == "SEA" and self.sea_order, "当前不是抢海底阶段"
        seat = self.sea_order[self.sea_index]
        t = self.wall.draw_last()
        assert t is not None, "海底牌不见了"
        p = self.players[seat]
        p.hand[t] += 1
        self.sea_used = True
        self.sea_index = len(self.sea_order)
        self.sea_tile = None
        self.log.append({"ev": "sea_take", "seat": seat, "tile": t})

        if self.can_win_with(p, p.hand, sea=True):
            self._win(seat, None, None, sea_bonus=True, sea_bird=t)
            return
        # 自己不胡：这张要从抢者手里拿出来，交给下面真正胡的人（或打进牌河）
        p.hand[t] -= 1
        # 自己不胡：看别人能不能胡这张（抢者点炮）
        n = len(self.sea_order)
        for i in range(1, n):
            other = self.sea_order[(self.sea_order.index(seat) + i) % n]
            q = self.players[other]
            c = list(q.hand)
            c[t] += 1
            if self.can_win_with(q, c, from_seat=seat, sea=True):
                self._win(other, from_seat=seat, tile=t, sea_bonus=True, sea_bird=t)
                return
        # 谁都没胡：这张打进牌河，流局
        p.discards.append(t)
        self.log.append({"ev": "sea_discard", "seat": seat, "tile": t})
        self.phase = "SETTLE"
        self.log.append({"ev": "liuju", "reason": "sea"})

    # ------------------------------------------------------------ 补 / 开杠 / 抢杠
    def declare(self, kind: str, t: int, seat: Optional[int] = None) -> None:
        """点「补」或「开杠」。

        四张都在手里是暗补或暗杠，报过中途四喜也不可抢。
        碰后摸到第四张算明补或明杠，仍按房间规则询问抢胡。
        """
        seat = self.current if seat is None else seat
        assert self.phase == "TURN" and seat == self.current, "只能在自己的回合操作"
        p = self.players[seat]
        assert kind in ("bu", "kai_gang", "an_gang")
        in_hand = p.hand[t]
        peng = next((m for m in p.melds if m["type"] == "peng" and m["tiles"][0] == t), None)

        if kind == "an_gang":
            # D25 暗杠（大四喜）：4 张留在手里只亮出来，先按一次自摸小胡结算，再用摇骰抓鸟
            assert in_hand == 4 and peng is None, "暗杠要手里 4 张"
            assert t not in p.an_gang, "这张已经暗杠过了"
            dice = self._roll_dice_birds()
            payers = [s for s in range(self.rules.seats) if s != seat]
            r = settle_xu(self.rules.mode, 2, 1, dice, seat, payers,
                          self.rules.seats, self.rules.cap)
            for payer, amount in r["pay"].items():
                self.players[payer].score -= amount
                p.score += amount
            p.an_gang.append(t)
            self.log.append({"ev": "an_gang", "seat": seat, "tile": t,
                             "dice": dice, "pay": r["pay"]})
            return

        assert in_hand == 4 or (in_hand == 1 and peng is not None), "手里必须有 4 张相同（或碰后再摸到）"
        if kind == "kai_gang":
            assert self._gang_tenpai_ok(seat, p.hand, t, from_peng=(in_hand == 1)), \
                "未听牌不能开杠（D19）"

        if in_hand == 4:
            p.hand[t] -= 4
            p.melds.append({"type": kind, "tiles": [t] * 4, "concealed": True})
        else:
            p.hand[t] -= 1
            peng["type"] = kind
            peng["tiles"] = [t] * 4

        self.log.append({"ev": "declare", "seat": seat, "kind": kind, "tile": t})
        self.pending = {"kind": kind, "tile": t, "seat": seat}
        self.phase = "ROBBING"

    def robbers(self) -> List[int]:
        """只可抢明补和明杠。抢明补算小胡，抢明杠算大胡。
        D4「小胡必须自摸」开时，补（小胡）不能被抢，只有开杠（大胡）能抢。"""
        if self.phase != "ROBBING" or not self.pending:
            return []
        if self.pending["kind"] == "bu" and self.rules.self_draw_only:
            return []
        t = self.pending["tile"]
        owner = self.pending["seat"]
        if any(m.get("concealed") and m["tiles"] == [t] * 4 for m in self.players[owner].melds):
            return []
        out = []
        for p in self.players:
            if p.seat == owner:
                continue
            c = list(p.hand)
            c[t] += 1
            if not self.can_win_with(p, c, from_seat=owner, gang=self.pending["kind"] != "bu"):
                continue
            out.append(p.seat)
        return out

    def _is_big_hu_with(self, p: Player, t: int) -> bool:
        """临时把 t 加进手牌，判断是不是大胡（抢杠场景不含门清，D33）。"""
        saved = p.hand
        c = list(saved)
        c[t] += 1
        p.hand = c
        try:
            return bool(self._big_hu_types(p, ignore_menqing=True))
        finally:
            p.hand = saved

    def resolve_robbing(self, robber: Optional[int] = None) -> None:
        """抢杠：补被抢=小胡、开杠被抢=大胡。无人抢则补→补牌、开杠→摇骰亮墩。"""
        assert self.phase == "ROBBING" and self.pending
        assert robber is None or robber in self.robbers(), "当前不能抢胡"
        pen = self.pending
        self.pending = None
        t, owner = pen["tile"], pen["seat"]
        if robber is not None:
            # 抢杠：杠没成立，4 张收回成明刻，被抢走的那张给抢者
            m = next((m for m in self.players[owner].melds
                      if m["tiles"] and m["tiles"][0] == t and len(m["tiles"]) == 4), None)
            if m is not None:
                m["type"] = "peng"
                m["tiles"] = [t, t, t]
            self.log.append({"ev": "rob", "seat": robber, "from": owner,
                             "kind": pen["kind"], "tile": t})
            self._win(robber, from_seat=owner, tile=t, ignore_menqing=True,
                      forced=(2, 1) if pen["kind"] == "bu" else (8, 1))
            return
        if pen["kind"] == "bu":
            self._after_bu(owner)
        else:
            self._do_reveal(owner)

    def _after_bu(self, seat: int) -> None:
        """补：从牌墙后端补 1 张（107→108→105→106）。"""
        t = self.wall.draw_back()
        if t is None:
            self.phase = "SETTLE"
            self.log.append({"ev": "liuju"})
            return
        self.players[seat].hand[t] += 1
        self.current = seat
        self.phase = "TURN"
        self.gang_draw = False
        self.log.append({"ev": "bu_draw", "seat": seat, "tile": t})
        self._refresh_ting()

    def _do_reveal(self, seat: int) -> None:
        """开杠：摇 2 骰，取倒数第 x 墩亮出（杠 4 张再加倒数第 x−1 墩）。"""
        import random

        rnd = random.Random(self.seed ^ (seat << 8) ^ len(self.log))
        if self._reveal_dice:
            dice = [int(d) for d in self._reveal_dice[:2]]
        else:
            dice = [rnd.randint(1, 6), rnd.randint(1, 6)]
        total = dice[0] + dice[1]
        x = total
        # 兴小色（D36）：按点数和数点过去、那一墩已经被摸走了（牌墙不够），
        # 就改用两个骰子里较小的那个数，再按它判断亮哪一墩。
        small = min(dice)
        if self.rules.gang_small and not self.wall.pile_available(54 - x) and small < x and self.wall.pile_available(54 - small):
            x = small
            self.log.append({"ev": "reveal_small", "seat": seat, "dice": dice,
                             "sum": total, "x": x})
        self.reveal_dice, self.reveal_x = dice, x
        self.revealed = self.wall.reveal_from_back(x, self.rules.gang_reveal)
        rec = {"ev": "reveal_gang", "seat": seat, "dice": dice, "x": x,
               "tiles": list(self.revealed)}
        if x != total:
            rec["sum"] = total
        self.log.append(rec)
        if not self.revealed:
            self.log.append({"ev": "reveal_empty", "seat": seat})
            self.current = (seat + 1) % self.rules.seats
            self.draw()
            return
        self.current = seat
        self.phase = "REVEAL_CLAIM"

    def reveal_claimers(self) -> List[dict]:
        """亮牌后的认领（D11 / D37）：按「一档一档」取最高档，低档的人不许动。

        1) 开杠者自己胡（命中）—— 他胡了，别人就不能胡；
        2) 别人胡；
        3) 开杠者「继续杠」—— 他能杠，别人就不能杠、不能碰、不能吃；
        4) 别人的杠；
        5) 别人的碰；6) 下家的吃（碰优先于吃）。
        """
        owner = self.current
        tiles = sorted(set(self.revealed))
        me = self.players[owner]

        def tier_hu(seat: int):
            p = self.players[seat]
            got = []
            for t in tiles:
                c = list(p.hand)
                c[t] += 1
                if self.can_win_with(p, c, gang=True, from_seat=None if seat == owner else owner):
                    got.append({"seat": seat, "kind": "hu", "tile": t})
            return got

        mine_hu = tier_hu(owner)
        if mine_hu:
            return mine_hu
        other_hu = [c for p in self.players if p.seat != owner for c in tier_hu(p.seat)]
        if other_hu:
            return other_hu
        cont = []
        for t in tiles:
            if me.hand[t] == 3:
                c = list(me.hand)
                c[t] += 1
                if self._gang_tenpai_ok(owner, c, t):
                    cont.append({"seat": owner, "kind": "continue_gang", "tile": t})
        if cont:
            return cont
        other_gang, other_peng, other_chi = [], [], []
        for p in self.players:
            if p.seat == owner:
                continue
            for t in tiles:
                if p.hand[t] == 3 and self._gang_tenpai_ok(p.seat, p.hand, t):
                    other_gang.append({"seat": p.seat, "kind": "gang", "tile": t})
                if p.hand[t] >= 2:
                    other_peng.append({"seat": p.seat, "kind": "peng", "tile": t})
                if p.seat == (owner + 1) % self.rules.seats:
                    for a, b, tt in self._chi_options_with(p.hand, t):
                        other_chi.append({"seat": p.seat, "kind": "chi", "tile": t,
                                          "tiles": [a, b, tt]})
        return other_gang or other_peng or other_chi

    @staticmethod
    def _chi_options_with(hand: List[int], t: int) -> List[tuple]:
        return Game._chi_options(hand, t)

    def _consume_revealed(self, owner: int, claimed: List[int]) -> None:
        """认领走的牌从亮牌里扣除，剩下的弃进 owner 的牌河（D12），保证一张牌不多不少。"""
        rest = list(self.revealed)
        for t in claimed:
            if t in rest:
                rest.remove(t)
        if rest:
            self.players[owner].discards.extend(rest)
            self.log.append({"ev": "reveal_discard", "seat": owner, "tiles": rest})
        self.revealed = []

    def do_reveal_claim(self, seat: int, kind: str, tile: int,
                        tiles: Optional[List[int]] = None) -> None:
        p = self.players[seat]
        owner = self.current
        if kind == "hu":
            source = None if owner == seat else owner
            hit = sum(self.can_win_with(p, self._with_tile(p, t).hand, gang=True, from_seat=source)
                      for t in self.revealed)
            bigs = self._big_hu_types(self._with_tile(p, tile), from_seat=source)
            self._consume_revealed(owner, [tile])
            self.gang_draw = source is None
            self._win(seat, from_seat=source, tile=tile, forced=(8, hit + len(bigs)))
            return
        if kind == "continue_gang":
            c = list(p.hand)
            c[tile] += 1
            assert self._gang_tenpai_ok(seat, c, tile), "未听牌不能继续杠（D19）"
            p.hand[tile] += 1
            p.melds.append({"type": "kai_gang", "tiles": [tile] * 4})
            p.hand[tile] -= 4
            self.log.append({"ev": "continue_gang", "seat": seat, "tile": tile})
            self._consume_revealed(owner, [tile])
            self._do_reveal(seat)
            return
        if kind == "peng":
            p.hand[tile] -= 2
            p.melds.append({"type": "peng", "tiles": [tile] * 3})
            self._consume_revealed(owner, [tile])
            self.current = seat
            self.phase = "TURN"
            self.log.append({"ev": "reveal_claim", "seat": seat, "kind": "peng", "tile": tile})
            return
        if kind == "gang":
            p.hand[tile] -= 3
            p.melds.append({"type": "gang", "tiles": [tile] * 4})
            self._consume_revealed(owner, [tile])
            self.log.append({"ev": "reveal_claim", "seat": seat, "kind": "gang", "tile": tile})
            self.current = seat
            self.pending = {"kind": "kai_gang", "tile": tile, "seat": seat}
            self.phase = "ROBBING"
            return
        if kind == "chi":
            assert tiles and len(tiles) == 3 and tile in tiles, "吃牌要给出 3 张的组合"
            for x in tiles:
                if x != tile:
                    p.hand[x] -= 1
            p.melds.append({"type": "chi", "tiles": list(tiles)})
            self._consume_revealed(owner, [tile])
            self.current = seat
            self.phase = "TURN"
            self.log.append({"ev": "reveal_claim", "seat": seat, "kind": "chi", "tiles": tiles})
            self._refresh_ting()
            return
        raise ValueError(kind)

    def pass_reveal(self) -> None:
        """无人认领：亮出的牌弃掉进牌河（D12），然后轮到下家摸牌（D28）。"""
        owner = self.current
        if self.revealed:
            self.players[owner].discards.extend(self.revealed)
            self.log.append({"ev": "reveal_discard", "seat": owner,
                             "tiles": list(self.revealed)})
        self.revealed = []
        self.current = (owner + 1) % self.rules.seats
        self.draw()

    # ------------------------------------------------------------ 胡 / 结算
    def _win(self, seat: int, from_seat: Optional[int] = None, tile: Optional[int] = None,
             forced: Optional[tuple] = None, ignore_menqing: bool = False,
             sea_bonus: bool = False, sea_bird: Optional[int] = None) -> None:
        p = self.players[seat]
        if tile is not None:
            p.hand[tile] += 1
        gang = self.gang_draw and from_seat is None
        sea = sea_bird is not None
        # 番型识别（简化：先只判大胡基本项，够跑通流程）
        if forced is not None:
            n, x = forced
            bigs = self._big_hu_types(p, ignore_menqing, gang, from_seat, sea)
        else:
            x = 1
            n = 2
            bigs = self._big_hu_types(p, ignore_menqing, gang, from_seat,
                                      False if sea_bonus else sea)
            if bigs:
                n, x = 8, len(bigs)
            if sea_bonus:
                # D24：抢到海底胡牌，番数 +1 重（小胡也升成 1 重大胡）
                x = (len(bigs) if bigs else 0) + 1
                n = 8
                if "海底" not in bigs:
                    bigs = bigs + ["海底"]
        payers = [s for s in range(self.rules.seats) if s != seat] if from_seat is None else [from_seat]
        birds = self._draw_birds(self.rules.birds, sea_bird)
        r = settle_xu(self.rules.mode, n, x, birds, seat, payers,
                      self.rules.seats, self.rules.cap)
        for payer, amount in r["pay"].items():
            self.players[payer].score -= amount
            p.score += amount
        self.phase = "SETTLE"
        self.log.append({"ev": "win", "seat": seat, "from": from_seat,
                         "bigs": bigs, "x": x, "birds": birds, "pay": r["pay"],
                         "sea_bird": sea_bird})

    def _draw_birds(self, n: int, sea_bird: Optional[int] = None) -> List[int]:
        out = []
        for i in range(n):
            t = self.wall.draw_front() if sea_bird is None else None
            if t is None:
                if sea_bird is not None or out:
                    last = sea_bird if sea_bird is not None else out[-1]
                    self.log.append({"ev": "bird_fill", "count": n-i, "tile": last})
                    out.extend([last] * (n-i))
                break
            out.append(t)
        return out

    def _big_hu_types(self, p: Player, ignore_menqing: bool = False,
                      gang: bool = False, from_seat: Optional[int] = None,
                      sea: bool = False) -> List[str]:
        """番型识别（当前已接：清一色 / 将一色 / 大对胡 / 七小对 / 全求人 / 杠上花 / 海底 / 门清）。"""
        has_chi = any(m["type"] == "chi" for m in p.melds)
        meld_tiles = [t for m in p.melds for t in m["tiles"]]
        return self._big_hu_types_on(p.hand, len(p.melds), ignore_menqing, has_chi,
                                     gang, from_seat, sea, meld_tiles)

    def _big_hu_types_on(self, c, melds: int, ignore_menqing: bool = False,
                         has_chi: bool = False, gang: bool = False,
                         from_seat: Optional[int] = None, sea: bool = False,
                         meld_tiles: Optional[List[int]] = None) -> List[str]:
        # 清一色 / 将一色 要看**整手**牌（暗手 + 副露），只看暗手会把带副露的牌误判
        all_tiles = list(meld_tiles or [])
        all_tiles += [t for t in range(27) for _ in range(c[t])]
        suits = {t // 9 for t in all_tiles}
        out = []
        if len(suits) == 1:
            out.append("清一色")
        if all((t % 9 + 1) in (2, 5, 8) for t in all_tiles):
            out.append("将一色")
        seven = melds == 0 and self._seven_pairs(c)
        if seven:
            out.append("七小对")
            quads = sum(1 for v in c if v >= 4)
            if quads >= 1:
                out.append("豪华七小对")      # 七对里有一组 4 张（龙七对）= 2 重
            if quads >= 2:
                out.append("嘉豪")            # 两组 4 张 = 3 重
        if not seven and not has_chi and self._all_triplets(c):
            out.append("大对胡")
        # D39：全求人 = 4 副露 + 手里只剩将（胡牌那一刻将已经在手里 → 2 张）；
        # 点炮和自摸都算（点炮时胡的那张也会先加进手牌再判定）
        if melds == 4 and sum(c) == 2:
            out.append("全求人")
        if gang:
            out.append("杠上花")
        if sea:
            out.append("海底")
        if melds == 0 and not ignore_menqing and from_seat is None:
            out.append("门清")            # D40：门清必须自摸；可与其他番型叠加（重数=番型个数）
        return out

    @staticmethod
    def _seven_pairs(c) -> bool:
        # 4 张相同算 2 对（豪华七小对的前提），所以按「对数」判，不能按「张不同的牌」判
        return sum(c) == 14 and all(v % 2 == 0 for v in c) and sum(v // 2 for v in c) == 7

    @staticmethod
    def _all_triplets(c) -> bool:
        """暗手能拆成「若干个刻子 + 一对将」（不看副露）。"""
        for p in range(27):
            if c[p] >= 2:
                rest = list(c)
                rest[p] -= 2
                if all(v % 3 == 0 for v in rest):
                    return True
        return False

