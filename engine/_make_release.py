# -*- coding: utf-8 -*-
"""打发布包：目录 + exe + 使用说明.txt + zip。版本号改这里。"""
import shutil
import sys
import zipfile
from pathlib import Path

ROOT = Path(r"D:\develop\澧县狂欢麻将")
RELEASE = ROOT / "release"
EXE_SRC = ROOT / "engine" / "dist" / "LixianMahjong.exe"

OLD_VER = "v0.9.11"
NEW_VER = "v0.9.12"

OLD = RELEASE / f"澧县狂欢麻将-测试版-{OLD_VER}"
NEW = RELEASE / f"澧县狂欢麻将-测试版-{NEW_VER}"
EXE_DST = NEW / f"澧县狂欢麻将-测试版-{NEW_VER}.exe"
ZIP = RELEASE / f"澧县狂欢麻将-测试版-{NEW_VER}.zip"

NEW.mkdir(parents=True, exist_ok=True)
shutil.copy2(EXE_SRC, EXE_DST)

readme = (OLD / "使用说明.txt").read_text(encoding="utf-8-sig")
readme = readme.replace(f"单机试玩 {OLD_VER}", f"单机试玩 {NEW_VER}")
readme = readme.replace(f"测试版-{OLD_VER}.exe", f"测试版-{NEW_VER}.exe")
readme = readme.replace(
    "4. 另外三家是机器人：只会自己摸打、永远点「过」，不会吃碰杠胡你的牌。",
    "4. 另外三家是机器人：会自己吃/碰/杠/胡你的牌，摸到什么打什么（方便你专门喂牌测试）；"
    "三家手牌默认摊开显示。",
)
# 日志位置：原来写的是 %TEMP%
readme = readme.replace(
    "每局结束自动把日志存到 %TEMP%\\lixian_mahjong_log.txt",
    "每局结束自动把日志存到 exe 同目录的 mahjong-log-latest.txt",
)
readme = readme.replace(
    "- 番型识别只做了基础几项（清一色、将一色、门清等），其他番型陆续补",
    "- 番型识别：清一色、将一色、大对胡、七小对、豪华七小对、嘉豪、全求人、杠上花、海底、门清",
)
readme = readme.replace(
    "\n- v0.9.11：",
    "\n- v0.9.12：亮牌认领按档位生效（自己胡挡住别人胡、自己能杠就挡掉别人的杠/碰/吃、碰优先于吃）；"
    "起手胡自动结算、成立几个番型就结几次；全求人自摸也算；门清必须自摸才算；"
    "修了一炮多响会凭空多出一张牌的 bug"
    "\n- v0.9.11：",
)
(NEW / "使用说明.txt").write_text(readme, encoding="utf-8-sig")
print(readme[:400])

if ZIP.exists():
    ZIP.unlink()
with zipfile.ZipFile(ZIP, "w", zipfile.ZIP_DEFLATED) as z:
    for f in sorted(NEW.iterdir()):
        z.write(f, arcname=f"{NEW.name}/{f.name}")

print("exe  ", EXE_DST.stat().st_size // 1024 // 1024, "MB")
print("zip  ", round(ZIP.stat().st_size / 1024 / 1024, 2), "MB")
print(NEW)
print(ZIP)
