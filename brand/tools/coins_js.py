#!/usr/bin/env python3
"""Write apps/landing/coins.js: the tradable coins' 64 px logos as data URIs, for the wheel's coin rain.

usage: coins_js.py <coins/64 dir> <out.js>
Source: a folder of 64 px coin logos, given as the first argument (missing coins are skipped).
"""
import base64
import json
import sys
from pathlib import Path

src, out = Path(sys.argv[1]), Path(sys.argv[2])
names = ["sol", "wif", "bome", "trump", "pengu", "melania", "spx", "turbo", "nearkat"]
coins = {}
for n in names:
    p = src / f"{n}.png"
    if p.exists():
        coins[n] = "data:image/png;base64," + base64.b64encode(p.read_bytes()).decode()
out.write_text("/* Built by brand/tools/coins_js.py from yeet-asset-lab assets/coins/64. */\nwindow.YeetCoins=" + json.dumps(coins, separators=(",", ":")) + ";\n")
print(f"wrote {out} coins={len(coins)} bytes={out.stat().st_size}")
