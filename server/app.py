"""澧县狂欢麻将 · 联机服务端（Python + aiohttp，权威判定）。

用法：
    python -m server.app --port 8777
    # 浏览器打开 http://127.0.0.1:8777
"""

from __future__ import annotations

import argparse
import asyncio
import json
import logging
import secrets
import sys
from pathlib import Path
from typing import Dict, Optional

from aiohttp import WSMsgType, web

ROOT = Path(__file__).resolve().parent.parent
CLIENT_DIR = ROOT / "client"
sys.path.insert(0, str(ROOT / "engine"))

from server import protocol as P          # noqa: E402
from server.lobby import Lobby           # noqa: E402
from server.room import Room             # noqa: E402

log = logging.getLogger("mahjong")
LOBBY = Lobby()


class WSConn:
    """给 Room 用的极薄包装：只要 send(str)。"""

    def __init__(self, ws: web.WebSocketResponse) -> None:
        self.ws = ws

    async def send(self, data: str) -> None:
        await self.ws.send_str(data)


class Conn:
    def __init__(self, ws: web.WebSocketResponse) -> None:
        self.ws = ws
        self.pid: Optional[str] = None
        self.name = ""
        self.room: Optional[Room] = None
        self.seat: Optional[int] = None

    async def send(self, payload: dict) -> None:
        if not self.ws.closed:
            await self.ws.send_str(json.dumps(payload, ensure_ascii=False))


async def ws_handler(request: web.Request) -> web.WebSocketResponse:
    ws = web.WebSocketResponse(heartbeat=25.0, max_msg_size=1 << 20)
    await ws.prepare(request)
    conn = Conn(ws)
    try:
        async for msg in ws:
            if msg.type != WSMsgType.TEXT:
                continue
            try:
                data = json.loads(msg.data)
            except json.JSONDecodeError:
                await conn.send(P.error(P.ERR_BAD_MSG, "不是合法 JSON"))
                continue
            if not isinstance(data, dict):
                await conn.send(P.error(P.ERR_BAD_MSG, "消息必须是对象"))
                continue
            try:
                await dispatch(conn, data)
            except Exception as exc:  # 单个请求出错不影响连接
                log.exception("dispatch failed: %s", data.get("t"))
                await conn.send(P.error(P.ERR_ILLEGAL, f"{type(exc).__name__}: {exc}"))
    finally:
        if conn.room is not None and conn.seat is not None:
            seat = conn.room.seats[conn.seat]
            seat.online = False
            seat.ws = None
            if seat.trustee is False:
                # 断线即托管，等他重连再交还
                seat.trustee = True
            await conn.room.broadcast()
    return ws


