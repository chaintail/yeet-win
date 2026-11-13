"""Writes src/coin-logos.json: {SYMBOL: data URI} for every coin the router trades, plus NEAR for the route.
The logos are the 256 px PNGs of the YEET asset lab (assets/coins/256, from CoinGecko), resampled to 84 px WebP
(2x the 42 px rows) so the cards stay self-contained and under the template size limit.
Usage: python3 scripts/coin-logos.py <asset-lab assets/coins dir>"""
import base64
import io
import json
import sys
from pathlib import Path

from PIL import Image

here = Path(__file__).resolve().parent.parent
catalog = json.loads((here.parent / 'router' / 'src' / 'catalog.json').read_text())
symbols = sorted({c['symbol'] for c in catalog} | {'NEAR'})
src = Path(sys.argv[1])
out, missing = {}, []
for sym in symbols:
    png = src / '256' / f'{sym.lower()}.png'
    if not png.exists():
        missing.append(sym)
        continue
    im = Image.open(png).convert('RGBA').resize((84, 84), Image.LANCZOS)
    buf = io.BytesIO()
    im.save(buf, 'WEBP', quality=82, method=6)
    out[sym] = 'data:image/webp;base64,' + base64.b64encode(buf.getvalue()).decode()
(here / 'src' / 'coin-logos.json').write_text(json.dumps(out, indent=0, sort_keys=True) + '\n')
size = sum(len(v) for v in out.values())
print(f'PASS coin-logos.json {len(out)} logos {size} B; no logo for {",".join(missing) or "none"}')
