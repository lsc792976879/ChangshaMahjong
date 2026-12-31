"""无界面冒烟：模拟 GUI 的驱动逻辑，人类位置随机认领，跑 40 局看会不会崩。"""
import random
import traceback

from bots import pick_discard
from table import Game, Rules

H = 0


def run(seed):
    g = Game(Rules(seats=4, birds=2, cap=56), seed=seed)
    g.start()
    steps = 0
    while g.phase not in ("SETTLE", "OVER") and steps < 800:
        steps += 1
        if g.phase == "TURN":
            if g.current == H:
                acts = g.available(H)
                if "hu" in acts:
                    g._win(H)
                    break
                for a in acts:
                    if a.startswith("kai_gang:") and random.random() < 0.5:
                        g.declare("kai_gang", int(a.split(":")[1]))
                        break
                    if a.startswith("bu:") and random.random() < 0.3:
                        g.declare("bu", int(a.split(":")[1]))
                        break
                else:
                    g.discard(pick_discard(g, H))
            else:
                g.discard(pick_discard(g, g.current))
        elif g.phase == "CLAIM":
            mine = [c for c in g.claimers() if c["seat"] == H]
            if mine and random.random() < 0.7:
                c = random.choice(mine)
                g.do_claim(H, c["kind"], c.get("tiles"))
            else:
                g.pass_claims()
        elif g.phase == "ROBBING":
            g.resolve_robbing(None)
        elif g.phase == "REVEAL_CLAIM":
            mine = [c for c in g.reveal_claimers() if c["seat"] == H]
            if mine and random.random() < 0.7:
                c = random.choice(mine)
                g.do_reveal_claim(H, c["kind"], c["tile"], c.get("tiles"))
            else:
                g.pass_reveal()
        elif g.phase == "SEA":
            asker = g.sea_asker()
            if asker is not None and "sea_take" in g.sea_available(asker) and random.random() < 0.7:
                g.sea_take()
            else:
                g.sea_pass()
        else:
            raise AssertionError(g.phase)
    total = sum(p.score for p in g.players)
    assert total == 0, total
    assert steps < 800, "卡住了"
    return steps


ok = 0
for s in range(40):
    try:
        run(s)
        ok += 1
    except Exception:
        print("seed", s, "失败")
        traceback.print_exc()
        break
print("通过", ok, "/ 40")
