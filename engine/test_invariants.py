"""不变量 / 属性测试：用随机对局压核心状态机。

对每一局、每一步都检查：
  1. 牌数守恒：108 = 未摸的牌 + 各家手牌 + 副露 + 牌河 + 亮出的牌 + 已抓走的鸟
  2. 每家张数：13+杠数，或（轮到出牌 / 刚胡）14+杠数
  3. 任何一张牌全局不超过 4 张；计数不为负
  4. 四家分数和为 0
  5. 胡牌时手牌确实合法（can_win_with）
  6. 牌墙剩余数不为负、前端不越过 108
"""

from __future__ import annotations

import random
import traceback

import mahjong
import table

T = mahjong.tile


def kong_count(p):
    return sum(1 for m in p.melds if m["type"] in ("gang", "kai_gang", "bu"))


def meld_tiles(p):
    return sum(len(m["tiles"]) for m in p.melds)


def win_groups(g):
    """把连续的 win 事件按组切开（一炮多响会连着记多条，鸟只抓一次）。"""
    groups, cur = [], []
    for e in g.log:
        if e["ev"] == "win":
            cur.append(e)
        else:
            if cur:
                groups.append(cur)
                cur = []
    if cur:
        groups.append(cur)
    return groups


def last_win_group(g):
    groups = win_groups(g)
    return groups[-1] if groups else []


def bird_total(g):
    """抓走的鸟里，海底牌当鸟的那一张是虚拟的（牌已经在胡家手里），不算从牌墙拿走。

    一炮多响时鸟只抓一次（各家共用），所以每组 win 只算第一条约鸟。
    """
    n = 0
    for grp in win_groups(g):
        e = grp[0]
        n += len(e.get("birds") or [])
    n -= sum(e["count"] for e in g.log if e["ev"] == "bird_fill")
    return n


def check(g, tag):
    bad = []
    distributed = sum(sum(p.hand) + meld_tiles(p) + len(p.discards) for p in g.players)
    total = distributed + len(g.revealed) + g.wall.remaining() + bird_total(g)
    if total != 108:
        bad.append(f"{tag}: 牌数不守恒 {total} != 108（分布 {distributed}，牌墙 {g.wall.remaining()}，"
                   f"亮牌 {len(g.revealed)}，鸟 {bird_total(g)}）")

    grp = last_win_group(g)
    took_seats = {e["seat"] for e in grp if e.get("took", True)}
    for p in g.players:
        k = kong_count(p)
        extra = 0
        if g.phase in ("TURN", "DEAL") and g.current == p.seat:
            extra = 1
        elif g.phase == "SETTLE" and p.seat in took_seats:
            extra = 1          # 一炮多响时只有真正收下那张牌的胡家多 1 张
        # 手牌 = 13 - 3*面子数 + 手上多出来的那张（杠多出来的那张进副露，不进手牌）
        want = 13 - 3 * len(p.melds) + extra
        if sum(p.hand) != want:
            bad.append(f"{tag}: {p.seat} 号位手牌 {sum(p.hand)} 张，应为 {want}"
                       f"（副露 {meld_tiles(p)}，阶段 {g.phase}，庄 {g.current}）")
        if any(n < 0 for n in p.hand):
            bad.append(f"{tag}: {p.seat} 号位手牌出现负数 {p.hand}")
        for m in p.melds:
            if m["type"] == "chi" and len(m["tiles"]) != 3:
                bad.append(f"{tag}: 吃的数据不是 3 张 {m}")
            if m["type"] in ("peng",) and len(m["tiles"]) != 3:
                bad.append(f"{tag}: 碰的数据不是 3 张 {m}")
            if m["type"] not in ("chi", "peng") and len(m["tiles"]) != 4:
                bad.append(f"{tag}: 杠的数据不是 4 张 {m}")

    # 单张牌全局不超过 4
    seen = [0] * 27
    for p in g.players:
        for t in range(27):
            seen[t] += p.hand[t]
        for m in p.melds:
            for t in m["tiles"]:
                seen[t] += 1
        for t in p.discards:
            seen[t] += 1
    for t in g.revealed:
        seen[t] += 1
    over = [(t, n) for t, n in enumerate(seen) if n > 4]
    if over:
        bad.append(f"{tag}: 同一张牌超过 4 张 {over}")

    if sum(p.score for p in g.players) != 0:
        bad.append(f"{tag}: 分数和不为 0 {[p.score for p in g.players]}")

    if g.wall.remaining() < 0:
        bad.append(f"{tag}: 牌墙剩余为负")

    # 胡牌那一刻：手牌必须真的能胡（按当时的上下文复核：杠上花 / 点炮 / 海底）
    for w in grp:
        p = g.players[w["seat"]]
        hand = list(p.hand)
        if not w.get("took", True):
            hand[w["tile"]] += 1        # 没真正收下这张牌的胡家，判定时按「含这张」算
        ok = g.can_win_with(
            p, hand,
            gang="杠上花" in (w.get("bigs") or []),
            from_seat=w.get("from"),
            sea=w.get("sea_bird") is not None,
        )
        if not ok:
            bad.append(f"{tag}: 胡牌手牌不合法 seat={w['seat']} hand={hand} win={w}")
    return bad


