"""生成 Android 各密度启动图标（无需外部素材）。"""
from pathlib import Path

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
RES = ROOT / "android" / "res"
SIZES = {"mdpi": 48, "hdpi": 72, "xhdpi": 96, "xxhdpi": 144, "xxxhdpi": 192}


def draw_icon(size: int) -> Image.Image:
    img = Image.new("RGBA", (size, size), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    pad = max(1, size // 16)
    r = size // 5
    d.rounded_rectangle([pad, pad, size - pad, size - pad], radius=r,
                        fill=(11, 50, 39, 255))
    inner = pad + max(1, size // 12)
    d.rounded_rectangle([inner, inner, size - inner, size - inner], radius=max(2, r - size // 12),
                        fill=(247, 243, 226, 255))
    red = (166, 38, 34, 255)
    u = size / 16.0

    def box(x0, y0, x1, y1):
        d.rectangle([x0 * u, y0 * u, x1 * u, y1 * u], fill=red)

    # 中：竖 + 左右两框
    box(7.1, 4.2, 8.9, 11.8)
    box(4.6, 5.4, 7.1, 6.9)
    box(8.9, 5.4, 11.4, 6.9)
    box(4.6, 9.1, 7.1, 10.6)
    box(8.9, 9.1, 11.4, 10.6)
    box(4.6, 5.4, 6.0, 10.6)
    box(10.0, 5.4, 11.4, 10.6)
    return img


def main() -> None:
    for density, size in SIZES.items():
        folder = RES / f"mipmap-{density}"
        folder.mkdir(parents=True, exist_ok=True)
        draw_icon(size).save(folder / "ic_launcher.png")
        print(f"mipmap-{density}/ic_launcher.png {size}x{size}")
    big = ROOT / "android" / "icon-512.png"
    draw_icon(512).save(big)
    print("icon-512.png")


if __name__ == "__main__":
    main()
