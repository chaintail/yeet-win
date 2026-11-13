# For judges: criteria to files

This maps the hackathon rules and each track YEET entered to the code that answers them, and says plainly where an answer is partial or missing. Commands run from the repo root after `npm install` (Node 24, see `.nvmrc`).

## Hackathon rules

| Rule | Answer | Where |
|---|---|---|
| README says what it is, the problem, and "do X, see Y" steps | First screen of the README, then "Verify in 60 seconds" | `README.md` |
| Reproducible | `npm test` (3 suites), `npm run quote` (live dry quote), `npm run replay:example`, `npm run cards` | `package.json` scripts |
| Build window and pre-existing work (Q-001 to Q-005) | Every commit is dated 2026-11-12. The one file group lifted from earlier work (the prize wheel engine) is named with its commit. Libraries and AI-written code are listed. | README, "What is new and what is reused" |
| LICENSE (Q-014) | All rights reserved, Chaintail Labs Inc. | `LICENSE` |
| Demo post and video (Q-012) | Not yet published | README, "Status" |
| No-key 1Click fee (Q-006) | The 1Click quickstart states 0.25% without a JWT; HACKATHON.md Q-006 says 0.2%. The CLI and docs follow the 1Click docs. | `docs/near-intents.md` |

## Unstoppable DeFi (`defi`)

Track: "Build exchanges, perps, lending, vaults and trading agents that settle across chains through NEAR Intents."

| Criterion | Answer | Where |
|---|---|---|
| Settle across chains through NEAR Intents | Every leg is a 1Click swap from USDC on Base to a Solana coin (or back) | `packages/router/src/plan.ts` (`buildYeetPlan`, `buildSkeetPlan`, `quoteLegs`), `docs/near-intents.md` |
| 1Click for quotes, deposits and status | `GET /tokens`, `POST /quote`, `POST /deposit/submit`, `GET /status`, all zod-validated | `packages/router/src/oneclick.ts` |
| Handle REFUNDED and FAILED, show them in the UI | Receipt state machine, card status per coin, refund reason, partial baskets | `packages/router/src/receipt.ts`, `packages/widget/src/yeet-card.js` (`renderReceipt`), fixtures `receipt-partial.json` |
| Show where the funds sit at every step | Each receipt leg on the card says where its funds are now (still in your wallet, at the 1Click deposit address, being swapped on NEAR Intents, in your wallet, refunded) | `FUNDS_AT` in `yeet-card.js`; test "every receipt leg says where its funds are" in `card.test.mjs` |
| History of executed trades with explorer links | Receipts keep origin, NEAR and destination tx hashes; `replay` prints explorer links. No real trade has been executed yet, so there is no real receipt. | `receipt.ts`, `cli.ts` (`replay`), `examples/receipt/` |
| Dry-run mode with real quotes and no funds | `npm run quote` | `cli.ts`, `plan.ts` |
| No custodian, nobody to switch it off | Partial. The YEET server signs from Privy wallets under a policy and has a kill switch. The router runs the same swaps from any wallet with no YEET server. | `docs/safety.md` sections 5 and 6 |

## Agent Economy (`agents`)

Track: "Build agents that earn, spend, negotiate, hire other agents and pay for APIs, compute or data."

| Criterion | Answer | Where |
|---|---|---|
| "Start by explaining how the agent will hold its keys and what it can't do without me" | The assistant prices and proposes; it cannot spend. The trade tool is hidden from it and needs a code only the card holds. | `docs/safety.md`, `contracts/yeet-tools.json`, `contracts/yeet-tools.test.mjs` |
| "Everything it spends stays inside my budget" | Server caps per trade and per day; the person taps every trade | `docs/safety.md` section 4 |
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
| It runs | `npm test`, `npm run quote`, `npm run cards` | README, "Verify in 60 seconds" |

## What a judge cannot check from this repo

- The private server (sign-in, signer, confirm-code issuer, limits). `docs/safety.md` describes it; the code is not public.
- Whether the live connector really runs the commit it reports. The live pin can be read at [chatgpt.yeet.win/version](https://chatgpt.yeet.win/version) (`yeet_win_commit`, with the trading state and limits); the server's build is not public.
- A settled trade. None has been executed yet; see the README "Status" section.
