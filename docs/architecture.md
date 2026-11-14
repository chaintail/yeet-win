# Architecture

## Components

| Component | Where | Role |
|---|---|---|
| Router | `packages/router` | Validates a request, splits USDC by parts in base units, quotes every leg on 1Click, tracks status, writes receipts |
| Tool contract | `contracts/yeet-tools.json` | The one source of truth for tools, scopes, cards and errors; `contracts/validate.mjs` checks the schema subset |
| Cards | `packages/widget` | Eleven templates: overview, basket, receipt, portfolio, coin, leaderboard, wheel, lucky, fund, referral, home ([CARDS.md](CARDS.md)); each a single HTML file styled from `brand/`, text rendered with `textContent` only. The cards that can run a trade load the Privy signer script from the connector ([CARD-SIGNING.md](CARD-SIGNING.md)) |
| Landing | `apps/landing` | Static page for yeet.win |
| Connector host, sign-in | private repo | Issues the confirm code, enforces limits, hands the card its sign requests, relays the signed transfer; consumes this repo at a pinned commit |
| Wallet | the person's Privy embedded wallet | Signs each transfer inside the card (`packages/widget/signer`) after a press and hold; YEET's fee payer co-signs and pays the Solana network fee, a gas wallet tops up Base. No server holds a signer on it |
| NEAR Intents 1Click | external | Quotes, deposit addresses, solver execution, status |

## Data flow

```
assistant ──yeet_propose──> connector ──buildYeetPlan (dry)──> 1Click POST /quote (one per leg, parallel)
                               │
          card <── structuredContent (proposal) + _meta["yeet/confirm"] (code, expires_at)
                               │ person presses and holds
card ──execute_trade {proposal_id, revision, confirm}──> connector
connector ──live quote──> deposit address per leg, sign requests (Solana: one transaction for the basket; Base: one per leg) ──> card
card ──wallet signs──> submit_trade_signature ──> connector ──transfer──> 1Click deposit address
1Click solvers ──swap, one per coin──> person's wallet
card ──trade_status every 5 s──> connector ──GET /status per leg──> receipt
```

The router in this repo is the planning and tracking half. The person's wallet signs in the card, and the connector in the private repo relays the signed transfer; the router never holds keys.

## Tool contract

`visible` means the model can call it; `widgetAccessible` means the card can. From `contracts/yeet-tools.json`.

| Tool | Assistant | Card can call | Scope | Shows card | What it is |
|---|---|---|---|---|---|
| `yeet_overview` | yes | yes | `yeet:read` | overview | YEET overview |
| `yeet_terms` | yes | no | `yeet:read` | none | YEET terms |
| `yeet_accept_terms` | yes | no | `yeet:write` | none | Accept the YEET terms |
| `yeet_how_it_works` | yes | no | `yeet:read` | none | How YEET works |
| `yeet_referral` | yes | yes | `yeet:read` | referral | Win code |
| `apply_referral` | no | yes | `yeet:write` | referral | Apply win code |
| `yeet_home` | yes | yes | `yeet:read` | home | YEET home |
| `yeet_coins` | yes | no | `yeet:read` | none | YEET coins |
| `yeet_coin` | yes | no | `yeet:read` | coin | YEET coin |
| `yeet_propose` | yes | yes | `yeet:write` | basket | Quote a YEET basket |
| `yeet_quote` | yes | yes | `yeet:write` | basket | Refresh a YEET quote |
| `execute_trade` | no | yes | `yeet:prepare` | receipt | Run a confirmed trade |
| `submit_trade_signature` | no | yes | `yeet:prepare` | receipt | Send a trade transfer |
| `trade_status` | yes | yes | `yeet:read` | receipt | Trade status |
| `yeet_portfolio` | yes | yes | `yeet:read` | portfolio | YEET portfolio |
| `yeet_fund` | yes | yes | `yeet:read` | fund | Fund your YEET account |
| `skeet_propose` | yes | yes | `yeet:write` | basket | Quote a SKEET |
| `yeet_leaderboard` | yes | yes | `yeet:read` | leaderboard | YEET leaderboard |
| `yeet_checkin` | yes | yes | `yeet:read` | wheel | Daily check-in |
| `daily_spin` | no | yes | `yeet:write` | wheel | Daily XP spin |
| `yeet_profile` | yes | no | `yeet:read` | none | YEET profile |
| `yeet_set_username` | yes | no | `yeet:write` | none | Set YEET username |
| `lucky_wheel` | yes | yes | `yeet:read` | lucky | Lucky wheel |
| `lucky_spin` | no | yes | `yeet:write` | lucky | Spin the lucky wheel |

The table is generated from the contract (24 tools); inputs, outputs and descriptions are in the file.

Errors (`x-yeet-errors`, each with `title`, `message`, `retryable`): `INVALID_ARGUMENT`, `COIN_NOT_SUPPORTED`, `PARTS_EMPTY`, `AMOUNT_TOO_SMALL`, `COST_TOO_HIGH`, `LIMIT_EXCEEDED`, `BALANCE_LOW`, `WALLET_NOT_READY`, `CONFIRMATION_REQUIRED`, `REQUOTE_REQUIRED`, `TRADING_PAUSED`, `REAUTH_REQUIRED`, `TEMPORARILY_UNAVAILABLE`, `USERNAME_TAKEN`, `USERNAME_NOT_ALLOWED`, `TERMS_REQUIRED`, `APP_OUTDATED` (17 codes). The card renders an error card for every code (`card.test.mjs`).

