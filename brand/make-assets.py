#!/usr/bin/env python3
"""Regenerate the shipped brand assets from the master artwork.

    python3 brand/make-assets.py            # from the repo root; needs Pillow

Inputs:  brand/anchorhat-logo-master.jpeg — the wordmark as delivered, flat black ink plus one
         yellow dot on paper white.
Outputs: apps/web/public/brand/anchorhat-logo.png       wordmark, original ink, transparent
         apps/web/public/brand/anchorhat-logo-light.png wordmark, ink at --text, transparent
         apps/web/public/brand/anchorhat-mark.png       square "A." mark in brass, transparent
         apps/web/public/favicon.svg                    the mark, wrapped for the /favicon.svg path

Background removal treats every pixel as ink composited over white
(observed = fg·a + 255·(1−a)), so alpha comes from the *darkest* channel's distance from white
and the ink color is recovered by un-premultiplying. A plain luminance key would be simpler and
would erase the yellow dot, which is bright.
"""
import base64
import io
import os

from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SRC = os.path.join(ROOT, "brand", "anchorhat-logo-master.jpeg")
PUBLIC = os.path.join(ROOT, "apps", "web", "public")
OUT = os.path.join(PUBLIC, "brand")

# --text in .theme-harbor; every shell renders on the dark ground, so this is the default variant.
LIGHT = (0xED, 0xEA, 0xE0)
# --brand. The mark reads on light *and* dark browser chrome, which neither the ink nor the
# light variant does on its own.
BRASS = (0xC9, 0xA2, 0x27)
WORDMARK_W = 1400


def content_bbox(im, threshold=240):
    px = im.load()
    w, h = im.size
    box = [w, h, -1, -1]
    for y in range(h):
        for x in range(w):
            if min(px[x, y]) < threshold:
                box[0] = min(box[0], x)
                box[1] = min(box[1], y)
                box[2] = max(box[2], x)
                box[3] = max(box[3], y)
    return (box[0], box[1], box[2] + 1, box[3] + 1)


def unmatte(rgb):
    """Drop the white ground, keeping the ink's own color and antialiasing."""
    out = []
    for r, g, b in rgb.getdata():
        a = 255 - min(r, g, b)
        if a <= 2:
            out.append((0, 0, 0, 0))
            continue
        f = 255.0 / a
        out.append((
            max(0, min(255, round((r - 255) * f + 255))),
            max(0, min(255, round((g - 255) * f + 255))),
            max(0, min(255, round((b - 255) * f + 255))),
            a,
        ))
    img = Image.new("RGBA", rgb.size)
    img.putdata(out)
    return img


def recolor(img, rgb, keep=lambda p: False):
    out = [(0, 0, 0, 0) if p[3] == 0 else (p if keep(p) else (*rgb, p[3])) for p in img.getdata()]
    copy = Image.new("RGBA", img.size)
    copy.putdata(out)
    return copy


def trim(img, alpha=40):
    px = img.load()
    xs = [x for x in range(img.width) for y in range(img.height) if px[x, y][3] > alpha]
    ys = [y for y in range(img.height) for x in range(img.width) if px[x, y][3] > alpha]
    return img.crop((min(xs), min(ys), max(xs) + 1, max(ys) + 1))


def build_wordmark():
    im = Image.open(SRC).convert("RGB")
    im = im.crop(content_bbox(im))
    if im.width > WORDMARK_W:
        im = im.resize((WORDMARK_W, round(im.height * WORDMARK_W / im.width)), Image.LANCZOS)
    ink = unmatte(im)

    pad = round(ink.width * 0.01)
    canvas = Image.new("RGBA", (ink.width + pad * 2, ink.height + pad * 2), (0, 0, 0, 0))
    canvas.paste(ink, (pad, pad))
    ink = canvas

    ink.save(os.path.join(OUT, "anchorhat-logo.png"))
    # The dot is brand color, not ink — it keeps its own yellow in the light variant.
    yellow = lambda p: (p[0] > 120 or p[1] > 120) and p[2] < 140 and (p[0] + p[1]) - 2 * p[2] > 60
    recolor(ink, LIGHT, keep=yellow).save(os.path.join(OUT, "anchorhat-logo-light.png"))
    return ink


def build_mark(ink):
    """Square lockup: the wordmark's own "A" plus its dot, echoing the full-stop in "Anchor Hat"."""
    px = ink.load()
    cols = [sum(1 for y in range(ink.height) if px[x, y][3] > 40) for x in range(ink.width)]
    start = next(x for x, n in enumerate(cols) if n)
    end = start
    for x in range(start, ink.width):
        if cols[x]:
            end = x
        elif x - end > 4:  # the A/n sidebearing is narrow — a looser gap swallows the "n"
            break
    a = recolor(trim(ink.crop((start, 0, end + 1, ink.height))), BRASS)

    dot_rgb = next(
        (px[x, y][:3] for x in range(ink.width - 1, 0, -1) for y in range(ink.height)
         if px[x, y][3] > 200 and (px[x, y][0] + px[x, y][1]) - 2 * px[x, y][2] > 60),
        (0xC3, 0xB8, 0x00),
    )
    cap = a.height
    d, gap = round(cap * 0.26), round(cap * 0.10)
    dot = Image.new("RGBA", (d, d), (0, 0, 0, 0))
    ImageDraw.Draw(dot).ellipse((0, 0, d - 1, d - 1), fill=(*dot_rgb, 255))

    cw = a.width + gap + d
    side = round(max(cw, cap) * 1.3)
    sq = Image.new("RGBA", (side, side), (0, 0, 0, 0))
    ox, oy = (side - cw) // 2, (side - cap) // 2
    sq.alpha_composite(a, (ox, oy))
    sq.alpha_composite(dot, (ox + a.width + gap, oy + cap - d))
    sq = sq.resize((512, 512), Image.LANCZOS)
    sq.save(os.path.join(OUT, "anchorhat-mark.png"))
    return sq


def build_favicon(mark):
    """Raster inside an SVG wrapper: robots-tag.ts and robots.txt.get.ts both hardcode
    /favicon.svg, and the glyph comes from the artwork rather than a font we ship, so there is
    no outline to trace into a path."""
    buf = io.BytesIO()
    mark.resize((128, 128), Image.LANCZOS).save(buf, "PNG", optimize=True)
    data = base64.b64encode(buf.getvalue()).decode()
    svg = (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128">\n'
        "  <!-- Generated by brand/make-assets.py from brand/anchorhat-logo-master.jpeg.\n"
        "       Edit that script, not this file. -->\n"
        f'  <image width="128" height="128" href="data:image/png;base64,{data}"/>\n'
        "</svg>\n"
    )
    with open(os.path.join(PUBLIC, "favicon.svg"), "w") as fh:
        fh.write(svg)


if __name__ == "__main__":
    os.makedirs(OUT, exist_ok=True)
    ink = build_wordmark()
    build_favicon(build_mark(ink))
    print(f"wrote wordmark {ink.size[0]}x{ink.size[1]}, mark, favicon")
