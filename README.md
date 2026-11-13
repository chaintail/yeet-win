# YEET

Meme-coin trading inside ChatGPT, settled through NEAR Intents, where the assistant can propose a trade but cannot execute it.

You ask for a basket ("20 USDC into WIF and BOME, 6 to 4"). A card appears in the chat with one row per coin, a stepper on each row, an amount slider, and a live NEAR Intents 1Click quote. **The trade tool is hidden from the model** and runs only with a one-time code that the card alone receives, so only your tap on **⚡ YEET** trades. YEET is built so that the tap sends your USDC on Base to one 1Click deposit address per coin; NEAR Intents solvers swap it and deliver the coins to your own Solana wallet, or refund it to your Base wallet. **SKEET** sells a coin back to USDC the same way.

The problem it solves: buying a Solana meme coin from a chat today means a separate wallet app, a bridge, SOL for gas, and an assistant that either cannot act or can act without you. YEET keeps the assistant in the loop for prices and baskets and keeps the money step in your hands.

![The four cards: basket, swapping, done, your coins](docs/screens/cards.png)

*The in-chat cards, rendered from `packages/widget/fixtures`. The amounts and XP on them are fixture values.*

## Status

| Part | State |
|---|---|
| Router, tool contract, cards, landing page (this repo) | Built and tested; `npm test` passes; dry quotes run against the real 1Click API |
| yeet.win landing page | Live |
| Connector at chatgpt.yeet.win (private repo) | Deployed; `/health` and the OAuth metadata respond; sign-in is being enabled |
| Trading on the connector | Switched off until the first supervised live trade |
| Real trades executed | None yet. The first receipt will be committed under `docs/receipts/` with its explorer links and a `replay` command |
| Demo video and X post | Not published yet |

## Verify in 60 seconds

Needs Node 24 or newer (`.nvmrc`) and network access to `1click.chaindefuser.com`. No keys, no funds.

```
git clone https://github.com/chaintail/yeet-win && cd yeet-win
npm install
npm run quote
```

`npm run quote` asks NEAR Intents 1Click for a dry quote: 20 USDC on Base into WIF (6 parts) and BOME (4 parts) on Solana. It creates no deposit address and moves nothing. The two addresses in the command are well formed and random, not wallets. You see:

```
YEET plan yeet_6d597398985d0c7e72d0a06c  DRY (no deposit addresses)  slippage 100 bps  (no API key: +25 bps 1Click fee)
to 7x3qiZtcsqC2paa7p7XnfUffedPDNP7GvZVuMD7VXvDe  refund 0x8dc686928241e69d693a7a7a7270429e3c6c509c
leg         parts    in           out      min out  usd in  usd out  eta s
USDC->WIF       6  12.0     76.759023    75.991432   11.99    11.65     34
USDC->BOME      4   8.0  13720.993081  13583.78315    8.00     7.72     34
total          10    20             -            -   19.99    19.37     34
```

The prices are live and move between runs. The plan id does not: it is a hash of the request (`planId` in `plan.ts`), so you get `yeet_6d597398985d0c7e72d0a06c` too.

Then, in any order:

| Do | See |
|---|---|
| `npm test` | Three suites pass. Contract: `tests 7, pass 7`. Router: `Tests 72 passed \| 3 skipped (75)` (the 3 skipped are the live tests). Cards: `tests 54, pass 54` |
| `npm run replay:example` | A two-coin receipt (WIF received, BOME refunded) replayed against its stored 1Click `/status` answers, with deposit, NEAR and delivery tx links per coin, ending `receipt matches …` ([what it is](examples/receipt/README.md)) |
| `npm run cards` | 40 card previews (basket and its amounts, receipt states, every error, home, spin, portfolio, share pictures, leaderboard, the win-code box). Open `packages/widget/dist/preview/index.html` |
| `npm run test:live -w @yeet/router` | 3 tests against the real 1Click API: catalogue still listed, a YEET plan, a SKEET plan |
| `npm run yeet-router -- help` | The CLI: `quote`, `skeet`, `catalog`, `status`, `track`, `replay` |

`npm install` may print a note about an install script from `esbuild`, which `tsx` and `vitest` use; it is safe to ignore.

## How a trade works

```
person ──"20 USDC into WIF 6 / BOME 4"──> assistant
assistant ── yeet_propose ──> basket card (quote + one-time code, code visible to the card only)
person ── steppers ──> card calls yeet_quote (new revision, new code)
person ── taps YEET ────> card calls execute_trade {proposal_id, revision, confirm}
server ── checks code + limits, live quote ──> one deposit address per coin
USDC on Base ── transfer per coin ──> 1Click deposit address
NEAR Intents solvers ── swap + deliver ──> coins in the person's Solana wallet (or refund to Base)
card polls trade_status every 5 s ──> receipt (status per coin, where the funds are, explorer links)
```

