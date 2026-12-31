"""核对每家「总张数」是否始终合法（吃碰后必须打牌，不能卡在 14）。

合法：k = 杠数，非出牌回合 = 13 + k；轮到出牌 = 14 + k。
"""

import random

import bots
import mahjong
import table

T = mahjong.tile


def kong_count(p):
    return sum(1 for m in p.melds if m["type"] in ("gang", "kai_gang"))


def total(p):
    return sum(p.hand) + sum(len(m["tiles"]) for m in p.melds)


def check(g, tag):
    bad = []
    for s, p in enumerate(g.players):
        k = kong_count(p)
        want = 13 + k
        if g.phase in ("TURN", "DEAL") and g.current == s:
            want += 1
        if total(p) != want:
            bad.append((tag, s, total(p), want, g.phase, g.current, p.hand, p.melds))
    return bad


def run(seed):
    random.seed(seed)
    g = table.Game(table.Rules(), seed=seed, dealer=seed % 4)
    g.start()
    bad = check(g, "start")
    for i in range(3000):
        if g.phase in ("SETTLE", "OVER"):
            break
        bad += check(g, f"step{i}")
        if bad:
            return bad
        if g.phase == "TURN":
            s = g.current
            if g.available(s).count("hu") or "hu" in g.available(s):
                g._win(s, None, None)  # 自摸
                continue
            t = bots.pick_discard(g, s)
            if t is None:
                return [(f"step{i}", s, "no-tile", 0, g.phase, g.current, p := g.players[s].hand, [])]
            g.discard(t, s)
        elif g.phase == "CLAIM":
            cl = g.claimers()
            if cl:
                c = bots.pick_claim(cl)
                g.do_claim(c["seat"], c["kind"], c.get("tiles"))
            else:
                g.pass_claims()
        elif g.phase == "ROBBING":
            g.resolve_robbing(None)
        elif g.phase == "REVEAL_CLAIM":
            cl = g.reveal_claimers()
            if cl:
                c = bots.pick_claim(cl)
                g.do_reveal_claim(c["seat"], c["kind"], c.get("tile"), c.get("tiles"))
            else:
                g.pass_reveal()
    return bad


def main():
    problems = []
    for seed in range(1, 201):
        problems += run(seed)
        if problems:
            break
    if problems:
        tag, s, got, want, phase, cur, hand, melds = problems[0]
        print("BAD", tag, "seat", s, "total", got, "want", want, phase, "cur", cur)
        print("hand", hand)
        print("melds", melds)
    else:
        print("COUNT_OK 200 games")


if __name__ == "__main__":
    main()
