# For judges: criteria to files

This maps the hackathon rules and the tracks to the code that answers them, and says plainly where an answer is partial or absent. Commands run from the repo root after `npm ci` (Node 24, see `.nvmrc`).

Primary track: **Memecoins With Mechanics**.

## What runs where

| Piece | Where | Can you check it |
|---|---|---|
| Router (plans, the 1Click client, receipts, the CLI), tool contract, cards, landing page | this repo | Yes: `npm run verify`, `npm test`, `npm run quote`, `npm run replay:example`, `npm run cards` |
| The MCP server at `https://chatgpt.yeet.win` (sign-in, accounts, the code issuer, limits, XP, the fee payer, the gas wallet) | a private repo | From outside: [`/version`](https://chatgpt.yeet.win/version) reports its commit (`server_commit`, `60a239c`) and the commit of this repo it was built from (`yeet_win_commit`, `41db35e`), the trading state and the limits. `npm run verify` reads it |
| Trades | mainnet | Yes: every trade in [receipts/](receipts/README.md) names transactions on Solana, Base or NEAR |

Trading on the live server is limited to an allow-list of accounts, today the operator's own. A judge can sign in, get quotes and use every card that does not move funds; a trade from an account off the list answers `TRADING_PAUSED`.

## Hackathon rules

| Rule | Answer | Where |
|---|---|---|
| README says what it is, the problem, and "do X, see Y" steps | First screen of the README, then "What you can check" and "Verify it yourself" | `README.md` |
| Reproducible | `npm run verify` (25 checks), `npm test` (3 suites: 9, 77 and 219 tests), `npm run quote` (live dry quote), `npm run replay:example`, `npm run cards` (66 previews) | `package.json` scripts |
| Build window and pre-existing work (Q-001 to Q-005) | The commit dates are in `git log --reverse --format='%ad %s' --date=short`. The one file group that started from earlier Folio work (the prize wheel engine) and the server's origin (Folio's ChatGPT connector) are named. Libraries and AI-written code are listed. | README, "Credits" |
| LICENSE (Q-014) | All rights reserved, Chaintail Labs Inc. | `LICENSE` |
| No-key 1Click fee (Q-006) | The 1Click quickstart states 0.25% without a JWT; HACKATHON.md Q-006 says 0.2%. The CLI and docs follow the 1Click docs. | `docs/near-intents.md` |

## Memecoins With Mechanics (`memecoins`)

Track: "Build memecoins where the meme does something ... Judged on the mechanic, not the chart."

| Criterion | Answer | Where |
|---|---|---|
| A mechanic people take part in | A daily wheel where every slice is a meme coin: a spin pays XP and a stamp of that coin, and stamps fill cards of 7. Consecutive days build a streak; day 3 and day 7 give an extra spin, and repeat. The server draws; the card lands on the slice the server names. | `x-yeet-spin` in `contracts/yeet-tools.json`, `packages/router/src/spin-table.ts`, `packages/widget/src/wheel-card.js`, `docs/WHEEL-CARD.md` |
| The mechanic changes what you can do with the coins | XP sets the tier, and the tier sets how much a person can YEET: 25 USDC a trade for a Noob, 100 for a Winner (69 XP), 500 for a VIP (over 1,000 XP). Trades and spins earn XP. | README "Limits", `docs/safety.md` section 4, served at `/version` |
| The mechanic leads into a trade | The lucky wheel: five coins picked at random, one spin; a YEET of 5 USDC into the coin it lands on earns a bonus spin and a stamp. The offer is a press and hold on the same card. | tools `lucky_wheel`, `lucky_spin` in the contract; `packages/widget/src/wheel-card.js`; fixtures `lucky*.json` |
| Players see each other | Leaderboards by XP, by USDC won and lost on SKEETs, by best percent win and by coin, over today, 7 days and all time | tool `yeet_leaderboard`; fixtures `leaderboard*.json`; `docs/CARDS.md` |
| Meme coins | Nine Solana meme coins bought and sold through NEAR Intents: WIF, BOME, TRUMP, PENGU, MELANIA, SPX, TURBO, LOUD, NEARKAT | `packages/router/src/catalog.json` |
| Real trades | Buys, a sell and a 5-coin basket settled on mainnet | `docs/receipts/` |
| A new NEP-141 token with the mechanic in a contract | No. YEET issues no token and deploys no contract. The mechanic sits around existing meme coins; XP, streaks and stamps are points on the server. | |

## Unstoppable DeFi (`defi`)

Track: "Build exchanges, perps, lending, vaults and trading agents that settle across chains through NEAR Intents."

