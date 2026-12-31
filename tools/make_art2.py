"""牌面贴图 v2：仿实体麻将牌（立体倒角 + 投影 + 暖白渐变），输出到 client/assets/tiles/。
编号：0-8 万1-9，9-17 筒1-9，18-26 条1-9，back.png 牌背。
"""
from pathlib import Path
from PIL import Image, ImageDraw, ImageFont, ImageFilter

OUT = Path(__file__).resolve().parent.parent / 'client' / 'assets' / 'tiles'
W, H, S = 120, 168, 3          # 3 倍超采样后缩小，边缘更细腻
IVORY = (250, 245, 232)
IVORY_LO = (226, 216, 194)
EDGE = (168, 148, 112)
RED = (168, 32, 30)
BLUE = (26, 74, 140)
GREEN = (18, 104, 58)
FONT = None
for f in (r'C:\Windows\Fonts\msyhbd.ttc', r'C:\Windows\Fonts\simhei.ttf'):
    try:
        FONT = ImageFont.truetype(f, 58 * S)
        break
    except OSError:
        pass


def rr(d, box, r, fill=None, outline=None, width=1):
    d.rounded_rectangle(box, r, fill=fill, outline=outline, width=width)


def tile_base(size=(W * S, H * S)):
    w, h = size
    img = Image.new('RGBA', (w + 12 * S, h + 14 * S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    # 投影
    sh = Image.new('RGBA', img.size, (0, 0, 0, 0))
    ImageDraw.Draw(sh).rounded_rectangle((10 * S, 12 * S, 10 * S + w, 12 * S + h), 16 * S,
                                         fill=(0, 0, 0, 90))
    sh = sh.filter(ImageFilter.GaussianBlur(5 * S))
    img.alpha_composite(sh)
    # 牌体：竖向渐变
    body = Image.new('RGBA', (w, h), (0, 0, 0, 0))
    bd = ImageDraw.Draw(body)
    for y in range(h):
        k = y / h
        c = tuple(int(IVORY[i] * (1 - k) + IVORY_LO[i] * k) for i in range(3))
        bd.line([(0, y), (w, y)], fill=c + (255,))
    mask = Image.new('L', (w, h), 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, w - 1, h - 1), 14 * S, fill=255)
    body.putalpha(mask)
    img.alpha_composite(body, (10 * S, 12 * S))
    # 倒角：高光 + 暗边
    d = ImageDraw.Draw(img)
    rr(d, (10 * S + 2 * S, 12 * S + 2 * S, 10 * S + w - 2 * S, 12 * S + h - 2 * S), 13 * S,
       outline=(255, 255, 255, 150), width=2 * S)
    rr(d, (10 * S + 1 * S, 12 * S + 1 * S, 10 * S + w - 1 * S, 12 * S + h - 1 * S), 14 * S,
       outline=EDGE + (255,), width=1 * S)
    return img, d, 10 * S, 12 * S


def draw_num(d, x, y, n, color, size=58, bold=True):
    ch = '一二三四五六七八九'[n - 1]
    if FONT:
        f = FONT if not bold else FONT
        bbox = d.textbbox((0, 0), ch, font=f)
        d.text((x - (bbox[0] + bbox[2]) / 2, y - (bbox[1] + bbox[3]) / 2), ch, font=f, fill=color)
    else:
        d.text((x, y), ch, fill=color, anchor='mm')


def draw_wan(n):
    img, d, ox, oy = tile_base()
    cw, chh = W * S, H * S
    draw_num(d, ox + cw / 2 + 1 * S, oy + chh * 0.34, n, RED)
    f2 = ImageFont.truetype(FONT.path, 44 * S) if FONT else None
    if f2:
        d.text((ox + cw / 2, oy + chh * 0.72), '万', font=f2, fill=RED, anchor='mm')
    return img


LAYOUT = {1: [(0, 0)], 2: [(0, .6), (0, -.6)], 3: [(.6, -.6), (0, 0), (-.6, .6)],
          4: [(.6, .6), (.6, -.6), (-.6, .6), (-.6, -.6)],
          5: [(.6, .6), (.6, -.6), (-.6, .6), (-.6, -.6), (0, 0)],
          6: [(.6, .62), (.6, 0), (.6, -.62), (-.6, .62), (-.6, 0), (-.6, -.62)],
          7: [(.6, .7), (.6, .23), (.6, -.23), (.6, -.7), (-.6, .7), (-.6, .23), (-.6, -.23)],
          8: [(.65, .74), (.65, .25), (.65, -.25), (.65, -.74), (-.65, .74), (-.65, .25), (-.65, -.25), (-.65, -.74)],
          9: [(.62, .68), (.62, 0), (.62, -.68), (0, .68), (0, 0), (0, -.68), (-.62, .68), (-.62, 0), (-.62, -.68)]}


def draw_tong(n):
    img, d, ox, oy = tile_base()
    cw, chh = W * S, H * S
    span, r = 34 * S, 9 * S
    pts = [(x * span + ox + cw / 2, y * span + oy + chh / 2) for x, y in LAYOUT[n]]
    for (x, y) in pts:                       # 外阴影
        d.ellipse((x - r, y - r + 1.5 * S, x + r, y + r + 1.5 * S), fill=(0, 0, 0, 40))
    for (x, y) in pts:
        d.ellipse((x - r, y - r, x + r, y + r), fill=BLUE)
        d.ellipse((x - r * .55, y - r * .55, x + r * .55, y + r * .55), fill=(247, 243, 233))
        d.ellipse((x - r * .3, y - r * .3, x + r * .3, y + r * .3), fill=BLUE)
    return img


def draw_tiao(n):
    img, d, ox, oy = tile_base()
    cw, chh = W * S, H * S
    span = 32 * S
    bw, bh = 7 * S, 30 * S
    for x, y in LAYOUT[n]:
        cx, cy = x * span + ox + cw / 2, y * span + oy + chh / 2
        d.rounded_rectangle((cx - bw, cy - bh / 2 + 2 * S, cx + bw, cy + bh / 2 + 2 * S), 4 * S, fill=(0, 0, 0, 35))
        d.rounded_rectangle((cx - bw, cy - bh / 2, cx + bw, cy + bh / 2), 4 * S, fill=GREEN)
        d.line((cx, cy - bh / 2 + 4 * S, cx, cy + bh / 2 - 4 * S), fill=(8, 70, 40), width=2 * S)
    return img


def draw_back():
    img, d, ox, oy = tile_base()
    cw, chh = W * S, H * S
    d.rounded_rectangle((ox + 7 * S, oy + 7 * S, ox + cw - 7 * S, oy + chh - 7 * S), 8 * S,
                        fill=(24, 78, 58), outline=(198, 160, 84), width=3 * S)
    if FONT:
        f = ImageFont.truetype(FONT.path, 54 * S)
        d.text((ox + cw / 2, oy + chh / 2), '中', font=f, fill=(214, 178, 96), anchor='mm')
    return img


def main():
    OUT.mkdir(parents=True, exist_ok=True)
    for i in range(27):
        n = i % 9 + 1
        img = draw_wan(n) if i < 9 else draw_tong(n) if i < 18 else draw_tiao(n)
        img = img.resize((img.width // S, img.height // S), Image.LANCZOS)
        img.save(OUT / f'{i}.png')
    draw_back().resize((W + 12, H + 14), Image.LANCZOS).save(OUT / 'back.png')
    print(f'{len(list(OUT.glob("*.png")))} files -> {OUT}')


if __name__ == '__main__':
    main()
