# Trade receipts

Public receipts for supervised real YEET trades. They hold no secrets and no internal ids.

- `first-trade-20261113.json`: first real trade attempt, 2026-11-13 ET, 5 USDC on Base to WIF on Solana.
  Outcome: failed at signing. The sponsored Base transfer was refused (HTTP 400), so no funds moved.

Each receipt lists the request, the quote, the 1Click deposit address and status trail, any transaction hashes,
an ET timeline, and independent checks made on public RPCs. Explorer links were checked to resolve when the
receipt was written. Full receipts with internal ids stay on the operator box.