1. The assistant calls `yeet_propose`. The result carries the quote for the card and the confirm code in `_meta`, which the model does not read.
2. The router splits the USDC by parts in whole base units and asks 1Click for one quote per coin, in parallel.
3. The card shows each coin, its cost, the minimum you get, and the total cost. Its steppers set each coin's parts (0 to 99, any total) and show each coin's percent and USDC as you tap; each change re-quotes through `yeet_quote`.
4. A tap calls `execute_trade` with the code for that exact proposal and revision. Only the card can make that call.
5. The server checks the code and limits, takes a live quote, and sends USDC on Base to each coin's deposit address.
6. Solvers swap and deliver to the Solana wallet. A leg that cannot fill is refunded to the Base address.
7. Each leg's 1Click status is polled until final and written into a receipt that can be replayed against 1Click later.

Components, the leg state machine, the receipt format and the failure cases are in [docs/architecture.md](docs/architecture.md).

## Where NEAR Intents is used

All calls go to `https://1click.chaindefuser.com/v0`. Paths are under `packages/router/src`.

| Step | File | Function | Endpoint |
|---|---|---|---|
| Token list (asset ids, decimals) | `oneclick.ts` | `OneClickClient.getTokens` | `GET /tokens` |
| Quote one leg (`EXACT_INPUT`, dry or live) | `oneclick.ts`, `plan.ts` | `OneClickClient.quote`, called per leg by `quoteLegs` | `POST /quote` |
| Basket planning | `plan.ts` | `buildYeetPlan`, `buildSkeetPlan`, `splitByParts`, `planId` | none |
| Tell 1Click the deposit tx hash | `oneclick.ts` | `OneClickClient.submitDeposit` | `POST /deposit/submit` |
| Leg status, receipt, replay | `oneclick.ts`, `receipt.ts` | `status`, `trackPlan`, `applyStatus`, `replay` | `GET /status` |

Every response is validated with zod; 5xx, network errors and timeouts are retried once; every `correlationId` is kept. Assets are the bridged NEP-141 tokens NEAR Intents settles on `intents.near` (for example `nep141:base-0x8335…2913.omft.near` for USDC on Base). The receipt keeps the Base, NEAR and Solana tx hashes of each leg. The full walkthrough, field by field: [docs/near-intents.md](docs/near-intents.md).

## Safety model

- **The trade tool is hidden.** `execute_trade` has `visible: false` in `contracts/yeet-tools.json`; `contracts/yeet-tools.test.mjs` asserts it, asserts its input is exactly `proposal_id`, `revision`, `confirm`, and that no tool's model-visible output mentions `confirm`.
- **Only the card holds the code.** `packages/widget/src/yeet-card.js` keeps it in one closure variable, clears it on use or change, and disables the button at expiry. `packages/widget/test/card.test.mjs` checks that one tap sends exactly one `execute_trade` and that the code appears nowhere else.
- **The server checks every tap.** In the private server: a code bound to account, proposal, revision and quote that lives 120 s and works once; caps per coin, per trade and per day; a cost ceiling; a fresh live quote whose recipient and refund addresses must be your own wallets; a requote when the price moved; a kill switch.

Who holds the keys, the limit defaults, the threat model, and how to run the same swaps with no YEET server: [docs/safety.md](docs/safety.md).

## Tracks

Entered in Unstoppable DeFi, Agent Economy, Memecoins With Mechanics and Open Innovation. [docs/judging.md](docs/judging.md) maps each track's criteria to files and says where an answer is partial or missing.

- **DeFi:** cross-chain swaps through 1Click with refund handling, per-leg receipts, and a dry-run mode.
- **Agent Economy:** an assistant with a hard boundary on spending; it proposes, you sign.
- **Memecoins:** a daily spin and streaks on top of meme-coin baskets; the XP table is in the contract.
- **Open Innovation:** the hidden-tool and card-held code pattern for letting a model prepare a money action without being able to take it.

## Limits and costs

- The dry quote above: 19.99 USD in, about 19.37 USD of coins out, so about 3% of cost at that moment, with a minimum-received floor at 1% slippage. Without a 1Click partner key (`ONECLICK_JWT`) the [1Click docs](https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart) state an extra 0.25% fee, which the CLI flags.
- Estimated time is about 34 seconds after the deposit confirms. Legs run in parallel.
- A quote expires. The confirm code carries an `expires_at`; after it the button turns off and the card offers **Refresh quote**.
- At most 5 coins per basket. Parts are a ratio of whole numbers, 0 to 99 per coin: 6 and 4 is 60% and 40%, 3, 1 and 1 is 60%, 20% and 20%. A coin at 0 is left out; at least one coin needs 1 or more.
- A basket is several independent swaps, so it can partly fill. The receipt says which coins arrived, which were refunded, and where each leg's funds are.
- Meme coins can go to zero. Only your tap trades.