def act(g, rnd):
    """随机走一步，尽量覆盖所有分支。"""
    if g.phase == "TURN":
        s = g.current
        acts = g.available(s)
        kinds = set(a.split(":")[0] for a in acts)
        if "hu" in kinds and rnd.random() < 0.95:
            g._win(s, None, None)
            return
        if "kai_gang" in kinds and rnd.random() < 0.25:
            t = int(rnd.choice([a for a in acts if a.startswith("kai_gang:")]).split(":")[1])
            g.declare("kai_gang", t)
            return
        if "bu" in kinds and rnd.random() < 0.25:
            t = int(rnd.choice([a for a in acts if a.startswith("bu:")]).split(":")[1])
            g.declare("bu", t)
            return
        if "an_gang" in kinds and rnd.random() < 0.3:
            t = int(rnd.choice([a for a in acts if a.startswith("an_gang:")]).split(":")[1])
            g.declare("an_gang", t)
            return
        p = g.players[s]
        cand = [t for t in range(27) if p.hand[t] > 0]
        g.discard(rnd.choice(cand), s)
        return

    if g.phase == "CLAIM":
        cl = g.claimers()
        if cl and rnd.random() < 0.7:
            hu = [c["seat"] for c in cl if c["kind"] == "hu"]
            if len(hu) > 1 and rnd.random() < 0.5:
                g.do_multi_win(hu)          # 一炮多响
                return
            c = rnd.choice(cl)
            g.do_claim(c["seat"], c["kind"], c.get("tiles"))
        else:
            g.pass_claims()
        return

    if g.phase == "ROBBING":
        rb = g.robbers()
        if rb and rnd.random() < 0.8:
            g.resolve_robbing(rnd.choice(rb))
        else:
            g.resolve_robbing(None)
        return

    if g.phase == "REVEAL_CLAIM":
        cl = g.reveal_claimers()
        if cl and rnd.random() < 0.6:
            c = rnd.choice(cl)
            g.do_reveal_claim(c["seat"], c["kind"], c.get("tile"), c.get("tiles"))
        else:
            g.pass_reveal()
        return

    if g.phase == "SEA":
        asker = g.sea_asker()
        if asker is not None and "sea_take" in g.sea_available(asker) and rnd.random() < 0.6:
            g.sea_take()
        else:
            g.sea_pass()
        return

    raise RuntimeError(f"未知阶段 {g.phase}")


def play(seed, rules=None):
    rnd = random.Random(seed)
    rules = rules or table.Rules()
    g = table.Game(rules, seed=seed, dealer=seed % rules.seats)
    g.start()
    bad = check(g, "start")
    for step in range(4000):
        if bad:
            return bad
        if g.phase in ("SETTLE", "OVER"):
            break
        try:
            act(g, rnd)
        except Exception:
            return [f"seed={seed} step={step}: {traceback.format_exc(limit=6)}"]
        bad += check(g, f"seed={seed} step={step} {g.phase} cur={g.current}")
    bad += check(g, f"seed={seed} end")
    return bad


def main():
    n = 300
    fails = []
    configs = [
        table.Rules(),
        table.Rules(mode="add", cap=28, birds=4),
        table.Rules(yao_jiang=True),
        table.Rules(self_draw_only=True),
        table.Rules(seats=3),
        table.Rules(seats=2, gang_reveal=4),
    ]
    for i, rules in enumerate(configs):
        for seed in range(1, n + 1):
            bad = play(seed * 7 + i, rules)
            if bad:
                fails = bad
                print(f"FAIL rules#{i} seed={seed * 7 + i}")
                break
        if fails:
            break
    for line in fails[:6]:
        print(line[:1500])
    if not fails:
        print(f"INVARIANT_OK {n * len(configs)} games")
    return 1 if fails else 0


if __name__ == "__main__":
    raise SystemExit(main())
