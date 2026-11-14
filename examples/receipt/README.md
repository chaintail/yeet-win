# Replayable receipt

`receipt.json` is a receipt in the format `trackPlan` writes for every trade (`ReceiptSchema`, `packages/router/src/receipt.ts`): a two-coin YEET where WIF reached `SUCCESS` and BOME was `REFUNDED`.

It is not a settled trade. It was produced by the real `trackPlan` code from the `/status` payloads in `packages/router/test/fixtures` (`status-success.json`, `status-refunded.json`). Those payloads follow the 1Click `/status` schema, but their deposit addresses, tx hashes and correlation ids are made up, so the explorer links in the output do not resolve. The first receipt from a real trade is `docs/receipts/first-settled-trade-20261113.json`.

## Run it

```
npm run replay:example
```

which is `yeet-router replay examples/receipt/receipt.json --statuses examples/receipt/statuses.json`. Expected output:

```
WIF  SUCCESS -> SUCCESS  match
  deposit tx (base)       https://basescan.org/tx/0x1111…
  NEAR Intents tx (near)  https://nearblocks.io/txns/Hs3u
  delivery tx (solana)    https://solscan.io/tx/5VfY…
BOME  REFUNDED -> REFUNDED  match
  deposit tx (base)       https://basescan.org/tx/0x2222…
plan yeet_ef4769e7357bd32449f82d88: receipt matches the statuses in examples/receipt/statuses.json
```

Exit code 0. Now replay against answers where one fact changed after the receipt was written:

```
npm run yeet-router -- replay examples/receipt/receipt.json --statuses examples/receipt/statuses-changed.json
```

prints `amountOut 24777000 -> 1` on the WIF leg, `receipt differs from …`, and exits 1.

## What replay proves

For each leg, `replay` folds the fresh `/status` answer into a clean copy of the leg with the same `applyStatus` the tracker uses, then compares these facts with what the receipt stored (`packages/router/src/receipt.ts`, `REPLAY_SETTLED_FIELDS`):

| Fact | Compared as |
|---|---|
| `status` | equal |
| `originTxHashes` | same set of hashes |
| `destinationTxHashes` | same set of hashes |
| `nearTxHashes` | same set of hashes |
| `settled.amountIn`, `settled.amountOut` | equal (smallest units) |
| `settled.refundedAmount`, `settled.refundReason` | equal |
| `settled.slippage` | equal |

A match proves one thing: every fact above in the receipt is what the status source reports for that deposit address at the time of the replay. Change any one of them in the file and replay names the field and exits 1 (`packages/router/test/receipt.test.ts` alters each field in turn).

What replay does not prove:

- It does not read Solana, Base or NEAR. It shows the receipt agrees with 1Click, not that the transactions exist on chain. `npm run verify` does that for the receipts in `docs/receipts/`, straight from public RPC endpoints.
- It does not compare the quote (`quote.*`), the formatted and USD amounts, `history`, `anomalies` or the timestamps. The formatted amounts restate `amountIn` / `amountOut`; the USD figures follow a price feed.
- With `--statuses` the answers come from a local file, so a match only shows the receipt and that file agree. Without `--statuses` the answers come from `GET https://1click.chaindefuser.com/v0/status`, which is how a receipt from a real trade is checked.

## Regenerate

```
npm run example-receipt -w @yeet/router
```

rewrites the three files in this folder (`packages/router/scripts/example-receipt.ts`). `packages/router/test/cli.test.ts` replays them on every `npm test`.
