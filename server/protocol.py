"""联机协议：消息常量、参数校验、错误码。

客户端与服务端都说同一种 JSON，字段含义见 docs/联机架构与协议.md。
"""

from __future__ import annotations

from typing import Any, Dict

PROTOCOL_VERSION = 1

# 服务端 → 客户端
WELCOME = "welcome"
ROOM = "room"
STATE = "state"
OVER = "over"
ERROR = "error"
PONG = "pong"

# 客户端 → 服务端
HELLO = "hello"
CREATE = "create"
JOIN = "join"
RESUME = "resume"
READY = "ready"
START = "start"
ACT = "act"
NEXT = "next"
PING = "ping"

# 错误码
ERR_BAD_MSG = "bad_msg"
ERR_NO_ROOM = "no_room"
ERR_ROOM_FULL = "room_full"
ERR_NOT_SEATED = "not_seated"
ERR_NOT_YOUR_TURN = "not_your_turn"
ERR_ILLEGAL = "illegal_action"
ERR_BAD_TOKEN = "bad_token"
ERR_GAME_RUNNING = "game_running"
ERR_AUTH = "auth"

# 房间规则参数白名单：(类型, 允许值/范围)
RULES_SPEC: Dict[str, Any] = {
    "mode": ("choice", ("mul", "add")),      # 兴乘 / 兴加
    "birds": ("choice", (2, 4)),             # 抓鸟张数
    "cap": ("choice", (None, 0, 28, 56)),    # 封顶：None/0 不封顶
    "yao_jiang": ("bool", None),             # 门清要 258 将
    "self_draw_only": ("bool", None),        # 小胡必须自摸
    "gang_reveal": ("choice", (2, 4)),       # 开杠亮 2 张还是 4 张
    "seats": ("int", (2, 4)),                # 人数（默认 4）
    "dealer_rounds": ("int", (1, 32)),       # 连庄上限，超过换庄
}


def error(code: str, msg: str, **extra: Any) -> dict:
    return {"t": ERROR, "code": code, "msg": msg, **extra}


def clean_rules(raw: Any) -> Dict[str, Any]:
    """只接受白名单里的字段，非法值丢掉（用默认）。"""
    out: Dict[str, Any] = {}
    if not isinstance(raw, dict):
        return out
    for key, value in raw.items():
        spec = RULES_SPEC.get(key)
        if spec is None:
            continue
        kind, allowed = spec
        if kind == "bool":
            if isinstance(value, bool):
                out[key] = value
        elif kind == "int":
            if isinstance(value, bool) or not isinstance(value, int):
                continue
            lo, hi = allowed
            if lo <= value <= hi:
                out[key] = value
        elif kind == "choice":
            if value in allowed:
                out[key] = value
    return out


def tile_name(t: int) -> str:
    """0-26 → 1万…9条（客户端自己也会有一份，服务端日志里用）。"""
    if not isinstance(t, int) or not 0 <= t < 27:
        return "?"
    suit, rank = t // 9, t % 9 + 1
    return f"{rank}{'万筒条'[suit]}"
