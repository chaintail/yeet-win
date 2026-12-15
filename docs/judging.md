# For judges: criteria to files

YEET is a product in beta, built by the Folio team at the NEAR Hackathon. The work submitted is the tag `hackathon-deadline` (`git checkout hackathon-deadline`); `main` carries later commits, which are not part of the submission. This page maps the rules and the two tracks to the code that answers them, and says plainly where an answer is partial or absent. Commands run from the repo root after `npm ci` (Node 24, see `.nvmrc`).

Tracks: **Agent Economy** and **Memecoins With Mechanics**.

## What runs where

| Piece | Where | Can you check it |
|---|---|---|
| Router (plans, the 1Click client, receipts, the CLI), tool contract, server SDK (`yeet-sdk`), cards, landing page | this repo | Yes: `npm run verify`, `npm test`, `npm run quote`, `npm run replay:example`, `npm run cards` |
| The MCP server for ChatGPT at `https://chatgpt.yeet.win` (accounts, the code issuer, limits, XP, the fee payer, the gas wallet) | [yeet-server](https://github.com/chaintail/yeet-server) repository | From outside: [`/version`](https://chatgpt.yeet.win/version) reports the server's commit (`server_commit`), a commit id for its build of this repo's code (`yeet_win_commit`), the trading state and the limits. The public history is a filtered copy with different commit ids, so that id is not in a clone of this repository. `npm run verify` reads it and says whether the id is in your clone and, if so, how far it trails |
| The MCP server for agents at `https://mcp.yeet.win` | [yeet-server](https://github.com/chaintail/yeet-server) repository | From outside: it answers 401 without sign-in; the approval page [mcp.yeet.win/approve](https://mcp.yeet.win/approve) and the docs at [yeet.win/agents](https://yeet.win/agents/) are public. The tool schemas are `contracts/yeet-agent-tools.json` |
| Trades | mainnet | Yes: every trade in [receipts/](receipts/README.md) names transactions on Solana, Base or NEAR |

YEET is in a limited beta: at most 140 accounts, then a waitlist. Every account accepts the terms (version 2026-11-15) before it trades. Access from sanctioned countries is blocked. The code is not audited. New accounts trade with caps: 25 USDC per trade, 100 USDC a day and at least 3 USDC per coin on a buy. Sells are never capped. The ChatGPT contract has 24 tools and 12 cards; the agent contract has 10 tools.

## Rules

| Rule | Answer | Where |
|---|---|---|
| README says what it is, the problem, and "do X, see Y" steps | First screen of the README ("What it is", "Status", "How it works"), then "Quick start" with a command and its expected output per row, and "Measured results" | `README.md` |
| Reproducible | `npm run verify` (56 checks), `npm test` (9 suites: 18, 9, 6, 95, 95, 121, 32, 308 and 20 tests, 704 passed), `npm run quote` (live dry quote), `npm run replay:example`, `npm run cards` (76 previews) | `package.json` scripts |
| Build window and pre-existing work (Q-001 to Q-005) | The submitted state is the tag `hackathon-deadline`; every commit up to it is dated inside the build window, 2026-11-12 to 2026-11-14 UTC (`git log --reverse --format='%ad %s' --date=short hackathon-deadline`). The commits after it are not part of the submission and are listed in [TIMELINE.md](TIMELINE.md#6-after-the-submission-close), "After the submission close". [TIMELINE.md](TIMELINE.md) has the build window day by day in Eastern time, with the research notes that came first. The one file group that started from earlier Folio work (the prize wheel engine) and the server's origin (Folio's ChatGPT connector) are named. Libraries and AI-written code are listed. | README, "Credits" |
| LICENSE (Q-014) | All rights reserved, Chaintail Labs Inc., except the server SDK in `packages/sdk`, which is MIT; `packages/tx-guard` keeps its own all-rights-reserved notice | `LICENSE`, `packages/sdk/LICENSE`, `packages/tx-guard/LICENSE` |
| No-key 1Click fee (Q-006) | The 1Click quickstart states 0.25% without a JWT; the rules (Q-006) say 0.2%. The CLI and docs follow the 1Click docs. | `docs/near-intents.md` |

## Agent Economy (`agents`)

Track: "Build agents that earn, spend, negotiate, hire other agents and pay for APIs, compute or data."

| Criterion | Answer | Where |
|---|---|---|
| An agent that spends | A second MCP server at `https://mcp.yeet.win` for coding agents (Claude Code, Codex, any MCP client), on the same YEET account as ChatGPT, with plain JSON results and 10 tools. Agents connect and quote on the live server. The trade path is built and tested against local stand-ins; no agent trade has settled live yet. | `apps/landing/agents.md` (served at [yeet.win/agents](https://yeet.win/agents/)), `contracts/yeet-agent-tools.json`, `examples/agent-mcp` |
| "Start by explaining how the agent will hold its keys and what it can't do without me" | Two ways. One: the person approves the agent once at `mcp.yeet.win/approve`, and the agent signs with the person's own wallet; it gets no key of its own and YEET's server is not on the signing path. An approved agent has listed the person's wallets and made an ed25519 signature with the person's Solana wallet that verifies. Two: the agent keeps its own ed25519 key and trades from a budget the person funds, and holds nothing else. | `apps/landing/agents.md` ("Way 1", "Way 2"), `examples/agent-access` (tests: login polling, the signing key, Solana signMessage checked with Ed25519, revoked access), `examples/agent-mcp` |
| "Everything it spends stays inside my budget" | Agent buys are capped at 10 USDC per buy and 50 USDC per UTC day, and one agent holds at most 100 USDC of budget. The caps sit on top of the account's tier limits and are checked at quote and again at prepare. On way 1 they cover only trades sent through `mcp.yeet.win`, which the docs say plainly. | `apps/landing/agents.md` ("Limits"), `contracts/yeet-agent-tools.json` |
| Guards | Each server refuses the other's clients with `WRONG_ROUTE`, at sign-in and on every call. An agent is refused with `TERMS_REQUIRED` until the person accepts the terms. In ChatGPT the model cannot trade at all: the trade tools are hidden from it and need a one-time code that only the card holds. | `apps/landing/agents.md` ("WRONG_ROUTE"), `docs/safety.md`, `contracts/yeet-tools.test.mjs` |
| "A receipt for every task" | One receipt per trade with per-leg status, amounts and tx hashes; agents read the last 5 trades and what is left of today's limit with `agent_positions` | `receipt.ts`, `contracts/yeet-agent-tools.json` |
| Payments in USDC through NEAR Intents | USDC into 1Click; one USDC balance buys Solana coins with no bridge step and no SOL for gas, and a 5-coin basket is one approval. Agent trades are NEAR Intents `token_diff` messages in `intents.near` | `plan.ts`, `docs/near-intents.md`, `docs/receipts/sol-basket5-20261113.json`, `packages/ledger` |
| An agent that earns, negotiates, hires or pays for APIs | No. An agent can spend within its caps; it does not earn, negotiate or hire other agents. | |

## Memecoins With Mechanics (`memecoins`)

Track: "Build memecoins where the meme does something ... Judged on the mechanic, not the chart."

| Criterion | Answer | Where |
|---|---|---|
| A mechanic people take part in | A daily wheel where every slice is a meme coin: a spin pays XP and a stamp of that coin, and stamps fill cards of 7. Consecutive days build a streak; day 3 and day 7 give an extra spin, and repeat. The server draws; the card lands on the slice the server names. | `x-yeet-spin` in `contracts/yeet-tools.json`, `packages/router/src/spin-table.ts`, `packages/widget/src/wheel-card.js`, `docs/WHEEL-CARD.md` |
| A fair draw | Commit-reveal: the server fixes its seed before the card picks its own, so neither side alone picks the slice. `node packages/fair/verify.mjs packages/fair/examples/spin.json` checks a spin and ends with `MATCH`. | `packages/fair`, [FAIR-WHEEL.md](FAIR-WHEEL.md) |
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
| No custodian | The person's own wallet signs every transfer, by the person or by an agent they approved; YEET's server holds no key to it. The fee payer and the gas wallet only pay network fees. The server has a kill switch, which can stop a trade and cannot start one. The router runs the same swaps from any wallet with no YEET server. | `docs/safety.md` sections 5 and 6, `docs/CARD-SIGNING.md` |

## What a judge cannot check from this repo

- The servers' code (the code issuer, limits, the agent caps, the fee payer) is in the [yeet-server](https://github.com/chaintail/yeet-server) repository, not here. `docs/safety.md` and `apps/landing/agents.md` describe it.
- Which code the live server runs; it reports commit ids at `/version`, but check it against the [yeet-server](https://github.com/chaintail/yeet-server) repository.
- The code of the two measured routes that are not on the production card path (balances inside `intents.near`, the EIP-7702 batch on Base). Their receipts and transactions are public.