## Coins

`packages/router/src/catalog.json` (at most 25 entries, enforced by `CatalogSchema`). Funding asset: USDC on Base. Tradable on Solana: USDC, SOL, and the meme coins WIF, BOME, TRUMP, PENGU, MELANIA, SPX, TURBO, LOUD, NEARKAT. Asset ids and decimals are copied verbatim from 1Click `/tokens`. `npm run refresh-catalog -w @yeet/router` re-fetches `/tokens`, reports drift and exits 1 on it; a person edits the catalogue.

## Daily spin

| Ready | Spinning | Won |
|---|---|---|
| ![The wheel ready to spin](docs/screens/wheel-ready.png) | ![The wheel spinning](docs/screens/wheel-mid-spin.png) | ![The wheel landed on +17 XP](docs/screens/wheel-won.png) |

The home card carries a prize wheel (`packages/widget/src/wheel.js`). A tap or a swipe starts it, the card calls `daily_spin`, and the wheel lands on the slice that names the XP the server awarded; the client never picks the result. The slices and rules are `x-yeet-spin` in the contract: `xp_won = base_xp (5) + one bonus_xp draw`, plus on a streak milestone `streak_bonus_xp (25)` and a second draw. The landing page mounts the same engine, muted, as its background.

## Repo map

| Path | What it is |
|---|---|
| `packages/router` | NEAR Intents trade router (`src/plan.ts`, `oneclick.ts`, `receipt.ts`, `catalog.ts`), the `yeet-router` CLI (`src/cli.ts`), catalogue refresh and example-receipt scripts |
| `contracts/yeet-tools.json` | Tool contract: schemas, scopes, cards, error catalogue, spin table. See `contracts/README.md` |
| `packages/widget` | The in-chat cards, one self-contained HTML file each, built by `build.mjs`; previews by `scripts/render-fixtures.mjs` |
| `apps/landing` | The yeet.win pages (static HTML, CSS, JS): home, `/docs/`, `/privacy/`, `/terms/` |
| `brand` | Design tokens, logo, mark and app icon as SVG, the brand rules (`README.md`) and a parts sheet (`kit.html`) |
| `examples/receipt` | A replayable receipt and its `/status` answers |
| `docs/` | `architecture.md`, `near-intents.md`, `safety.md`, `judging.md` |

## What is in the private repo

Sign-in (OAuth with the chat host), the wallet code that signs the USDC transfer through Privy, the confirm-code issuer and its limits, XP storage, and the connector host live in a separate private repo, because key handling and session code should not be public. It vendors the router, the tool contract and the cards from a pinned commit of this repo; the live pin is reported at [chatgpt.yeet.win/version](https://chatgpt.yeet.win/version) (`yeet_win_commit`). [docs/safety.md](docs/safety.md) describes what it enforces.

## What is new and what is reused

YEET is built on Folio, our earlier app for trading stocks from a chat assistant. The hackathon counts work from 2026-10-19; every commit in this repo is dated 2026-11-12 (`git log --reverse --format='%ad %s' --date=short`).

| Part | Origin | Commit |
|---|---|---|
| `packages/router` (NEAR Intents router, CLI, receipts, tests) | New | fc26315 to 6803760 |
| `contracts/yeet-tools.json` | New | 20e5da6 |
| `packages/widget` cards (basket, receipt, home, portfolio, leaderboard, errors) | New | cf2e9f3, 372d900 and later |
| `apps/landing` | New | 970b93d and later |
| `packages/widget/src/wheel.js`, `wheel.css` (567 lines) | Started from the prize wheel in Folio's event app; re-skinned and set to land on the server's draw in the same commit | 74b47f3 |
| Private connector (sign-in, accounts, sessions) | Folio's ChatGPT connector, imported and adapted to YEET's tools and scopes in the private repo on 2026-11-12 | private |

Type: the logo and display headings are outlines of Archivo Italic (SIL Open Font License 1.1), built by `brand/tools/outline.py`; no font file ships.

Libraries: zod (runtime validation), TypeScript, tsx, vitest, happy-dom (card tests), @types/node; versions in `package-lock.json`. The NEAR Intents 1Click API and its docs are the only NEAR dependency. The code was written with AI coding agents.

## Licence

All rights reserved by Chaintail Labs Inc., see [LICENSE](LICENSE).
