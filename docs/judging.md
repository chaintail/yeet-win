# For judges: criteria to files

YEET is a product in beta, built by the Folio team at the NEAR Hackathon. This page maps the rules and the two tracks to the code that answers them, and says plainly where an answer is partial or absent. Commands run from the repo root after `npm ci` (Node 24, see `.nvmrc`).

Tracks: **Agent Economy** and **Memecoins With Mechanics**.

## What runs where

| Piece | Where | Can you check it |
|---|---|---|
| Router (plans, the 1Click client, receipts, the CLI), tool contract, server SDK (`yeet-sdk`), headless agent example, cards, landing page | this repo | Yes: `npm run verify`, `npm test`, `npm run quote`, `npm run replay:example`, `npm run cards` |
| The MCP server at `https://chatgpt.yeet.win` (sign-in, accounts, the code issuer, limits, XP, the fee payer, the gas wallet) | a private repo | From outside: [`/version`](https://chatgpt.yeet.win/version) reports its commit (`server_commit`) and the commit of this repo it was built from (`yeet_win_commit`), the trading state and the limits. `npm run verify` reads it, prints `yeet_win_commit` and checks that it is a commit of this repo |
| Trades | mainnet | Yes: every trade in [receipts/](receipts/README.md) names transactions on Solana, Base or NEAR |

Trading on the live server is open to everyone in beta, with caps for new accounts: 25 USDC per trade, 100 USDC a day and at least 3 USDC per coin on a buy. Sells are never capped. The contract has 23 tools and 11 cards.

## Rules

| Rule | Answer | Where |
|---|---|---|
| README says what it is, the problem, and "do X, see Y" steps | First screen of the README ("What it is", "Status", "How it works"), then "Quick start" with a command and its expected output per row, and "Measured results" | `README.md` |
| Reproducible | `npm run verify` (45 checks), `npm test` (5 suites: 12, 104, 93, 262 and 46 tests, 517 passed), `npm run quote` (live dry quote), `npm run agent:example` (four tasks under a spending policy, live dry quotes), `npm run replay:example`, `npm run cards` (73 previews) | `package.json` scripts |
| Build window and pre-existing work (Q-001 to Q-005) | The commit dates are in `git log --reverse --format='%ad %s' --date=short`. The one file group that started from earlier Folio work (the prize wheel engine) and the server's origin (Folio's ChatGPT connector) are named. Libraries and AI-written code are listed. | README, "Credits" |
| LICENSE (Q-014) | All rights reserved, Chaintail Labs Inc., except the server SDK in `packages/sdk`, which is MIT | `LICENSE`, `packages/sdk/LICENSE` |
| No-key 1Click fee (Q-006) | The 1Click quickstart states 0.25% without a JWT; the rules (Q-006) say 0.2%. The CLI and docs follow the 1Click docs. | `docs/near-intents.md` |

## Agent Economy (`agents`)

Track: "Build agents that earn, spend, negotiate, hire other agents and pay for APIs, compute or data."

| Criterion | Answer | Where |
|---|---|---|
| "Start by explaining how the agent will hold its keys and what it can't do without me" | The assistant holds no keys. It can price and propose a cross-chain trade but cannot execute it: the trade tools are missing from the model's tool list and need a one-time code that only the card in the chat holds, then the person's own wallet approves inside that card. | `docs/safety.md`, `contracts/yeet-tools.json`, `contracts/yeet-tools.test.mjs`, `packages/widget/src/yeet-card.js`, `packages/widget/src/trade-signing.js` |
| "Everything it spends stays inside my budget" | In ChatGPT: XP-tier caps per trade and per day (25 / 100, 100 / 420, 500 / 6,767 USDC); the person's wallet signs every trade. Headless: an agent on `@yeet/router` that works from a written policy file (budget per task, budget per day, allowed coins, most cost, most slippage) and refuses a task outside it, naming the rule. The day's budget is the sum of that day's approved receipts. `npm run agent:example` runs four tasks against live 1Click quotes: two approved, two refused. | `docs/safety.md` section 4; `examples/agent/policy.json`, `examples/agent/src/policy.ts`, `examples/agent/src/agent.ts` (`runTask`, `approvedOn`), `examples/agent/test/agent.test.ts` |
| "A receipt for every task" | In ChatGPT: one receipt per trade with per-leg status, amounts and tx hashes. Headless: one JSON receipt per task, approved or refused, with the sha256 of the policy file, every check with its limit and actual value, the 1Click quotes with their `correlationId`, and the plan id. The receipts of one run are in the repo. | `receipt.ts`; `examples/agent/src/agent.ts` (`AgentReceipt`), `examples/agent/run-20261114/` |
| An agent that spends on its own | No. The headless agent holds no key: its quotes are `dry: true`, 1Click creates no deposit address, and "approved" means inside the policy, with nothing paid. The repo has no headless signing path; a trade is signed in the person's own wallet. | `examples/agent/README.md` |
| Payments in USDC through NEAR Intents | USDC into 1Click; one USDC balance buys Solana coins with no bridge step and no SOL for gas, and a 5-coin basket is one approval | `plan.ts`, `docs/near-intents.md`, `docs/receipts/sol-basket5-20261113.json` |
| An agent that earns, negotiates, hires or pays for APIs | No. YEET's assistant and the headless agent price and decide; neither has a wallet of its own, and there is no agent-to-agent commerce. | |

## Memecoins With Mechanics (`memecoins`)

