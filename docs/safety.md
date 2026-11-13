# Safety model: your wallet signs, the model cannot trade

The assistant can price and propose a trade. It cannot execute one. Execution needs a one-time code that only the card in the chat receives, and a signature from the person's own Privy embedded wallet, given with a press and hold. The connector (the hosted MCP server at `chatgpt.yeet.win`) checks the code and a set of limits before it asks for the signature. YEET's server holds no key to a person's wallet. Outside ChatGPT, the person may approve a coding agent to sign with their wallet (section 8).

The rules split into two groups:

- **In this repo, verifiable here:** the tool contract, the card, and the router. Each rule below names the file and the test that checks it.
- **In the private connector, described here:** the code issuer and the limits. They are not inspectable from this repo.

## 1. The model cannot see the trade tool (this repo)

| Rule | Where | Checked by |
|---|---|---|
| `execute_trade` has `visible: false` and `widgetAccessible: true`: the model's tool list does not include it, the card can call it | `contracts/yeet-tools.json` | `contracts/yeet-tools.test.mjs` |
| Its input is exactly `proposal_id`, `revision`, `confirm`, and it needs the `yeet:prepare` scope | same | same |
| `yeet_propose`, `yeet_quote` and `skeet_propose` return the code only in `_meta["yeet/confirm"]` (`code`, `expires_at`); no tool's `outputSchema` mentions `confirm` | same | same |
| `daily_spin` is also card-only (`visible: false`) | same | not asserted by a test; read it in the file |

## 2. Only the card holds the code (this repo)

`packages/widget/src/yeet-card.js` keeps the code in one closure variable. The trade button is a press and hold: it fills for 0.8 s and runs at the end, and letting go cancels (`packages/widget/test/hold.test.mjs`). It is cleared when used and when the proposal or revision changes. A timer disables the button at `expires_at`, after which the card offers **Refresh quote**. A spent code is remembered, so a replayed tool result cannot send a second `execute_trade`.

