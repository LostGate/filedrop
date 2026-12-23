"""Bütün simgeleri üretir: python logo/make_icons.py (proje kökünden, Pillow gerekir).
48 px ve altı düz, üstü kabartmalı. Kaynaklar: logo.png (logo.blend çıktısı) ve ui/icon.svg ile aynı çizim olan logo-duz.png."""
import glob, io, struct
from PIL import Image, ImageDraw

L = Image.LANCZOS
soft = Image.open("logo/logo.png").convert("RGB")
flat = Image.open("logo/logo-duz.png").convert("RGB")
mask = Image.new("L", (2048, 2048))
ImageDraw.Draw(mask).rounded_rectangle((0, 0, 2047, 2047), 460, fill=255)
mask = mask.resize((1024, 1024), L)


def icon(n):
    im = (flat if n <= 48 else soft).convert("RGBA")
    im.putalpha(mask)
    return im.resize((n, n), L)


for n in (180, 512):  # köşeleri iPhone kendisi yuvarlar
    soft.resize((n, n), L).save(f"ui/icon-{n}.png")
for f in glob.glob("src-tauri/icons/*.png"):
    icon(Image.open(f).width).save(f)
icon(1024).save("src-tauri/icons/icon.icns")

# Tauri tepsi simgesi için ilk katmanı alır, o yüzden 32 px başta.
layers = []
for n in (32, 16, 24, 48, 64, 256):
    b = io.BytesIO()
    icon(n).save(b, "PNG")
    layers.append((n, b.getvalue()))
head, body, at = struct.pack("<HHH", 0, 1, len(layers)), b"", 6 + 16 * len(layers)
for n, d in layers:
    head += struct.pack("<BBBBHHII", n % 256, n % 256, 0, 0, 1, 32, len(d), at + len(body))
    body += d
open("src-tauri/icons/icon.ico", "wb").write(head + body)
