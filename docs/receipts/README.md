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

## NEAR ledger route

The same test wallet with its own ledger account inside `intents.near`
(`29eb0c97d49c255120301d371e4eff981d1c3a42381badc6267e0bb79616d940`), 14 Nov 2026.

| File | What it proves |
|---|---|
| `ledger-route/05-buy.jsonl` | A buy of WIF for 3 USDC through the production trade code: proposed at a quoted cost of 0.69%, one signed intent, settled in NEAR transaction [`6LrZCJMPhseaWPcEC2jYAJurMrq7Gm2Kv7EkwhmQJso3`](https://nearblocks.io/txns/6LrZCJMPhseaWPcEC2jYAJurMrq7Gm2Kv7EkwhmQJso3); the ledger account received 20.643635 WIF (raw `20643635`). The file records the steps, not their times |
| `ledger-route/11-reusable-address-testwallet.json` | The 1Click answer that created a permanent deposit address set for that ledger account: 38 chains, `recipientType` and `refundType` `INTENTS`, deadline 2038. It was requested with YEET's NEAR Intents partner key; the key is not in the file |
| `ledger-route/12-deposit-addresses.json` | The same set as the server stores it (`chains: 38`, state `ready`), and the two addresses the card shows: Solana `7iGsgjnCZweMbeC2Qrxj7zFaZhqV85rYLU5WgjHWiyKk`, Base `0xc71c9F9E8e401FB22D8E217Fa7f5BffE1f681FCc`. No funds moved |
| `ledger-route/15-send.json` | 1 USDC (raw `1000000`) sent on Solana from the wallet to that Solana address: transaction [`4mj2aRLX…Fc3F`](https://solscan.io/tx/4mj2aRLXP3uKbX4NVpmkP6DccxcFr7m4V1chHkeJCY5wbGQLuLV5yn2Bn3YY98gf28p9TFoJorbtri1iVrCvFc3F) |
| `ledger-route/13-deposit-watch.jsonl` | The ledger account credited with exactly 1.000000 USDC (raw `1000000`) at 14:38:15 UTC. The Solana block time of the send is 14:36:52 UTC, so the credit came 83 s after the send's block (block times are whole seconds); the watch line reads `after_s: 93` because the watch started 10 s before the send |

Not in these receipts: a sell on this route, and a trade approved by a person from a Privy account.

## An EIP-7702 batch on Base

`base-7702-spike-live.json`: the wallet signed an EIP-7702 authorization to Uniswap's Calibur contract
(`0x000000005c84F8Fd50b21CAC312528A64437030e`) and one batch of two USDC transfers of 0.01 each; YEET's gas wallet
sent one type-4 transaction, status `success`, total fee 0.000000887 ETH.

## Edits made for publication

- `intents-live/*.jsonl`: the `state_file` value (a local file path) reads `[redacted: local key file path]`.
- `sol-buy-20261113-1954ict.json`, `sol-basket5-20261113.json`, `intents-jit-buy-20261114.json`: the `what` sentence
  no longer names internal branches and paths; `logs` names only files that are in this folder.
- `ledger-route/*`: copied unchanged; they hold no keys, tokens, emails, Privy user ids or local paths.
- `base-7702-spike-live.json`: the tool's first output line (a log line repeating `tx_hash`) was removed so the file
  is valid JSON.

Nothing else was changed.

## Explorers

- Solana: `https://solscan.io/tx/<hash>`
- Base: `https://basescan.org/tx/<hash>`
- NEAR: `https://nearblocks.io/txns/<hash>`
- 1Click: `https://1click.chaindefuser.com/v0/status?depositAddress=<address>`

### NEAR ledger route: timed buy and sell (14 Nov 2026, 15:42 to 15:47 UTC)

Files in `ledger-route/`: `20-timing.txt` (UTC start and end of every step, written by the operator's wrapper), `22-deposit-2.5.jsonl`, `23-deposit-watch.jsonl`, `24-buy.jsonl`, `25-sell.jsonl`. Test wallet, the production trade code of the ledger route, real funds.

| Step | Result | Time |
|---|---|---|
| Deposit to the permanent address | 2.5 USDC sent on Solana, credited as exactly 2.5 USDC | 83 s |
| Buy | 3 USDC into WIF, 21.373328 WIF received, cost 0.93%, NEAR transaction `FqmMUreN2oCDW3nTiiEHfKbKWSxqXWfd5c7Pa5zkZVJu` | 37 s |
| Sell | 21.373328 WIF back to USDC, cost 0.94%, NEAR transaction `9G6jKcj8rohikMfvxgZA3ZthFByALaPiBGXRyW8yxmUV` | 40 s |

The ledger balance went from 3.5 USDC before the buy to 3.456761 USDC after the sell: the round trip cost 0.043239 USDC on 3 USDC. Times are wall-clock for the whole step, from the request to the settled status. Not in these receipts: a trade approved from a Privy account in ChatGPT.

## Notes on fields

The raw logs are kept as written. Three fields read differently from their names:

- `ledger-route/25-sell.jsonl`, line 7: `result.received` is keyed `WIF`, but the value `2916640` is the USDC the sell received, in USDC base units (6 decimals): 2.916640 USDC.
- `sol-basket5-20261113.json`, `tx.wire_bytes_unsigned`: 899 is the size of the signed transaction (the unsigned message plus 1 byte and two 64-byte signatures, 129 bytes).
- `sol-basket5-20261113.json`, `tx.rent_lamports_paid_by_fee_payer`: 10,196,400 is computed as 5 x 2,039,280 lamports (the rent of five token accounts), not read from the chain.
