<p align="center">
  <a href="https://yeet.win"><img src="brand/mark.svg" alt="YEET" width="88"></a>
</p>

<p align="center">
  <a href="https://yeet.win">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="brand/logo.svg">
      <source media="(prefers-color-scheme: light)" srcset="brand/logo-ink.svg">
      <img alt="yeet.win" src="brand/logo-ink.svg" width="300">
    </picture>
  </a>
</p>

<h3 align="center">Super intelligence helps you pick your Solana meme coins, with the reliable data of CoinGecko.</h3>

<p align="center"><b>You tap, YEET, and win.*</b><br>*Winning is not guaranteed.</p>

<p align="center">
  <a href="docs/receipts/README.md"><img alt="Solana" src="https://img.shields.io/badge/Solana-9945FF?style=flat&logo=solana&logoColor=white"></a>
  <a href="#yeet-check-look-before-you-yeet"><img alt="CoinGecko data" src="https://img.shields.io/badge/Data-CoinGecko-4BCC00?style=flat"></a>
  <a href="docs/receipts/README.md"><img alt="Base" src="https://img.shields.io/badge/Base-0052FF?style=flat"></a>
  <a href="docs/CARD-SIGNING.md"><img alt="Privy embedded wallets" src="https://img.shields.io/badge/Privy-6A6FF5?style=flat"></a>
  <a href="contracts/yeet-tools.json"><img alt="ChatGPT app, MCP" src="https://img.shields.io/badge/ChatGPT_app_%C2%B7_MCP-10A37F?style=flat"></a>
  <a href=".nvmrc"><img alt="Node 24" src="https://img.shields.io/badge/node_24-339933?style=flat&logo=nodedotjs&logoColor=white"></a>
  <a href="#quick-start"><img alt="708 tests passing" src="https://img.shields.io/badge/708_tests_passing-22A35A?style=flat"></a>
  <a href="LICENSE"><img alt="All rights reserved" src="https://img.shields.io/badge/All_rights_reserved-2430FF?style=flat"></a>
  <a href="https://yeet.win"><img alt="yeet.win" src="https://img.shields.io/badge/yeet.win-E4FF3A?style=flat"></a>
</p>

<p align="center">
  <b>YEET</b> buys. <b>SKEET</b> sells. The coins are Solana tokens, and they land in your own Solana wallet.<br>
  Cross-chain trading is enabled by NEAR Intents, with delivery on Solana.<br>
  Built by the Folio team. In beta at <a href="https://yeet.win">yeet.win</a>.
</p>

<p align="center">
  <a href="https://yeet.win">Website</a> ·
  <a href="#quick-start">Quick start</a> ·
  <a href="#yeet-check-look-before-you-yeet">Yeet Check</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#authentication-security-and-privacy">Security</a> ·
  <a href="docs/architecture.md">Architecture</a> ·
  <a href="docs/receipts/README.md">Receipts</a> ·
  <a href="docs/TIMELINE.md">Timeline</a>
</p>

---

Meme coin traders are too lazy to even choose their coins. So let AI choose: ask for a win, and it proposes a basket of Solana
meme coins from YEET's list. CoinGecko's onchain data sits next to the quote, so you can look before you yeet.

## Two ways to use it

