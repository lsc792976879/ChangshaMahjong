"""生成麻将牌面贴图（27 张 + 牌背），输出到 client/assets/tiles/。

牌面为矢量风：象牙底、圆角、描边；万=汉字，筒=圆点，条=竹节。
用法：python tools/make_art.py
"""

from __future__ import annotations

import os

from PIL import Image, ImageDraw, ImageFont

W, H = 120, 168          # 2.5x 于 CSS 显示尺寸（48x67）
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "client", "assets", "tiles")

FACE = (251, 243, 221)
EDGE = (214, 196, 160)
RED = (176, 34, 34)
BLUE = (28, 74, 150)
GREEN = (20, 110, 60)

NUM_CN = "一二三四五六七八九"

# 筒/条的排布（列, 行），坐标范围 -1..1
LAYOUT = {
    1: [(0, 0)],
    2: [(0, -0.6), (0, 0.6)],
    3: [(-0.7, -0.7), (0, 0), (0.7, 0.7)],
    4: [(-0.6, -0.6), (0.6, -0.6), (-0.6, 0.6), (0.6, 0.6)],
    5: [(-0.6, -0.6), (0.6, -0.6), (0, 0), (-0.6, 0.6), (0.6, 0.6)],
    6: [(-0.6, -0.7), (0.6, -0.7), (-0.6, 0), (0.6, 0), (-0.6, 0.7), (0.6, 0.7)],
    7: [(-0.75, -0.75), (0, -0.75), (0.75, -0.75), (-0.55, 0.05), (0.55, 0.05), (-0.55, 0.8), (0.55, 0.8)],
    8: [(-0.6, -0.8), (0.6, -0.8), (-0.6, -0.27), (0.6, -0.27), (-0.6, 0.27), (0.6, 0.27), (-0.6, 0.8), (0.6, 0.8)],
    9: [(-0.7, -0.7), (0, -0.7), (0.7, -0.7), (-0.7, 0), (0, 0), (0.7, 0), (-0.7, 0.7), (0, 0.7), (0.7, 0.7)],
}


def font(size: int) -> ImageFont.FreeTypeFont:
    for name in ("msyhbd.ttc", "msyh.ttc", "simhei.ttf", "simsun.ttc"):
        path = os.path.join(os.environ.get("WINDIR", r"C:\Windows"), "Fonts", name)
        if os.path.exists(path):
            try:
                return ImageFont.truetype(path, size)
            except Exception:
                continue
    return ImageFont.load_default()


def base() -> tuple[Image.Image, ImageDraw.ImageDraw]:
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([1, 1, W - 2, H - 2], radius=14, fill=FACE, outline=EDGE, width=3)
    # 顶部高光，做出一点厚度
    d.rounded_rectangle([6, 5, W - 6, 14], radius=6, fill=(255, 252, 240))
    d.line([(8, H - 8), (W - 8, H - 8)], fill=(228, 214, 184), width=2)
    return img, d


def wan(n: int) -> Image.Image:
    img, d = base()
    f_big = font(62)
    f_mid = font(58)
    ch = NUM_CN[n - 1]
    d.text((W / 2, 58), ch, font=f_big, fill=RED, anchor="mm")
    d.text((W / 2, 118), "万", font=f_mid, fill=RED, anchor="mm")
    return img


def dot(cx: float, cy: float, r: float, img: Image.Image, d: ImageDraw.ImageDraw, color) -> None:
    d.ellipse([cx - r, cy - r, cx + r, cy + r], fill=color)
    d.ellipse([cx - r * 0.45, cy - r * 0.45, cx + r * 0.45, cy + r * 0.45], fill=FACE)


def tong(n: int) -> Image.Image:
    img, d = base()
    pts = LAYOUT[n]
    span = 56
    r = 15 if n <= 4 else 12 if n <= 6 else 10
    for fx, fy in pts:
        dot(W / 2 + fx * span, H / 2 + fy * span * 1.02, r, img, d, BLUE)
    return img


def tiao(n: int) -> Image.Image:
    img, d = base()
    pts = LAYOUT[n]
    span = 56
    bw = 9 if n <= 3 else 7 if n <= 6 else 6
    bh = 34 if n <= 3 else 28 if n <= 6 else 24
    for fx, fy in pts:
        cx = W / 2 + fx * span
        cy = H / 2 + fy * span * 1.02
        d.rounded_rectangle([cx - bw / 2, cy - bh / 2, cx + bw / 2, cy + bh / 2], radius=bw / 2, fill=GREEN)
        d.line([(cx - bw / 2 + 1, cy - bh / 6), (cx + bw / 2 - 1, cy - bh / 6)], fill=(150, 214, 170), width=1)
        d.line([(cx - bw / 2 + 1, cy + bh / 6), (cx + bw / 2 - 1, cy + bh / 6)], fill=(150, 214, 170), width=1)
    return img


def back() -> Image.Image:
    img = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    d.rounded_rectangle([1, 1, W - 2, H - 2], radius=14, fill=(18, 68, 58), outline=(160, 132, 74), width=3)
    d.rounded_rectangle([9, 9, W - 10, H - 10], radius=10, outline=(120, 160, 140), width=1)
    d.ellipse([W / 2 - 26, H / 2 - 26, W / 2 + 26, H / 2 + 26], fill=(150, 32, 32))
    d.text((W / 2, H / 2), "中", font=font(38), fill=(255, 235, 200), anchor="mm")
    return img


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    for i in range(9):
        wan(i + 1).save(os.path.join(OUT, f"{i}.png"))
        tong(i + 1).save(os.path.join(OUT, f"{i + 9}.png"))
        tiao(i + 1).save(os.path.join(OUT, f"{i + 18}.png"))
    back().save(os.path.join(OUT, "back.png"))
    # 牌河底色（深色绒布）
    felt = Image.new("RGB", (64, 64), (16, 58, 48))
    fd = ImageDraw.Draw(felt)
    for y in range(0, 64, 4):
        fd.line([(0, y), (64, y)], fill=(18, 62, 52))
    felt.save(os.path.join(OUT, "felt.png"))
    files = sorted(os.listdir(OUT))
    print(f"{len(files)} files -> {OUT}")
    print(", ".join(f"{f}:{os.path.getsize(os.path.join(OUT, f))}" for f in files[:4]), "...")


if __name__ == "__main__":
    main()
