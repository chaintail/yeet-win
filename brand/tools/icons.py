#!/usr/bin/env python3
"""Build the favicon and the home-screen icons from the mark.

Writes:
  brand/favicon.svg                      the favicon, square, full bleed. Yellow on blue in a dark
                                         browser theme, blue on yellow in a light one (embedded
                                         prefers-color-scheme query).
  apps/landing/icons/favicon.svg         copy of the above
  apps/landing/icons/favicon-16.png      dark (yellow on blue)
  apps/landing/icons/favicon-32.png      dark
  apps/landing/icons/favicon-16-light.png  light (blue on yellow)
  apps/landing/icons/favicon-32-light.png  light
  apps/landing/favicon.ico               16, 32 and 48, dark
  apps/landing/icons/apple-touch-icon.png, icon-192.png, icon-512.png   dark, square, opaque
  apps/landing/icons/icon-maskable-512.png   from brand/app-icon-maskable.svg

On the favicon the mark fills the full height except 1 px at the top and the bottom
at 16 and 32 px (the SVG takes the 16 px fit, since a tab draws it at 16 CSS px; the
48 px ICO frame keeps 1/32). Every icon is square and opaque: no rounded corners, so no
antialiased edge for the browser to blend with a light tab strip.

Needs rsvg-convert and Pillow. Usage: python3 -I brand/tools/icons.py
"""
import io, os, shutil, subprocess
from PIL import Image

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BRAND = os.path.join(ROOT, "brand")
ICONS = os.path.join(ROOT, "apps", "landing", "icons")

BLUE, YELLOW = "#2430FF", "#FFE03A"
MARK = "M3.5 2.5h7.2l5.3 8.2 5.3-8.2h7.2l-8.4 12.6h5.6L12.2 30.2l2.4-10.9H9.2l3.6-5.2z"
TOP, BOTTOM, LEFT, RIGHT = 2.5, 30.2, 3.5, 28.5      # the mark's box in its 32-unit drawing



def fit(margin):
    """Transform that sets the mark full height in a 32-unit square, `margin` units clear top and bottom, centred."""
    s = (32 - 2 * margin) / (BOTTOM - TOP)
    return "translate(%.4f %.4f) scale(%.5f)" % (16 - (LEFT + RIGHT) / 2 * s, margin - TOP * s, s)


# 1 px clear at 16 px is 2 units; at 32 px and up it is 1 unit (1/32 of the height).
# The SVG favicon draws at 16 CSS px in a tab, so it takes the 16 px fit.
FIT16, FIT32 = fit(2), fit(1)


def favicon_svg():
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">'
        '<style>.g{fill:%s}.m{fill:%s}@media (prefers-color-scheme:light){.g{fill:%s}.m{fill:%s}}</style>'
        '<rect class="g" width="32" height="32"/>'
        '<path class="m" transform="%s" d="%s"/></svg>\n' % (BLUE, YELLOW, YELLOW, BLUE, FIT16, MARK)
    )


def flat_svg(ground, mark, fit):
    return (
        '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">'
        '<rect width="32" height="32" fill="%s"/><path fill="%s" transform="%s" d="%s"/></svg>' % (ground, mark, fit, MARK)
    )


def render(svg, size):
    png = subprocess.run(["rsvg-convert", "-w", str(size), "-h", str(size)], input=svg.encode(), capture_output=True, check=True).stdout
    return Image.open(io.BytesIO(png)).convert("RGBA")


def opaque(im, ground):
    # the square is full bleed; drop the alpha channel so nothing can show through
    bg = Image.new("RGBA", im.size, ground)
    return Image.alpha_composite(bg, im).convert("RGB")


def main():
    fav = favicon_svg()
    with open(os.path.join(BRAND, "favicon.svg"), "w") as f:
        f.write(fav)
    shutil.copyfile(os.path.join(BRAND, "favicon.svg"), os.path.join(ICONS, "favicon.svg"))

    fits = {16: FIT16, 32: FIT32, 48: FIT32}
    for size in (16, 32):
        opaque(render(flat_svg(BLUE, YELLOW, fits[size]), size), BLUE).save(os.path.join(ICONS, "favicon-%d.png" % size), optimize=True)
        opaque(render(flat_svg(YELLOW, BLUE, fits[size]), size), YELLOW).save(os.path.join(ICONS, "favicon-%d-light.png" % size), optimize=True)
    frames = [opaque(render(flat_svg(BLUE, YELLOW, fits[s]), s), BLUE) for s in (16, 32, 48)]
    frames[2].save(os.path.join(ROOT, "apps", "landing", "favicon.ico"), sizes=[(16, 16), (32, 32), (48, 48)], append_images=frames[:2])

    # home screen and PWA: one version, the mark at the app-icon size so the OS mask
    # (rounded square on iOS, circle or squircle on Android) never clips it
    home = flat_svg(BLUE, YELLOW, "translate(6 6) scale(.625)")
    for name, size in (("apple-touch-icon.png", 180), ("icon-192.png", 192), ("icon-512.png", 512)):
        opaque(render(home, size), BLUE).save(os.path.join(ICONS, name), optimize=True)
    with open(os.path.join(BRAND, "app-icon-maskable.svg")) as f:
        opaque(render(f.read(), 512), BLUE).save(os.path.join(ICONS, "icon-maskable-512.png"), optimize=True)


if __name__ == "__main__":
    main()
