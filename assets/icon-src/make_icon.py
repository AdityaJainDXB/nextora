"""NEXTORA app icon, drawn on Apple's iOS/iPadOS 27 App Icon Template grid (1024pt, full bleed;
the system applies the rounded mask). Layers back-to-front like the template: background,
sun (Desert Clay), doorway arch (Paper), with a soft glass highlight. Re-run to regenerate every size."""
from PIL import Image, ImageDraw, ImageFilter
import os
S = 4096  # draw at 4x, downsample for smooth edges
INK, NIGHT, PAPER, CLAY, CLAY_HI = (22, 35, 63), (14, 20, 34), (247, 245, 240), (180, 83, 42), (232, 140, 92)
OUT = os.path.join(os.path.dirname(__file__), '..')

def grad(size, top, bottom):
    g = Image.new('RGB', (1, 256))
    for y in range(256):
        t = y / 255
        g.putpixel((0, y), tuple(round(top[i] * (1 - t) + bottom[i] * t) for i in range(3)))
    return g.resize(size)

def artwork(size=S, bg=True):
    u = size / 1024
    im = grad((size, size), (34, 52, 92), NIGHT).convert('RGBA') if bg else Image.new('RGBA', (size, size), (0, 0, 0, 0))
    # Sun: clay disc on the template's upper keyline, with a lighter top edge.
    sun = Image.new('RGBA', (size, size), (0, 0, 0, 0)); d = ImageDraw.Draw(sun)
    cx, cy, r = 512 * u, 430 * u, 205 * u
    d.ellipse((cx - r, cy - r, cx + r, cy + r), fill=CLAY + (255,))
    hi = grad((int(2 * r), int(2 * r)), CLAY_HI, CLAY).convert('RGBA')
    mask = Image.new('L', hi.size, 0); ImageDraw.Draw(mask).ellipse((0, 0, hi.size[0] - 1, hi.size[1] - 1), fill=255)
    sun.paste(hi, (int(cx - r), int(cy - r)), mask)
    im = Image.alpha_composite(im, sun)
    # Doorway: paper arch rising from the bottom keyline, overlapping the sun.
    door = Image.new('RGBA', (size, size), (0, 0, 0, 0)); d = ImageDraw.Draw(door)
    w, top, bottom = 300 * u, 470 * u, 845 * u
    x0, x1 = 512 * u - w / 2, 512 * u + w / 2
    d.rectangle((x0, top + w / 2, x1, bottom), fill=PAPER + (255,))
    d.ellipse((x0, top, x1, top + w), fill=PAPER + (255,))
    # Inner door: ink, so it reads as an open doorway.
    iw = 150 * u; ix0, ix1 = 512 * u - iw / 2, 512 * u + iw / 2; itop = 590 * u
    d.rectangle((ix0, itop + iw / 2, ix1, bottom), fill=INK + (255,))
    d.ellipse((ix0, itop, ix1, itop + iw), fill=INK + (255,))
    shadow = door.split()[3].filter(ImageFilter.GaussianBlur(28 * u))
    sh = Image.new('RGBA', (size, size), (0, 0, 0, 0)); sh.putalpha(shadow.point(lambda a: a * 0.35))
    im = Image.alpha_composite(im, sh.transform(sh.size, Image.AFFINE, (1, 0, 0, 0, 1, -18 * u)))
    im = Image.alpha_composite(im, door)
    # Ground line: a thin clay horizon either side of the door.
    g = ImageDraw.Draw(im)
    g.rounded_rectangle((210 * u, bottom - 8 * u, 814 * u, bottom + 8 * u), radius=8 * u, fill=CLAY_HI + (230,))
    if bg:  # Liquid Glass sheen across the top, as Icon Composer adds.
        sheen = grad((size, size // 2), (255, 255, 255), (34, 52, 92)).convert('L').point(lambda v: int(max(0, v - 34) * 0.10))
        layer = Image.new('RGBA', (size, size // 2), (255, 255, 255, 0)); layer.putalpha(sheen)
        top_half = Image.new('RGBA', (size, size), (0, 0, 0, 0)); top_half.paste(layer, (0, 0))
        im = Image.alpha_composite(im, top_half)
    return im

full = artwork()
full.convert('RGB').resize((1024, 1024), Image.LANCZOS).save(f'{OUT}/icon.png')
full.resize((48, 48), Image.LANCZOS).save(f'{OUT}/favicon.png')
# Android adaptive icon: art inside the 66% safe zone, background as its own layer.
fg = artwork(bg=False).resize((int(512 * 0.66), int(512 * 0.66)), Image.LANCZOS)
canvas = Image.new('RGBA', (512, 512), (0, 0, 0, 0)); canvas.paste(fg, ((512 - fg.size[0]) // 2, (512 - fg.size[1]) // 2), fg)
canvas.save(f'{OUT}/android-icon-foreground.png')
grad((512, 512), (34, 52, 92), NIGHT).save(f'{OUT}/android-icon-background.png')
mono = Image.new('RGBA', (512, 512), (0, 0, 0, 0)); mono.putalpha(canvas.split()[3]); mono = Image.merge('RGBA', (*[Image.new('L', (512, 512), 255)] * 3, canvas.split()[3]))
mono.save(f'{OUT}/android-icon-monochrome.png')
print('icons written')
