# Trade receipts

Receipts and run logs of real YEET trades on mainnet, 13 and 14 Nov 2026. They hold public addresses, transaction
hashes, amounts and timings, and the server's own proposal and trade ids. They hold no keys, tokens or account
details. Every transaction can be opened on a public explorer.

The wallet in all of them is the operator's test account: Solana `3pdbUF2a37ANMsnvCHK4PdtvHCnxobF81ULE3rht8mVq`,
Base `0xF5a10e30573c215bF2120Dc4990cfA1c9Cb23183`. YEET's Solana fee payer is
`AV9BvMRAtbQsgk2JCJ7WdhMq1GweE3WyHFx8gkd7iVsJ`.

## The production route: NEAR Intents 1Click, chain to chain

| File | What it records |
|---|---|
| `first-settled-trade-20261113.json` | The first settled trade, 2026-11-13 19:54 ICT: 5 USDC on Solana became 31.358427 WIF. The short form that `npm run verify` reads |
| `sol-buy-20261113-1954ict.json` | The same trade with what was read back from the chain: fee 11,600 lamports paid by the fee payer, 2 signatures, wallet SOL 0, quoted cost 5.69% |
| `base-buy-20261113-live.jsonl` | A buy from Base: 5 USDC became WIF, 114 s. One line per step: proposed, sign request, gas top-up, sent, 1Click status until `SUCCESS` |
| `sol-sell-20261113-live.jsonl` | A sell on Solana: 32.034311 WIF back to USDC, 174 s, the same steps |
| `sol-basket5-20261113.json` | A 5-coin basket in one Solana transaction: 15 USDC into WIF, BOME, PENGU, TRUMP and SPX, 183 s, 5 of 5 `SUCCESS`. Its `same_evening` block sums up the Base buy and the sell |

Fields of `first-settled-trade-20261113.json`: `when`, `side`, `in`, `out`, `chain`, `deposit_address` (the 1Click
deposit address of the swap), `origin_tx` (the transfer the wallet signed), `payout_tx` (the coin arriving in the
wallet), `signer`, `fee_payer`, `swap`. `npm run verify` fetches both transactions from Solana mainnet and the 1Click
`/status` of the deposit address and checks them against this file:

- the person's own wallet signed the transfer (`signer`: "the wallet itself");
- YEET's fee payer co-signed and paid the Solana network fee, and the wallet paid 0 SOL.

## Balances inside `intents.near`

| File | What it records |
|---|---|
| `intents-jit-buy-20261114.json` | A 3-coin buy (WIF, BOME, TRUMP for 3 USDC) with one signature, the balances staying inside `intents.near`: 28.6 s in all, with the NEAR transactions |
| `intents-live/01` to `05` | Setup: the NEAR account, its gas, the bridge storage, the solver's USDC and the person's USDC deposited into `intents.near` |
| `intents-live/06-jit-buy-inside.jsonl`, `06b-status.jsonl` | That buy step by step, and the balances read back after it |
| `intents-live/07-jit-sell.jsonl` | Selling the WIF back to USDC: the person's USDC arrived 4 s after the signature |
| `intents-live/08-jit-buy-outside.jsonl` | The same buy with the coins fetched from outside `intents.near`: 96.9 s |
| `intents-live/09-withdraw-user-bome.jsonl` | Withdrawing BOME to the Solana wallet: 72.2 s from submit to arrival |
| `intents-live/10` to `14` | Balances, the solver selling what it held, both accounts withdrawn, final balances all 0 |

How to read the result lines. The last line of `06`, `07` and `08` reads `"executed": true` with `"ok": false`.
`executed` is the settlement on NEAR, and each `tx_hash` is a successful `execute_intents` call on `intents.near`. `ok`
is the tool's own check of the balance change right after the trade; in `06` and `08` it read the balances before the
node it asked had caught up and saw no change. The balances are in `06b-status.jsonl` and `10-status.jsonl`: after the
buy the person holds 6.678280 WIF, 1739.045269 BOME and 0.916017 TRUMP, and 3 USDC less. In `07` the person was paid
(`user_paid_at_once`); `ok` is false because the solver's follow-up sale of the WIF it received did not run in that
step. It ran in `11-unload.jsonl`.

Many lines in `02`, `04` and `05` carry a `message` about an unexpected `/status` body: 1Click answered `null` in
fields our client's schema read as strings while a deposit was still pending. The runs went on polling and finished.

## An EIP-7702 batch on Base

`base-7702-spike-live.json`: the wallet signed an EIP-7702 authorization to Uniswap's Calibur contract
(`0x000000005c84F8Fd50b21CAC312528A64437030e`) and one batch of two USDC transfers of 0.01 each; YEET's gas wallet
sent one type-4 transaction, status `success`, total fee 0.000000887 ETH.

## Edits made for publication

- `intents-live/*.jsonl`: the `state_file` value (a local file path) reads `[redacted: local key file path]`.
- `sol-buy-20261113-1954ict.json`, `sol-basket5-20261113.json`, `intents-jit-buy-20261114.json`: the `what` sentence
  no longer names internal branches and paths; `logs` names only files that are in this folder.
- `base-7702-spike-live.json`: the tool's first output line (a log line repeating `tx_hash`) was removed so the file
  is valid JSON.

Nothing else was changed.

## Explorers

- Solana: `https://solscan.io/tx/<hash>`
- Base: `https://basescan.org/tx/<hash>`
- NEAR: `https://nearblocks.io/txns/<hash>`
- 1Click: `https://1click.chaindefuser.com/v0/status?depositAddress=<address>`
