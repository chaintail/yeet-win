# YEET

Meme-coin trading inside ChatGPT, at [yeet.win](https://yeet.win). Say "@yeet me a win" and a basket card appears in the chat.
YEET buys, SKEET sells. Your own wallet signs each transfer in the card, and NEAR Intents swaps and delivers the coins.
Built by the Folio team. Powered by Folio's execution layer.

You ask for a basket ("20 USDC into WIF and BOME, 6 to 4"). The card shows one row per coin, a stepper on each row, an amount slider, and a live NEAR Intents 1Click quote. Tap **YEET** to buy; **SKEET** sells a coin back to USDC the same way. The trade tool is hidden from the model and runs only with a one-time code that the card alone receives.

![The four cards: basket, swapping, done, your coins](docs/screens/cards.png)

*The in-chat cards, rendered from `packages/widget/fixtures`.*

## Add it to ChatGPT

1. In ChatGPT, add YEET as an app and set its server URL to `https://chatgpt.yeet.win`.
2. Sign in when ChatGPT asks.
3. In any chat, say **@yeet me a win**.

## How a trade works

- Your own Privy embedded wallet signs each transfer inside the ChatGPT card.
- YEET's fee payer co-signs and pays the network fee on Solana. On Base, a gas wallet tops up just in time.
- NEAR Intents 1Click swaps through a per-trade deposit address.
- One swap per coin, and each row lands on its own.
- No server holds a signer on your wallet. Without your signature in the card, nothing moves.

```
you          card (in ChatGPT)         YEET connector          NEAR Intents 1Click
 |  "@yeet me a win"  |                       |                         |
 |------------------->| yeet_propose -------->| quote per coin -------->|
 |                    |<-- basket + code -----|<-- deposit address -----|
 |  tap YEET          |                       |                         |
 |------------------->| execute_trade ------->| sign requests           |
 |  wallet signs      |<----------------------|                         |
 |<-- sign each leg --|                       |                         |
 |------------------->| signed transfer ----->| fee payer co-signs,     |
 |                    |                       | sends to deposit addr ->| deposit notice
 |                    |                       |                         | solvers swap
 |                    |<-- trade_status ------|<-- status --------------| coin lands in
 |<-- receipt per coin|                       |                         | your wallet
```

The first settled trade: 2026-11-13 19:54 ICT, 5 USDC became 31.358427 WIF on Solana. The wallet paid 0 SOL. Receipt: [docs/receipts/first-settled-trade-20261113.json](docs/receipts/first-settled-trade-20261113.json).

Components, the leg state machine, the receipt format and the failure cases are in [docs/architecture.md](docs/architecture.md). The signing flow in the card is in [docs/CARD-SIGNING.md](docs/CARD-SIGNING.md).

## NEAR Intents integration

Every YEET and SKEET trade is a set of NEAR Intents swaps through the 1Click API at `https://1click.chaindefuser.com/v0`. YEET runs no contract of its own. Docs: [docs.near-intents.org](https://docs.near-intents.org).

| What we call | Endpoint | Code (`packages/router/src`) |
|---|---|---|
| Quote with deposit address, one per coin (`EXACT_INPUT`; dry for the card's preview, live for the trade) | `POST /quote` | `OneClickClient.quote`, `quoteLegs` in `plan.ts` |
| Deposit notice: tell 1Click the deposit tx hash so the swap starts at once | `POST /deposit/submit` | `OneClickClient.submitDeposit` |
| Status, polled per coin until final | `GET /status` | `OneClickClient.status`, `trackPlan`, `replay` in `receipt.ts` |
| Token list (asset ids, decimals) | `GET /tokens` | `OneClickClient.getTokens` |

Every response is validated with zod, 5xx and timeouts are retried once, and every `correlationId` is kept. Assets are the bridged NEP-141 tokens NEAR Intents settles on `intents.near`. The receipt keeps the origin, NEAR and destination tx hashes of each coin. Field by field: [docs/near-intents.md](docs/near-intents.md).

## Limits

Limits apply to buys only; sells are never capped. A basket counts as one trade.

| Tier | XP | Per trade | Per day |
|---|---|---|---|
| Noob | under 69 | 25 USDC | 100 USDC |
| Winner | 69 to 1,000 | 100 USDC | 420 USDC |
| VIP | over 1,000 | 500 USDC | 6,767 USDC |

- 3 USDC least per coin.
- 5 coins most per basket. Parts are a ratio of whole numbers, 0 to 99 per coin: 6 and 4 is 60% and 40%.
- Slippage defaults to 1% (100 bps); a quote expires, and the card then offers **Refresh quote**.
- A basket is several independent swaps, so it can partly fill. The receipt says which coins arrived, which were refunded, and where each coin's funds are.
- Without a 1Click partner key (`ONECLICK_JWT`) the [1Click docs](https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart) state an extra 0.25% fee, which the CLI flags.
- Meme coins can go to zero.

## XP, streaks, wheels, leaderboard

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

- **The trade tool is hidden from the model.** `execute_trade` and `submit_trade_signature` have `visible: false` in `contracts/yeet-tools.json`; `contracts/yeet-tools.test.mjs` asserts it and that no tool's model-visible output mentions `confirm`.
- **Only the card holds the code.** `packages/widget/src/yeet-card.js` keeps it in one closure variable and clears it on use or change.
- **Your wallet signs.** The router never holds keys, and YEET holds no signing key for your wallet.

Details and the threat model: [docs/safety.md](docs/safety.md).

## Verify in 60 seconds

Needs Node 24 or newer (`.nvmrc`) and network access to `1click.chaindefuser.com`. No keys, no funds.

```
git clone https://github.com/chaintail/yeet-win && cd yeet-win
npm install
npm run quote
```

`npm run quote` asks NEAR Intents 1Click for a dry quote: 20 USDC on Base into WIF (6 parts) and BOME (4 parts) on Solana. It creates no deposit address and moves nothing. The two addresses in the command are well formed and random, not wallets. The prices are live and move between runs; the plan id does not, because it is a hash of the request, so you get `yeet_6d597398985d0c7e72d0a06c`.

Then, in any order:

| Do | See |
|---|---|
| `npm test` | The contract suite, the router suite and the cards suite pass |
| `npm run replay:example` | A two-coin receipt (WIF received, BOME refunded) replayed against its stored 1Click `/status` answers ([what it is](examples/receipt/README.md)) |
| `npm run cards` | Card previews for every state. Open `packages/widget/dist/preview/index.html` |
| `npm run test:live -w @yeet/router` | Tests against the real 1Click API: catalogue still listed, a YEET plan, a SKEET plan |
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

The connector at `chatgpt.yeet.win` (sign-in, accounts, limits, XP) is a separate private repo. It vendors the router, the tool contract and the cards from a pinned commit of this one; the pin is reported at [chatgpt.yeet.win/version](https://chatgpt.yeet.win/version) (`yeet_win_commit`).

## Tracks

Entered in Unstoppable DeFi, Agent Economy, Memecoins With Mechanics and Open Innovation. [docs/judging.md](docs/judging.md) maps each track's criteria to files.

## Coins

`packages/router/src/catalog.json` (at most 25 entries, enforced by `CatalogSchema`). Tradable on Solana: USDC, SOL, and the meme coins WIF, BOME, TRUMP, PENGU, MELANIA, SPX, TURBO, LOUD, NEARKAT. Asset ids and decimals are copied verbatim from 1Click `/tokens`. `npm run refresh-catalog -w @yeet/router` re-fetches `/tokens`, reports drift and exits 1 on it.

## Credits

- Built by the Folio team. Powered by Folio's execution layer. The wheel engine started from the prize wheel in Folio's event app; the connector is Folio's ChatGPT connector adapted to YEET.
- Operator: Chaintail Labs Inc. (Ontario). Contact: labs@chaintail.xyz.
- Swaps: [NEAR Intents](https://docs.near-intents.org) 1Click. Wallets: Privy embedded wallets.
- Type: the logo and display headings are outlines of Archivo Italic (SIL Open Font License 1.1), built by `brand/tools/outline.py`; no font file ships.
- Libraries: zod, TypeScript, tsx, vitest, happy-dom, esbuild; versions in `package-lock.json`. The code was written with AI coding agents.

## Licence

All rights reserved by Chaintail Labs Inc., see [LICENSE](LICENSE).
