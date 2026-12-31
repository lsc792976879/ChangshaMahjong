# -*- coding: utf-8 -*-
"""生成牌桌绒布纹理与牌背材质图（程序化，无外部依赖）。"""
import math, random
from PIL import Image, ImageDraw, ImageFilter

random.seed(7)
W, H = 512, 512

# ---------- 绒布桌面 ----------
base = Image.new('RGB', (W, H), (24, 76, 60))
px = base.load()
for y in range(H):
    for x in range(W):
        dx, dy = (x - W / 2) / (W / 2), (y - H / 2) / (H / 2)
        d = math.sqrt(dx * dx + dy * dy)
        v = max(0.35, 1.0 - 0.55 * d)
        n = random.randint(-6, 6)
        px[x, y] = (int(24 * v + 12), int(76 * v + 20), int(60 * v + 16 + n))
base = base.filter(ImageFilter.GaussianBlur(0.6))
d = ImageDraw.Draw(base, 'RGBA')
# 织纹
for i in range(0, H, 4):
    d.line([(0, i), (W, i)], fill=(255, 255, 255, 6))
for i in range(0, W, 4):
    d.line([(i, 0), (i, H)], fill=(0, 0, 0, 8))
# 暗角
vig = Image.new('L', (W, H), 0)
dv = ImageDraw.Draw(vig)
for r in range(W // 2, 0, -4):
    a = int(120 * (1 - r / (W / 2)) ** 1.6)
    dv.ellipse([W / 2 - r, H / 2 - r * 0.9, W / 2 + r, H / 2 + r * 0.9], outline=a, width=8)
base.save(r'client\assets\table\felt.png')

# ---------- 牌背材质 ----------
TW, TH = 60, 84
back = Image.new('RGBA', (TW, TH), (0, 0, 0, 0))
bd = ImageDraw.Draw(back)
for y in range(TH):
    t = y / TH
    r = int(58 - 26 * t); g = int(150 - 70 * t); b = int(112 - 50 * t)
    bd.line([(0, y), (TW, y)], fill=(r, g, b, 255))
bd.rounded_rectangle([0, 0, TW - 1, TH - 1], 6, outline=(214, 186, 112, 255), width=2)
bd.rounded_rectangle([4, 4, TW - 5, TH - 5], 4, outline=(246, 226, 160, 120), width=1)
# 中央菱形花纹
cx, cy = TW / 2, TH / 2
bd.polygon([(cx, cy - 20), (cx + 14, cy), (cx, cy + 20), (cx - 14, cy)],
           outline=(232, 208, 140, 190), width=2)
bd.polygon([(cx, cy - 11), (cx + 8, cy), (cx, cy + 11), (cx - 8, cy)],
           outline=(232, 208, 140, 110), width=1)
# 高光
hl = Image.new('RGBA', (TW, TH), (0, 0, 0, 0))
hd = ImageDraw.Draw(hl)
hd.rounded_rectangle([2, 2, TW - 3, 26], 5, fill=(255, 255, 255, 26))
back = Image.alpha_composite(back, hl.filter(ImageFilter.GaussianBlur(3)))
back.save(r'client\assets\table\back.png')
print('felt.png back.png ok')