async def dispatch(conn: Conn, data: dict) -> None:
    t = data.get("t")
    if t == P.HELLO:
        conn.pid = conn.pid or f"p{secrets.token_hex(4)}"
        conn.name = str(data.get("name") or "")[:12]
        await conn.send({"t": P.WELCOME, "pid": conn.pid, "name": conn.name,
                         "version": P.PROTOCOL_VERSION})
        return

    if t == P.CREATE:
        if conn.pid is None:
            conn.pid = f"p{secrets.token_hex(4)}"
        room = LOBBY.create(data.get("rules"))
        seat = room.add_player(conn.pid, conn.name)
        await _bind(conn, room, seat)
        return

    if t in (P.JOIN, P.RESUME):
        code = str(data.get("code") or "").strip()
        room = LOBBY.get(code)
        if room is None:
            await conn.send(P.error(P.ERR_NO_ROOM, "房间不存在"))
            return
        if t == P.RESUME:
            seat = room.resume(str(data.get("token") or ""))
            if seat is None:
                await conn.send(P.error(P.ERR_BAD_TOKEN, "重连凭证无效"))
                return
            await _bind(conn, room, seat, resumed=True)
            return
        if room.seated_count() >= room.rules.seats:
            await conn.send(P.error(P.ERR_ROOM_FULL, "房间满了"))
            return
        if room.game is not None and room.task and not room.task.done():
            await conn.send(P.error(P.ERR_GAME_RUNNING, "这局已经开始了，等下一局"))
            return
        seat = room.add_player(conn.pid, conn.name)
        await _bind(conn, room, seat)
        return

    if conn.room is None or conn.seat is None:
        await conn.send(P.error(P.ERR_NOT_SEATED, "先建房或加入房间"))
        return
    room, seat = conn.room, conn.seat

    if t == P.READY:
        room.seats[seat].ready = bool(data.get("on", True))
        await room.broadcast()
        return

    if t == P.START:
        if room.seats[seat].pid != room.host_pid:
            await conn.send(P.error(P.ERR_AUTH, "只有房主能开始"))
            return
        if not room.can_start():
            await conn.send(P.error(P.ERR_AUTH, "还有人没准备"))
            return
        room.start()
        return

    if t == P.ACT:
        action = data.get("a")
        if not isinstance(action, dict):
            await conn.send(P.error(P.ERR_BAD_MSG, "act 缺少 a"))
            return
        if action.get("k") == "trustee":
            room.seats[seat].trustee = bool(action.get("on"))
            if not room.seats[seat].trustee:
                pass
            await room.broadcast()
            return
        await room.submit(seat, action)
        return

    if t == P.NEXT:
        if room.seats[seat].pid != room.host_pid:
            await conn.send(P.error(P.ERR_AUTH, "只有房主能开下一局"))
            return
        await room.next_round()
        return

    if t == P.PING:
        await conn.send({"t": P.PONG})
        return

    await conn.send(P.error(P.ERR_BAD_MSG, f"未知消息类型 {t}"))


async def _bind(conn: Conn, room: Room, seat, resumed: bool = False) -> None:
    if conn.room is not None and conn.room is not room and conn.seat is not None:
        old = conn.room.seats[conn.seat]
        old.online, old.ws = False, None
    conn.room, conn.seat = room, seat.idx
    seat.ws = WSConn(conn.ws)
    seat.online = True
    if resumed:
        seat.trustee = False
    await conn.send({"t": P.ROOM, "code": room.code, "seat": seat.idx,
                     "token": seat.token, "host": seat.pid == room.host_pid,
                     "resumed": resumed,
                     "seats": [{"seat": s.idx, "name": s.name, "owner": s.pid is not None,
                                "bot": s.bot, "ready": s.ready} for s in room.seats]})
    await room.broadcast()
    await conn.send({"t": P.STATE, **_room_state(room, seat.idx)})


def _room_state(room: Room, seat_idx: int) -> dict:
    view = room._view_for(seat_idx)
    view.pop("t", None)
    return view


async def index(request: web.Request) -> web.StreamResponse:
    return web.FileResponse(CLIENT_DIR / "index.html")


async def health(request: web.Request) -> web.Response:
    return web.json_response({"ok": True, "lobby": LOBBY.stats()})


def build_app() -> web.Application:
    app = web.Application()
    app.router.add_get("/", index)
    app.router.add_get("/index.html", index)
    app.router.add_get("/ws", ws_handler)
    app.router.add_get("/api/health", health)
    app.router.add_static("/static/", CLIENT_DIR / "static", show_index=False)
    app.router.add_static("/", CLIENT_DIR, show_index=False)
    return app


def main() -> None:
    parser = argparse.ArgumentParser(description="澧县狂欢麻将 联机服务端")
    parser.add_argument("--host", default="0.0.0.0")
    parser.add_argument("--port", type=int, default=8777)
    parser.add_argument("--verbose", action="store_true")
    args = parser.parse_args()
    logging.basicConfig(level=logging.DEBUG if args.verbose else logging.INFO,
                        format="%(asctime)s %(levelname)s %(message)s")
    if not CLIENT_DIR.exists():
        log.warning("客户端目录不存在：%s", CLIENT_DIR)
    log.info("澧县狂欢麻将 服务端 http://%s:%d  (ws /ws)", args.host, args.port)
    web.run_app(build_app(), host=args.host, port=args.port, print=None)


if __name__ == "__main__":
    main()
