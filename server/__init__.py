"""澧县狂欢麻将 联机服务端包。

把单机引擎目录（engine/）加进 sys.path，服务端直接复用同一套规则代码。
"""

import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENGINE = ROOT / "engine"
if str(ENGINE) not in sys.path:
    sys.path.insert(0, str(ENGINE))

__all__ = ["ROOT", "ENGINE"]
