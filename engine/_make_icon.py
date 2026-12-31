from PIL import Image, ImageDraw, ImageFont

S = 512
img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
d = ImageDraw.Draw(img)
d.rounded_rectangle([26, 26, S - 26, S - 26], radius=64,
                    fill=(246, 241, 226, 255), outline=(24, 78, 60, 255), width=14)
inner = [70, 70, S - 70, S - 70]
d.rounded_rectangle(inner, radius=40, outline=(24, 78, 60, 255), width=6)

font = ImageFont.truetype("C:/Windows/Fonts/msyhbd.ttc", 300)
txt = "中"
box = d.textbbox((0, 0), txt, font=font)
w, h = box[2] - box[0], box[3] - box[1]
d.text(((S - w) / 2 - box[0], (S - h) / 2 - box[1]), txt, font=font, fill=(176, 38, 38, 255))

img.save("icon.ico", sizes=[(256, 256), (128, 128), (64, 64), (48, 48), (32, 32), (16, 16)])
img.resize((256, 256), Image.LANCZOS).save("icon.png")
print("icon ok")
