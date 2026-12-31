# -*- coding: utf-8 -*-
"""尽力恢复被 GBK/UTF-8 往返写坏的源码：把乱码按 cp936 编回字节，再按 utf-8 解。
遇到无法还原的 '?' 就保留占位，供人工按上下文补齐。"""
import sys

path = sys.argv[1]
raw = open(path, encoding="utf-8", errors="replace").read()

def fix_segment(seg: str) -> str:
    try:
        return seg.encode("cp936").decode("utf-8")
    except (UnicodeEncodeError, UnicodeDecodeError):
        # 逐字符尝试，能还原的还原，不能的原样保留
        out = []
        for ch in seg:
            try:
                out.append(ch.encode("cp936").decode("utf-8"))
            except Exception:
                out.append(ch)
        return "".join(out)

lines = raw.split("\n")
fixed = []
lost = 0
for ln in lines:
    parts = ln.split("?")
    parts = [fix_segment(p) for p in parts]
    merged = "?".join(parts)
    lost += ln.count("?")
    fixed.append(merged)

open(path, "w", encoding="utf-8", newline="\n").write("\n".join(fixed))
print(f"lines={len(lines)} question_marks={lost}")
