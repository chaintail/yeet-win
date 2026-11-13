#!/usr/bin/env python3
"""Build one self-contained HTML file from apps/landing for a shareable preview.

usage: inline_preview.py <apps/landing dir> <out.html>
Inlines every stylesheet and script, turns local icons into data URIs, drops the
service worker and manifest, and points /docs/, /privacy/ and /terms/ at yeet.win.
"""
import base64
import re
import sys
from pathlib import Path

src_dir = Path(sys.argv[1])
out = Path(sys.argv[2])
html = (src_dir / "index.html").read_text()


def local(href):
    return src_dir / href.split("?")[0].lstrip("/")


def data_uri(path):
    mime = {"svg": "image/svg+xml", "png": "image/png", "ico": "image/x-icon"}[path.suffix[1:]]
    return f"data:{mime};base64," + base64.b64encode(path.read_bytes()).decode()


html = re.sub(r'<link rel="stylesheet" href="([^"]+)">',
              lambda m: "<style>\n" + local(m.group(1)).read_text() + "\n</style>", html)


def script(m):
    code = local(m.group(1)).read_text()
    code = re.sub(r'if \("serviceWorker" in navigator.*\Z', "", code, flags=re.S)
    return "<script>\n" + code.replace("</script", "<\\/script") + "\n</script>"


html = re.sub(r'<script src="([^"]+)"></script>', script, html)
html = re.sub(r'<link rel="manifest"[^>]*>\n?', "", html)
html = re.sub(r'<link rel="(?:icon|apple-touch-icon)"[^>]*>\n?', "", html)
html = html.replace("<title>", f'<link rel="icon" type="image/svg+xml" href="{data_uri(src_dir / "icons/favicon.svg")}">\n<title>', 1)
html = re.sub(r'src="(/icons/[^"]+)"', lambda m: f'src="{data_uri(local(m.group(1)))}"', html)
for p in ("docs", "privacy", "terms"):
    html = html.replace(f'href="/{p}/"', f'href="https://yeet.win/{p}/"')
html = html.replace('class="lockup" href="/"', 'class="lockup" href="https://yeet.win/"')
html = html.replace('v.src = "/media/add-to-chatgpt.mp4";', 'v.src = "https://yeet.win/media/add-to-chatgpt.mp4";')

left = re.findall(r'(?:src|href)="/(?!/)[^"]*"', html)
out.write_text(html)
print(f"wrote {out} bytes={out.stat().st_size} unresolved_local_refs={len(left)} {left[:5]}")
