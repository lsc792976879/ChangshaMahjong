"""房间注册表：4 位房间号 → Room。"""

from __future__ import annotations

import random
import time
from typing import Dict, Optional

from table import Rules

from . import protocol as P
from .room import Room

EMPTY_TTL = 30 * 60  # 空房间 30 分钟后回收


class Lobby:
    def __init__(self) -> None:
        self.rooms: Dict[str, Room] = {}
        self._created: Dict[str, float] = {}

    def new_code(self) -> str:
        for _ in range(200):
            code = f"{random.randint(0, 9999):04d}"
            if code not in self.rooms or self._is_empty(self.rooms[code]):
                return code
        return f"{random.randint(0, 9999):04d}"

    @staticmethod
    def _is_empty(room: Room) -> bool:
        return all(not s.taken for s in room.seats)

    def create(self, rules_raw=None) -> Room:
        code = self.new_code()
        params = P.clean_rules(rules_raw)
        rules = Rules(**params)
        room = Room(code, rules)
        self.rooms[code] = room
        self._created[code] = time.time()
        return room

    def get(self, code: str) -> Optional[Room]:
        room = self.rooms.get(code)
        if room is None:
            return None
        if self._is_empty(room) and time.time() - self._created.get(code, 0) > EMPTY_TTL:
            del self.rooms[code]
            self._created.pop(code, None)
            return None
        return room

    def drop(self, code: str) -> None:
        self.rooms.pop(code, None)
        self._created.pop(code, None)

    def stats(self) -> dict:
        return {"rooms": len(self.rooms),
                "playing": sum(1 for r in self.rooms.values() if r.game is not None),
                "seats": sum(r.seated_count() for r in self.rooms.values())}
