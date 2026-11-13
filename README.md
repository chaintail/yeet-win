# YEET

Meme-coin trading inside ChatGPT, at [yeet.win](https://yeet.win). Say "@yeet me a win" and a basket card appears in the chat.
YEET buys, SKEET sells. Your own wallet signs each transfer in the card, and NEAR Intents swaps and delivers the coins.

You ask for a basket ("20 USDC into WIF and BOME, 6 to 4"). The card shows one row per coin, a stepper on each row, an amount slider, and a live NEAR Intents 1Click quote. **YEET** buys; **SKEET** sells a coin back to USDC the same way. The trade tools are hidden from the model, and the card alone holds the one-time code that runs a trade ([Safety](#safety)).

![The four cards: basket, swapping, done, your coins](docs/screens/cards.png)

*The in-chat cards, rendered from `packages/widget/fixtures`.*

## Verify it yourself

Needs Node 24 or newer (`.nvmrc`, `engines`) and npm. No keys, no wallet, no funds.

```
git clone https://github.com/chaintail/yeet-win && cd yeet-win
npm ci
npm run verify
```

`npm run verify` prints one `PASS`, `WARN`, `FAIL` or `SKIP` line per check and a summary line, and exits non-zero if any check fails. `npm run verify -- --offline` runs only the checks that need no network; CI runs that on every push ([.github/workflows/verify.yml](.github/workflows/verify.yml)). The script is [scripts/verify.mjs](scripts/verify.mjs).

| Check | What it proves |
|---|---|
| contract tests | `contracts/yeet-tools.json` is valid, `execute_trade` and `submit_trade_signature` are hidden from the model, no model-visible output mentions `confirm`, the spin table is well formed |
| router tests | Plans, the 1Click client (zod validation, one retry on 5xx and timeouts), receipts, the CLI, all against stored 1Click answers in `packages/router/test/fixtures` |
| widget tests | Every card state renders from its fixture, the signing state machine, the wheel lands on the slice the server names |
| typecheck | The router compiles under `tsc`; the card sources parse |
| build, card sizes | The router and the cards build; each card template in `packages/widget/dist` is under 300 KB |
| server `/version` (live) | [chatgpt.yeet.win/version](https://chatgpt.yeet.win/version) answers, reports whether trading is open or paused, and serves the tiers in [Limits](#limits) |
| server sign-in (live) | The MCP endpoint at `https://chatgpt.yeet.win` refuses calls without sign-in and offers the `yeet:prepare` OAuth scope (`yeet:trade` before the rename) |
| server pin (live) | `yeet_win_commit` from `/version` is a commit of this repo (WARN if your clone does not have it) |
| landing (live) | [yeet.win](https://yeet.win) answers 200 |
| receipt origin tx (live) | The [first settled trade](#the-first-settled-trade)'s transfer is on Solana mainnet with no error, YEET's fee payer paid the fee, the wallet signed it, and the wallet's SOL balance did not change |
| receipt payout tx (live) | The WIF payout of that trade is on Solana mainnet with no error |
| receipt 1Click status (live) | 1Click `/status` for its deposit address reads `SUCCESS`, 5 USDC in, 31.358427 WIF out, with the same two tx hashes |
| 1Click quote (live) | A dry 1Click quote for 5 USDC (Solana) into WIF; WARN if 1Click has no quote right now |
| `npm run quote` (live) | The CLI's dry quote below returns plan `yeet_6d597398985d0c7e72d0a06c` and creates no deposit address; WARN if no quote right now |
| catalogue (live) | Every coin in `packages/router/src/catalog.json` is still listed by 1Click `/tokens` with the same asset id and decimals; WARN on drift |

Live checks read public endpoints only: `chatgpt.yeet.win`, `yeet.win`, `api.mainnet-beta.solana.com` (15 s timeout, one retry) and `1click.chaindefuser.com`.

## What you can and cannot run from this repo

The cards, the router and the tool contract run and are tested here: `npm run verify` and `npm test` need nothing outside this repo. Trades execute on the hosted backend at `chatgpt.yeet.win` (sign-in, accounts, limits, XP, the fee payer), which is a separate private repo and is added to ChatGPT as an app. It vendors the router, the tool contract and the cards from a pinned commit of this repo, reported as `yeet_win_commit` at [chatgpt.yeet.win/version](https://chatgpt.yeet.win/version). The same endpoint reports `trading`: when it reads `paused`, the card answers a trade with `TRADING_PAUSED` ([fixture](packages/widget/fixtures/error-TRADING_PAUSED.json)).

To try it in ChatGPT:

1. In ChatGPT, open **Settings**, then **Apps**, and turn on **Developer mode** under **Advanced settings**.
2. Choose **Create app**, name it YEET, set the MCP server URL to `https://chatgpt.yeet.win`, keep OAuth as the authentication, and create it.
3. Sign in when ChatGPT asks.
4. In any chat, say **@yeet me a win**. A trade asks your wallet to sign in the card; nothing is sent without that signature.

## How a trade works

- Your own Privy embedded wallet signs each transfer inside the ChatGPT card ([docs/CARD-SIGNING.md](docs/CARD-SIGNING.md), `packages/widget/src/trade-signing.js`).
- On Solana, YEET's fee payer co-signs and pays the network fee, so the wallet needs no SOL. The first settled trade shows both, and `npm run verify` checks it on chain.
- NEAR Intents 1Click swaps through a per-trade deposit address.
- One swap per coin, and each row lands on its own (`quoteLegs` in `packages/router/src/plan.ts`).

```
you          card (in ChatGPT)         YEET connector          NEAR Intents 1Click
 |  "@yeet me a win"  |                       |                         |
 |------------------->| yeet_propose -------->| quote per coin -------->|
 |                    |<-- basket + code -----|<-- deposit address -----|
 |  YEET ready         |                       |                         |
 |------------------->| execute_trade ------->| sign requests           |
 |  wallet signs      |<----------------------|                         |
 |<-- sign each leg --|                       |                         |
 |------------------->| signed transfer ----->| fee payer co-signs,     |
 |                    |                       | sends to deposit addr ->| deposit notice
 |                    |                       |                         | solvers swap
 |                    |<-- trade_status ------|<-- status --------------| coin lands in
 |<-- receipt per coin|                       |                         | your wallet
```

Components, the leg state machine, the receipt format and the failure cases are in [docs/architecture.md](docs/architecture.md).

### The first settled trade

2026-11-13 19:54 ICT: 5 USDC became 31.358427 WIF on Solana. The wallet paid 0 SOL.

- Wallet's transfer, co-signed by the fee payer: [27oadF6R...](https://solscan.io/tx/27oadF6RbR8ZKzvWawAQJiYoxT5ci7aNcRdJBMcgFSoVqUeXWCwRCaQn9qBsq2PMfSEEvjMJ8LF9wFpiZVzUsfRd)
- WIF arriving in the wallet: [4mkAHcUY...](https://solscan.io/tx/4mkAHcUYaKhUkf8KqjgPuQkghECP1oWP9wumEHA4wFnaSvXzoC79N534SYhEKCTJgDkBVwkiC58d8nJKFxwC6SCL)
- 1Click status: [deposit address 2eVTzn36...](https://1click.chaindefuser.com/v0/status?depositAddress=2eVTzn362e89mTJTpp6Le247JUUZxL2sXaA8PrzPm3wh)
- Receipt: [docs/receipts/first-settled-trade-20261113.json](docs/receipts/first-settled-trade-20261113.json)

## NEAR Intents integration

Every YEET and SKEET trade is a set of NEAR Intents swaps through the 1Click API at `https://1click.chaindefuser.com/v0`. Docs: [docs.near-intents.org](https://docs.near-intents.org).

| What we call | Endpoint | Code (`packages/router/src`) |
|---|---|---|
| Quote with deposit address, one per coin (`EXACT_INPUT`; dry for the card's preview, live for the trade) | `POST /quote` | `OneClickClient.quote`, `quoteLegs` in `plan.ts` |
| Deposit notice: tell 1Click the deposit tx hash so the swap starts at once | `POST /deposit/submit` | `OneClickClient.submitDeposit` |
| Status, polled per coin until final | `GET /status` | `OneClickClient.status`, `trackPlan`, `replay` in `receipt.ts` |
| Token list (asset ids, decimals) | `GET /tokens` | `OneClickClient.getTokens` |

Every response is validated with zod, 5xx and timeouts are retried once, and every `correlationId` is kept (`oneclick.ts`, tested in `packages/router/test/oneclick.test.ts`). Assets are the bridged NEP-141 tokens NEAR Intents settles on `intents.near`. The receipt keeps the origin, NEAR and destination tx hashes of each coin. Field by field: [docs/near-intents.md](docs/near-intents.md).

## Limits

Served by [chatgpt.yeet.win/version](https://chatgpt.yeet.win/version) (`limits.tiers`); `npm run verify` checks this table against it. Limits apply to buys only; sells are never capped. A basket counts as one trade ([docs/safety.md](docs/safety.md), the tier description in `contracts/yeet-tools.json`).

| Tier | XP | Per trade | Per day |
|---|---|---|---|
| Noob | under 69 | 25 USDC | 100 USDC |
| Winner | 69 to 1,000 | 100 USDC | 420 USDC |
| VIP | over 1,000 | 500 USDC | 6,767 USDC |

- 3 USDC least per coin (`min_leg_usdc` at `/version`).
- 5 coins most per basket (`maxItems: 5` in `contracts/yeet-tools.json`). Parts are a ratio of whole numbers, 0 to 99 per coin: 6 and 4 is 60% and 40% (`MAX_PARTS` in `packages/router/src/plan.ts`).
- Slippage defaults to 1% (100 bps, `DEFAULT_SLIPPAGE_BPS` in `plan.ts`); a quote expires, and the card then offers **Refresh quote** ([fixture](packages/widget/fixtures/receipt-requote.json)).
- A basket is several independent swaps, so it can partly fill. The receipt says which coins arrived, which were refunded, and where each coin's funds are ([examples/receipt](examples/receipt/README.md)).
- Without a 1Click partner key (`ONECLICK_JWT`) the [1Click docs](https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart) state an extra 0.25% fee, which the CLI flags.
- Meme coins can go to zero.

## XP, streaks, wheels, leaderboard

Defined in `contracts/yeet-tools.json` and [contracts/README.md](contracts/README.md); the cards and how they read each field are in `packages/widget/src` and [docs/WHEEL-CARD.md](docs/WHEEL-CARD.md).

- **XP** for every trade and every spin. XP sets your tier.
- **Streaks.** Consecutive days build a streak. Day 3 and day 7 are milestones, and they repeat; each gives an extra spin.
- **Daily wheel.** Every slice is a meme coin. A spin pays XP and adds a stamp of that coin; stamps fill cards of 7.
- **Lucky wheel.** Five hot coins. YEET 5 USDC into the coin it lands on for a bonus spin and a stamp.
- **Leaderboard** ranks players in the chat.

| Ready | Spinning | Won |
|---|---|---|
| ![The wheel ready to spin](docs/screens/wheel-ready.png) | ![The wheel spinning](docs/screens/wheel-mid-spin.png) | ![The wheel landed on +17 XP](docs/screens/wheel-won.png) |

The server draws; the card lands on the slice the server names. The draw table is `x-yeet-spin` in `contracts/yeet-tools.json`. Card details: [docs/WHEEL-CARD.md](docs/WHEEL-CARD.md).

## Safety

- **The trade tools are hidden from the model.** `execute_trade` and `submit_trade_signature` have `visible: false` in `contracts/yeet-tools.json`; `contracts/yeet-tools.test.mjs` asserts it and that no tool's model-visible output mentions `confirm`.
- **Only the card holds the code.** `packages/widget/src/yeet-card.js` keeps it in one closure variable and clears it on use or change.
- **Your wallet signs.** The router in this repo holds no keys; each transfer is signed by the wallet in the card, as the first settled trade shows on chain.

Details and the threat model: [docs/safety.md](docs/safety.md).

## More to run

| Do | See |
|---|---|
| `npm test` | The contract suite, the router suite and the cards suite |
| `npm run quote` | A dry 1Click quote: 20 USDC on Base into WIF (6 parts) and BOME (4 parts) on Solana. No deposit address, nothing moves. The two addresses in the command are random and well formed. Prices move between runs; the plan id is a hash of the request, so it stays `yeet_6d597398985d0c7e72d0a06c` |
| `npm run replay:example` | A two-coin receipt (WIF received, BOME refunded) replayed against its stored 1Click `/status` answers ([what it is](examples/receipt/README.md)) |
| `npm run cards` | Card previews for every state. Open `packages/widget/dist/preview/index.html` |
| `npm run test:live -w @yeet/router` | Tests against the real 1Click API: catalogue still listed, a YEET plan, a SKEET plan (dry quotes; needs network) |
| `npm run yeet-router -- help` | The CLI: `quote`, `skeet`, `catalog`, `status`, `track`, `replay` |

## Repo layout

| Path | What it is |
|---|---|
| `packages/router` | NEAR Intents trade router (`src/plan.ts`, `oneclick.ts`, `receipt.ts`, `catalog.ts`, `spin-table.ts`), the `yeet-router` CLI (`src/cli.ts`), the coin catalogue (`src/catalog.json`), catalogue refresh and example-receipt scripts, tests |
| `packages/widget` | The in-chat cards, one self-contained HTML file each, built by `build.mjs`: basket and receipt (`src/yeet-card.js`), signing state machine (`src/trade-signing.js`), wheel cards (`src/wheel-card.js`), the landing wheel (`src/wheel.js`), the Privy signer bundle (`signer/yeet-signer.js`), fixtures, previews and tests |
| `contracts` | `yeet-tools.json`, the tool contract (schemas, scopes, cards, error catalogue, spin table), its validator and test. See `contracts/README.md` |
| `apps/landing` | The yeet.win pages (static HTML, CSS, JS): home, `/docs/`, `/privacy/`, `/terms/` |
| `brand` | Design tokens, logo, mark and app icon as SVG, the brand rules and a parts sheet (`kit.html`) |
| `examples/receipt` | A replayable receipt and its `/status` answers |
| `docs` | `architecture.md`, `near-intents.md`, `safety.md`, `CARD-SIGNING.md`, `WHEEL-CARD.md`, `judging.md`, `receipts/`, `screens/` |
| `scripts/verify.mjs` | `npm run verify` |

## Tracks

Entered in Unstoppable DeFi, Agent Economy, Memecoins With Mechanics and Open Innovation. [docs/judging.md](docs/judging.md) maps each track's criteria to files.

## Coins

`packages/router/src/catalog.json` (at most 25 entries, enforced by `CatalogSchema` in `catalog.ts`). Tradable on Solana: USDC, SOL, and the meme coins WIF, BOME, TRUMP, PENGU, MELANIA, SPX, TURBO, LOUD, NEARKAT. Asset ids and decimals are copied verbatim from 1Click `/tokens`; `npm run verify` checks they still match, and `npm run refresh-catalog -w @yeet/router` re-fetches `/tokens`, reports drift and exits 1 on it.

## Credits

- Built by the Folio team. Powered by Folio's execution layer, which runs the hosted backend at `chatgpt.yeet.win`.
- Earlier work: the wheel engine started from the prize wheel in Folio's event app; the connector is Folio's ChatGPT connector adapted to YEET. Commit dates: `git log --reverse`; see [docs/judging.md](docs/judging.md).
- Operator: Chaintail Labs Inc. (Ontario). Contact: labs@chaintail.xyz.
- Swaps: [NEAR Intents](https://docs.near-intents.org) 1Click. Wallets: Privy embedded wallets.
- Type: the logo and display headings are outlines of Archivo Italic (SIL Open Font License 1.1), built by `brand/tools/outline.py`; no font file ships.
- Libraries: zod, TypeScript, tsx, vitest, happy-dom, esbuild; versions in `package-lock.json`. The code was written with AI coding agents.

## Licence

All rights reserved by Chaintail Labs Inc., see [LICENSE](LICENSE).
