"""把牌面合成立体牌贴图（和局内 3D 牌一个观感：象牙面 + 彩色牌身 + 投影）。

输出：client/assets/skins/default/sprites/<t>.png（0-26）+ back.png
用法：python tools/make_tile_sprites.py
"""
from __future__ import annotations

import os
from PIL import Image, ImageDraw, ImageFilter

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "client", "assets", "skins", "default", "tiles")
OUT = os.path.join(ROOT, "client", "assets", "skins", "default", "sprites")

W, H = 96, 128          # 成品尺寸
PAD = 8                 # 画布留白（给投影）
FACE_W, FACE_H = 68, 94 # 牌面大小
SIDE = 7                # 牌身厚度
BODY = (47, 128, 96)    # 翠绿牌身
BODY_DARK = (26, 82, 61)
IVORY = (253, 247, 227)


def rounded(size, radius, color):
    im = Image.new("RGBA", size, (0, 0, 0, 0))
    d = ImageDraw.Draw(im)
    d.rounded_rectangle([0, 0, size[0] - 1, size[1] - 1], radius=radius, fill=color)
    return im


def build(tile_id: int) -> Image.Image:
    canvas = Image.new("RGBA", (W, H), (0, 0, 0, 0))
    x = (W - FACE_W) // 2
    y = (H - FACE_H) // 2 - 2

    # 投影
    shadow = rounded((FACE_W + 4, FACE_H + 4), 10, (0, 0, 0, 120))
    shadow = shadow.filter(ImageFilter.GaussianBlur(5))
    canvas.alpha_composite(shadow, (x - 1, y + 7))

    # 牌身（比牌面低 7px，右移 3px，形成厚度）
    body = rounded((FACE_W, FACE_H), 9, BODY)
    bd = ImageDraw.Draw(body)
    bd.rounded_rectangle([0, 0, FACE_W - 1, FACE_H - 1], radius=9, outline=BODY_DARK, width=2)
    canvas.alpha_composite(body, (x + 3, y + SIDE))

    # 牌身侧面高光
    hi = Image.new("RGBA", (FACE_W, SIDE + 2), (255, 255, 255, 0))
    hd = ImageDraw.Draw(hi)
    hd.line([(0, SIDE), (FACE_W, SIDE)], fill=(255, 255, 255, 60), width=1)
    canvas.alpha_composite(hi, (x + 3, y + FACE_H - 2))

    # 象牙牌面
    if tile_id < 0:
        face = rounded((FACE_W, FACE_H), 9, BODY)
        fd = ImageDraw.Draw(face)
        fd.rounded_rectangle([3, 3, FACE_W - 4, FACE_H - 4], radius=7, fill=BODY, outline=(217, 192, 122), width=2)
        fd.rounded_rectangle([10, 12, FACE_W - 11, FACE_H - 13], radius=6, outline=(233, 214, 160), width=1)
    else:
        face = rounded((FACE_W, FACE_H), 9, IVORY)
        fd = ImageDraw.Draw(face)
        fd.rounded_rectangle([0, 0, FACE_W - 1, FACE_H - 1], radius=9, outline=(196, 178, 138), width=2)
        src = Image.open(os.path.join(SRC, f"{tile_id}.png")).convert("RGBA")
        src = src.resize((FACE_W - 8, FACE_H - 8), Image.LANCZOS)
        face.alpha_composite(src, (4, 4))
    canvas.alpha_composite(face, (x, y))
    return canvas


def main() -> None:
    os.makedirs(OUT, exist_ok=True)
    for t in range(27):
        build(t).save(os.path.join(OUT, f"{t}.png"))
    build(-1).save(os.path.join(OUT, "back.png"))
    print(f"sprites -> {OUT}")


if __name__ == "__main__":
    main()
