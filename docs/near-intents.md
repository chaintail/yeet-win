# How YEET uses NEAR Intents

Every YEET and SKEET trade is a set of NEAR Intents swaps requested through the 1Click API. YEET runs no contract of its own. This page lists each 1Click call, the code that makes it, and what happens on NEAR between the deposit and the delivery.

Base URL: `https://1click.chaindefuser.com/v0` (`DEFAULT_BASE_URL`, `packages/router/src/oneclick.ts`). A partner JWT is read from `ONECLICK_JWT` when set and sent in the `x-api-key` header; the quotes run by the commands below use none. Without one, the [1Click quickstart](https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart) says 1Click adds "the extra 0.25% unauthenticated fee", and the CLI prints `+25 bps 1Click fee` on every plan quoted without a key.

This page describes the router in `packages/router`, whose plans are funded with USDC on Base (`buildYeetPlan`) and sell back to USDC on Base (`buildSkeetPlan`). The hosted server also trades from USDC on Solana: the same `POST /quote` fields through the same client, with the Solana USDC asset as `originAsset` (YEET) or `destinationAsset` (SKEET) and the person's Solana wallet as recipient and refund address. The first settled trade ran that way ([receipts](receipts/README.md)).

## The calls

| # | Endpoint | Client method | Called from | When |
|---|---|---|---|---|
| 1 | `GET /tokens` | `OneClickClient.getTokens` | `scripts/refresh-catalog.ts` (`compareCatalog`), `test/live.test.ts` | Catalogue refresh and drift check. The asset ids and decimals in `src/catalog.json` are copied from this list. |
| 2 | `POST /quote` | `OneClickClient.quote` | `quoteLegs` in `src/plan.ts`, called by `buildYeetPlan` and `buildSkeetPlan` | Once per coin, in parallel. `dry: true` prices the leg; `dry: false` also returns the leg's deposit address. |
| 3 | `POST /deposit/submit` | `OneClickClient.submitDeposit` | the private connector, after it relays the wallet-signed transfer | Tells 1Click the deposit tx hash so the swap starts without waiting for 1Click to notice the deposit. Optional for 1Click. |
| 4 | `GET /status?depositAddress=` | `OneClickClient.status` | `trackPlan` and `replay` in `src/receipt.ts`; `yeet-router status` | Polled per leg until `SUCCESS`, `REFUNDED`, `FAILED` or `INCOMPLETE_DEPOSIT`. |

All paths are relative to `packages/router`. Every response is parsed with zod (`TokenSchema`, `QuoteResponseSchema`, `StatusSchema` in `oneclick.ts`) before any field is used. A 5xx, network error or timeout is retried once; a 4xx is not. `OneClickError` keeps the HTTP status and the `correlationId` 1Click returns, and the receipt keeps every `correlationId` seen for a leg.

## The quote request, field by field

`quoteLegs` in `src/plan.ts` builds this body for each leg:

| Field | Value | Why |
|---|---|---|
| `swapType` | `EXACT_INPUT` | The person picks how much USDC each coin gets; the output floats. |
| `amount` | the leg's share in base units | `splitByParts` splits the USDC by parts (any ratio; each leg gets floor(total × parts / sum of parts)) in whole base units; the rounding remainder goes to the leg with the most parts, so the legs always add up to the request exactly. |
| `originAsset` / `destinationAsset` | NEP-141 asset ids from `catalog.json` | For example USDC on Base is `nep141:base-0x833589fcd6edb6e08f4c7c32d4f71b54bda02913.omft.near`, WIF on Solana is `nep141:sol-b9c68f94ec8fd160137af8cdfe5e61cd68e2afba.omft.near`. |
| `depositType` | `ORIGIN_CHAIN` | Funds are sent on Base (YEET) or Solana (SKEET), not from a NEAR Intents balance. |
| `recipient`, `recipientType` | the person's wallet, `DESTINATION_CHAIN` | Coins land in the person's own Solana wallet (YEET) or USDC in their own Base wallet (SKEET). |
| `refundTo`, `refundType` | the person's origin wallet, `ORIGIN_CHAIN` | A leg that cannot fill is refunded to where the funds came from. |
| `slippageTolerance` | bps, default 100, max 1,000 (`MAX_SLIPPAGE_BPS`) | Sets `minAmountOut`. |
| `deadline` | now + 30 min (`DEFAULT_DEADLINE_MINUTES`) | Deposits after it are refunded. |
| `dry` | `true` unless a live quote is asked for | The CLI only sends `dry: false` with `--live` and `YEET_ALLOW_LIVE=1`. |

`buildYeetPlan` then checks each answer: the quoted `amountIn` must equal the request, a dry quote must not carry a deposit address, and a live quote must. If any leg fails to quote, `PlanQuoteError` names the leg and its `correlationId`, and the plan is not returned. The plan keeps each leg's quote `signature` and `correlationId`; the router stores the signature but does not verify it.

The plan id is a sha256 of the canonical request without timestamps (`planId`), so the same request gives the same id. That is why the README's dry quote prints the same `yeet_6d597398985d0c7e72d0a06c` on every machine.

## What happens on NEAR

1. The person's USDC is sent from their own wallet, which signed the transfer, to the leg's deposit address (one transfer per coin).
2. 1Click credits the deposit inside NEAR Intents as the bridged NEP-141 asset (`…omft.near`, `…omdep.near`) on the `intents.near` verifier contract.
3. Solvers compete to fill the intent; the swap settles on NEAR.
4. The coin is withdrawn to the person's Solana wallet. If the intent cannot fill at `minAmountOut` before the deadline, the USDC is refunded to the Base address.

