"""Writes src/fonts.css: Bricolage Grotesque and Geist Mono (SIL OFL 1.1, google/fonts), subset to the characters the
cards use and inlined as woff2 data URIs, so the cards keep loading nothing from the network.
Usage: python3 scripts/subset-fonts.py <BricolageGrotesque[opsz,wdth,wght].ttf> <GeistMono[wght].ttf>
Needs fontTools and brotli."""
import base64
import io
import sys
from pathlib import Path

from fontTools import subset
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer

UNICODES = [*range(0x20, 0x7F), 0xA0, 0xB7, 0xD7, 0x2013, 0x2014, 0x2018, 0x2019, 0x201C, 0x201D, 0x2022, 0x2026,
            0x2192, 0x2212, 0x2248, 0x25B2, 0x25BC, 0x2191, 0x2193]


def build(src, axes):
    font = TTFont(src)
    opts = subset.Options()
    opts.layout_features = ['kern', 'liga', 'tnum', 'lnum', 'case']
    opts.name_IDs = [0, 1, 2]
    opts.notdef_outline = True
    opts.hinting = False
    s = subset.Subsetter(opts)
    s.populate(unicodes=UNICODES)
    s.subset(font)
    font = instancer.instantiateVariableFont(font, axes)
    out = io.BytesIO()
    font.flavor = 'woff2'
    font.save(out)
    return out.getvalue()


def face(family, data, weight, stretch):
    b64 = base64.b64encode(data).decode()
    return (f"@font-face{{font-family:'{family}';src:url(data:font/woff2;base64,{b64}) format('woff2');"
            f"font-weight:{weight};font-stretch:{stretch};font-display:block}}\n")


def main():
    brico, mono = sys.argv[1], sys.argv[2]
    # Static cuts at the sizes the cards set them: display 800 at 75% width (21-30 px), text 700 and 400 at 100% (13-16 px).
    cuts = [('800', '75%', {'wght': 800, 'wdth': 75, 'opsz': 26}),
            ('700', '100%', {'wght': 700, 'wdth': 100, 'opsz': 16}),
            ('400', '100%', {'wght': 400, 'wdth': 100, 'opsz': 15})]
    css = '/* Bricolage Grotesque and Geist Mono, SIL Open Font License 1.1. Written by scripts/subset-fonts.py. */\n'
    sizes = []
    for weight, stretch, axes in cuts:
        data = build(brico, axes)
        sizes.append(len(data))
        css += face('Bricolage Grotesque', data, weight, stretch)
    m = build(mono, {'wght': (600, 800)})
    sizes.append(len(m))
    css += face('Geist Mono', m, '600 800', '100%')
    out = Path(__file__).resolve().parent.parent / 'src' / 'fonts.css'
    out.write_text(css)
    print(f'PASS fonts.css {len(css)} B (woff2 {sizes} B)')


main()
