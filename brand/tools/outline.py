#!/usr/bin/env python3
"""Outline the YEET display type from the Archivo italic variable font (OFL) into SVG paths.

No font file ships with the site. This writes:
  apps/landing/type-data.js   glyph outlines for the display face (wdth 125, wght 900) and the
                              narrow label face (wdth 62, wght 900), plus kerning
  brand/logo.svg, brand/logo-ink.svg   the yeet.win wordmark

Usage: python3 -I brand/tools/outline.py /path/to/Archivo-Italic[wdth,wght].ttf
"""
import json, os, sys
from fontTools.ttLib import TTFont
from fontTools.varLib import instancer
from fontTools.pens.basePen import BasePen

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
BASE = 780          # baseline inside a 1000-unit box
CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789.,?!'’@+-:&/$%"
LABEL = "YEETSK"


class Pen(BasePen):
    """M, L, Q and Z only, absolute, whole units: two instances of one glyph give the same commands."""
    def __init__(self, glyph_set):
        super().__init__(glyph_set)
        self.out = []
    def _p(self, pt):
        return "%d %d" % (round(pt[0]), round(BASE - pt[1]))
    def _moveTo(self, pt): self.out.append("M" + self._p(pt))
    def _lineTo(self, pt): self.out.append("L" + self._p(pt))
    def _qCurveToOne(self, c, pt): self.out.append("Q" + self._p(c) + "," + self._p(pt))
    def _curveToOne(self, a, b, pt): raise ValueError("cubic outline")
    def _closePath(self): self.out.append("Z")
    def _endPath(self): self.out.append("Z")


def instance(path, wdth, wght):
    return instancer.instantiateVariableFont(TTFont(path), {"wdth": wdth, "wght": wght})


def glyphs(font, chars):
    cmap, gs, out = font.getBestCmap(), font.getGlyphSet(), {}
    for ch in dict.fromkeys(chars):
        name = cmap[ord(ch)]
        pen = Pen(gs)
        gs[name].draw(pen)
        out[ch] = [font["hmtx"][name][0], "".join(pen.out)]
    return out, font["hmtx"][cmap[32]][0]


def kerning(font, chars):
    cmap = font.getBestCmap()
    by_name = {cmap[ord(c)]: c for c in chars}
    gpos = font["GPOS"].table
    lookups = set()
    for fr in gpos.FeatureList.FeatureRecord:
        if fr.FeatureTag == "kern":
            lookups.update(fr.Feature.LookupListIndex)
    pairs = {}
    for i in sorted(lookups):
        lk = gpos.LookupList.Lookup[i]
        for st in lk.SubTable:
            if lk.LookupType == 9:
                st = st.ExtSubTable
            if type(st).__name__ != "PairPos":
                continue
            cov = st.Coverage.glyphs
            if st.Format == 1:
                for g1, ps in zip(cov, st.PairSet):
                    if g1 not in by_name:
                        continue
                    for r in ps.PairValueRecord:
                        v = getattr(r.Value1, "XAdvance", 0) if r.Value1 else 0
                        if r.SecondGlyph in by_name and v:
                            pairs.setdefault(by_name[g1] + by_name[r.SecondGlyph], v)
            else:
                c1d, c2d = st.ClassDef1.classDefs, st.ClassDef2.classDefs
                for g1 in cov:
                    if g1 not in by_name:
                        continue
                    row = st.Class1Record[c1d.get(g1, 0)].Class2Record
                    for g2, ch2 in by_name.items():
                        rec = row[c2d.get(g2, 0)]
                        v = getattr(rec.Value1, "XAdvance", 0) if rec.Value1 else 0
                        if v:
                            pairs.setdefault(by_name[g1] + ch2, v)
    return {k: v for k, v in pairs.items() if abs(v) >= 8}


def shift(d, dx, scale=1.0):
    out = []
    for seg in d.replace("M", "|M").replace("L", "|L").replace("Q", "|Q").replace("Z", "|Z").split("|"):
        if not seg:
            continue
        if seg == "Z":
            out.append("Z"); continue
        pts = []
        for pair in seg[1:].split(","):
            x, y = pair.split(" ")
            pts.append("%g %g" % (round(int(x) * scale + dx, 1), round(int(y) * scale, 1)))
        out.append(seg[0] + ",".join(pts))
    return "".join(out)


def set_line(gl, kern, text, track=0, scale=1.0, x=0.0):
    d, prev = [], None
    for ch in text:
        if prev and prev + ch in kern:
            x += kern[prev + ch] * scale
        adv, path = gl[ch]
        d.append(shift(path, x, scale))
        x += (adv + track) * scale
        prev = ch
    return "".join(d), x - track * scale


def main(font_path):
    wide_font = instance(font_path, 125, 900)
    wide, space = glyphs(wide_font, CHARS)
    kern = kerning(wide_font, CHARS)
    narrow, _ = glyphs(instance(font_path, 62, 900), LABEL)
    for ch in dict.fromkeys(LABEL):
        a = "".join(c for c in wide[ch][1] if c in "MLQZ")
        b = "".join(c for c in narrow[ch][1] if c in "MLQZ")
        assert a == b, "outline mismatch for " + ch
    data = {"em": 1000, "base": BASE, "space": space, "wide": wide, "narrow": narrow, "kern": kern}
    with open(os.path.join(ROOT, "apps/landing/type-data.js"), "w") as f:
        f.write("/* Built by brand/tools/outline.py from Archivo Italic (SIL Open Font License 1.1). Outlines only. */\n")
        f.write("window.YeetTypeData=" + json.dumps(data, separators=(",", ":"), ensure_ascii=False) + ";\n")

    # the wordmark: "yeet" at full size, ".win" at half size (weight 800) on the same baseline
    small, _ = glyphs(instance(font_path, 125, 800), ".win")
    d1, x1 = set_line(wide, kern, "yeet", track=-20)
    d2, x2 = set_line(small, {}, ".win", scale=0.5, x=x1 + 40)
    # ".win" sits on the baseline: scale about the baseline, not the top of the box
    d2 = shift_y(d2, BASE * 0.5)
    pad, top, bottom = 40, 180, 1000
    w = round(x2 + pad * 2 + 30)
    box = "%d %d %d %d" % (-pad, top, w, bottom - top)
    for name, fill in (("logo.svg", "#FFFFFF"), ("logo-ink.svg", "#0F1240")):
        with open(os.path.join(ROOT, "brand", name), "w") as f:
            f.write('<svg xmlns="http://www.w3.org/2000/svg" viewBox="%s" role="img" aria-label="yeet.win"><title>yeet.win</title>'
                    '<path fill="%s" d="%s%s"/></svg>\n' % (box, fill, d1, d2))
    print("glyphs", len(wide), "kern pairs", len(kern), "logo box", box)


def shift_y(d, dy):
    out = []
    for seg in d.replace("M", "|M").replace("L", "|L").replace("Q", "|Q").replace("Z", "|Z").split("|"):
        if not seg:
            continue
        if seg == "Z":
            out.append("Z"); continue
        pts = []
        for pair in seg[1:].split(","):
            x, y = pair.split(" ")
            pts.append("%s %g" % (x, round(float(y) + dy, 1)))
        out.append(seg[0] + ",".join(pts))
    return "".join(out)


if __name__ == "__main__":
    main(sys.argv[1])
