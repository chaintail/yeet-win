# Card signing: the person's own wallet signs each trade in the card

The person signs in the card with their own Privy embedded wallet, and that wallet signs each transfer inside the
trade card, after a press and hold. YEET holds no key over anyone's funds: the server prepares the transfers and relays
what the wallet signed, and every transfer out of a wallet carries that wallet's own signature. On Solana YEET's fee
payer co-signs and pays the network fee, so the wallet needs no SOL; on Base a gas wallet tops up the wallet just in
time, or sends a signed batch and pays for it.

## 1. What is in this repo

| File | What it is |
|---|---|
| `packages/widget/src/vendor/wallet-request.mjs` | The shape of a sign request and of the wallet's answer, shared with the hosted server byte for byte (sha256 in `src/vendor/VENDORED.json`; a test checks it). `build.mjs` drops its comment lines and `export` keywords and stamps it into the card. |
| `packages/widget/src/trade-signing.js` | The signing state machine, with no DOM. It is stamped into every card template that can trade. |
| `packages/widget/src/yeet-card.js` | Drives the machine from the YEET / SKEET button: the in-card sign-in, one receipt row per coin, the trade clock, and finishing on the YEET page when the card cannot. |
| `packages/widget/signer/yeet-signer.js` | The Privy signer the card loads (`@privy-io/js-sdk-core` with Privy's wallet iframe). It signs and sends nothing. |
| `contracts/yeet-tools.json` | The tools and fields below, `$defs.limits` and the optional `limits` field on `proposal` and `yeet_home` (section 6). |

## 2. What the person sees

1. **Getting it ready.** The person presses and holds YEET or SKEET on the basket. The first time in a ChatGPT
   surface, the card asks once to add this device to their trusted devices, with a code emailed to the account's own
   address (the person never types an address). Then `execute_trade` runs.
2. **Signing.** For each sign request, the card picks the person's own wallet whose address equals the request's
   `wallet` (EVM addresses compared case-insensitively, Solana addresses exactly) and that wallet signs the exact
   transfers of this trade: for each coin, the quoted amount to that coin's 1Click deposit address. A basket on Solana
   is one signature. This step only signs; it never sends a transaction.
3. **On its way.** The card hands each signature to `submit_trade_signature`; the server sends it. The card shows one
   row per coin.
4. **Settling.** The card polls `trade_status` every 5 s until the trade is final. While the trade is `submitted` or
   `settling` the card shows the elapsed time and a bar that fills over 4 minutes, never an error; after 4 minutes the
   line reads "Taking longer than usual". It stops polling after 30 minutes.
5. **Done or failed.** `success` and `partial` count as done. `refunded`, `failed` and "nothing sent" count as failed,
   and the card says where the funds are.

When something gets in the way:

- **The signing window closed (`SIGN_EXPIRED`).** If the answer carries a new sign request for the same leg, the card
  signs that leg once more. A second expiry ends with "The signing window closed. Nothing was sent." If the answer is a
  refusal with no new request, the card calls `execute_trade` again with the same code, which replays the same trade
  with fresh sign requests; a leg that is already being sent is never signed twice.
- **The card cannot sign here.** The card offers to finish the same trade on the YEET page in the browser
  (`sign_page_url?trade_id=<id>`, opened with `window.openai.openExternal`), where the person presses and holds. The
  card follows `trade_status` every 3 s for up to 15 minutes and settles as above. Cancel stops it, and nothing is
  sent. The states and the wording are in [CARDS.md](CARDS.md), "Finishing a trade on the YEET page".

## 3. What the wallet signs

Every sign request has a `kind`; `wallet-request.mjs` maps it to one wallet call and maps the answer to the `signed`
argument of `submit_trade_signature`. The server rebuilds each transaction from its own record and requires byte
equality, so the card adds, drops and re-estimates nothing.

| `kind` | The wallet signs | `signed` |
|---|---|---|
| `solana_tx` | `payload.transaction_base64` as signer 1; the fee-payer slot (signer 0) stays empty for YEET's fee payer. One transaction may pay several legs (`legs`). | the signed transaction, base64 |
| `evm_tx` | one EIP-1559 `USDC.transfer` on Base, exactly as given: `{type, chainId, to, value, data, nonce, gas, maxFeePerGas, maxPriorityFeePerGas}` | `0x02…`, lower-case hex |
| `evm_7702` | one Uniswap Calibur batch (EIP-712 `SignedBatchedCall`) of the basket's USDC transfers, plus, only while the wallet is not yet delegated, one EIP-7702 authorization for Calibur. `checkBatch` refuses the request in the card unless the batch is exactly the transfers the request lists. | batch signature, then the authorization when there is one |
| `near_intent` | one message for the NEAR Intents ledger (a `token_diff`: what the person gives, the least they receive), with the person's Solana key; never a transaction. `checkIntent` refuses it in the card unless it is exactly that exchange, for this wallet's own ledger account, on `intents.near`. | the Ed25519 signature, base64 |

## 4. Every server tool and field the cards call

| Tool | Called with | Fields the card reads |
|---|---|---|
| `execute_trade` | `{proposal_id, revision, confirm}`; the same call once more as a replay on `SIGN_EXPIRED` | `trade_id, direction, status, legs[].symbol, sign_requests[]`: `trade_id, leg, legs, attempt_id, kind, chain, wallet, payload`, `expires_at`. Also `requote` and the error envelope `{error, message, fund_url}`. |
| `submit_trade_signature` | `{trade_id, leg, attempt_id, signed}` once per sign request | `legs[].{leg, send_status}`, `sign_requests[]` (new request = re-sign once), `error: SIGN_EXPIRED` (refusal form) |
| `trade_status` | `{trade_id}` | `status`, `legs[].{symbol, status (1Click), amount_in, amount_out, origin_tx, destination_tx, refund_reason}`, `received[]`, `updated_at`, `xp_award` |
| `yeet_quote` | `{proposal_id, legs?: [{symbol, parts}], amount_usdc?}` | proposal (with `limits`), `_meta['yeet/confirm']` |
| `yeet_propose` | `{request_id, amount_usdc, legs: [{symbol, parts: 1}]}` (YEET more) | proposal |
| `skeet_propose` | `{request_id, legs: [{symbol, percent: 100}]}` | proposal |
| `daily_spin` | `{}` | spin (wheel card) |

Result `_meta` keys the card reads: `yeet/confirm` `{code, expires_at}` and `yeet/signer`
`{privy_app_id, script_url, sign_page_url}` (where the card loads its signer and which page finishes a trade).

## 5. One row per coin: how each state maps to server fields

`trade_status` legs carry only the 1Click status: `PENDING_DEPOSIT` while a leg is open or sent, and `FAILED` with
"Not sent; funds still in your … wallet" once it can never be sent. While the card runs the trade, it adds each leg's
`send_status` from the `submit_trade_signature` answers, keyed by leg index (= index in `trade_status.legs`). One
request may pay several legs (`sign_request.legs`): while it is in the wallet every one of its rows reads "Signing…",
and its legs move together after the one submit; each row still keeps its own status. The table is evaluated top to
bottom; the first match wins.

| Row label (state) | Server fields |
|---|---|
| Landed (+amount) | `legs[i].status = SUCCESS`, amount from `amount_out` |
| Refunded | `status = REFUNDED`, with "Funds refunded to your … wallet" and `refund_reason` |
| Not sent / Didn't go through | `status = FAILED`, with `refund_reason`. "Didn't go through" when `origin_tx` is set. |
| Swapping | `status = PROCESSING` or `KNOWN_DEPOSIT_TX`. `INCOMPLETE_DEPOSIT` reads "Deposit short". |
| Not sent | `send_status = not_sent` or `failed`, or the request expired twice. Reads "Funds still in your … wallet". |
| Signing… / Waiting for signature | `send_status = awaiting_signature` |
| Network fee on its way | `send_status = awaiting_gas` (Base top-up) |
| Sending | `send_status = signing` |
| Waiting for signature (no live run) | `status = PENDING_DEPOSIT`, no `origin_tx`, trade `status = signing` |
| Sent | anything else (`PENDING_DEPOSIT` with `origin_tx`, or `send_status = sent`) |

The header and the end of the trade:

- **Header.** "n of N landed · m:ss", where n is the number of legs with `status = SUCCESS`. A `partial` trade is titled
  "n of N landed".
- **Done.** The card is done only when the trade status is final (`success`, `partial`, `refunded`, `failed`). The
  server sets a final status only when every sent leg is final.

## 6. Limits

- **Buy basket.** It shows one quiet line from `limits`: "Noob · $75.00 left today".
- **Sell basket.** It never shows the line; sells are never capped.
- **LIMIT_EXCEEDED.** The card shows the server's `message`, which names the tier, the numbers and the next tier. Any
  other code shows the catalogue text.
- **The contract carries it.** The server cuts every result to the fields the contract lists, so `limits` is in
  `contracts/yeet-tools.json` (`$defs.limits`).

## 7. The checks before anything is signed

Before YEET's fee payer co-signs a Solana transaction, and before the YEET page shows a transaction to the person, the
server compares the prepared bytes with what was stored when the trade was quoted:
[`packages/tx-guard`](../packages/tx-guard/README.md). It refuses any Solana transaction that is not exactly the quoted
transfers to the 1Click deposit addresses (signers, programs, token instructions, amounts, the fee ceiling), checks the
person's signature against the prepared message, rebuilds the Base 7702 batch from the stored legs, and checks that a
NEAR Intents deposit request credits and refunds the person's own account. When anything differs, nothing is signed.

## 8. Tests and renders

- `npm run test:summary -w @yeet/widget` builds the cards and prints one line, for example
  `PASS widget tests 303/303 (0 failed)`.
- `test/signing.test.mjs` covers the machine against a fake server and a fake wallet on a virtual clock (Solana and
  Base, the Base top-up, a signing window that closes once and twice, finishing on the YEET page, a slow settlement, a
  wallet mismatch) and the card (one row per coin, "n of N landed", partial wording, nothing sent, limits, and the
  LIMIT_EXCEEDED message).
- `test/handoff.test.mjs` covers finishing a trade on the YEET page: the card following it, signed, closed without
  signing, a late cancel that loses to a signature, and "Not finished yet".
- `npm run cards` writes the previews; `handoff-*.html` are the states of finishing on the YEET page.