`/status` reports this as `PENDING_DEPOSIT → KNOWN_DEPOSIT_TX → PROCESSING → SUCCESS | REFUNDED | FAILED` and returns three kinds of hashes: `originChainTxHashes` (Base), `nearTxHashes` (the NEAR side), and `destinationChainTxHashes` (Solana). `applyStatus` in `receipt.ts` keeps all three on the receipt leg; `yeet-router replay` prints each with an explorer link (basescan.org, nearblocks.io, solscan.io).

SKEET is the same with the chains swapped: a Solana coin in, USDC on Base out, refunds to the Solana wallet.

## Run it yourself

From the repo root after `npm install`:

| Command | Network | What you see |
|---|---|---|
| `npm run quote` | 1Click `POST /quote`, dry | A plan table for 20 USDC into WIF 6 / BOME 4 with live prices, plan id `yeet_6d597398985d0c7e72d0a06c` |
| `npm run yeet-router -- catalog` | none | The 12 catalogue entries with chain, decimals and address |
| `npm run test:live -w @yeet/router` | 1Click `GET /tokens`, `POST /quote`, dry | 3 tests pass: catalogue still listed with the same decimals, a YEET plan and a SKEET plan |
| `npm run refresh-catalog -w @yeet/router` | 1Click `GET /tokens` | Drift report against `catalog.json`; exits 1 on drift |
| `npm run replay:example` | none | The example receipt replayed against its stored `/status` answers (see `examples/receipt/README.md`) |
| `npm run yeet-router -- status <depositAddress>` | 1Click `GET /status` | Status, amounts and tx hashes of any 1Click swap |

A live quote creates real deposit addresses: `YEET_ALLOW_LIVE=1 npm run yeet-router -- quote … --live --save plan.json`. Sending USDC to them is a real swap; `npm run yeet-router -- track plan.json` then polls `/status` and writes a receipt to `receipts/`. This path needs no YEET server.

## Balances inside `intents.near` (measured, 14 Nov 2026)

The trades above deposit on the origin chain and withdraw to the destination chain every time. NEAR Intents can also keep the balances inside the `intents.near` contract, under the person's own key, so a trade is one signed intent and no chain transfer. We ran that with real funds from a test wallet:

- a 3-coin buy (WIF, BOME, TRUMP for 3 USDC) with one signature, 28.6 s from quote to settled; settlement itself (`execute_intents`) took 3.1 s;
- a sell with the USDC in the person's balance 4 s after the signature;
- a withdrawal to Solana in 72 s.

The person's key was an ed25519 key (`raw_ed25519` intents); the counterparty was YEET's own solver account, which got the coins from 1Click with `recipientType: INTENTS`, no partner key. Receipts and NEAR transactions: [receipts/intents-jit-buy-20261114.json](receipts/intents-jit-buy-20261114.json), [receipts/intents-live](receipts/intents-live). The code for this route is in the [yeet-server](https://github.com/chaintail/yeet-server) repository; the production cards use the chain-to-chain route described above.

## The ledger route (measured, 14 Nov 2026)

People trade on the chain-to-chain route above today. The ledger route is the same idea as the balances inside `intents.near`, built into the production trade code: each account gets its own ledger account in `intents.near`, a buy is one signed intent against that balance, and the coins stay in the ledger account. It is switched on per account. Measured with the test wallet ([receipts/README.md, "NEAR ledger route"](receipts/README.md#near-ledger-route)):

- a buy of WIF for 3 USDC at a quoted cost of 0.69%, settled in NEAR transaction [`6LrZCJMP…Jso3`](https://nearblocks.io/txns/6LrZCJMPhseaWPcEC2jYAJurMrq7Gm2Kv7EkwhmQJso3), 20.643635 WIF received;
- 1 USDC sent on Solana to the account's permanent deposit address, credited to the ledger account as exactly 1.000000 USDC 83 s after the send's block;
- a timed round trip ([receipts/README.md, "timed buy and sell"](receipts/README.md#near-ledger-route-timed-buy-and-sell-14-nov-2026-1542-to-1547-utc)): 2.5 USDC deposited and credited in 83 s, a buy of WIF for 3 USDC in 37 s (NEAR transaction `FqmMUreN2oCDW3nTiiEHfKbKWSxqXWfd5c7Pa5zkZVJu`), and the sell of the 21.373328 WIF back to USDC in 40 s (NEAR transaction `9G6jKcj8rohikMfvxgZA3ZthFByALaPiBGXRyW8yxmUV`). Times are wall-clock for the whole step, from the request to the settled status.

Not measured yet: a trade approved by a person from a Privy account on this route.

## Permanent deposit addresses

For the ledger route an account gets one permanent deposit address set, created once at 1Click with YEET's NEAR Intents partner key (`depositType`, `recipientType` and `refundType` all `INTENTS`, recipient the account's own ledger account, deadline 2038). The set covers 38 chains; the card shows two of them, Solana and Base. Funds sent there are credited to the person's ledger account, with no quote per deposit. The 1Click answer and the stored set: [receipts/ledger-route/11-reusable-address-testwallet.json](receipts/ledger-route/11-reusable-address-testwallet.json), [receipts/ledger-route/12-deposit-addresses.json](receipts/ledger-route/12-deposit-addresses.json).
