# YEET

YEET turns a chat message into a meme-coin basket. You pick coins and weights (integers that sum to 10, for example WIF 6 / BOME 4), fund the basket with USDC on Base, and the coins land in your Solana wallet. SKEET is the way back: Solana tokens to USDC on Base.

Every swap runs through NEAR Intents (the 1Click API). The router prepares quotes and tracks execution; a person always confirms before any funds move.

## packages/router

TypeScript (Node 24, ESM, strict). Runtime dependency: `zod`.

| Module | What it does |
|---|---|
| `catalog.ts`, `catalog.json` | Curated tokens: USDC on Base (funding), USDC on Solana, SOL, and Solana meme coins listed by 1Click. Asset ids and decimals come verbatim from `GET /v0/tokens`. |
| `oneclick.ts` | Typed 1Click client: `getTokens`, `quote`, `submitDeposit`, `status`. Responses are validated; failures become `OneClickError` with `message` and `correlationId`. One retry on 5xx, network errors and timeouts. |
| `plan.ts` | `buildYeetPlan` / `buildSkeetPlan`: validates addresses and weights, splits the USDC amount exactly in base units, quotes every leg in parallel, returns a plan with a deterministic id. |
| `receipt.ts` | `trackPlan` polls `/status` per leg with backoff and writes a JSON receipt; `replay` re-checks a stored receipt against 1Click. |
| `cli.ts` | `yeet-router` command line. |
| `scripts/refresh-catalog.ts` | Re-fetches `/tokens` and reports catalogue entries that disappeared or changed decimals. |

## Request flow

```
chat: "20 USDC -> WIF 6 / BOME 4"
  |
  v
buildYeetPlan
  validate: weights sum to 10, Solana wallet (base58, 32 bytes), Base refund address (0x + 40 hex)
  split 20.000000 USDC -> 12.000000 (WIF) + 8.000000 (BOME); remainder to the largest leg
  |
  +--> POST /v0/quote  USDC(Base) -> WIF(Solana)    \  in parallel
  +--> POST /v0/quote  USDC(Base) -> BOME(Solana)   /
  |
  v
YeetPlan (id, per-leg amountIn / amountOut / minAmountOut / timeEstimate / deadline / usd)
  |
  v
person confirms in chat  ->  live quote returns one deposit address per leg
  |
  v
wallet sends each leg's USDC to its deposit address on Base
  (optional POST /v0/deposit/submit with the tx hash)
  |
  v
trackPlan: GET /v0/status per leg until SUCCESS / REFUNDED / FAILED (or INCOMPLETE_DEPOSIT)
  |
  v
receipt JSON  ->  replay re-queries /status and confirms the receipt still matches
```

Refunds go back to the Base address on the plan. SKEET runs the same flow in reverse (Solana token in, USDC on Base out, refund to the Solana wallet).

## Run

```
npm install
cd packages/router

# catalogue
npx tsx src/cli.ts catalog

# dry quote: prices both legs, creates no deposit address
npx tsx src/cli.ts quote --usdc 20 --legs WIF:6,BOME:4 \
  --to <solana wallet> --refund <base address> [--slippage 100] [--save plan.json]

# reverse direction
npx tsx src/cli.ts skeet --sell WIF:50,BOME:10000 --to <base address> --refund <solana wallet>

# status of one deposit address, tracking a saved live plan, re-checking a receipt
npx tsx src/cli.ts status <depositAddress>
npx tsx src/cli.ts track plan.json --dir receipts
npx tsx src/cli.ts replay receipts/<plan-id>-<timestamp>.json
```

After `npm run build`, the same commands are available as `yeet-router`.

Quotes are dry unless `--live` is passed and `YEET_ALLOW_LIVE=1` is set; without both the CLI refuses. A 1Click partner key can be supplied as `ONECLICK_JWT` (without one, 1Click adds a 0.25% fee).

## Receipts

`trackPlan` writes `<dir>/<plan-id>-<plan timestamp>.json` after every polling round, so observed transaction hashes survive a crash. The CLI uses `./receipts/` by default (ignored by git). A receipt holds, per leg: deposit address, final status, origin and destination transaction hashes, quoted and settled amounts, refund details, status history, and every 1Click `correlationId` seen.

## Tests

```
cd packages/router
npm run typecheck
npm test                  # unit tests on recorded 1Click payloads in test/fixtures
npm run test:live         # dry quotes against the real API (RUN_LIVE=1), no funds move
```

## Card and tool contract

YEET lives inside the chat. The assistant proposes a basket; the card shows it; only your tap trades.

- **`contracts/yeet-tools.json`** describes every tool the assistant can use: its inputs and outputs, the permission it needs (`yeet:read`, `yeet:write`, `yeet:trade`), the card it shows, and a catalogue of errors with a plain title and message for each. `execute_trade` is hidden from the assistant: the card calls it, and only with a one-time code that the assistant never sees.
- **`packages/widget`** is the card: home (wallet readiness, XP, streak, daily spin), basket (coins with − / + steppers whose parts always add up to 10, cost, and the ⚡ YEET or SKEET button), receipt (live status per coin with explorer links, refreshed every 5 seconds until it lands), portfolio (every coin with a SKEET button) and leaderboard. Each card is one self-contained HTML file with no fonts, images or network requests.

```
npm test -w @yeet/widget                 # build the cards and run their tests
node --test contracts/*.test.mjs         # check the contract
node packages/widget/scripts/render-fixtures.mjs /tmp/yeet-cards   # preview pages for every card state
```

The quote is good for two minutes. After that the button turns off and the card offers **Refresh quote**, so what you tap is always what you get.