| Criterion | Answer | Where |
|---|---|---|
| Settle across chains through NEAR Intents | Every leg is a 1Click swap from USDC (on Solana or Base) to a Solana coin, or back | `packages/router/src/plan.ts` (`buildYeetPlan`, `buildSkeetPlan`, `quoteLegs`), `docs/near-intents.md` |
| 1Click for quotes, deposits and status | `GET /tokens`, `POST /quote`, `POST /deposit/submit`, `GET /status`, all zod-validated | `packages/router/src/oneclick.ts` |
| Handle REFUNDED and FAILED, show them in the UI | Receipt state machine, card status per coin, refund reason, partial baskets | `packages/router/src/receipt.ts`, `packages/widget/src/yeet-card.js` (`renderReceipt`), fixture `receipt-partial.json` |
| Show where the funds sit at every step | Each receipt leg on the card says where its funds are now (still in your wallet, at the 1Click deposit address, being swapped, in your wallet, refunded; the card names no network) | `FUNDS_AT` in `yeet-card.js`; test "every receipt leg says where its funds are" in `card.test.mjs` |
| History of executed trades with explorer links | Receipts keep origin, NEAR and destination tx hashes; `replay` prints explorer links. Settled on mainnet: a Solana buy (171 s), a Base buy (114 s), a sell (174 s), a 5-coin basket in one Solana transaction (183 s). | `receipt.ts`, `cli.ts` (`replay`), `docs/receipts/`, `examples/receipt/` |
| Balances inside NEAR Intents | Measured with real funds from a test wallet: USDC and coins held in `intents.near` under the person's own key, a 3-coin buy with one signature in 28.6 s, a sell paid in 4 s, a withdrawal in 72 s. The production cards use the chain-to-chain route; this route's code is in the private repo. | `docs/receipts/intents-jit-buy-20261114.json`, `docs/receipts/intents-live/`, `docs/near-intents.md` |
| Dry-run mode with real quotes and no funds | `npm run quote` | `cli.ts`, `plan.ts` |
| No custodian | The person's own wallet signs every transfer; YEET holds no signer on it. The fee payer and the gas wallet only pay network fees. The server has a kill switch, which can stop a trade and cannot start one. The router runs the same swaps from any wallet with no YEET server. | `docs/safety.md` sections 5 and 6, `docs/CARD-SIGNING.md` |

## Open Innovation (`open`)

Track: "Something we haven't seen ... new ways for money, intelligence and ownership to work together."

| Criterion | Answer | Where |
|---|---|---|
| The new idea | An assistant that can price and propose a cross-chain trade but cannot execute it: the trade tools are missing from the model's tool list and need a one-time code that only the card in the chat holds, then the person's own wallet signs inside that card. Execution settles through NEAR Intents into the person's own wallet. | `docs/safety.md`, `contracts/yeet-tools.json`, `packages/widget/src/yeet-card.js`, `packages/widget/src/trade-signing.js` |
| Chain abstraction | One USDC balance buys Solana coins with no bridge step and no SOL for gas; a 5-coin basket is one approval | `docs/near-intents.md`, `docs/receipts/sol-basket5-20261113.json` |
| It runs | `npm run verify` (tests, build, card sizes, live server, on-chain receipt), `npm run quote`, `npm run cards` | README, "Verify it yourself" |

## Agent Economy (`agents`)

Track: "Build agents that earn, spend, negotiate, hire other agents and pay for APIs, compute or data."

| Criterion | Answer | Where |
|---|---|---|
| "Start by explaining how the agent will hold its keys and what it can't do without me" | The assistant holds no keys. It prices and proposes; it cannot spend. The trade tools are hidden from it and need a code only the card holds, then the person's wallet. | `docs/safety.md`, `contracts/yeet-tools.json`, `contracts/yeet-tools.test.mjs` |
| "Everything it spends stays inside my budget" | XP-tier caps per trade and per day (25 / 100, 100 / 420, 500 / 6,767 USDC); the person's wallet signs every trade | `docs/safety.md` section 4 |
| "A receipt for every task" | One receipt per trade with per-leg status, amounts and tx hashes | `receipt.ts` |
| Payments in USDC through NEAR Intents | USDC into 1Click | `plan.ts` |
| An agent that earns, negotiates, hires or pays for APIs | No. YEET's assistant proposes and quotes; it has no wallet of its own and does no agent-to-agent commerce. | |

## What a judge cannot check from this repo

- The private server's code (sign-in, the code issuer, limits, the fee payer). `docs/safety.md` describes it.
- Whether the live server really runs the commit it reports at `/version`; its build is not public.
- The code of the two measured routes that are not on the production card path (balances inside `intents.near`, the EIP-7702 batch on Base). Their receipts and transactions are public.
