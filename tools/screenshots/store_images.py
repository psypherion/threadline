"""Builds the Chrome Web Store images from the documentation screenshots.

    python3 tools/screenshots/store_images.py

Writes store/screenshots/*.png (1280x800) and store/promo-small-440x280.png.
"""
import pathlib

from PIL import Image, ImageDraw, ImageFilter, ImageFont

ROOT = pathlib.Path(__file__).resolve().parents[2]
SHOTS = ROOT / "docs" / "assets" / "shots"
OUT = ROOT / "store"
(OUT / "screenshots").mkdir(parents=True, exist_ok=True)
ICON = ROOT / "extension" / "icons" / "icon128.png"

FONT_DIR = pathlib.Path("/usr/share/fonts/opentype/inter")


def font(weight, size):
    for name in (f"Inter-{weight}.otf", "Inter-Regular.otf"):
        p = FONT_DIR / name
        if p.exists():
            return ImageFont.truetype(str(p), size)
    return ImageFont.load_default()


def backdrop(w, h):
    """Dark purple with soft lavender glows, matching the extension's theme."""
    base = Image.new("RGB", (w, h), (14, 11, 18))
    glow = Image.new("RGB", (w, h), (0, 0, 0))
    d = ImageDraw.Draw(glow)
    d.ellipse((-w * 0.2, -h * 0.5, w * 0.5, h * 0.6), fill=(120, 80, 190))
    d.ellipse((w * 0.6, h * 0.3, w * 1.3, h * 1.4), fill=(90, 60, 160))
    glow = glow.filter(ImageFilter.GaussianBlur(160))
    return Image.blend(base, glow, 0.55)


def rounded(img, r):
    mask = Image.new("L", img.size, 0)
    ImageDraw.Draw(mask).rounded_rectangle((0, 0, img.width - 1, img.height - 1), r, fill=255)
    out = img.convert("RGBA")
    out.putalpha(mask)
    return out


def card(canvas, img, xy, radius=16):
    x, y = xy
    shadow = Image.new("RGBA", (img.width + 80, img.height + 80), (0, 0, 0, 0))
    ImageDraw.Draw(shadow).rounded_rectangle((40, 50, img.width + 40, img.height + 40), radius, fill=(0, 0, 0, 150))
    canvas.alpha_composite(shadow.filter(ImageFilter.GaussianBlur(22)), (x - 40, y - 40))
    canvas.alpha_composite(rounded(img, radius), (x, y))


def caption(d, title, sub, y=34):
    d.text((640, y), title, font=font("Bold", 40), fill=(243, 236, 251), anchor="ma")
    d.text((640, y + 54), sub, font=font("Regular", 21), fill=(201, 188, 222), anchor="ma")


def screen(name, title, sub, crop=None):
    W, H = 1280, 800
    c = backdrop(W, H).convert("RGBA")
    d = ImageDraw.Draw(c)
    caption(d, title, sub)
    shot = Image.open(SHOTS / f"{name}.png").convert("RGB")
    if crop:
        shot = shot.crop(crop)
    top = 130
    scale = min((W - 120) / shot.width, (H - top - 30) / shot.height)
    shot = shot.resize((round(shot.width * scale), round(shot.height * scale)), Image.LANCZOS)
    card(c, shot, ((W - shot.width) // 2, top))
    return c.convert("RGB")


def popup_screen():
    W, H = 1280, 800
    c = backdrop(W, H).convert("RGBA")
    d = ImageDraw.Draw(c)
    pop = Image.open(SHOTS / "popup.png").convert("RGB")
    pop = pop.crop((0, 0, pop.width, 700))
    scale = (H - 80) / pop.height
    pop = pop.resize((round(pop.width * scale), round(pop.height * scale)), Image.LANCZOS)
    card(c, pop, (W - pop.width - 120, 40))
    icon = Image.open(ICON).convert("RGBA").resize((96, 96), Image.LANCZOS)
    c.alpha_composite(icon, (110, 190))
    d.text((110, 312), "Threadline", font=font("Bold", 64), fill=(243, 236, 251))
    d.text((112, 392), "A Claude toolkit 4 U", font=font("SemiBold", 30), fill=(196, 155, 240))
    lines = ["Everything in one place:", "modes, Research, Continue,", "forking, export, navigation", "and pixel cats.", "", "Free and open source."]
    for i, line in enumerate(lines):
        d.text((112, 462 + i * 36), line, font=font("Regular", 25), fill=(214, 206, 228))
    return c.convert("RGB")


def promo_small():
    W, H = 440, 280
    c = backdrop(W, H).convert("RGBA")
    d = ImageDraw.Draw(c)
    icon = Image.open(ICON).convert("RGBA").resize((84, 84), Image.LANCZOS)
    c.alpha_composite(icon, ((W - 84) // 2, 42))
    d.text((W // 2, 146), "Threadline", font=font("Bold", 40), fill=(243, 236, 251), anchor="ma")
    d.text((W // 2, 200), "A Claude toolkit 4 U", font=font("SemiBold", 20), fill=(196, 155, 240), anchor="ma")
    return c.convert("RGB")


def main():
    items = [
        ("1-modes", screen("modes", "Answer the way you want", "One click for Concise, Explanatory, Keep going, Code only, Plan first or your own modes", crop=(170, 380, 1280, 800))),
        ("2-research", screen("research", "Research mode for literature reviews", "Pick years, fields, venues and databases; a full review protocol goes with your question", crop=(560, 60, 1280, 800))),
        ("3-pets", screen("pets", "Pixel cats that keep you company", "They nap, chase your cursor, chat in meows, and tell you facts about your chat", crop=(0, 430, 760, 800))),
        ("4-popup", popup_screen()),
        ("5-visit", screen("visit", "Your task is done, master", "When a long reply finishes, a notification and your cats find you on any tab", crop=(560, 340, 1280, 800))),
    ]
    for name, img in items:
        img.save(OUT / "screenshots" / f"{name}.png", optimize=True)
        print("saved", name, img.size)
    promo_small().save(OUT / "promo-small-440x280.png", optimize=True)
    print("saved promo")


if __name__ == "__main__":
    main()
