"""长跑压力测试：把不变量测试放大到几千局，外加不同规则组合。

用法：
    python _soak.py            # 默认 800 局/配置
    python _soak.py 3000       # 指定每配置局数
"""

from __future__ import annotations

import sys

import table
import test_invariants as inv


def main() -> int:
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 800
    configs = [
        ("默认", table.Rules()),
        ("兴加/4鸟/封顶28", table.Rules(mode="add", cap=28, birds=4)),
        ("门清要258将", table.Rules(yao_jiang=True)),
        ("小胡必须自摸", table.Rules(self_draw_only=True)),
        ("3人", table.Rules(seats=3)),
        ("2人+杠4张", table.Rules(seats=2, gang_reveal=4)),
        ("3人+兴加+要258", table.Rules(seats=3, mode="add", cap=28, yao_jiang=True)),
        ("无封顶/4鸟", table.Rules(birds=4, cap=None)),
    ]
    total = 0
    for i, (name, rules) in enumerate(configs):
        for seed in range(1, n + 1):
            bad = inv.play(seed * 31 + i, rules)
            total += 1
            if bad:
                print(f"FAIL [{name}] seed={seed * 31 + i}")
                for line in bad[:4]:
                    print(line[:1800])
                return 1
    print(f"SOAK_OK {total} games")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
