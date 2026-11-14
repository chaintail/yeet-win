<!-- VIDEO LINK: (one line, added before submission) -->
<!-- X POST LINK: (one line, added before submission) -->

# YEET

Meme-coin trading inside ChatGPT, at [yeet.win](https://yeet.win). Built at the NEAR Hackathon. You can't win if you don't YEET.

YEET is an MCP server that ChatGPT talks to, plus the cards it shows in the chat. You connect once (Google, Apple, or email and a code) and everything else happens in the conversation: say "@yeet me a win", ask for a basket ("20 USDC into WIF and BOME, 6 to 4"), and a card appears with one row per coin, an amount, and a live NEAR Intents 1Click quote. **YEET** buys. **SKEET** sells a coin back to USDC.

- **Your own wallet approves every trade.** You press and hold the button on the card, and your own Privy embedded wallet signs. No server holds a signer on anyone's wallet.
- **YEET pays the gas.** On Solana YEET's fee payer co-signs and pays the network fee; on Base a gas wallet tops up just in time. YEET adds no fee of its own.
- **NEAR Intents does the swap**, chain to chain, through the 1Click API.
- **The model cannot trade.** The trade tools are hidden from it, and only the card holds the one-time code that starts a trade ([Safety](#safety)).

![The four cards: basket, swapping, done, your coins](docs/screens/cards.png)

*The in-chat cards, rendered from `packages/widget/fixtures`.*

## Status

| Piece | State |
|---|---|
| Landing page, [yeet.win](https://yeet.win) | Live. Source: `apps/landing` |
| MCP server, `https://chatgpt.yeet.win` | Live. [`/version`](https://chatgpt.yeet.win/version) reports its own commit (`server_commit`, `60a239c`) and the commit of this repo its cards, router and tool contract were built from (`yeet_win_commit`, `41db35e`) |
| Trading | Live, and limited to an allow-list of accounts: today the operator's own account. Any other account can sign in, get quotes, spin the wheel and see every card; its trade is answered with `TRADING_PAUSED` and nothing moves |
| Buys and sells through 1Click, chain to chain | Settled with real funds on Solana and on Base ([Measured with real funds](#measured-with-real-funds)) |
| A 5-coin basket in one Solana transaction | Settled with real funds, one approval |
| Balances held inside `intents.near` under the person's own key | Measured with real funds from a test wallet: a 3-coin buy with one approval in 28.6 s. The production cards use the 1Click chain-to-chain route |
| EIP-7702 batch on Base | Measured with real funds: one type-4 transaction, two USDC transfers, gas paid by YEET's gas wallet |
| XP, streaks, daily wheel, lucky wheel, stamps, leaderboards | Live on the server; the cards and the draw table are in this repo |

## What you can check, with and without an account

**With no account, no keys and no funds** (everything in [Verify it yourself](#verify-it-yourself) and [More to run](#more-to-run)):

- run the three test suites, the typecheck and the build;
- get a real 1Click dry quote from the CLI (`npm run quote`);
- replay a stored receipt against its stored 1Click answers (`npm run replay:example`);
- render every card state and open the previews in a browser (`npm run cards`);
- check the live server's version, limits and sign-in wall, and check the first settled trade on Solana mainnet (`npm run verify`).

**With sign-in** (add the server to ChatGPT, below): the overview, the terms, quotes and baskets, the daily wheel and the lucky wheel, the leaderboards, your account and the Add funds card.

**Trading** needs an account on the allow-list. Every trade in [Measured with real funds](#measured-with-real-funds) was run by the operator and can be checked on a public explorer.

To add YEET to ChatGPT:

1. In ChatGPT, open **Settings**, then **Apps**, and turn on **Developer mode** under **Advanced settings**.
2. Choose **Create app**, name it YEET, set the MCP server URL to `https://chatgpt.yeet.win`, keep OAuth as the authentication, and create it.
3. Sign in when ChatGPT asks.
4. In any chat, say **@yeet me a win**.

## Verify it yourself

Needs Node 24 or newer (`.nvmrc`, `engines`) and npm. No keys, no wallet, no funds.

```
git clone https://github.com/chaintail/yeet-win && cd yeet-win
npm ci
npm run verify
```

`npm run verify` prints one `PASS`, `WARN`, `FAIL` or `SKIP` line per check and a summary line, and exits non-zero if any check fails. On a fresh clone it runs 25 checks. `npm run verify -- --offline` runs the 15 that need no network and skips the other 10; CI runs that on every push ([.github/workflows/verify.yml](.github/workflows/verify.yml)). The script is [scripts/verify.mjs](scripts/verify.mjs).

| Check | What it proves |
|---|---|
| contract tests (9) | `contracts/yeet-tools.json` is valid, `execute_trade` and `submit_trade_signature` are hidden from the model, no model-visible output mentions `confirm`, the spin table is well formed |
| router tests (77) | Plans, the 1Click client (zod validation, one retry on 5xx and timeouts), receipts, the CLI, all against stored 1Click answers in `packages/router/test/fixtures` |
| widget tests (219) | Every card state renders from its fixture, press and hold, the signing state machine, the hand-off to the YEET page, the wheel lands on the slice the server names |
| typecheck | The router compiles under `tsc`; the card sources parse |
| build, card sizes (10 lines) | The router and the cards build; each of the 10 card templates in `packages/widget/dist` is under 300 KB |
| server `/version` (live) | [chatgpt.yeet.win/version](https://chatgpt.yeet.win/version) answers, reports whether trading is live or paused, and serves the tiers in [Limits](#limits) |
| server pin (live) | `yeet_win_commit` from `/version` is a commit of this repo (WARN if your clone does not have it) |
| server sign-in (live) | The MCP endpoint at `https://chatgpt.yeet.win` answers 401 without sign-in and offers the `yeet:prepare` OAuth scope |
| landing (live) | [yeet.win](https://yeet.win) answers 200 |
| receipt origin tx (live) | The [first settled trade](#measured-with-real-funds)'s transfer is on Solana mainnet with no error, YEET's fee payer paid the fee, the wallet signed it, and the wallet's SOL balance did not change |
| receipt payout tx (live) | The WIF payout of that trade is on Solana mainnet with no error |
| receipt 1Click status (live) | 1Click `/status` for its deposit address reads `SUCCESS`, 5 USDC in, 31.358427 WIF out, with the same two tx hashes |
| 1Click quote (live) | A dry 1Click quote for 5 USDC (Solana) into WIF |
| `npm run quote` (live) | The CLI's dry quote below returns plan `yeet_6d597398985d0c7e72d0a06c` and creates no deposit address |
| catalogue (live) | Every coin in `packages/router/src/catalog.json` is still listed by 1Click `/tokens` with the same asset id and decimals; WARN on drift |

Live checks read public endpoints only: `chatgpt.yeet.win`, `yeet.win`, `api.mainnet-beta.solana.com` (15 s timeout, one retry) and `1click.chaindefuser.com`.

The two quote checks ask 1Click for live liquidity. When 1Click answers "Quoting for this pair is not available" they print `WARN`, the run still passes, and `npm run quote` exits 1 with that message; run it again.

## More to run

| Do | See |
|---|---|
| `npm test` | The contract suite (9 tests), the router suite (77 passed, 3 live tests skipped) and the cards suite (219 tests) |
| `npm run quote` | A dry 1Click quote: 20 USDC on Base into WIF (6 parts) and BOME (4 parts) on Solana. No deposit address, nothing moves. The two addresses in the command are random and well formed. Prices move between runs; the plan id is a hash of the request, so it stays `yeet_6d597398985d0c7e72d0a06c` |
| `npm run replay:example` | A two-coin receipt (WIF received, BOME refunded) replayed against its stored 1Click `/status` answers ([what it is](examples/receipt/README.md)) |
| `npm run cards` | 66 card previews, one per state. Open `packages/widget/dist/preview/index.html` |
| `npm run test:live -w @yeet/router` | 3 tests against the real 1Click API: catalogue still listed, a YEET plan, a SKEET plan (dry quotes; needs network) |
| `npm run yeet-router -- help` | The CLI: `quote`, `skeet`, `catalog`, `status`, `track`, `replay` |

## How a trade works

- You ask for coins. The model calls `yeet_propose`; the server quotes each coin on 1Click (a dry quote, no deposit address) and the basket card shows it.
- You press and hold **YEET** (0.8 s; letting go cancels). The card sends the one-time code it alone holds, the server takes a live quote with a 1Click deposit address per coin and answers with the transfers to sign.
- Your own Privy embedded wallet signs inside the card ([docs/CARD-SIGNING.md](docs/CARD-SIGNING.md), `packages/widget/src/trade-signing.js`). The first trade on a device asks once for a code sent to your email ("Trust this device"). An account that connected with Google or Apple finishes its trade on a YEET page that the card opens, with the same press and hold, until it has confirmed an email once ([docs/CARDS.md](docs/CARDS.md)).
- The server sends the signed transfer. On Solana, YEET's fee payer co-signs and pays the network fee, so the wallet needs no SOL, and a basket of up to 5 coins is one transaction with one approval. On Base a gas wallet tops up the wallet for the transfer.
- NEAR Intents solvers swap, and each coin lands in your own wallet. The card follows 1Click `/status` per coin and becomes the receipt.
- USDC can be on Solana or on Base; the coins are on Solana.

```
you          card (in ChatGPT)         YEET server             NEAR Intents 1Click
 |  "@yeet me a win"  |                       |                         |
 |------------------->| yeet_propose -------->| quote per coin -------->|
 |                    |<-- basket + code -----|<-- dry quote -----------|
 |  press and hold    |                       |                         |
 |------------------->| execute_trade ------->| live quote ------------>|
 |                    |<-- sign requests -----|<-- deposit address -----|
 |  wallet signs      |                       |                         |
 |------------------->| signed transfer ----->| fee payer co-signs,     |
 |                    |                       | sends to deposit addr ->| deposit notice
 |                    |                       |                         | solvers swap
 |                    |<-- trade_status ------|<-- status --------------| coin lands in
 |<-- receipt per coin|                       |                         | your wallet
```

Components, the leg state machine, the receipt format and the failure cases are in [docs/architecture.md](docs/architecture.md).

## Measured with real funds

All on mainnet, 13 and 14 Nov 2026. Each row has a receipt in [docs/receipts](docs/receipts/README.md) and transactions anyone can open. Times run from the approval to the last coin arriving.

### The production route: 1Click, chain to chain

| Trade | Time | Quoted cost | Transaction the wallet signed |
|---|---|---|---|
| Buy on Solana: 5 USDC became 31.358427 WIF | 171 s | 5.69% | [27oadF6R...](https://solscan.io/tx/27oadF6RbR8ZKzvWawAQJiYoxT5ci7aNcRdJBMcgFSoVqUeXWCwRCaQn9qBsq2PMfSEEvjMJ8LF9wFpiZVzUsfRd) |
| Buy from Base: 5 USDC became 32.710195 WIF | 114 s | 1.58% | [0x599f99a1...](https://basescan.org/tx/0x599f99a1cbbe3d8f93ab04dd9fe1f971de357c71c739e92ad90c53d56a80888d) |
| Sell on Solana: 32.034311 WIF back to USDC | 174 s | 0.79% | [3SuKB9Hg...](https://solscan.io/tx/3SuKB9HgWFNx6DuHgjoVaW2sgd5xpjAXByppDF1EQBDF4vBRFRwwL9T1mBDBG9sq8hkuxnh4VrtAmocK3oPDTxUS) |
| Basket on Solana: 15 USDC became WIF, BOME, PENGU, TRUMP and SPX, in one transaction with one approval | 183 s | 5.74% | [45WR7tVq...](https://solscan.io/tx/45WR7tVqdD7tiRyUn699xKcqjf5D4U2sfHQtyytJiUQQxLggeCuTuGzVRgFUWHi66DnndAMvFAyZ9BSKy8WtYTBw) |

The quoted cost is the whole difference between the USD value going in and the value coming out at quote time, at trade sizes of 3 to 5 USDC per coin. In the three Solana transactions YEET's fee payer, `AV9BvMRAtbQsgk2JCJ7WdhMq1GweE3WyHFx8gkd7iVsJ`, is the fee payer and the wallet is the second signer; the wallet's SOL balance stayed 0.

The first row is the first settled trade (2026-11-13 19:54 ICT), and `npm run verify` checks it on chain:

- WIF arriving in the wallet: [4mkAHcUY...](https://solscan.io/tx/4mkAHcUYaKhUkf8KqjgPuQkghECP1oWP9wumEHA4wFnaSvXzoC79N534SYhEKCTJgDkBVwkiC58d8nJKFxwC6SCL)
- 1Click status: [deposit address 2eVTzn36...](https://1click.chaindefuser.com/v0/status?depositAddress=2eVTzn362e89mTJTpp6Le247JUUZxL2sXaA8PrzPm3wh)
- Receipt: [docs/receipts/first-settled-trade-20261113.json](docs/receipts/first-settled-trade-20261113.json)

### Balances inside `intents.near`

Run from a test wallet. The USDC and the coins stay inside the `intents.near` contract, under the person's own key; a trade is one signed intent, settled on NEAR with `execute_intents`.

| Step | Result | NEAR transaction |
|---|---|---|
| Buy 3 coins (WIF, BOME, TRUMP) with 3 USDC, one approval | 28.6 s from quote to settled, of which 24.2 s was getting the coins and 3.1 s the settlement | [GLqcdPaH...](https://nearblocks.io/txns/GLqcdPaHPpPrrd2ksyPULRst6B74d3LqfGhukQFDPsfn) |
| Sell all the WIF back to USDC | USDC in the person's balance 4 s after the approval | [6c8B85bY...](https://nearblocks.io/txns/6c8B85bYKjuN4dgE3jZrRemTh2qTewbWKzQMuREzPnCX) |
| Withdraw BOME to the Solana wallet | 72 s from the signed withdrawal to the coins on Solana | [DvmhxXEh...](https://nearblocks.io/txns/DvmhxXEhKQwckfrepyUuC7oi5qaVV9exVHag6YiCHFDz) |

The counterparty of the buy and the sell was YEET's own solver account, which got the coins from 1Click inside `intents.near` (no partner key). The step logs are in [docs/receipts/intents-live](docs/receipts/intents-live).

### An EIP-7702 batch on Base

The wallet signed an EIP-7702 authorization to Uniswap's Calibur contract and one batch of two USDC transfers. YEET's gas wallet sent both in one type-4 transaction and paid 0.000000887 ETH for it: [0x10f2ac2f...](https://basescan.org/tx/0x10f2ac2f0ce89a86241f81d59d98a05211b9000005c904c56c7c492dde1cde00). Receipt: [docs/receipts/base-7702-spike-live.json](docs/receipts/base-7702-spike-live.json).

The code that ran these two results (the `intents.near` balance route and the 7702 batch) is in the hosted server's private repo. The receipts and the transactions are public.

## NEAR Intents integration

Every YEET and SKEET trade is a set of NEAR Intents swaps through the 1Click API at `https://1click.chaindefuser.com/v0`. Docs: [docs.near-intents.org](https://docs.near-intents.org).

| What we call | Endpoint | Code (`packages/router/src`) |
|---|---|---|
| Quote, one per coin (`EXACT_INPUT`; dry for the card's preview, live with a deposit address for the trade) | `POST /quote` | `OneClickClient.quote`, `quoteLegs` in `plan.ts` |
| Deposit notice: tell 1Click the deposit tx hash so the swap starts at once | `POST /deposit/submit` | `OneClickClient.submitDeposit` |
| Status, polled per coin until final | `GET /status` | `OneClickClient.status`, `trackPlan`, `replay` in `receipt.ts` |
| Token list (asset ids, decimals) | `GET /tokens` | `OneClickClient.getTokens` |

Every response is validated with zod, 5xx and timeouts are retried once, and every `correlationId` is kept (`oneclick.ts`, tested in `packages/router/test/oneclick.test.ts`). Assets are the bridged NEP-141 tokens NEAR Intents settles on `intents.near`. The receipt keeps the origin, NEAR and destination tx hashes of each coin. Field by field: [docs/near-intents.md](docs/near-intents.md).

The hosted server runs this router, compiled from the pinned commit. The CLI in this repo plans the Base-funded route (`buildYeetPlan`, `buildSkeetPlan`); for USDC on Solana the server builds the same legs with the same client and leg shape.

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

- **XP** for every trade and every spin. XP sets your tier, and the tier sets how much you can YEET.
- **Streaks.** Consecutive days build a streak. Day 3 and day 7 are milestones, and they repeat; each gives an extra spin.
- **Daily wheel.** Every slice is a meme coin. A spin pays XP and adds a stamp of that coin; stamps fill cards of 7.
- **Lucky wheel.** Five hot coins. YEET 5 USDC into the coin it lands on for a bonus spin and a stamp.
- **Leaderboards** rank players by XP, by USDC won and lost on SKEETs, by best percent win, and by coin.

| Ready | Spinning | Won |
|---|---|---|
| ![The wheel ready to spin](docs/screens/wheel-ready.png) | ![The wheel spinning](docs/screens/wheel-mid-spin.png) | ![The wheel landed on +17 XP](docs/screens/wheel-won.png) |

The server draws; the card lands on the slice the server names. The draw table is `x-yeet-spin` in `contracts/yeet-tools.json`.

## Safety

- **The trade tools are hidden from the model.** `execute_trade` and `submit_trade_signature` have `visible: false` in `contracts/yeet-tools.json`; `contracts/yeet-tools.test.mjs` asserts it and that no tool's model-visible output mentions `confirm`.
- **Only the card holds the code.** `packages/widget/src/yeet-card.js` keeps it in one closure variable and clears it on use or change.
- **Your wallet signs.** No server holds a signer on a person's wallet, and the router in this repo holds no keys. The fee payer and the gas wallet pay network fees; they cannot move a person's funds.

Details and the threat model: [docs/safety.md](docs/safety.md).

## Repo layout

| Path | What it is |
|---|---|
| `packages/router` | NEAR Intents trade router (`src/plan.ts`, `oneclick.ts`, `receipt.ts`, `catalog.ts`, `spin-table.ts`), the `yeet-router` CLI (`src/cli.ts`), the coin catalogue (`src/catalog.json`), catalogue refresh and example-receipt scripts, tests |
| `packages/widget` | The in-chat cards, one self-contained HTML file each, built by `build.mjs`: the card runtime (`src/yeet-card.js`), signing state machine (`src/trade-signing.js`), wheel cards (`src/wheel-card.js`), the landing wheel (`src/wheel.js`), the Privy signer source (`signer/yeet-signer.js`), fixtures, previews and tests |
| `contracts` | `yeet-tools.json`, the tool contract (22 tools: schemas, scopes, cards, error catalogue, spin table), its validator and test. See `contracts/README.md` |
| `apps/landing` | The yeet.win pages (static HTML, CSS, JS): home, `/docs/`, `/privacy/`, `/terms/` |
| `brand` | Design tokens, logo, mark and app icon as SVG, the brand rules and a parts sheet (`kit.html`) |
| `examples/receipt` | A replayable receipt and its `/status` answers |
| `docs` | `architecture.md`, `near-intents.md`, `safety.md`, `CARDS.md`, `CARD-SIGNING.md`, `WHEEL-CARD.md`, `judging.md`, `receipts/`, `screens/` |
| `scripts/verify.mjs` | `npm run verify` |

The hosted server at `chatgpt.yeet.win` (sign-in, accounts, limits, XP, the fee payer, the gas wallet) is a separate private repo. It builds the router, the tool contract and the cards from a pinned commit of this repo and reports that commit at `/version`.

## Tracks

Primary track: **Memecoins With Mechanics**. [docs/judging.md](docs/judging.md) maps that track's criteria to files, and does the same for Unstoppable DeFi, Open Innovation and Agent Economy.

## Coins

`packages/router/src/catalog.json` (at most 25 entries, enforced by `CatalogSchema` in `catalog.ts`). Tradable on Solana: USDC, SOL, and the meme coins WIF, BOME, TRUMP, PENGU, MELANIA, SPX, TURBO, LOUD, NEARKAT. Asset ids and decimals are copied verbatim from 1Click `/tokens`; `npm run verify` checks they still match, and `npm run refresh-catalog -w @yeet/router` re-fetches `/tokens`, reports drift and exits 1 on it.

## Credits

- Built by the Folio team. Powered by Folio's execution layer, which runs the hosted server at `chatgpt.yeet.win`.
- Earlier work: the wheel engine started from the prize wheel in Folio's event app; the server is Folio's ChatGPT connector adapted to YEET. Commit dates: `git log --reverse`; see [docs/judging.md](docs/judging.md).
- Operator: Chaintail Labs Inc. (Ontario). Contact: labs@chaintail.xyz.
- Swaps: [NEAR Intents](https://docs.near-intents.org) 1Click. Wallets: Privy embedded wallets.
- Type: the logo and display headings are outlines of Archivo Italic (SIL Open Font License 1.1), built by `brand/tools/outline.py`; no font file ships.
- Libraries: zod, TypeScript, tsx, vitest, happy-dom, esbuild; versions in `package-lock.json`. The code was written with AI coding agents.

## Licence

All rights reserved by Chaintail Labs Inc., see [LICENSE](LICENSE).