| | [chatgpt.yeet.win](https://chatgpt.yeet.win) | [mcp.yeet.win](https://mcp.yeet.win) |
|---|---|---|
| For | You, in ChatGPT | Your own agent, such as OpenClaw, Hermes or Claude Code: an MCP client that signs in through a local callback |
| Who picks | ChatGPT proposes, you change what you like | The agent |
| Who confirms | **You, every trade.** ChatGPT cannot trade: the trade tools are hidden from it, and only your press and hold on the card starts one | **The agent, on its own**, once you have authorized it |
| What you decide | Each trade | Which way it signs: from a **budget** you approve and it cannot exceed, or with **your own wallet** through Privy until you revoke it |
| Limits | Your tier: new accounts 25 USDC a trade, 100 USDC a day | YEET's fixed caps: 10 USDC a buy, 50 USDC a UTC day, 100 USDC of budget at most. With your own wallet, your tier's limits apply as well. Sells are not capped |
| Where the coins go | Your own Solana wallet | A balance on the NEAR Intents ledger, under the agent's key or yours |
| [Yeet Check](#yeet-check-look-before-you-yeet) | Paste any token address, link or message: the verdict comes back as a card in the same turn. Also beside every quote | The tool `agent_check`, and `coingecko_check` in every quote |

**Giving an agent your own wallet is full control.** The Privy approval lets it sign anything with that wallet, not only YEET
trades, and YEET's caps hold only for trades sent through YEET. To bound what it can lose, give it a budget instead. No agent
trade has settled live yet ([For AI agents](#for-ai-agents)).

## Yeet Check: look before you yeet

**New since 1 December 2026. CoinGecko is its core.** Someone sends you a coin. Paste it into ChatGPT, the whole message if you like, and
one card tells you what it is:

> My friend says buy this Circle stock. Is it real? 44NtssE4miUssr6vdEi4Te75X19SUrS5amAd8pPLfWoT

It isn't. **Put in $100, get back $1.45.**

<table>
  <tr>
    <td align="center" valign="top" width="25%"><img src="docs/readme/check-circle.png" alt="Yeet Check on a token that calls itself Circle xStock: Copycat. Put in 100 dollars, get back 1.45 dollars" width="100%"><br><sub><b>The costume party</b>: it calls itself Circle xStock</sub></td>
    <td align="center" valign="top" width="25%"><img src="docs/readme/check-copies.png" alt="Yeet Check on a copy of BOOK OF MEME: 100 dollars in, no offer to sell, and a button to the real BOME" width="100%"><br><sub><b>A fake BOME</b>: a way in, no way out, and a button to the real one</sub></td>
    <td align="center" valign="top" width="25%"><img src="docs/readme/check-wif.png" alt="Yeet Check on the real WIF: no red flag, 100 dollars in and 99.76 back" width="100%"><br><sub><b>The real WIF</b>: no red flag, and straight on to the trade</sub></td>
    <td align="center" valign="top" width="25%"><img src="docs/readme/check-trending.png" alt="Trending Solana pools with price, change, pool size, age and traders" width="100%"><br><sub><b>Trending on Solana</b>: tap one to check it</sub></td>
  </tr>
</table>

<p align="center"><sub>Live data, 15 December 2026. The amounts are worked out fresh on every check. Data powered by <a href="https://www.coingecko.com">CoinGecko</a>.</sub></p>

One verdict on top, then six questions that open:

| Question | Answered with |
|---|---|
| Is it the real one? | CoinGecko's list of every Solana coin, about 6,900 of them, matched by address. A token that wears a listed name at another address is a copycat, Cyrillic look-alike letters included |
| Can you sell it again? | Two live Jupiter quotes: $100 in, and straight back out. Nothing is traded |
| Who controls it? | The token's own record on Solana: who can print more, freeze it, tax it or take it back |
| Who holds it? | CoinGecko's top holders, holder count and the creator's share |
| Is anyone trading it? | CoinGecko's pools: liquidity on both sides, volume, traders, buys and sells, age |
| What does CoinGecko say? | Its public notices, word for word, first in line |

- **Same turn.** An address, a link from CoinGecko, GeckoTerminal, DexScreener, pump.fun, Solscan or Jupiter, a ticker or a whole message. There is nothing to fill in.
- **From verdict to trade.** If YEET sells the coin, the YEET button is right there. A red verdict changes its words, never whether it works. A copycat gets no button; the real coin does.
- **For agents too.** `agent_check` on `mcp.yeet.win` gives the same verdict as JSON, with full addresses.
- **Beside every quote.** The basket card shows CoinGecko's numbers for each coin, and your real quote against CoinGecko's price.
- **It reports what it found.** It never says that a coin is safe.

### Where it is in the code

YEET itself was built in November 2026. Everything here was built on 15 December 2026. The card: `packages/widget/src/check-card.*`, and `check-panel.*` for
the quote. The server: `connector/core/checks/` and `connector/mcp/check-tool.mjs` in [yeet-server](https://github.com/chaintail/yeet-server).

### How CoinGecko is used

Eleven endpoints of CoinGecko's Pro API: the list of every coin with its Solana address, Solana meme coins by market value, a coin's page with its
notices, and on chain the token with its pools, the pool list, pool composition, one pool, top holders, token info, search and trending pools. Every view
carries "Data powered by CoinGecko" and the time it was read. Endpoints, formulas and the limit behind each flag:
[COINGECKO-CHECKS.md](https://github.com/chaintail/yeet-server/blob/main/docs/COINGECKO-CHECKS.md).

### How Solana is used

- The meme coins are Solana tokens, and Yeet Check looks them up by the same mint addresses that are traded. It reads the token's own record on Solana.
- Trades start from USDC on Solana or on Base, and the coins are delivered to the person's own Solana wallet.
- When the USDC is on Solana, the person's wallet signs the transfer and YEET's own fee payer co-signs and pays the network fee: the
  wallet needs no SOL, and up to 5 coins go in one transaction.
- The swap and the delivery on Solana are done by NEAR Intents through its 1Click API.

### Setup

Node 24. Nothing here needs a key: `npm install`, then `npm test` ([Quick start](#quick-start)). To see Yeet Check with live data, use
[yeet-server](https://github.com/chaintail/yeet-server): copy `.env.example` to `.env`, put in your CoinGecko key, and run
`npm ci --prefix connector` and `node --env-file=.env scripts/check-preview.mjs`. It serves the card, and an MCP endpoint for any client.

## What it is

YEET is a self-custody wallet interface inside ChatGPT, on Privy embedded wallets. It is in beta. It is a plugin for ChatGPT, with the cards it shows in the chat.

You connect once (sign in with Google, then a code sent to your email) and everything else happens in the conversation: say "@yeet me a win", ask for a basket ("20 USDC into WIF and BOME, 6 to 4"), and a card appears with one row per coin, an amount, and a live quote. Press and hold **YEET** to buy; **SKEET** sells a coin back to USDC. The cards are the overview, home, basket, receipt, bag, leaderboard, daily wheel, lucky wheel, Add funds, referral, coin and terms cards.

- **Your own wallet signs every trade.** You press and hold the button on the card, and your own Privy embedded wallet signs, unless you have authorized an agent to sign for you. YEET's server holds no key to your wallet.
- **YEET pays the gas.** On Solana YEET's fee payer co-signs and pays the network fee; on Base a gas wallet tops up just in time. YEET adds no fee of its own.
- **The model cannot trade.** The trade tools are hidden from it, and only the card holds the one-time code that starts a trade ([docs/safety.md](docs/safety.md)).
- **A game around the trades.** XP, streaks, a daily wheel with a draw anyone can check, a lucky wheel, stamps and leaderboards ([below](#xp-streaks-wheels-leaderboards)).
- **Agents too.** Coding agents connect over MCP at `https://mcp.yeet.win`, on the same account ([For AI agents](#for-ai-agents)).

**Limited beta.** YEET is capped at 140 accounts for the first beta period. When it is full, new people join a waitlist and hear when a spot opens. Every account accepts the [terms](https://yeet.win/terms/) (version 2026-11-15) before it trades. Access from sanctioned countries is blocked. The code is not audited. New accounts trade within 25 USDC per trade, 100 USDC a day and at least 3 USDC per coin ([Limits](#limits)).

## Screenshots

<table>
  <tr>
    <td align="center" valign="top" width="25%"><img src="docs/readme/card-basket.png" alt="The basket card: three coins, amounts, the 1Click quote and the YEET button" width="100%"><br><sub><b>Basket</b>: quote and press and hold</sub></td>
    <td align="center" valign="top" width="25%"><img src="docs/readme/card-swapping.png" alt="The swapping card: one coin landed, two swapping" width="100%"><br><sub><b>Swapping</b>: one row per coin</sub></td>
    <td align="center" valign="top" width="25%"><img src="docs/readme/card-done.png" alt="The receipt: every coin landed, XP earned" width="100%"><br><sub><b>Receipt</b>: coins landed, XP</sub></td>
    <td align="center" valign="top" width="25%"><img src="docs/readme/card-your-coins.png" alt="Your bag: USDC and each coin with YEET more and SKEET" width="100%"><br><sub><b>Your bag</b>: YEET more or SKEET</sub></td>
  </tr>
  <tr>
    <td align="center" valign="top"><img src="docs/readme/card-coin.png" alt="The coin card: WIF price, 24 hour chart and changes, YEET WIF" width="100%"><br><sub><b>Coin</b>: price and 24 h chart</sub></td>
    <td align="center" valign="top"><img src="docs/readme/card-add-funds.png" alt="The Add funds card: a Solana deposit address with its QR code" width="100%"><br><sub><b>Add funds</b>: your own deposit address</sub></td>
    <td align="center" valign="top"><img src="docs/readme/card-overview.png" alt="The overview card: USDC, XP with the tier, the streak" width="100%"><br><sub><b>Overview</b>: USDC, XP, streak</sub></td>
    <td align="center" valign="top"><img src="docs/readme/card-lucky-wheel.png" alt="The lucky wheel landed on PENGU, with a press-and-hold YEET offer" width="100%"><br><sub><b>Lucky wheel</b>: YEET into the landed coin</sub></td>
  </tr>
  <tr>
    <td align="center" colspan="4"><a href="https://yeet.win"><img src="docs/screens/landing.png" alt="The yeet.win landing page: Do you want to win? with YEET and SKEET buttons" width="100%"></a><br><sub><b><a href="https://yeet.win">yeet.win</a></b>: the landing page</sub></td>
  </tr>
</table>

<p align="center"><sub>Cards rendered at 390 px from <code>packages/widget/fixtures</code> with <code>npm run cards</code>; the addresses and names in them are invented.</sub></p>

<!--
CHATGPT SCREENSHOTS: three approved screenshots from the ChatGPT app. Put them in docs/readme/ as
chatgpt-1.png to chatgpt-3.png, write each alt text and caption, then uncomment this block.

<table>
  <tr>
    <td align="center" width="33%"><img src="docs/readme/chatgpt-1.png" alt="" width="100%"><br><sub></sub></td>
    <td align="center" width="33%"><img src="docs/readme/chatgpt-2.png" alt="" width="100%"><br><sub></sub></td>
    <td align="center" width="33%"><img src="docs/readme/chatgpt-3.png" alt="" width="100%"><br><sub></sub></td>
  </tr>
</table>
-->

<p align="center">
  <a href="https://x.com/ClaudeDotDo/status/2121747630833152457">
    <img src="docs/readme/video-thumbnail.jpg" alt="Watch the YEET video on X" width="720">
  </a>
</p>

## Status

**NEAR Hackathon submission.** The state submitted at the close (2026-11-14 23:59 UTC) is the tag `hackathon-deadline`: `git checkout hackathon-deadline`. `main` carries later work, which is not part of the submission, listed in [docs/TIMELINE.md](docs/TIMELINE.md#6-after-the-submission-close).

| Piece | State |
|---|---|
| Landing page, [yeet.win](https://yeet.win) | Live. Source: `apps/landing` |
| MCP server for ChatGPT, `https://chatgpt.yeet.win` | Live. [`/version`](https://chatgpt.yeet.win/version) reports the server's commit (`server_commit`), a commit id for the build of this repo's cards, router and tool contract (`yeet_win_commit`), whether trading is live, and the limits. The server reports the commit id of its build of this code; the public history is a filtered copy with different commit ids, so that id is not in a clone of this repository. `npm run verify` says whether it is in your clone and how far it trails |
| MCP server for agents, `https://mcp.yeet.win` | Live. It answers 401 without sign-in. Agents sign in to the person's account and are refused with `TERMS_REQUIRED` until the person accepts the terms. Agents can quote. The page [mcp.yeet.win/approve](https://mcp.yeet.win/approve) lets a person approve an agent; an approved agent has listed the person's wallets and made an ed25519 signature with the person's Solana wallet that verifies |
| Yeet Check, `yeet_check` and `agent_check` | Live since 15 December 2026 |
| Agent trades | Built and tested against local stand-ins (`examples/agent-mcp`, `examples/agent-access`). No agent trade has settled live yet |
| Trading in ChatGPT | Live, in a limited beta of 140 accounts with a waitlist, within the [limits](#limits) of each account's tier. Terms version 2026-11-15. Not audited |
| Buys and sells through 1Click, chain to chain | Settled with real funds on Solana and on Base ([Measured results](#measured-results)) |
| A 5-coin basket in one Solana transaction | Settled with real funds, one approval |
| Balances held inside `intents.near` under the person's own key | Measured with real funds from a test wallet: a 3-coin buy with one approval in 28.6 s. The production cards use the 1Click chain-to-chain route |
| EIP-7702 batch on Base | Measured with real funds: one type-4 transaction, two USDC transfers, gas paid by YEET's gas wallet |
| XP, streaks, daily wheel, lucky wheel, stamps, leaderboards | Live on the server; the cards and the draw table are in this repo |
| Fair daily wheel | Live. The server fixes its seed before the card picks its own, so neither side alone picks the slice; `node packages/fair/verify.mjs` checks a spin ([docs/FAIR-WHEEL.md](docs/FAIR-WHEEL.md)) |

### What comes next

The Folio team keeps building YEET after the hackathon. Our own solver is an active research area: held inventory, quote competition and faster settlement. We want a doctor command and a public health page, so anyone can see what works right now. We plan to open the beta to more people as the limits prove out. And we want `yeet-sdk` and `yeet-ledger` to be packages other builders can use for their own apps.

## How it works

```mermaid
sequenceDiagram
    autonumber
    actor You
    participant GPT as ChatGPT
    participant Card as YEET card<br/>in the chat
    participant MCP as YEET MCP server<br/>chatgpt.yeet.win
    participant Wallet as Your wallet<br/>Privy
    participant NI as NEAR Intents<br/>1Click

    You->>GPT: "@yeet me a win"
    GPT->>MCP: yeet_propose
    MCP->>NI: POST /quote, dry, one per coin
    NI-->>MCP: price per coin, no deposit address
    MCP-->>Card: basket, plus a one-time code for the card only
    You->>Card: press and hold YEET (0.8 s)
    Card->>MCP: execute_trade with the code
    MCP->>NI: POST /quote, live
    NI-->>MCP: a deposit address per coin
    MCP-->>Card: the exact transfers to approve
    Card->>Wallet: approve the transfers
    Wallet-->>Card: signed by your own wallet
    Card->>MCP: submit_trade_signature
    MCP->>NI: send to the deposit addresses, YEET pays the gas
    Note over NI: solvers swap, one swap per coin
    NI-->>Wallet: each coin lands in your own wallet
    loop until every coin is final
        Card->>MCP: trade_status
        MCP->>NI: GET /status per coin
    end
    MCP-->>Card: receipt per coin
```

1. **You ask for coins.** The model calls `yeet_propose`; the server quotes each coin on 1Click (a dry quote, no deposit address) and the basket card shows it. The basket opens in place: from a coin, your bag or the lucky wheel, the same card becomes the basket, then the progress, then the receipt.
2. **You press and hold YEET** (0.8 s; letting go cancels). The card sends the one-time code it alone holds; the server takes a live quote with a 1Click deposit address per coin and answers with the transfers to sign.
3. **Your own Privy embedded wallet signs inside the card** ([docs/CARD-SIGNING.md](docs/CARD-SIGNING.md), `packages/widget/src/trade-signing.js`). Trusting the device only comes up at the first trade in a ChatGPT surface.
4. **The server sends the signed transfer.** On Solana, YEET's fee payer co-signs and pays the network fee, so the wallet needs no SOL, and a basket of up to 5 coins is one transaction with one approval. On Base a gas wallet tops up the wallet for the transfer.
5. **NEAR Intents solvers swap**, and each coin lands in your own wallet. The card follows 1Click `/status` per coin and becomes the receipt.

USDC can be on Solana or on Base; the coins are on Solana. Components, the leg state machine, the receipt format and the failure cases are in [docs/architecture.md](docs/architecture.md).

<!--
GIF: a short loop of a press and hold turning into a receipt. Put the file in docs/readme/ and
uncomment this block.

<p align="center">
  <img src="docs/readme/press-and-hold.gif" alt="Press and hold YEET, then the coins land" width="360">
</p>
-->

<details>
<summary><b>NEAR Intents integration: endpoints and code</b></summary>

<br>

Every YEET and SKEET trade is a set of NEAR Intents swaps through the 1Click API at `https://1click.chaindefuser.com/v0`. Docs: [docs.near-intents.org](https://docs.near-intents.org).

| What we call | Endpoint | Code (`packages/router/src`) |
|---|---|---|
| Quote, one per coin (`EXACT_INPUT`; dry for the card's preview, live with a deposit address for the trade) | `POST /quote` | `OneClickClient.quote`, `quoteLegs` in `plan.ts` |
| Deposit notice: tell 1Click the deposit tx hash so the swap starts at once | `POST /deposit/submit` | `OneClickClient.submitDeposit` |
| Status, polled per coin until final | `GET /status` | `OneClickClient.status`, `trackPlan`, `replay` in `receipt.ts` |
| Token list (asset ids, decimals) | `GET /tokens` | `OneClickClient.getTokens` |

Every response is validated with zod, 5xx and timeouts are retried once, and every `correlationId` is kept (`oneclick.ts`, tested in `packages/router/test/oneclick.test.ts`). Assets are the bridged NEP-141 tokens NEAR Intents settles on `intents.near`. The receipt keeps the origin, NEAR and destination tx hashes of each coin. Field by field: [docs/near-intents.md](docs/near-intents.md).

The hosted server reports at [`/version`](https://chatgpt.yeet.win/version) a commit id for the build of this repo's router (`yeet_win_commit`). The CLI in this repo plans the Base-funded route (`buildYeetPlan`, `buildSkeetPlan`); for USDC on Solana the server builds the same legs with the same client and leg shape.

</details>

### Our solver

Trades from a NEAR ledger balance settle against a solver we wrote and run ourselves. Today it is deliberately simple: it holds only USDC, buys each coin just in time through 1Click, and settles with the trader in one atomic step on the NEAR Intents verifier, with 0 margin. It does not take part in the solver network's message bus yet. It is the first version of Folio's own solver, and an active area of our research: held inventory for deeper liquidity, quote competition for better prices, and faster settlement.

```mermaid
sequenceDiagram
    actor Trader
    participant Solver as Our solver
    participant OC as 1Click
    participant V as intents.near

    Trader->>Solver: signed token_diff: -USDC, +at least N coin
    Solver->>OC: buy the coin with its own USDC
    OC-->>Solver: coin credited inside intents.near
    Solver->>Solver: sign the mirror token_diff: -N coin, +USDC
    Solver->>V: one execute_intents with both signed token_diffs
    Note over V: both diffs settle in one atomic step
    V-->>Trader: the coin; any surplus over N goes to the trader
```

The client side of this route (balances, the signed `token_diff`, quotes, status, withdrawals) is [packages/ledger](packages/ledger/README.md); the measured trades are under [Measured results](#measured-results).

<details>
<summary><b>The 24 tools in <code>contracts/yeet-tools.json</code></b></summary>

<br>

"Model" means the model can see and call the tool; "Card" means the card can call it.

| Tool | Model | Card | Scope | Card shown | Title |
|---|:-:|:-:|---|---|---|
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

Schemas, the error catalogue and the 12 cards: [contracts/README.md](contracts/README.md) and [docs/CARDS.md](docs/CARDS.md).

</details>

## Quick start

### Use it in ChatGPT

1. In ChatGPT, open **Settings**, then **Apps**, and turn on **Developer mode** under **Advanced settings**.
2. Choose **Create app**, name it YEET, set the MCP server URL to `https://chatgpt.yeet.win`, keep OAuth as the authentication, and create it.
3. Sign in when ChatGPT asks: Google, then a code sent to your email.
4. In any chat, say **@yeet me a win**.

With sign-in you get the overview, the terms, quotes and baskets, coin prices, the daily wheel and the lucky wheel, the leaderboards, your account and the Add funds card, and trades within your tier's limits.

### Check it from this repo

Needs Node 24 or newer (`.nvmrc`, `engines`) and npm. No keys, no wallet, no funds.

```bash
git clone https://github.com/chaintail/yeet-win && cd yeet-win
npm install
```

| Command | What you should see |
|---|---|
| `npm install` | `audited 77 packages`, `found 0 vulnerabilities` |
| `npm run verify` | One `PASS`, `WARN`, `FAIL` or `SKIP` line per check, then `verify: PASS  56 passed, 0 warned, 0 failed, 0 skipped`. When the server's `yeet_win_commit` is not in your clone, the server pin check is a `WARN` and the line reads `54 passed, 1 warned`; the run still passes |
| `npm run verify -- --offline` | The 34 checks that need no network, the other 22 skipped: `verify: PASS  34 passed, 0 warned, 0 failed, 22 skipped` |
| `npm test` | The contract suite (18 tests), the agent example suite (9 tests), the fair wheel suite (6 tests), the ledger suite (95 tests), the router suite (95 passed, 3 live tests skipped), the server SDK suite (121 passed, 2 live tests skipped), the tx-guard suite (32 tests), the cards suite (312 tests) and the agent access suite (20 tests): 708 passed |
| `npm run quote` | `YEET plan yeet_6d597398985d0c7e72d0a06c  DRY (no deposit addresses)`, then one row per coin. Nothing moves |
| `npm run replay:example` | `plan yeet_ef4769e7357bd32449f82d88: receipt matches the statuses in examples/receipt/statuses.json` |
| `npm run cards` | `76 previews in .../packages/widget/dist/preview/`. Open `packages/widget/dist/preview/index.html` |

`npm run verify` exits non-zero if any check fails. CI runs `npm ci` and `npm run verify -- --offline` on every push ([.github/workflows/verify.yml](.github/workflows/verify.yml)); the script is [scripts/verify.mjs](scripts/verify.mjs).

<details>
<summary><b>Every check in <code>npm run verify</code></b></summary>

<br>

| Check | What it proves |
|---|---|
| contract tests (18) | `contracts/yeet-tools.json` is valid, `execute_trade` and `submit_trade_signature` are hidden from the model, no model-visible output mentions `confirm`, the spin table is well formed; `contracts/yeet-agent-tools.json` is in the same schema subset, `account` is `owner` or `agent` on quote and prepare, and `apps/landing/agents.md` lists every agent tool with exactly its parameters, every error code and the limits |
| agent example tests (9) | `examples/agent-mcp` against a local endpoint: loopback sign-in with PKCE, the budget link, dry mode, a live trade signed with its own key, and with `--account owner` a live trade signed through `examples/agent-access`; a message for another account is never signed |
| fair wheel tests (6) | `packages/fair`: the commitment and draw against fixed vectors and an independent HMAC, no modulo bias, the weights equal the contract's, a tampered reveal is refused |
| router tests (95) | Plans, the 1Click client (zod validation, one retry on 5xx and timeouts), receipts, the CLI, all against stored 1Click answers in `packages/router/test/fixtures` |
| widget tests (312) | Every card state renders from its fixture, press and hold, the signing state machine, the hand-off to the YEET page, the wheel lands on the slice the server names |
| SDK tests (121) | The generated schemas match `contracts/yeet-tools.json` and `contracts/yeet-agent-tools.json`, every card fixture validates against them, the error model, both clients against local stand-in servers, the ported agent example |
| ledger tests (95) | `yeet-ledger`: the `token_diff` and withdraw payloads byte for byte against recorded mainnet transactions, quotes, status, the CLI in dry mode. See `packages/ledger/README.md` |
| agent access tests (20) | `examples/agent-access` against a local Privy stand-in: login polling (pending, slow down, approve, deny, expiry), refresh rotation, the encrypted signing key, the request signature, Solana signMessage checked with Ed25519, revoked access, logout |
| tx-guard tests (32) | The checks that run before anything is signed: a Solana leg or basket with an extra instruction, another program, another recipient, amount, mint or signer, or a fee over the cap is refused; signatures cover the unchanged message; a Base batch must equal the one rebuilt from the stored legs; a deposit set must pay and refund to the person's own account; slippage stays in 50..300 bps. See `packages/tx-guard/README.md` |
| typecheck | The router, the SDK and the ledger compile under `tsc`; the card, tx-guard, fair and agent-access sources parse |
| `npm run replay:example` | Prints `plan yeet_ef4769e7357bd32449f82d88: receipt matches the statuses in examples/receipt/statuses.json` |
| agents page | `apps/landing/agents/index.html` is the render of `apps/landing/agents.md` (`node scripts/agents-page.mjs --check`) |
| fair wheel command | `node packages/fair/verify.mjs packages/fair/examples/spin.json` ends with `MATCH` ([docs/FAIR-WHEEL.md](docs/FAIR-WHEEL.md)) |
| agent contract | `contracts/yeet-agent-tools.json` has the 10 agent tools, and `agent_quote` and `agent_prepare_trade` take `account` (`owner` or `agent`, optional) |
| contract counts | `contracts/yeet-tools.json` has 24 tools, 12 cards and 17 failure codes, `packages/widget/fixtures` has 60 card fixtures, and the catalogue lists 9 memecoins |
| licences | `packages/sdk/package.json` is `yeet-sdk` with `"license": "MIT"` and `packages/sdk/LICENSE` is the MIT text; the root `LICENSE` is all rights reserved |
| licences, fair and agent-access | `packages/fair` and `examples/agent-access` are under the repo licence |
| licences, ledger and tx-guard | `packages/ledger/package.json` is `yeet-ledger` (CLI `yeet-ledger`) under the repo licence; `packages/tx-guard` is `folio-tx-guard` under its own all-rights-reserved `LICENSE` |
| docs links | Every relative link in the tracked `.md` files points at a file or folder that exists |
| build, card sizes (11 lines) | The router, the SDK, the ledger, the cards, the fair check and agent-access build; there are 11 card templates in `packages/widget/dist` and each is under 320 KB |
| `npm run cards` | It renders 76 previews, one per card state |
| server `/version` (live) | [chatgpt.yeet.win/version](https://chatgpt.yeet.win/version) answers, reports whether trading is live or paused, and serves the tiers in [Limits](#limits) |
| server pin (live) | Whether `yeet_win_commit` from `/version` is a commit in your clone. If it is, how many commits this checkout is ahead of it and whether the tool contract changed since. If not, `WARN`: the server reports the commit id of its build of this code, and the public history is a filtered copy with different commit ids |
| server sign-in (live) | The MCP endpoint at `https://chatgpt.yeet.win` answers 401 without sign-in and offers the `yeet:prepare` OAuth scope |
| landing (live) | [yeet.win](https://yeet.win) answers 200 |
| receipt origin tx (live) | The [first settled trade](#measured-results)'s transfer is on Solana mainnet with no error, YEET's fee payer paid the fee, the wallet signed it, and the wallet's SOL balance did not change |
| receipt payout tx (live) | The WIF payout of that trade is on Solana mainnet with no error |
| receipt 1Click status (live) | 1Click `/status` for its deposit address reads `SUCCESS`, 5 USDC in, 31.358427 WIF out, with the same two tx hashes |
| `yeet-router status` (live) | The repo's own client (`OneClickClient.status`, through the CLI) reads that trade from live 1Click `/status`: exit 0, `SUCCESS`, the same two tx hashes |
| Base buy tx (live) | The [Base buy](#measured-results) is on Base mainnet with status 1, and its one USDC transfer is exactly 5 USDC from the wallet to the 1Click deposit address in `docs/receipts/base-buy-20261113-live.jsonl` |
| Base buy 1Click status (live) | 1Click `/status` for that deposit address reads `SUCCESS`, lists that Base transaction as the deposit, and paid out 32.710195 WIF |
| Solana sell tx (live) | The Solana sell is on Solana mainnet with no error: 32.034311 WIF moved from the wallet to the 1Click deposit address, YEET's fee payer paid the fee, the wallet's SOL balance did not change |
| Solana sell 1Click status (live) | 1Click `/status` for that deposit address reads `SUCCESS`, lists that transaction as the deposit, and paid out Solana USDC |
| basket tx (live) | The 5-coin basket is one Solana transaction with two signatures: five transfers of 3 USDC to five different addresses, 15 USDC out of the wallet, fee paid by YEET's fee payer, wallet SOL unchanged |
| basket 1Click status (live) | Each of those five addresses is a 1Click deposit address whose `/status` reads `SUCCESS` with that one transaction as its deposit, and the five amounts paid out equal `received` in `docs/receipts/sol-basket5-20261113.json` |
| EIP-7702 tx (live) | The Base transaction in `docs/receipts/base-7702-spike-live.json` is type 4 (`0x4`) with one authorization to Calibur, was sent by the gas wallet to the wallet's own address, succeeded in the recorded block, and carries the two USDC transfers of the receipt |
| NEAR tx, 3 lines (live) | The buy, the sell and the withdrawal under [Balances inside `intents.near`](#measured-results): NEAR RPC `tx` reports each as final, a single `execute_intents` call on `intents.near` signed by the account in the step logs, `SuccessValue`, no failed receipt |
| NEAR ledger route (live) | The same for the three `execute_intents` transactions of `docs/receipts/ledger-route` (`05-buy`, `24-buy`, `25-sell`) |
| 1Click quote (live) | A dry 1Click quote for 5 USDC (Solana) into WIF |
| `npm run quote` (live) | The CLI's dry quote returns plan `yeet_6d597398985d0c7e72d0a06c` and creates no deposit address |
| catalogue (live) | Every coin in `packages/router/src/catalog.json` is still listed by 1Click `/tokens` with the same asset id and decimals; WARN on drift |
| README and judging totals | The test badge, both `npm test` rows, the test count in each row of this table, the two `npm run verify` result lines and the counts in `docs/judging.md` equal the suite counts and the number of checks in `scripts/verify.mjs` |

Live checks read public endpoints only, with no key: `chatgpt.yeet.win`, `yeet.win`, `1click.chaindefuser.com`, `api.mainnet-beta.solana.com`, `mainnet.base.org`, and for NEAR the archival nodes `archival-rpc.mainnet.fastnear.com` then `archival-rpc.mainnet.near.org` (15 s timeout, one retry each). The transaction hashes, wallets, amounts and deposit addresses are read from the files in `docs/receipts`, not written into the script.

When a chain RPC or 1Click does not answer (network error, timeout, 429, 5xx), the check prints `WARN  ... (not checked: <reason>)`: it is not counted as passed, and the run still exits 0. A transaction the node answers "not found" for, or one that differs from its receipt, is a `FAIL`.

The two quote checks ask 1Click for live liquidity. When 1Click answers "Quoting for this pair is not available" they print `WARN`, the run still passes, and `npm run quote` exits 1 with that message; run it again.

</details>

<details>
<summary><b>All commands</b></summary>

<br>

| Do | See |
|---|---|
| `npm test` | The contract suite (18 tests), the agent example suite (9 tests), the fair wheel suite (6 tests), the ledger suite (95 tests), the router suite (95 passed, 3 live tests skipped), the server SDK suite (121 passed, 2 live tests skipped), the tx-guard suite (32 tests), the cards suite (312 tests) and the agent access suite (20 tests): 708 passed |
| `npm run quote` | A dry 1Click quote: 20 USDC on Base into WIF (6 parts) and BOME (4 parts) on Solana. No deposit address, nothing moves. The two addresses are fixed in `package.json` and well formed; a dry quote sends nothing to them. Prices move between runs; the plan id is a hash of the request, so it stays `yeet_6d597398985d0c7e72d0a06c` |
| `npm run replay:example` | A two-coin receipt (WIF received, BOME refunded) replayed against its stored 1Click `/status` answers ([what it is](examples/receipt/README.md)) |
| `npm run cards` | 73 card previews, one per state. Open `packages/widget/dist/preview/index.html` |
| `npm run build` | Builds the router, the SDK, the ledger and the cards, and syntax-checks `packages/fair` and `examples/agent-access` |
| `npm run typecheck` | The router, the SDK and the ledger under `tsc`, and the card, tx-guard, fair and agent-access sources |
| `npm run test:contract` | The contract suite alone |
| `npm run test:agent-mcp` | The agent example suite alone |
| `npm run agents-page` | Writes `apps/landing/agents/index.html` from `apps/landing/agents.md` |
| `node packages/fair/verify.mjs packages/fair/examples/spin.json` | Checks a daily wheel spin from its reveal: every check, then `MATCH` ([docs/FAIR-WHEEL.md](docs/FAIR-WHEEL.md)) |
| `npm run test:live -w @yeet/router` | 3 tests against the real 1Click API: catalogue still listed, a YEET plan, a SKEET plan (dry quotes; needs network) |
| `npm run yeet-router -- help` | The CLI: `quote`, `skeet`, `catalog`, `status`, `track`, `replay` |
| `npm run refresh-catalog -w @yeet/router` | Re-fetches 1Click `/tokens`, reports drift and exits 1 on it |

</details>

## Measured results

All on mainnet, 13 and 14 Nov 2026. Each row has a receipt in [docs/receipts](docs/receipts/README.md) and transactions anyone can open. Times run from the approval to the last coin arriving.

**The production route: 1Click, chain to chain**

| Trade | Time | Quoted cost | Transaction the wallet signed |
|---|---:|---:|---|
| Buy on Solana: 5 USDC became 31.358427 WIF | 171 s | 5.69% | [27oadF6R...](https://solscan.io/tx/27oadF6RbR8ZKzvWawAQJiYoxT5ci7aNcRdJBMcgFSoVqUeXWCwRCaQn9qBsq2PMfSEEvjMJ8LF9wFpiZVzUsfRd) |
| Buy from Base: 5 USDC became 32.710195 WIF | 114 s | 1.58% | [0x599f99a1...](https://basescan.org/tx/0x599f99a1cbbe3d8f93ab04dd9fe1f971de357c71c739e92ad90c53d56a80888d) |
| Sell on Solana: 32.034311 WIF back to USDC | 174 s | 0.79% | [3SuKB9Hg...](https://solscan.io/tx/3SuKB9HgWFNx6DuHgjoVaW2sgd5xpjAXByppDF1EQBDF4vBRFRwwL9T1mBDBG9sq8hkuxnh4VrtAmocK3oPDTxUS) |
| Basket on Solana: 15 USDC became WIF, BOME, PENGU, TRUMP and SPX, in one transaction with one approval | 183 s | 5.74% | [45WR7tVq...](https://solscan.io/tx/45WR7tVqdD7tiRyUn699xKcqjf5D4U2sfHQtyytJiUQQxLggeCuTuGzVRgFUWHi66DnndAMvFAyZ9BSKy8WtYTBw) |

**Balances inside `intents.near`** (from a test wallet)

| Step | Result | NEAR transaction |
|---|---|---|
| Buy 3 coins (WIF, BOME, TRUMP) with 3 USDC, one approval | 28.6 s from quote to settled, of which 24.2 s was getting the coins and 3.1 s the settlement | [GLqcdPaH...](https://nearblocks.io/txns/GLqcdPaHPpPrrd2ksyPULRst6B74d3LqfGhukQFDPsfn) |
| Sell all the WIF back to USDC | USDC in the person's balance 4 s after the approval | [6c8B85bY...](https://nearblocks.io/txns/6c8B85bYKjuN4dgE3jZrRemTh2qTewbWKzQMuREzPnCX) |
| Withdraw BOME to the Solana wallet | 72 s from the signed withdrawal to the coins on Solana | [DvmhxXEh...](https://nearblocks.io/txns/DvmhxXEhKQwckfrepyUuC7oi5qaVV9exVHag6YiCHFDz) |

<details>
<summary><b>Receipts and details</b></summary>

<br>

**The production route.** The quoted cost is the whole difference between the USD value going in and the value coming out at quote time, at trade sizes of 3 to 5 USDC per coin. In the three Solana transactions YEET's fee payer, `AV9BvMRAtbQsgk2JCJ7WdhMq1GweE3WyHFx8gkd7iVsJ`, is the fee payer and the wallet is the second signer; the wallet's SOL balance stayed 0.

`npm run verify` checks all four rows on chain, and the NEAR transactions and the EIP-7702 transaction below. The first row is the first settled trade (2026-11-13 19:54 ICT):

- WIF arriving in the wallet: [4mkAHcUY...](https://solscan.io/tx/4mkAHcUYaKhUkf8KqjgPuQkghECP1oWP9wumEHA4wFnaSvXzoC79N534SYhEKCTJgDkBVwkiC58d8nJKFxwC6SCL)
- 1Click status: [deposit address 2eVTzn36...](https://1click.chaindefuser.com/v0/status?depositAddress=2eVTzn362e89mTJTpp6Le247JUUZxL2sXaA8PrzPm3wh)
- Receipt: [docs/receipts/first-settled-trade-20261113.json](docs/receipts/first-settled-trade-20261113.json)

**Balances inside `intents.near`.** The USDC and the coins stay inside the `intents.near` contract, under the person's own key; a trade is one signed intent, settled on NEAR with `execute_intents`. The counterparty of the buy and the sell was YEET's own solver account, which got the coins from 1Click inside `intents.near` (no partner key). The step logs are in [docs/receipts/intents-live](docs/receipts/intents-live).

**An EIP-7702 batch on Base.** The wallet signed an EIP-7702 authorization to Uniswap's Calibur contract and one batch of two USDC transfers. YEET's gas wallet sent both in one type-4 transaction and paid 0.000000887 ETH for it: [0x10f2ac2f...](https://basescan.org/tx/0x10f2ac2f0ce89a86241f81d59d98a05211b9000005c904c56c7c492dde1cde00). Receipt: [docs/receipts/base-7702-spike-live.json](docs/receipts/base-7702-spike-live.json).

The code that ran these two results (the `intents.near` balance route and the 7702 batch) is in the [yeet-server](https://github.com/chaintail/yeet-server) repository. The receipts and the transactions are public.

</details>

## Authentication, security and privacy

**Authentication: Folio Auth.** Sign-in runs on **Folio Auth**, the Folio team's own authorization server for ChatGPT apps. It was built before this hackathon for Folio's own ChatGPT app and is reused here; its source is Folio's and is not in this repository. It speaks OAuth 2.1 with OpenID Connect, the standard [OpenAI's Apps SDK asks for](https://developers.openai.com/plugins/build/auth).

In October 2026 the team built and tested four candidates against one brief: Node `oidc-provider`, Ory Hydra, an Elixir/Phoenix server (AshAuthentication's OAuth 2 server, with Boruta evaluated) and Better Auth's MCP plugin, plus OpenAI's reference example. The ready-made options each fell short on at least one of: the way ChatGPT registers itself as a client, binding a token to exactly one server, safe refresh-token rotation when several requests race, or carrying a Privy sign-in through to the person's account. Folio Auth builds on the open-source `oidc-provider` library with Folio's own storage, consent and account layer.

It handles discovery and client registration for ChatGPT, PKCE, a consent screen with three plain permissions (read, write, prepare), tokens checked with the server on every call, refresh-token rotation with replay detection, disconnect and revocation, and one YEET account per ChatGPT connection. ChatGPT never receives the person's Privy token.

**Security.**

- **Your own wallet signs every trade**, with a press and hold on the card, unless you have authorized an agent to sign for you. YEET's server holds no key to your wallet.
- **YEET pays the gas.** The person's wallet needs no SOL or ETH for a trade.
- **Limits by tier.** XP sets the tier and the tier sets the caps: 25 USDC per trade and 100 USDC a day for new accounts, at least 3 USDC per coin ([Limits](#limits)). Agent trades have their own lower caps on top ([For AI agents](#for-ai-agents)).
- **Limited beta.** At most 140 accounts, then a waitlist. Access from sanctioned countries is blocked. The terms must be accepted before a trade.
- The threat model and every check: [docs/safety.md](docs/safety.md).

**Privacy.** ChatGPT sees a display name, balances, XP, quotes and trade status. It never sees an email, a key, the Privy token or a deposit address. The full policy: [yeet.win/privacy](https://yeet.win/privacy/); the terms: [yeet.win/terms](https://yeet.win/terms/).

## Server SDK

The server's code is in the [yeet-server](https://github.com/chaintail/yeet-server) repository; its interface is also described here. [`packages/sdk`](packages/sdk/README.md) (`yeet-sdk`) is the typed description of that interface, generated from the tool contract: a Zod schema and a TypeScript type for the arguments, the result and the card-only `_meta` of all 24 tools, the 17 failure codes as a typed error model, and a small MCP client (`createYeetClient`, one method per tool) that validates every call before it is sent and every answer when it returns.

- For coding agents on `https://mcp.yeet.win`: `createYeetAgentClient`, generated from `contracts/yeet-agent-tools.json`, with the sign-in, quote, prepare, sign and submit steps as distinct types: `submitSignature` takes only what `signRequest` made, and `signRequest` refuses a message addressed to another account than the signer's. [Quickstart](packages/sdk/README.md#quickstart-an-agent-on-mcpyeetwin); [`examples/agent-mcp`](examples/agent-mcp/README.md) on the SDK is [100 lines](packages/sdk/examples/agent-mcp.ts) instead of 277.
- All 60 card fixtures validate against it, and it agrees with `contracts/validate.mjs` on each of them: `npm test -w yeet-sdk` (121 tests).
- The live server's public surface matches it, `/version` and the 401 with the advertised scopes: `npm run test:live -w yeet-sdk`.
- What it proves about the server and what it does not: [packages/sdk/README.md](packages/sdk/README.md#what-this-proves-and-what-it-does-not).

## For AI agents

Coding agents (Claude Code, Codex, any MCP client) use a second MCP server, `https://mcp.yeet.win`, on the same YEET account, with plain JSON results. The guide is [yeet.win/agents](https://yeet.win/agents/) ([markdown](https://yeet.win/agents.md), source [apps/landing/agents.md](apps/landing/agents.md)); the 10 tool schemas are in [contracts/yeet-agent-tools.json](contracts/yeet-agent-tools.json). There are two ways to hold signing power:

- **The person's own wallet.** The person approves the agent once at [mcp.yeet.win/approve](https://mcp.yeet.win/approve), and the agent signs with their own YEET wallet. ChatGPT and the agent share one wallet and one portfolio, and YEET's server is not on the signing path. Approval lets the agent sign anything with that wallet until the person revokes it. YEET's trade limits cover only the trades sent through `mcp.yeet.win`. [examples/agent-access](examples/agent-access/README.md) is the tool with the `login`, `wallets` and `sign-message` commands.
- **The agent's own key and a budget.** The agent keeps its own ed25519 key and trades from a budget the person sends it. It cannot spend more than that budget. [examples/agent-mcp](examples/agent-mcp/README.md) runs this way by default and the first way with `--account owner`; it runs in dry mode unless given `--live`.

Agent trades are capped at 10 USDC per buy and 50 USDC per UTC day, and one agent holds at most 100 USDC of budget. The caps sit on top of the account's own tier limits and are checked at quote and again at prepare. The two servers refuse each other's clients with `WRONG_ROUTE`. An agent is refused with `TERMS_REQUIRED` until the person accepts the terms.

Agents connect, are held at the terms guard, and quote on the live server today. The trade path is built and tested against local stand-ins; no agent trade has settled live yet.

## Limits

Served by [chatgpt.yeet.win/version](https://chatgpt.yeet.win/version) (`limits.tiers`); `npm run verify` checks this table against it. Limits apply to buys only; sells are never capped. A basket counts as one trade ([docs/safety.md](docs/safety.md), the tier description in `contracts/yeet-tools.json`).

| Tier | XP | Per trade | Per day |
|---|---|---:|---:|
| Noob | under 69 | 25 USDC | 100 USDC |
| Winner | 69 to 1,000 | 100 USDC | 420 USDC |
| VIP | over 1,000 | 500 USDC | 6,767 USDC |

- 3 USDC least per coin (`min_leg_usdc` at `/version`).
- 5 coins most per basket (`maxItems: 5` in `contracts/yeet-tools.json`). Parts are a ratio of whole numbers, 0 to 99 per coin: 6 and 4 is 60% and 40% (`MAX_PARTS` in `packages/router/src/plan.ts`).
- Slippage defaults to 1% (100 bps, `DEFAULT_SLIPPAGE_BPS` in `plan.ts`); a quote expires, and the card then offers **Refresh quote** ([fixture](packages/widget/fixtures/receipt-requote.json)).
- A basket is several independent swaps, so it can partly fill. The receipt says which coins arrived, which were refunded, and where each coin's funds are ([examples/receipt](examples/receipt/README.md)).
- Without a 1Click partner key (`ONECLICK_JWT`) the [1Click docs](https://docs.near-intents.org/integration/distribution-channels/1click-api/quickstart) state an extra 0.25% fee, which the CLI flags.
- **Memecoins can go to zero.** The limits bound how much a single trade or a single day can spend; they do not bound price risk.

## XP, streaks, wheels, leaderboards

<table align="center">
  <tr>
    <td align="center" valign="top"><img src="docs/readme/card-daily-wheel.png" alt="The daily wheel: every slice is a memecoin, with the streak days under it" width="300"><br><sub><b>Daily wheel</b>: XP, streak, stamps</sub></td>
    <td align="center" valign="top"><img src="docs/readme/card-leaderboard.png" alt="The leaderboard by XP, with your own row" width="300"><br><sub><b>Leaderboard</b></sub></td>
  </tr>
</table>

- **XP** for every trade and every spin. XP sets your tier, and the tier sets how much you can YEET.
- **Streaks.** Consecutive days build a streak. Day 3 and day 7 are milestones, and they repeat; each gives an extra spin.
- **Daily wheel.** Every slice is a memecoin. A spin pays XP and adds a stamp of that coin; stamps fill cards of 7.
- **Lucky wheel.** Today's 5 lucky coins, picked at random. YEET 5 USDC into the coin it lands on for a bonus spin and a stamp.
- **Leaderboards** rank players by XP, by USDC won and lost on SKEETs, by best percent win, and by coin.

The server draws; the card lands on the slice the server names. The draw table is `x-yeet-spin` in `contracts/yeet-tools.json` ([contracts/README.md](contracts/README.md)); the cards and how they read each field are in `packages/widget/src` and [docs/WHEEL-CARD.md](docs/WHEEL-CARD.md).

**Coins.** `packages/router/src/catalog.json` (at most 25 entries, enforced by `CatalogSchema` in `catalog.ts`). Tradable on Solana: USDC, SOL, and the memecoins WIF, BOME, TRUMP, PENGU, MELANIA, SPX, TURBO, LOUD, NEARKAT. Asset ids and decimals are copied verbatim from 1Click `/tokens`; `npm run verify` checks they still match.

## Repositories

- This repository: the cards, the tool contract, the router, the ledger, the fair wheel and the examples.
- [`https://github.com/chaintail/yeet-server`](https://github.com/chaintail/yeet-server): the server behind chatgpt.yeet.win and mcp.yeet.win.
- [`https://github.com/chaintail/yeet-sdk`](https://github.com/chaintail/yeet-sdk): the SDK package with its history.
- [`https://github.com/chaintail/folio-tx-guard`](https://github.com/chaintail/folio-tx-guard): the pre-signing checks.

## Repo layout

```text
yeet-win/
├── apps/landing/        the yeet.win pages: home, /docs/, /agents/ (from agents.md), /privacy/, /terms/
├── brand/               design tokens, logo, mark, app icon, parts sheet (kit.html)
├── contracts/           yeet-tools.json (24 tools, 12 cards), yeet-agent-tools.json (10 agent tools), validator, tests
├── docs/                architecture, safety, NEAR Intents, cards, card signing, wheel card, fair wheel, judging, timeline, receipts/
├── examples/
│   ├── receipt/         a replayable receipt and its /status answers
│   ├── agent-access/    an agent signs with the person's own YEET wallet after one approval in the browser
│   └── agent-mcp/       an agent over mcp.yeet.win: its own key and budget, or --account owner
├── packages/
│   ├── fair/            the daily wheel's commit-reveal draw and its check (yeet-fair-verify)
│   ├── ledger/          yeet-ledger: the client side of the NEAR Intents ledger route, its CLI
│   ├── router/          NEAR Intents trade router, the yeet-router CLI, the coin catalogue
│   ├── sdk/             yeet-sdk: typed schemas, error model and MCP client for the server (MIT)
│   ├── tx-guard/        the checks a prepared transaction passes before it is signed
│   └── widget/          the in-chat cards, the Privy signer source, fixtures, previews, tests
└── scripts/             verify.mjs (npm run verify), agents-page.mjs (agents.md to /agents/)
```

<details>
<summary><b>Inside each package</b></summary>

<br>

| Path | What it is |
|---|---|
| `packages/fair` | The daily wheel's commit-reveal draw (`fair.mjs`: `commitmentOf`, `outcome`, `verify`, `verifySpin`), the command `node packages/fair/verify.mjs <spin.json>`, a spin in `examples/spin.json`, vectors and tests. The home and check-in cards inline `fair.mjs` for their Verify disclosure. See [docs/FAIR-WHEEL.md](docs/FAIR-WHEEL.md) |
| `packages/router` | NEAR Intents trade router (`src/plan.ts`, `oneclick.ts`, `receipt.ts`, `catalog.ts`, `spin-table.ts`), the `yeet-router` CLI (`src/cli.ts`), the coin catalogue (`src/catalog.json`), catalogue refresh and example-receipt scripts, tests |
| `packages/ledger` | `yeet-ledger`: balances inside `intents.near`, permanent deposit addresses, signed `token_diff` buys and sells, quote, status, withdraw to Solana, and its CLI. See `packages/ledger/README.md` |
| `packages/widget` | The in-chat cards, one self-contained HTML file each, built by `build.mjs`: the card runtime (`src/yeet-card.js`), signing state machine (`src/trade-signing.js`), wheel cards (`src/wheel-card.js`), the landing wheel (`src/wheel.js`), the Privy signer source (`signer/yeet-signer.js`), fixtures, previews and tests |
| `packages/sdk` | `yeet-sdk` (MIT): Zod schemas and types generated from the tool contract (`src/generated.ts`), the typed error model (`src/errors.ts`), the MCP client `createYeetClient`, tests against a local stand-in server. See `packages/sdk/README.md` |
| `packages/tx-guard` | The pre-signing checks (`folio-tx-guard`): a strict Solana wire reader (`src/solana-wire.mjs`), the sponsored leg and basket guard (`src/solana-guard.mjs`), Ed25519 signature checks (`src/solana-signatures.mjs`), the Base 7702 batch check (`src/evm-batch.mjs`), the 1Click deposit request and slippage checks (`src/intent-request.mjs`), tests and a runnable example. Its own LICENSE |
| `contracts` | `yeet-tools.json`, the tool contract (24 tools: schemas, scopes, cards, error catalogue, spin table), its validator and test; `yeet-agent-tools.json`, the 10 tools of the agent endpoint, and its test against the agent docs. See `contracts/README.md` |
| `apps/landing` | The yeet.win pages (static HTML, CSS, JS): home, `/docs/`, `/agents/` (rendered from `agents.md` by `scripts/agents-page.mjs`), `/privacy/`, `/terms/` |
| `brand` | Design tokens, logo, mark and app icon as SVG, the brand rules and a parts sheet (`kit.html`) |
| `examples/receipt` | A replayable receipt and its `/status` answers |
| `examples/agent-access` | `yeet-agent-access`: the person approves an agent once in the browser, then `login`, `wallets` and `sign-message` let it sign with their own YEET wallet; tests against a local stand-in. See [examples/agent-access/README.md](examples/agent-access/README.md) |
| `examples/agent-mcp` | An agent over `mcp.yeet.win`: sign-in, then its own ed25519 key and budget (the default) or `--account owner` (signs through `examples/agent-access`); dry mode unless `--live` ([guide](https://yeet.win/agents/)) |
| `docs` | `architecture.md`, `near-intents.md`, `safety.md`, `CARDS.md`, `CARD-SIGNING.md`, `WHEEL-CARD.md`, [`FAIR-WHEEL.md`](docs/FAIR-WHEEL.md), `judging.md`, [`TIMELINE.md`](docs/TIMELINE.md), `receipts/`, `screens/`, `readme/` |
| `scripts` | `verify.mjs` (`npm run verify`), `agents-page.mjs` (writes `/agents/` from `agents.md`; `--check` in `npm test`) |

</details>

Not in this repository: the hosted servers at `chatgpt.yeet.win` and `mcp.yeet.win` (accounts, limits, XP, the fee payer, the gas wallet), whose code is in the [yeet-server](https://github.com/chaintail/yeet-server) repository; the build that takes the router, the tool contract and the cards from this repo and reports a commit id for them at `/version`; Folio Auth; and the guidance layer that steers ChatGPT's replies, which is Folio's.

## Tracks

Built at the NEAR Hackathon, for two tracks. [docs/judging.md](docs/judging.md) maps each track's criteria to files.

| Track | What answers it |
|---|---|
| **Agent Economy** | Coding agents connect over MCP at `mcp.yeet.win`, on the same account as ChatGPT. Two ways to hold signing power: the person approves the agent once and it signs with the person's own wallet, or the agent uses its own key and a budget the person funds. Per-trade and per-day caps for agent buys. Each server refuses the other's clients (`WRONG_ROUTE`), and agents are refused (`TERMS_REQUIRED`) until the person accepts the terms. Docs at [yeet.win/agents](https://yeet.win/agents/). In ChatGPT the model cannot trade at all |
| **Memecoins With Mechanics** | YEET issues no coin. The mechanics sit around existing memecoins: a daily wheel where every slice is a coin, with a draw anyone can check; streaks; stamps; XP tiers that set how much a person can YEET; a lucky wheel that leads into a trade; leaderboards. Nine Solana memecoins bought and sold through NEAR Intents |

## Built by

<table>
  <tr>
    <td><b><a href="https://yeet.win">yeet.win</a></b></td>
    <td>The product: the landing page, the terms and the privacy policy</td>
  </tr>
  <tr>
    <td><b><a href="https://tryfolio.io">Folio</a></b></td>
    <td>Built by the Folio team. Powered by Folio's execution layer, which runs the hosted server at <code>chatgpt.yeet.win</code></td>
  </tr>
  <tr>
    <td><b><a href="https://chaintail.xyz">Chaintail Labs Inc.</a></b></td>
    <td>Operator (Ontario). Contact: <a href="mailto:labs@chaintail.xyz">labs@chaintail.xyz</a></td>
  </tr>
</table>

<details>
<summary><b>Credits and earlier work</b></summary>

<br>

- Earlier work: the wheel engine started from the prize wheel in Folio's event app; the server is Folio's ChatGPT connector adapted to YEET. Commit dates: `git log --reverse`; day by day in [docs/TIMELINE.md](docs/TIMELINE.md); see [docs/judging.md](docs/judging.md).
- Swaps: [NEAR Intents](https://docs.near-intents.org) 1Click. Wallets: Privy embedded wallets.
- Type: the logo and display headings are outlines of Archivo Italic (SIL Open Font License 1.1), built by `brand/tools/outline.py`, so the logo ships no font file. Font files that do ship, all under the SIL Open Font License 1.1: Tilt Warp, only the letters of "yeet", for the landing page (`apps/landing/fonts/tilt-warp-yeet.woff2`), and subsets of Bricolage Grotesque and Geist Mono embedded in the cards (`packages/widget/src/fonts.css`).
- Libraries: zod, TypeScript, tsx, vitest, happy-dom, esbuild; versions in `package-lock.json`. The code was written with AI coding agents.

</details>

## Licence

All rights reserved by Chaintail Labs Inc., except `packages/sdk`, which is MIT. `packages/tx-guard` is all rights reserved under its own notice. You may read, clone, build and run this code to evaluate it; see [LICENSE](LICENSE). The repository and `packages/tx-guard` may be released under the MIT License after the NEAR Hackathon judging period ends.

| Path | Licence |
|---|---|
| The repository, including `packages/ledger` (`yeet-ledger`) | All rights reserved, Chaintail Labs Inc.: [LICENSE](LICENSE) |
| `packages/sdk` (`yeet-sdk`) | MIT License, now: [packages/sdk/LICENSE](packages/sdk/LICENSE) |
| `packages/tx-guard` (`folio-tx-guard`) | All rights reserved, Chaintail Labs Inc., under its own notice: [packages/tx-guard/LICENSE](packages/tx-guard/LICENSE) |
