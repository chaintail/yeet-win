# YEET

Meme-coin trading inside ChatGPT. Ask for a basket ("20 USDC into WIF and BOME, 6 to 4"), and a card appears in the chat: one row per coin, a stepper on each row (the parts always add up to 10), and a live NEAR Intents quote. Tap **⚡ YEET** and USDC on Base becomes Solana coins in your wallet. Tap **SKEET** on a coin you hold and it goes back to USDC. The assistant can propose and quote, but it can never execute: the trade tool is hidden from the model and only runs with a one-time code that the card alone holds. Every trade settles cross-chain through NEAR Intents (the 1Click API). There is no smart contract.

![The four cards: basket, swapping, done, your coins](docs/screens/cards.png)

*The in-chat cards rendered from `packages/widget/fixtures`. The figures on them (amounts, USD values, XP) come from the card test fixtures, not from live trades.*

### Daily spin

| Ready | Spinning | Won |
|---|---|---|
| ![The wheel ready to spin](docs/screens/wheel-ready.png) | ![The wheel spinning](docs/screens/wheel-mid-spin.png) | ![The wheel landed on +17 XP](docs/screens/wheel-won.png) |

The home card carries a prize wheel (`packages/widget/src/wheel.js`): a tap or a swipe starts it at once, the card calls `daily_spin`, and the wheel lands on the slice that names the XP the server awarded. The client never picks the result. Its slices come from `x-yeet-spin` in the contract. The landing page mounts the same engine, muted, as its background.

## How a trade works

```
person ──"20 USDC into WIF 6 / BOME 4"──> assistant
assistant ── yeet_propose ──> basket card (quote + one-time code, code visible to the card only)
person ── steppers ──> card calls yeet_quote (new revision, new code)
person ── taps ⚡ YEET ──> card calls execute_trade {proposal_id, revision, confirm}
USDC on Base ── transfer per leg ──> 1Click deposit address
NEAR Intents solvers ── swap + deliver ──> coins in the person's Solana wallet
card polls trade_status every 5 s ──> receipt (status per coin, explorer links)
```

1. The person asks for a basket. The assistant calls `yeet_propose`; the result carries the quote for the card and the confirm code in result `_meta`, which the model does not read.
2. The router splits the USDC by parts in whole base units and asks 1Click for one quote per coin, in parallel.
3. The card shows each coin, what it will cost, the minimum you get, and the total cost. Steppers re-quote through `yeet_quote`.
4. The person taps. Only the card can call `execute_trade`, and only with the code for that exact proposal and revision.
5. A live quote returns a deposit address per coin. USDC on Base is sent to each address.
6. NEAR Intents solvers swap and deliver to the Solana wallet. Failed legs are refunded to the Base address.
7. Each leg's 1Click status is polled until it is final and written into a receipt that can be replayed against 1Click later.

SKEET is the same flow in reverse: Solana coin in, USDC on Base out, refund to the Solana wallet.

## Where NEAR Intents is used

All calls go to `https://1click.chaindefuser.com/v0` (`DEFAULT_BASE_URL`).

| Step | File | Function | Endpoint |
|---|---|---|---|
| Token list (asset ids, decimals) | `packages/router/src/oneclick.ts` | `OneClickClient.getTokens` | `GET /tokens` |
| Quote one leg (`EXACT_INPUT`, dry or live) | `packages/router/src/oneclick.ts` | `OneClickClient.quote`, called per leg by `quoteLegs` in `plan.ts` | `POST /quote` |
| Basket planning (USDC to coins, coins to USDC) | `packages/router/src/plan.ts` | `buildYeetPlan`, `buildSkeetPlan`, `splitByParts`, `planId` | none |
| Tell 1Click the deposit tx hash | `packages/router/src/oneclick.ts` | `OneClickClient.submitDeposit` | `POST /deposit/submit` |
| Leg status | `packages/router/src/oneclick.ts` | `OneClickClient.status` | `GET /status` |
| Status tracking and receipt | `packages/router/src/receipt.ts` | `trackPlan`, `applyStatus`, `transitionAnomaly` | via `status` |
| Receipt replay | `packages/router/src/receipt.ts` | `replay` | via `status` |

