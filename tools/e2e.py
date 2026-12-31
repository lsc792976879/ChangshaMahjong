"""联机自测：起一个真服务端，4 个无头客户端打完整局。

用法：
    python tools/e2e.py            # 默认打 1 局
    python tools/e2e.py --rounds 3
"""

from __future__ import annotations

import argparse
import asyncio
import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
sys.path.insert(0, str(ROOT / "engine"))

import aiohttp                      # noqa: E402
from aiohttp import web             # noqa: E402

import bots as bots_mod             # noqa: E402
from server import app as srv       # noqa: E402
from server import protocol as P    # noqa: E402
from table import Game, Player      # noqa: E402


class BotClient:
    """一个无头客户端：连 WS，按服务端给的 ask 决定动作。"""

    def __init__(self, name: str, session: aiohttp.ClientSession, url: str) -> None:
        self.name = name
        self.session = session
        self.url = url
        self.ws: aiohttp.ClientWebSocketResponse | None = None
        self.seat = None
        self.code = None
        self.state: dict | None = None
        self.done = asyncio.Event()
        self.seen_seq = -1

    async def connect(self) -> None:
        self.ws = await self.session.ws_connect(self.url)
        await self.send({"t": P.HELLO, "name": self.name})

    async def send(self, payload: dict) -> None:
        assert self.ws is not None
        await self.ws.send_str(json.dumps(payload, ensure_ascii=False))

    async def create(self) -> None:
        await self.send({"t": P.CREATE, "rules": {"birds": 2, "mode": "mul"}})

    async def join(self, code: str) -> None:
        await self.send({"t": P.JOIN, "code": code})

    async def ready(self) -> None:
        await self.send({"t": P.READY, "on": True})

    async def start(self) -> None:
        await self.send({"t": P.START})

    async def loop(self) -> None:
        assert self.ws is not None
        try:
            async for msg in self.ws:
                if msg.type != aiohttp.WSMsgType.TEXT:
                    continue
                data = json.loads(msg.data)
                t = data.get("t")
                if t == P.ROOM:
                    self.seat = data["seat"]
                    self.code = data["code"]
                elif t == P.STATE:
                    if data.get("over"):
                        self.done.set()
                    self.state = data
                    await self.act(data)
                elif t == P.ERROR:
                    print(f"[{self.name}] error: {data}")
        except Exception as exc:  # noqa: BLE001
            print(f"[{self.name}] loop end: {type(exc).__name__} {exc}")

    async def act(self, st: dict) -> None:
        ask = st.get("ask")
        if not ask or ask.get("kind") == "turn" and False:
            return
        kind = ask.get("kind")
        if kind == "turn":
            await self.send({"t": P.ACT, "a": {"k": "discard", "tile": self._discard(st, ask)}})
        elif kind == "claim":
            claim = self._claim(st, ask)
            await self.send({"t": P.ACT, "a": claim})
        elif kind == "reveal_claim":
            await self.send({"t": P.ACT, "a": {"k": "reveal", "kind": "pass"}})
        elif kind == "sea":
            await self.send({"t": P.ACT, "a": {"k": "sea", "how": "pass"}})
        elif kind == "rob":
            await self.send({"t": P.ACT, "a": {"k": "claim", "kind": "hu"}})

    # ---- 用服务端视角的 state 拼一个 Game 给机器人打分（只借 bots 的启发式）
    def _discard(self, st: dict, ask: dict) -> int:
        me = [s for s in st["seats"] if s["seat"] == self.seat][0]
        hand = me.get("hand") or []
        tile = max(set(hand), key=hand.count)
        return tile

    def _claim(self, st: dict, ask: dict) -> dict:
        claims = ask.get("claims") or []
        choice = bots_mod.pick_claim(claims)
        if choice is None:
            return {"k": "pass"}
        out = {"k": "claim", "kind": choice["kind"]}
        if choice.get("tiles"):
            out["tiles"] = choice["tiles"]
        return out


async def run(rounds: int) -> int:
    runner = web.AppRunner(srv.build_app())
    await runner.setup()
    site = web.TCPSite(runner, "127.0.0.1", 0)
    await site.start()
    port = runner.addresses[0][1]
    url = f"ws://127.0.0.1:{port}/ws"
    print(f"服务端起来了：http://127.0.0.1:{port}")

    clients = []
    try:
        async with aiohttp.ClientSession() as session:
            for i in range(4):
                c = BotClient(f"测试{i}", session, url)
                await c.connect()
                clients.append(c)
            tasks = [asyncio.create_task(c.loop()) for c in clients]
            await asyncio.sleep(0.3)

            await clients[0].create()
            await asyncio.sleep(0.3)
            code = clients[0].code
            assert code, "建房失败"
            for c in clients[1:]:
                await c.join(code)
            await asyncio.sleep(0.3)
            for c in clients:
                await c.ready()
            await asyncio.sleep(0.2)
            await clients[0].start()

            for _ in range(rounds):
                await asyncio.wait_for(
                    asyncio.gather(*(c.done.wait() for c in clients)), timeout=180)
                for c in clients:
                    c.done.clear()
                st = clients[0].state
                over = st["over"]
                print(f"第 {over['round']} 局结束：本局 {over['scores']}  累计 {over['totals']}")
                assert sum(over["scores"]) == 0, f"分数不守恒：{over['scores']}"
                assert sum(over["totals"]) == 0, f"累计不守恒：{over['totals']}"
                await clients[0].send({"t": P.NEXT})
                await asyncio.sleep(1.0)

            for c in clients:
                c.done.clear()
            st = clients[0].state
            print("最终座位：", [(s["seat"], s["name"], s["total"]) for s in st["seats"]])
            for task in tasks:
                task.cancel()
        return 0
    finally:
        await runner.cleanup()


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--rounds", type=int, default=1)
    args = ap.parse_args()
    try:
        return asyncio.run(run(args.rounds))
    except AssertionError as exc:
        print("E2E_FAIL:", exc)
        return 1


if __name__ == "__main__":
    raise SystemExit(main())