Track: "Build memecoins where the meme does something ... Judged on the mechanic, not the chart."

| Criterion | Answer | Where |
|---|---|---|
| A mechanic people take part in | A daily wheel where every slice is a meme coin: a spin pays XP and a stamp of that coin, and stamps fill cards of 7. Consecutive days build a streak; day 3 and day 7 give an extra spin, and repeat. The server draws; the card lands on the slice the server names. | `x-yeet-spin` in `contracts/yeet-tools.json`, `packages/router/src/spin-table.ts`, `packages/widget/src/wheel-card.js`, `docs/WHEEL-CARD.md` |
| The mechanic changes what you can do with the coins | XP sets the tier, and the tier sets how much a person can YEET: 25 USDC a trade for a Noob, 100 for a Winner (69 XP), 500 for a VIP (over 1,000 XP). Trades and spins earn XP. | README "Limits", `docs/safety.md` section 4, served at `/version` |
| The mechanic leads into a trade | The lucky wheel: five coins picked at random, one spin; a YEET of 5 USDC into the coin it lands on earns a bonus spin and a stamp. The offer is a press and hold on the same card. | tools `lucky_wheel`, `lucky_spin` in the contract; `packages/widget/src/wheel-card.js`; fixtures `lucky*.json` |
| Players see each other | Leaderboards by XP, by USDC won and lost on SKEETs, by best percent win and by coin, over today, 7 days and all time | tool `yeet_leaderboard`; fixtures `leaderboard*.json`; `docs/CARDS.md` |
| Meme coins | Nine Solana meme coins bought and sold through NEAR Intents: WIF, BOME, TRUMP, PENGU, MELANIA, SPX, TURBO, LOUD, NEARKAT | `packages/router/src/catalog.json` |
| Real trades | Buys, a sell and a 5-coin basket settled on mainnet; `npm run verify` checks each one on chain and at 1Click | `docs/receipts/`, `scripts/verify.mjs` |
| A new NEP-141 token with the mechanic in a contract | No. YEET issues no token and deploys no contract. The mechanic sits around existing meme coins; XP, streaks and stamps are points on the server. | |

## How trades settle: NEAR Intents

The settlement work behind both tracks.

| Criterion | Answer | Where |
|---|---|---|
| Settle across chains through NEAR Intents | Every leg is a 1Click swap from USDC (on Solana or Base) to a Solana coin, or back | `packages/router/src/plan.ts` (`buildYeetPlan`, `buildSkeetPlan`, `quoteLegs`), `docs/near-intents.md` |
| 1Click for quotes, deposits and status | `GET /tokens`, `POST /quote`, `POST /deposit/submit`, `GET /status`, all zod-validated | `packages/router/src/oneclick.ts` |
| Handle REFUNDED and FAILED, show them in the UI | Receipt state machine, card status per coin, refund reason, partial baskets | `packages/router/src/receipt.ts`, `packages/widget/src/yeet-card.js` (`renderReceipt`), fixture `receipt-partial.json` |
| Show where the funds sit at every step | Each receipt leg on the card says where its funds are now (still in your wallet, at the 1Click deposit address, being swapped, in your wallet, refunded; the card names no network) | `FUNDS_AT` in `yeet-card.js`; test "every receipt leg says where its funds are" in `card.test.mjs` |
| History of executed trades with explorer links | Receipts keep origin, NEAR and destination tx hashes; `replay` prints explorer links. Settled on mainnet: a Solana buy (171 s), a Base buy (114 s), a sell (174 s), a 5-coin basket in one Solana transaction (183 s). | `receipt.ts`, `cli.ts` (`replay`), `docs/receipts/`, `examples/receipt/` |
| Balances inside NEAR Intents | Measured with real funds from a test wallet: USDC and coins held in `intents.near` under the person's own key, a 3-coin buy with one signature in 28.6 s, a sell paid in 4 s, a withdrawal in 72 s. The ledger route in the production trade code: a 3 USDC buy of WIF at 0.69% cost; a permanent deposit address set on 38 chains, where 1 USDC sent on Solana was credited as exactly 1.000000 USDC; and a timed round trip: 2.5 USDC deposited and credited in 83 s, a 3 USDC buy of WIF in 37 s, the sell back to USDC in 40 s. People trade on the chain-to-chain route today; the ledger route is switched on per account. | `docs/receipts/intents-jit-buy-20261114.json`, `docs/receipts/intents-live/`, `docs/receipts/ledger-route/` (`20-timing.txt`, `23-deposit-watch.jsonl`, `24-buy.jsonl`, `25-sell.jsonl`), `docs/near-intents.md` |
| Dry-run mode with real quotes and no funds | `npm run quote` | `cli.ts`, `plan.ts` |
| No custodian | The person's own wallet signs every transfer; YEET holds no signer on it. The fee payer and the gas wallet only pay network fees. The server has a kill switch, which can stop a trade and cannot start one. The router runs the same swaps from any wallet with no YEET server. | `docs/safety.md` sections 5 and 6, `docs/CARD-SIGNING.md` |

## What a judge cannot check from this repo

- The private server's code (sign-in, the code issuer, limits, the fee payer). `docs/safety.md` describes it.
- Whether the live server really runs the commit it reports at `/version`; its build is not public.
- The code of the two measured routes that are not on the production card path (balances inside `intents.near`, the EIP-7702 batch on Base). Their receipts and transactions are public.