The router validates every 1Click response with zod, retries once on 5xx, network errors and timeouts, and keeps the `correlationId` of every call in the receipt. Live quotes (which create deposit addresses) are refused by the CLI unless `--live` and `YEET_ALLOW_LIVE=1` are both set.

![The yeet.win landing page](docs/screens/landing.png)

*`apps/landing`: the static page for yeet.win.*

## Why the assistant cannot trade by itself

- **The trade tool is hidden.** In `contracts/yeet-tools.json`, `tools.execute_trade.visible` is `false` and `widgetAccessible` is `true`: the model cannot see or call it, the card can. It needs the `yeet:trade` scope. `contracts/yeet-tools.test.mjs` asserts `execute_trade.visible === false` and that its input is exactly `proposal_id`, `revision`, `confirm`.
- **The code never reaches the model.** `yeet_propose`, `yeet_quote` and `skeet_propose` return the code only in `resultMeta` (`_meta["yeet/confirm"]`: `code`, `expires_at`). The same test asserts that no tool's `outputSchema` mentions `confirm`.
- **Only the card holds it.** In `packages/widget/src/yeet-card.js` the code lives in one closure variable (`confirm`), is cleared on use or when the proposal or revision changes, an expiry timer disables the button, and a spent code is remembered. `packages/widget/test/card.test.mjs` checks that the button is disabled with no code or an expired one, that a tap sends exactly one `execute_trade {proposal_id, revision, confirm}`, and that the code appears nowhere else: not in the page, widget state, logs, other outbound messages, or chat follow-ups. A replayed result cannot trigger a second send.
- **Limits.** `yeet_coins` returns `limits` (`min_leg_usdc`, `max_trade_usdc`, `max_legs`, at most 5, `default_usdc`); the error catalogue has `LIMIT_EXCEEDED`, `COST_TOO_HIGH`, `AMOUNT_TOO_SMALL`, `TRADING_PAUSED`. The router caps slippage at 1,000 bps (`MAX_SLIPPAGE_BPS`, default 100) and the contract at 50 to 300. The limit values themselves are set by the private server.

## Repo map

| Path | What it is |
|---|---|
| `packages/router` | NEAR Intents trade router (`src/plan.ts`, `oneclick.ts`, `receipt.ts`, `catalog.ts`), the `yeet-router` CLI (`src/cli.ts`), catalogue refresh (`scripts/refresh-catalog.ts`) |
| `contracts/yeet-tools.json` | Tool contract: schemas, scopes, cards, error catalogue. See `contracts/README.md` |
| `packages/widget` | The in-chat cards: one self-contained HTML file each, built by `build.mjs` (which also writes `apps/landing/wheel.js` and `wheel.css`), previews by `scripts/render-fixtures.mjs`, wheel screenshots by `scripts/capture-wheel.mjs` |
| `apps/landing` | The yeet.win page (static HTML, CSS, JS) |
| `docs/architecture.md` | Components, data flow, state machine, receipt, failure cases |

## Quick start

Node 24 or newer.

```
npm install
npm test
```

`npm test` runs the contract checks, the router unit tests (on recorded 1Click payloads) and the card tests. At HEAD the last lines are:

```
ℹ tests 28
ℹ pass 28
ℹ fail 0
```

A dry quote (prices the legs, creates no deposit address, moves nothing). The addresses below are random and well formed, not wallets:

```
cd packages/router
npx tsx src/cli.ts quote --usdc 20 --legs WIF:6,BOME:4 \
  --to 7x3qiZtcsqC2paa7p7XnfUffedPDNP7GvZVuMD7VXvDe \
  --refund 0x8dc686928241e69d693a7a7a7270429e3c6c509c
```

```
YEET plan yeet_6d597398985d0c7e72d0a06c  DRY (no deposit addresses)  slippage 100 bps  (no API key: +25 bps 1Click fee)
to 7x3qiZtcsqC2paa7p7XnfUffedPDNP7GvZVuMD7VXvDe  refund 0x8dc686928241e69d693a7a7a7270429e3c6c509c
leg         parts    in           out       min out  usd in  usd out  eta s
USDC->WIF       6  12.0     76.886672     76.117805   11.99    11.68     34
USDC->BOME      4   8.0  13614.140685  13477.999278    8.00     7.76     34
total          10    20             -             -   19.99    19.44     34
```

