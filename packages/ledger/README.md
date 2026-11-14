# yeet-ledger

The client side of YEET's ledger route on NEAR Intents, as a TypeScript library and a CLI (`yeet-ledger`).

On this route a person's USDC and coins stay inside `intents.near`, under an account that is the hex of their own
Solana public key. A buy or a sell is one message they sign with that key: a single `token_diff` intent. Nothing
leaves the ledger unless they sign a withdrawal.

This package holds what a person, a wallet or an agent needs on their side of that flow:

| Step | Module | What it does |
|---|---|---|
| Balances | `near.ts` | Reads every token an account holds in `intents.near` (`mt_tokens_for_owner`, `mt_batch_balance_of`), the ledger fee, the current salt, and runs `simulate_intents`. Public NEAR RPC, no key |
| Deposit | `deposits.ts` | The account's permanent deposit addresses through the 1Click API: one `ANY_INPUT` request from `1cs_v1:any` to `1cs_v1:original`, `depositType`, `recipientType` and `refundType` all `INTENTS`, deadline 2038. Whatever is sent to one of those addresses is credited to the account inside the ledger. Also a keyless one-time USDC address |
| Quote | `quote.ts` | Dry 1Click quotes with `intents.near` on both sides, less the ledger fee: what a buy or a sell gives, and the least it receives |
| Buy, sell | `message.ts`, `intents.ts`, `sign.ts`, `nonce.ts` | Builds the one `token_diff` message (`raw_ed25519`, signed as its plain UTF-8 bytes, the way a Solana wallet's "sign message" signs), and `checkIntent`, the check a wallet runs before it signs: the message must be exactly the stated exchange, for the signer's own account, with a deadline inside the stated window |
| Status | `status.ts` | Whether an `execute_intents` transaction settled, which intents the ledger executed and what moved; and 1Click's status of a deposit address |
| Withdraw | `withdraw.ts` | One `ft_withdraw` intent to a Solana address through the Omni bridge, its relayer fee from the bridge API, whether the sending NEAR account has the storage balance the bridge wants, signing, simulation, and sending `execute_intents` |

The library never reads a key. Signing goes through an `Ed25519Signer` the caller passes (`address` plus a `sign`
function), so a browser wallet, a hardware key or an agent's own key store can sit behind it. Only the CLI reads a
key file, and only when `--key-file` names one.

Not in this package: how a counterparty fills a trade. A signed `token_diff` settles only together with a matching
counter-intent; on YEET that counterparty is YEET's own solver, run on YEET's server. Its sourcing, pricing and
signing are not published here.

## The flow

```text
 Solana wallet                                   intents.near (NEAR Intents ledger)
 ─────────────                                   ──────────────────────────────────
 send USDC to the account's      ── 1Click ──>   USDC credited to <hex of the wallet key>
 permanent deposit address

 yeet-ledger quote buy           ── 1Click dry quotes, ledger to ledger, and the ledger fee
 sign ONE token_diff message:
   -3 USDC, +at least N WIF      ── a counterparty adds its mirror intent, one execute_intents
                                                 the account now holds WIF, still inside the ledger
 yeet-ledger status <tx>         <── intents_executed, mt_transfer events

 sign ONE ft_withdraw            ── execute_intents ──> omni.bridge.near ──> WIF on Solana
```

What the person signs for a buy, verbatim from the format the chain executed:

```json
{"signer_id":"29eb0c97…d940","verifying_contract":"intents.near","deadline":"2026-11-14T15:48:39.303Z",
 "nonce":"Vij2xgAl…","intents":[{"intent":"token_diff","diff":{
   "nep141:sol-5ce3bf3a31af18be40ba30f721101b4341690186.omft.near":"-3000000",
   "nep141:sol-b9c68f94ec8fd160137af8cdfe5e61cd68e2afba.omft.near":"21174196"}}]}
```

The terms come from the quote: for each coin, the quote's `minAmountOut` less the ledger fee
(`ceil(amount × fee_pips / 1,000,000)`, 1 pip on mainnet). The message names no other receiver and can move nothing
else. It stops being valid at its deadline, and its nonce carries the ledger's current salt.

## Measured on mainnet

These figures come from YEET's production ledger route with a test wallet and real funds, 14 November 2026.
They are recorded in `docs/receipts/ledger-route/` and `docs/receipts/README.md` at the root of this repository.

| Step | Result | Time | Receipt |
|---|---|---|---|
| Deposit to the permanent address | 1 USDC sent on Solana, credited as exactly 1.000000 USDC | 83 s after the send's block | `13-deposit-watch.jsonl` |
| Deposit to the permanent address | 2.5 USDC sent on Solana, credited as exactly 2.5 USDC | 83 s | `22-deposit-2.5.jsonl`, `23-deposit-watch.jsonl` |
| Buy | 3 USDC into WIF, proposed at a quoted cost of 0.69% | | `05-buy.jsonl` |
| Buy | 3 USDC into WIF, 21.373328 WIF received, cost 0.93% | 37 s | `24-buy.jsonl`, NEAR tx `FqmMUreN2oCDW3nTiiEHfKbKWSxqXWfd5c7Pa5zkZVJu` |
| Sell | 21.373328 WIF back to USDC, cost 0.94% | 40 s | `25-sell.jsonl`, NEAR tx `9G6jKcj8rohikMfvxgZA3ZthFByALaPiBGXRyW8yxmUV` |

The times were measured on the production route, not by running this CLI. The tests below hold this package's
builders against the same transactions, byte for byte.

## CLI

Every command is dry unless it says otherwise: it reads public state, prints, and moves nothing.

```bash
npm run cli -w @yeet/ledger -- balances 3pdbUF2a37ANMsnvCHK4PdtvHCnxobF81ULE3rht8mVq
npm run cli -w @yeet/ledger -- quote buy --usdc 3 --coins WIF --address <your solana wallet>
npm run cli -w @yeet/ledger -- quote sell --coins WIF:20
npm run cli -w @yeet/ledger -- check <sign request .json or receipt .jsonl>
npm run cli -w @yeet/ledger -- status FqmMUreN2oCDW3nTiiEHfKbKWSxqXWfd5c7Pa5zkZVJu --sender <account that sent it>
npm run cli -w @yeet/ledger -- deposit-addresses <your solana wallet>
npm run cli -w @yeet/ledger -- withdraw --coin WIF --amount 5 --to <solana address> --address <your solana wallet>
```

Three commands commit or move something. Each needs its own `--confirm` word and refuses without it:

| Command | Confirm word | What it does |
|---|---|---|
| `deposit-addresses <wallet> --create` | `create-deposit-addresses` | Makes the permanent set. Needs a 1Click partner key in `ONECLICK_JWT`. Lists the key's sets first and takes over one that already names the account, so it never makes a second set |
| `deposit-once <wallet> --usdc <amount>` | `commit-quote` | A one-time USDC deposit address on Solana (keyless) |
| `withdraw ... --key-file <file>` | `send-withdrawal` | Sends the signed withdrawal from the key's own implicit NEAR account. That account needs NEAR for gas and a storage balance on `omni.bridge.near` that covers the relayer fee; the dry run reports both |

Without `--confirm`, `withdraw --key-file` signs the payload and runs it through `simulate_intents`, a free view
call, and sends nothing. Without `ONECLICK_JWT`, `deposit-addresses` prints the exact request that makes the set.

Key file: JSON `{"version": 1, "near": {"seed_base64", "address", "account_id"}}`, mode 0600.
Environment: `NEAR_RPC_URL` (optional, tried before the public endpoints), `ONECLICK_JWT` (`deposit-addresses` only).

## Tests

```bash
npm test -w @yeet/ledger
```

Offline, against recorded public data in `test/fixtures/` and the receipts under `docs/receipts/`:

- the person's buy and sell payloads rebuilt from the receipts' amounts equal the payloads mainnet executed;
- the Omni `ft_withdraw` builder writes the withdrawal payload mainnet executed, byte for byte;
- signatures, NEP-413 hashes and intent hashes match what the ledger logged in `intents_executed`;
- `checkIntent` refuses any change to a recorded message other than its deadline inside the window and its nonce;
- quotes use dry 1Click requests only, ledger to ledger, for the person's own account;
- every CLI command that commits or moves something refuses without its confirm word.

## Licence

Same as the repository root: see [`LICENSE`](../../LICENSE).