`packages/widget/test/card.test.mjs` checks that the button is disabled with no code or an expired one, that a completed press and hold sends exactly one `execute_trade {proposal_id, revision, confirm}` (and `card_build`, the card's own build, when the card was built with one; the schema allows it as an optional field), and that the code appears nowhere else: not in the page text, the widget state, logs, other outbound messages or chat follow-ups.

## 3. The router refuses unsafe plans (this repo)

All in `packages/router/src/plan.ts` and `cli.ts`, tested in `test/plan.test.ts`, `test/units-address.test.ts` and `test/cli.test.ts`:

- Quotes are dry by default. The CLI asks 1Click for a live quote (one with a deposit address) only with `--live` and `YEET_ALLOW_LIVE=1`, and refuses before any request otherwise.
- Slippage is an integer from 0 to 1,000 bps (default 100).
- At most 5 coins (`MAX_LEGS`, the same cap as `maxItems` in the contract), for a YEET and for a SKEET. Parts are whole numbers from 0 to 99 and set a ratio: each coin gets parts / total parts. A coin at 0 is left out, and a basket with every coin at 0 is refused.
- The zero address, a token contract or a mint is rejected as a wallet address.
- A quote whose `amountIn` differs from the request, a dry quote carrying a deposit address, or a live quote without one is rejected, and the plan is not returned.

## 4. The connector checks every trade (private repo)

`execute_trade` runs these steps in order. Any failure answers with one code from the error catalogue in `contracts/yeet-tools.json` and moves nothing.

1. **The confirm code.** 32 random bytes (43 characters, base64url). Only its SHA-256 is stored, bound to the account, the proposal, the revision and a hash of each leg's coin, exact input and minimum output. It lives 120 s, works once, and at most one unused code per proposal exists. Minting is rate limited per account (default 20 per 10 minutes). A missing, wrong, expired or used code gives `CONFIRMATION_REQUIRED`.
2. **The off switches.** A kill switch (`TRADING_PAUSED`), and trading stays off unless the server is started with live trading enabled (also `TRADING_PAUSED`; the code stays unused). In beta, trading is open to the accounts in the limited beta, within the caps below (section 8).
3. **Limits** (buys only; sells are never capped; a basket counts as one trade). The tier comes from the person's XP:

   | Tier | XP | Per trade | Per day (UTC) |
   |---|---|---|---|
   | Noob | under 69 | 25 USDC | 100 USDC |
   | Winner | 69 to 1,000 | 100 USDC | 420 USDC |
   | VIP | over 1,000 | 500 USDC | 6,767 USDC |

   Also at least 3 USDC per coin (`AMOUNT_TOO_SMALL`), at most 5 coins, and a swap-cost ceiling of 800 bps (`COST_TOO_HIGH`). Going over a cap answers `LIMIT_EXCEEDED`, naming the tier and the next one.
4. **A fresh live quote, checked leg by leg.** The connector asks the router for a live plan and compares it with the proposal. The recipient must be the person's own wallet on the destination chain and the refund address their own wallet on the origin chain; any mismatch refuses the whole trade before any signature is requested.
5. **The requote rule.** If a live leg would deliver more than 50 bps below the previewed estimate or below the previewed minimum (or the preview is over 60 s old and a leg is below its estimate), nothing is sent: the trade answers `requote_required` with a new revision and a new code, and the card shows the new basket.
6. **Exact transfers, signed by the wallet.** The connector hands the card the transfers to sign: for each coin, the leg's exact amount to that leg's 1Click deposit address. On Solana a basket is one transaction that holds every leg's transfer, so one signature covers it; on Base it is one request per coin. The card has the person's wallet sign, the connector checks what came back against what it asked for, sends it, then calls `POST /deposit/submit`. Each leg has an idempotency key, so a retried send cannot become a second transfer.

The threat model says this plainly: the separation between "the person tapped" and "the model called the tool" rests on the chat host not showing `_meta` to the model. ChatGPT documents that behaviour. If a host did expose `_meta`, the model still cannot move money: a transfer needs the signature of the person's own wallet, and a code can only buy the coins the person proposed, within the caps, delivered to their own wallet.

## 5. Who holds the keys

The person does. Each person has Privy embedded wallets on Solana and Base. Each transfer is signed by that wallet inside the ChatGPT card (`packages/widget/signer/yeet-signer.js`, flow in [CARD-SIGNING.md](CARD-SIGNING.md)). There is no server-held signer on user wallets. The only other party that can sign is an agent the person approved themselves (section 8).

- **Sign-in.** A person signs in with Google, then with a code sent to their email.
- **Trusted devices.** They matter only at the first trade in a ChatGPT surface.

- **Solana.** YEET's fee payer, `AV9BvMRAtbQsgk2JCJ7WdhMq1GweE3WyHFx8gkd7iVsJ`, co-signs and pays the network fee, so the wallet holds no SOL. The first settled trade shows it: the wallet paid 0 SOL ([receipt](receipts/first-settled-trade-20261113.json)).
- **Base.** A gas wallet tops up the person's wallet with ETH just in time for the transfer.
- **What they can do.** The fee payer and the gas wallet pay network fees only. Neither can move a person's funds: every transfer out of a wallet carries that wallet's own signature.

## 6. Without YEET

A YEET trade is plain 1Click swaps; the connector only prepares the quote and relays the signed transfer. The router in this repo runs the same flow from any wallet with no YEET connector: `YEET_ALLOW_LIVE=1 npm run yeet-router -- quote … --live --save plan.json`, send the USDC shown to each deposit address yourself, then `npm run yeet-router -- track plan.json` polls 1Click and writes the receipt. Refunds go to the refund address on the plan, set by whoever made the quote.

## 7. What can still go wrong

- A basket is several independent swaps, so it can partly fill. The receipt and the card show which coins arrived and which were refunded, and each leg on the card says where its funds are now.
- A deposit below the quoted amount stops at `INCOMPLETE_DEPOSIT` until it is topped up or refunded at the deadline.
- Meme coins can go to zero. The limits bound how much a single trade or a single day can spend; they do not bound price risk.

## 8. Who can trade, and how much

- **The limited beta.** At most 140 accounts for the first beta period. When it is full, new people join a waitlist. Access from sanctioned countries is blocked.
- **The terms.** An account accepts the [terms](https://yeet.win/terms/) (version 2026-11-15) before it trades. Until then every tool except `yeet_overview`, `yeet_terms` and `yeet_how_it_works` answers `TERMS_REQUIRED`, and agents are refused the same way.
- **Tier caps.** XP sets the tier and the tier sets the caps in section 4, from 25 USDC per trade and 100 USDC a day for a new account.
- **Who signs.** The person signs, or an agent the person approved. On `mcp.yeet.win` an agent either signs with the person's own wallet after one approval at `mcp.yeet.win/approve`, or with its own ed25519 key from a budget the person funds. Approval lets the agent sign anything with that wallet until the person revokes it.
- **Agent caps.** Agent buys are capped at 10 USDC per buy and 50 USDC per UTC day, and one agent holds at most 100 USDC of budget, on top of the tier caps. They cover only trades sent through `mcp.yeet.win` ([agent docs](https://yeet.win/agents/)).
- **Separate routes.** The ChatGPT server and the agent server refuse each other's clients with `WRONG_ROUTE`.
- **No key on the server.** YEET's server holds no key to a person's wallet. The fee payer and the gas wallet pay network fees only.
- **Not audited.** YEET is in beta and its code has not been audited.