## Leg state machine

One leg is one 1Click swap, identified by its deposit address. `RANK` in `receipt.ts` orders the states; `transitionAnomaly` records any step backwards or out of a final state in the leg's `anomalies`.

```
PENDING_DEPOSIT ──> KNOWN_DEPOSIT_TX ──> PROCESSING ──> SUCCESS      coins delivered
       │                  │                   │     ├─> REFUNDED     funds returned to the refund address
       │                  v                   │     └─> FAILED
       └──────────> INCOMPLETE_DEPOSIT ───────┘
```

| 1Click status | Meaning | Tracking | Receipt `final` | Card, per coin |
|---|---|---|---|---|
| `PENDING_DEPOSIT` | quote live, no deposit seen | keep polling | false | "Waiting for deposit" |
| `KNOWN_DEPOSIT_TX` | deposit seen | keep polling | false | "Deposit seen" |
| `PROCESSING` | solvers swapping | keep polling | false | "Swapping" |
| `INCOMPLETE_DEPOSIT` | deposit below the quoted amount | stop (`STOP`), needs a person | false | "Deposit short" |
| `SUCCESS` | delivered | stop | true | "Received" |
| `REFUNDED` | returned, with `refundReason` | stop | true | "Refunded" |
| `FAILED` | failed | stop | true | "Failed" |

The trade as a whole (`trade_status.status`): `signing`, `submitted`, `settling`, `success`, `partial`, `refunded`, `failed`, plus `requote_required` from `execute_trade`. `FINAL` in `yeet-card.js` is `success`, `partial`, `refunded`, `failed`; the card stops polling there.

## Receipt format

`trackPlan` writes `<dir>/<plan-id>-<plan timestamp>.json` after every polling round (write to `.tmp`, then rename), so tx hashes seen before a crash survive. Schema: `ReceiptSchema` in `receipt.ts`.

```
{ version: 1, planId, direction, recipient, refundTo, planCreatedAt, trackingStartedAt, writtenAt,
  complete,          // every leg SUCCESS, REFUNDED or FAILED
  timedOut,          // gave up after timeoutMs (default 20 min)
  legs: [ { index, symbol, depositAddress, depositMemo?, status, final, updatedAt,
            quote:   { amountIn, amountOut, minAmountOut, correlationId, signature },
            settled: { amountIn, amountOut, amountOutUsd, refundedAmount, refundReason, slippage, ... },
            originTxHashes, destinationTxHashes, nearTxHashes, correlationIds,
            history: [ { status, observedAt, updatedAt } ], anomalies, lastError? } ] }
```

`replay` re-queries `/status` for every leg of a stored receipt and reports status, origin and destination tx hashes, `amountOut` and `refundedAmount` that differ. The CLI prints each stored tx hash with an explorer link; `--statuses <file>` reads the `/status` answers from a file instead of the network (`examples/receipt/`).

On the receipt card each leg also says where its funds are now (`FUNDS_AT` in `yeet-card.js`): still in the origin wallet, on the way to or at the 1Click deposit address, being swapped on NEAR Intents, in the destination wallet, or refunded to the origin wallet. The plan id is the sha256 of the canonical request without timestamps, so the same request gets the same id.

## Failure cases

- **Expired quote, price moved.** The confirm code has an `expires_at`; once it passes the button is disabled and the card offers **Refresh quote**, which calls `yeet_quote` for a new revision and a new code. If the price has moved past the minimum, `execute_trade` returns `status: requote_required` with a `requote`, and the card shows the new basket with its own code (`card.test.mjs`, "a requote from execute_trade shows the new basket"). A refused tap (`CONFIRMATION_REQUIRED`) also leads to Refresh quote.
- **Incomplete deposit.** `INCOMPLETE_DEPOSIT` stops polling with `final: false`: top up, or wait for the refund at the quote deadline.
- **Refund.** `REFUNDED` goes to the refund address on the plan (the wallet the funds came from: the Base or Solana address for a YEET, the Solana wallet for a SKEET); the receipt keeps `refundedAmount` and `refundReason`.
- **Partial basket.** Legs are independent. Some can be `SUCCESS` while another is `REFUNDED`; the trade shows `partial` ("Partly done") and `received` lists what arrived (fixture `receipt-partial.json`).
- **Quote problems.** `buildYeetPlan` rejects a quote whose `amountIn` differs from the request, a dry quote that returns a deposit address, and a live quote without one. If a leg fails to quote, `PlanQuoteError` names the leg and the 1Click `correlationId`; nothing is sent.
- **1Click unreachable.** The client retries once on 5xx, network error or timeout (`OneClickError`); a status error is recorded as `lastError` on the leg and polling continues. The connector reports `TEMPORARILY_UNAVAILABLE` (retryable) to the card.
- **Wrong address.** The zero address, a token contract or a mint cannot be used as a wallet (`PlanValidationError`).
