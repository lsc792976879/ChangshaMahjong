"""断线重连快照测试：中途存档 → JSON 往返 → 恢复后继续打，结果必须完全一致。"""

from __future__ import annotations

import json

from bots import pick_discard
from mahjong import tile as T
from table import Game, Rules

RULES = Rules()


def _key(g: Game) -> tuple:
    return (
        g.phase,
        g.current,
        tuple(sum(p.hand) for p in g.players),
        tuple(p.score for p in g.players),
        tuple(len(p.melds) for p in g.players),
        g.wall.remaining(),
        len(g.log),
    )


def _step(g: Game) -> bool:
    """无界面推进一步；返回 False 表示这局结束。"""
    if g.phase in ("SETTLE", "OVER"):
        return False
    if g.phase == "TURN":
        g.discard(pick_discard(g, g.current), g.current)
    elif g.phase == "CLAIM":
        g.pass_claims()
    elif g.phase == "ROBBING":
        g.resolve_robbing(None)
    elif g.phase == "REVEAL_CLAIM":
        g.pass_reveal()
    elif g.phase == "SEA":
        g.sea_pass()
    else:
        raise AssertionError(f"未知阶段 {g.phase}")
    return True


def _advance(g: Game, n: int) -> None:
    for _ in range(n):
        if not _step(g):
            return


def test_roundtrip_json() -> None:
    g = Game(rules=RULES, seed=7)
    g.start()
    _advance(g, 40)
    snap = g.to_snapshot()
    text = json.dumps(snap, ensure_ascii=False)          # 必须是纯 JSON
    g2 = Game.from_snapshot(json.loads(text))
    assert _key(g) == _key(g2), f"恢复后状态不一致：{_key(g)} vs {_key(g2)}"
    for a, b in zip(g.players, g2.players):
        assert a.hand == b.hand and a.discards == b.discards and a.melds == b.melds
        assert a.score == b.score and a.ting == b.ting and a.an_gang == b.an_gang
    assert json.loads(json.dumps(g2.to_snapshot(), ensure_ascii=False)) == json.loads(text)
    print("  ok 存档 → JSON → 恢复，状态逐字段一致")


def test_resume_plays_identically() -> None:
    for seed in (11, 29):
        g = Game(rules=RULES, seed=seed)
        g.start()
        _advance(g, 30)
        g2 = Game.from_snapshot(json.loads(json.dumps(g.to_snapshot(), ensure_ascii=False)))
        assert len(g2.log) == len(g.log)
        for _ in range(200):
            if not _step(g):
                break
            if not _step(g2):
                break
            assert g.log[-1] == g2.log[-1], f"日志分叉：{g.log[-1]} vs {g2.log[-1]}"
            assert _key(g) == _key(g2)
        assert g.phase == g2.phase and g.wall.remaining() == g2.wall.remaining()
        assert sum(p.score for p in g2.players) == 0
    print("  ok 恢复后继续打 200 步，日志/分数/牌墙完全同步")


def test_snapshot_mid_claim() -> None:
    """认领窗口、抢杠、亮墩这些「半截状态」也要能存。"""
    g = Game(rules=RULES, seed=3)
    g.start()
    seen = set()
    for _ in range(400):
        seen.add(g.phase)
        if not _step(g):
            break
        snap = json.loads(json.dumps(g.to_snapshot(), ensure_ascii=False))
        g2 = Game.from_snapshot(snap)
        assert _key(g) == _key(g2)
    assert {"TURN", "CLAIM"} <= seen, f"没覆盖到认领窗口：{seen}"
    print(f"  ok 每步都存档/恢复过，覆盖阶段 {sorted(seen)}")


def main() -> None:
    test_roundtrip_json()
    test_resume_plays_identically()
    test_snapshot_mid_claim()
    print("SNAPSHOT_TESTS_OK")


if __name__ == "__main__":
    main()
