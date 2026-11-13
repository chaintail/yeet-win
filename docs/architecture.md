# Architecture

## Components

| Component | Where | Role |
|---|---|---|
| Router | `packages/router` | Validates a request, splits USDC by parts in base units, quotes every leg on 1Click, tracks status, writes receipts |
| Tool contract | `contracts/yeet-tools.json` | The one source of truth for tools, scopes, cards and errors; `contracts/validate.mjs` checks the schema subset |
| Cards | `packages/widget` | Basket, receipt, home, portfolio, leaderboard; each a single HTML file styled from `brand/`, text rendered with `textContent` only, no network access |
| Landing | `apps/landing` | Static page for yeet.win |
| Connector host, sign-in | private repo | Issues the confirm code, enforces limits, hands the card its sign requests, relays the signed transfer; consumes this repo at a pinned commit |
| Wallet | the person's Privy embedded wallet | Signs each transfer inside the card (`packages/widget/signer`); YEET's fee payer co-signs and pays the Solana network fee, a gas wallet tops up Base |
| NEAR Intents 1Click | external | Quotes, deposit addresses, solver execution, status |

## Data flow

```
assistant ──yeet_propose──> connector ──buildYeetPlan (dry)──> 1Click POST /quote (one per leg, parallel)
                               │
          card <── structuredContent (proposal) + _meta["yeet/confirm"] (code, expires_at)
                               │ person confirms
card ──execute_trade {proposal_id, revision, confirm}──> connector
connector ──live quote──> deposit address per leg, one sign request per leg ──> card
card ──wallet signs each leg──> submit_trade_signature ──> connector ──transfer──> 1Click deposit address
1Click solvers ──swap, one per coin──> person's wallet
card ──trade_status every 5 s──> connector ──GET /status per leg──> receipt
```

The router in this repo is the planning and tracking half. The person's wallet signs in the card, and the connector in the private repo relays the signed transfer; the router never holds keys.

## Tool contract

`visible` means the model can call it; `widgetAccessible` means the card can. From `contracts/yeet-tools.json`.

| Tool | Assistant | Card | Scope | Returns |
|---|---|---|---|---|
| `yeet_home` | yes | yes | `yeet:read` | wallets, `ready`, `xp`, `recent_wins` |
| `yeet_coins` | yes | no | `yeet:read` | `coins`, `limits` (`min_leg_usdc`, `max_trade_usdc`, `max_legs`, `default_usdc`) |
| `yeet_propose` | yes | yes | `yeet:write` | proposal (basket card); code in `_meta` only |
| `yeet_quote` | yes | yes | `yeet:write` | new revision of a proposal; code in `_meta` only |
| `skeet_propose` | yes | yes | `yeet:write` | sell proposal (basket card); code in `_meta` only |
| `execute_trade` | no | yes, with the code | `yeet:prepare` | `trade_id`, `status` (`submitted` or `requote_required`), `legs`, `requote` |
| `trade_status` | yes | yes | `yeet:read` | `status`, per-leg 1Click status, `received`, `xp_award` |
| `yeet_portfolio` | yes | yes | `yeet:read` | `solana`, `base`, `total_usd`, `priced_at` |
| `yeet_leaderboard` | yes | yes | `yeet:read` | `rows`, `me` |
| `daily_spin` | no | yes | `yeet:write` | `xp_won`, `streak_days`, `next_spin_at` |
| `submit_trade_signature` | no | yes | `yeet:prepare` | takes the transfer the wallet signed for one coin of a trade; YEET checks it, adds the network fee and sends it |
| `lucky_wheel` | yes | yes | `yeet:read` | today's lucky wheel: five hot coins; a YEET into the coin it lands on earns a bonus daily spin |
| `lucky_spin` | no | yes | `yeet:write` | spins today's lucky wheel; one spin per wheel, a repeat returns the same coin |

Errors (`x-yeet-errors`, each with `title`, `message`, `retryable`): `INVALID_ARGUMENT`, `COIN_NOT_SUPPORTED`, `PARTS_EMPTY`, `AMOUNT_TOO_SMALL`, `COST_TOO_HIGH`, `LIMIT_EXCEEDED`, `BALANCE_LOW`, `WALLET_NOT_READY`, `CONFIRMATION_REQUIRED`, `REQUOTE_REQUIRED`, `TRADING_PAUSED`, `REAUTH_REQUIRED`, `TEMPORARILY_UNAVAILABLE`. The card renders an error card for every code (`card.test.mjs`).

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
- **Refund.** `REFUNDED` goes to the refund address on the plan (Base address for YEET, Solana wallet for SKEET); the receipt keeps `refundedAmount` and `refundReason`.
- **Partial basket.** Legs are independent. Some can be `SUCCESS` while another is `REFUNDED`; the trade shows `partial` ("Partly done") and `received` lists what arrived (fixture `receipt-partial.json`).
- **Quote problems.** `buildYeetPlan` rejects a quote whose `amountIn` differs from the request, a dry quote that returns a deposit address, and a live quote without one. If a leg fails to quote, `PlanQuoteError` names the leg and the 1Click `correlationId`; nothing is sent.
- **1Click unreachable.** The client retries once on 5xx, network error or timeout (`OneClickError`); a status error is recorded as `lastError` on the leg and polling continues. The connector reports `TEMPORARILY_UNAVAILABLE` (retryable) to the card.
- **Wrong address.** The zero address, a token contract or a mint cannot be used as a wallet (`PlanValidationError`).
