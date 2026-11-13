# Trade receipts

Public receipts for real YEET trades. They hold no secrets and no internal ids.

- `first-settled-trade-20261113.json`: the first settled trade, 2026-11-13 19:54 ICT. 5 USDC became 31.358427 WIF on
  Solana through NEAR Intents 1Click.

Fields: `when`, `side`, `in`, `out`, `chain`, `deposit_address` (the 1Click deposit address of the swap), `origin_tx`
(the transfer the wallet signed), `payout_tx` (the coin arriving in the wallet), `signer`, `fee_payer`, `swap`.

`npm run verify` fetches both transactions from Solana mainnet and the 1Click `/status` of the deposit address and
checks them against this file.

- The person's own wallet signed the transfer (`signer`: "the wallet itself").
- YEET's fee payer, `AV9BvMRAtbQsgk2JCJ7WdhMq1GweE3WyHFx8gkd7iVsJ`, co-signed and paid the Solana network fee. The
  wallet paid 0 SOL.

Check both hashes on any Solana explorer, for example `https://solscan.io/tx/<hash>`.