Card previews for every state (basket, receipt, errors, portfolio, home, leaderboard):

```
npm run build -w @yeet/widget
node packages/widget/scripts/render-fixtures.mjs /tmp/yeet-cards
```

Other CLI commands: `skeet`, `catalog`, `status`, `track`, `replay` (see `npx tsx src/cli.ts help`). `npm run test:live -w @yeet/router` runs dry quotes against the real API.

## Coins

The curated list is `packages/router/src/catalog.json` (25 entries at most, enforced by `CatalogSchema`). Funding asset: USDC on Base. Tradable on Solana: USDC, SOL, and the meme coins WIF, BOME, TRUMP, PENGU, MELANIA, SPX, TURBO, LOUD, NEARKAT. Asset ids and decimals are copied verbatim from 1Click `/tokens`. A token contract or mint is rejected as a wallet address.

Refresh: `npm run refresh-catalog -w @yeet/router` (`scripts/refresh-catalog.ts`, `compareCatalog`) re-fetches `/tokens`, reports coins that disappeared or changed decimals, address or listed symbol, lists new Solana and Base assets, and exits 1 on drift. It is read-only; a person edits the catalogue.

## Limits and costs

- The dry quote above: 19.99 USD in, about 19.44 USD of coins out, so roughly 0.55 USD (2.75%) of cost at that moment, with a minimum-received floor at 1% slippage. This run had no 1Click partner key (`ONECLICK_JWT`), and the CLI flags that 1Click then adds a 0.25% fee. Prices move; the quote is a snapshot, not a promise.
- Estimated time is 34 seconds after the deposit confirms. Legs run in parallel.
- A quote expires. The confirm code carries an `expires_at`; after it the button turns off and the card offers **Refresh quote**. The expiry length is set by the private server; the card fixtures use two minutes.
- At most 5 coins per basket, parts are whole numbers summing to 10, each coin gets at least `min_leg_usdc`.
- A basket is several independent swaps, so it can partly fill: some coins arrive, others are refunded. The receipt says which.
- Meme coins can go to zero. Only your tap trades.
- The tests and the CLI default to dry quotes; nothing in this repo has to move funds to run.

## What is in the private repo, and why

Sign-in (OAuth with the chat host), the YEET wallet code that holds keys and signs the USDC transfer, the confirm-code issuer and its limits, and the connector host live in a separate private repo. Key custody and session handling should not be public. It consumes this repo at a pinned commit, so the router, the tool contract and the cards you read here are what runs.

## What is reused from Folio and what is new

YEET is built on Folio, our earlier app for trading stocks from a chat assistant.

Reused from Folio:

- **The private package** is Folio's existing ChatGPT connector and its sign-in (OAuth with the chat host, accounts, sessions). It is carried over and adapted to YEET's tools and scopes, and stays private for the reasons above.
- **The prize wheel engine** (`packages/widget/src/wheel.js`) is lifted from Folio's event app, then re-skinned for the daily spin and set to land on the server's draw.

New for this hackathon:

- **The NEAR Intents router** (`packages/router`): token catalogue, typed 1Click client, weighted basket plans, receipts and the CLI.
- **The trade cards** (`packages/widget`): basket, receipt, home, portfolio, leaderboard and the in-chat spin.
- **The trade engine contract** (`contracts/yeet-tools.json`): tools, schemas, error catalogue, the confirm-code rule and the spin table.
- **The YEET and SKEET flows**: USDC on Base into a meme-coin basket on Solana, and back to USDC, each run only by your tap.

Build window: the hackathon counts work from 2026-10-19. Every commit in this repo is new work inside that window: its git history starts with "Workspace scaffold for @yeet/router" on 2026-11-12, and the private repo's starts the same day with the import of the kept Folio connector files (`git log --reverse --format='%ad %s' --date=short`). The Folio pieces listed above were written before the window and are the baseline.

## Licence

All rights reserved until a licence is added.
