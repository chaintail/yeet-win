# For judges: criteria to files

This maps the hackathon rules and each track YEET entered to the code that answers them, and says plainly where an answer is partial or missing. Commands run from the repo root after `npm install` (Node 24, see `.nvmrc`).

## Hackathon rules

| Rule | Answer | Where |
|---|---|---|
| README says what it is, the problem, and "do X, see Y" steps | First screen of the README, then "Verify it yourself" (`npm run verify`) | `README.md` |
| Reproducible | `npm run verify`, `npm test` (3 suites), `npm run quote` (live dry quote), `npm run replay:example`, `npm run cards` | `package.json` scripts |
| Build window and pre-existing work (Q-001 to Q-005) | The commit dates are in `git log --reverse --format='%ad %s' --date=short`. The one file group that started from earlier Folio work (the prize wheel engine) and the connector's origin are named. Libraries and AI-written code are listed. | README, "Credits" |
| LICENSE (Q-014) | All rights reserved, Chaintail Labs Inc. | `LICENSE` |
| No-key 1Click fee (Q-006) | The 1Click quickstart states 0.25% without a JWT; HACKATHON.md Q-006 says 0.2%. The CLI and docs follow the 1Click docs. | `docs/near-intents.md` |

## Unstoppable DeFi (`defi`)

Track: "Build exchanges, perps, lending, vaults and trading agents that settle across chains through NEAR Intents."

| Criterion | Answer | Where |
|---|---|---|
| Settle across chains through NEAR Intents | Every leg is a 1Click swap from USDC on Base to a Solana coin (or back) | `packages/router/src/plan.ts` (`buildYeetPlan`, `buildSkeetPlan`, `quoteLegs`), `docs/near-intents.md` |
| 1Click for quotes, deposits and status | `GET /tokens`, `POST /quote`, `POST /deposit/submit`, `GET /status`, all zod-validated | `packages/router/src/oneclick.ts` |
| Handle REFUNDED and FAILED, show them in the UI | Receipt state machine, card status per coin, refund reason, partial baskets | `packages/router/src/receipt.ts`, `packages/widget/src/yeet-card.js` (`renderReceipt`), fixtures `receipt-partial.json` |
| Show where the funds sit at every step | Each receipt leg on the card says where its funds are now (still in your wallet, at the 1Click deposit address, being swapped on NEAR Intents, in your wallet, refunded) | `FUNDS_AT` in `yeet-card.js`; test "every receipt leg says where its funds are" in `card.test.mjs` |
| History of executed trades with explorer links | Receipts keep origin, NEAR and destination tx hashes; `replay` prints explorer links. The first settled trade (5 USDC into 31.358427 WIF on Solana, 2026-11-13) has its tx hashes in `docs/receipts/first-settled-trade-20261113.json`. | `receipt.ts`, `cli.ts` (`replay`), `docs/receipts/`, `examples/receipt/` |
| Dry-run mode with real quotes and no funds | `npm run quote` | `cli.ts`, `plan.ts` |
| No custodian, nobody to switch it off | The person's own wallet signs every transfer in the card; YEET holds no signer on it. The connector has a kill switch, and the router runs the same swaps from any wallet with no YEET connector. | `docs/safety.md` sections 5 and 6, `docs/CARD-SIGNING.md` |

## Agent Economy (`agents`)

Track: "Build agents that earn, spend, negotiate, hire other agents and pay for APIs, compute or data."

| Criterion | Answer | Where |
|---|---|---|
| "Start by explaining how the agent will hold its keys and what it can't do without me" | The assistant prices and proposes; it cannot spend. The trade tool is hidden from it and needs a code only the card holds. | `docs/safety.md`, `contracts/yeet-tools.json`, `contracts/yeet-tools.test.mjs` |
| "Everything it spends stays inside my budget" | XP-tier caps per trade and per day (25 / 100, 100 / 420, 500 / 6,767 USDC); the person's wallet signs every trade | `docs/safety.md` section 4 |
| "A receipt for every task" | One receipt per trade with per-leg status, amounts and tx hashes | `receipt.ts` |
| Payments in USDC through NEAR Intents | USDC on Base into 1Click | `plan.ts` |
| An agent that earns, negotiates, hires or pays for APIs | Not built. YEET's assistant proposes and quotes; it has no wallet of its own and does no agent-to-agent commerce. | |

## Memecoins With Mechanics (`memecoins`)

Track: "Build memecoins where the meme does something ... Judged on the mechanic, not the chart."

| Criterion | Answer | Where |
|---|---|---|
| A mechanic people take part in | A daily spin with streak bonuses and XP for trades. The XP table is in the contract; the draw runs on the server and the card lands on the server's result. | `x-yeet-spin` in `contracts/yeet-tools.json`, `packages/widget/src/wheel.js`, `packages/router/src/spin-table.ts` |
| Meme coins | Trades nine existing Solana meme coins through NEAR Intents | `packages/router/src/catalog.json` |
| An NEP-141 token with the mechanic in a contract | Not built. YEET issues no token and has no contract; XP and streaks are server-side points. | |

## Open Innovation (`open`)

Track: "Something we haven't seen ... new ways for money, intelligence and ownership to work together."

| Criterion | Answer | Where |
|---|---|---|
| The new idea | An assistant that can price and propose a cross-chain trade but cannot execute it: the execute tool is missing from the model's tool list and needs a one-time code that only the card in the chat holds. Execution then settles through NEAR Intents into the person's own wallet. | `docs/safety.md`, `contracts/yeet-tools.json`, `packages/widget/src/yeet-card.js` |
| Chain abstraction | One USDC balance on Base buys Solana coins with no bridge step and no SOL for gas, one 1Click swap per coin | `docs/near-intents.md` |
| It runs | `npm run verify` (tests, build, card sizes, live server, on-chain receipt), `npm run quote`, `npm run cards` | README, "Verify it yourself" |

## What a judge cannot check from this repo

- The private connector (sign-in, confirm-code issuer, limits, fee payer). `docs/safety.md` describes it; the code is not public.
- Whether the live connector really runs the commit it reports. The live pin can be read at [chatgpt.yeet.win/version](https://chatgpt.yeet.win/version) (`yeet_win_commit`, with the trading state and limits); the server's build is not public.
- Anything beyond the one settled trade in `docs/receipts/`; check its two hashes on a Solana explorer.
