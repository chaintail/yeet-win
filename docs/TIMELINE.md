# What was built when

Every date and time on this page is US Eastern time (EST, UTC-5), read from git with `TZ=America/New_York git log --date=iso-local`. The table covers the history up to commit `486a53b`.

## 1. The hackathon window

| Event | Date | Source |
|---|---|---|
| NEAR Hackathon announced; the build window opens | 2026-10-19 | Rules Q-001: "from the announcement on 2026-10-19 ... The window runs from then to 2026-11-14. Earlier commits are baseline." |
| Submission deadline | 2026-11-14 23:59 UTC (18:59 Eastern) | `HACKATHON.md` on nearhackathon.com |
| First commit in this repo | 2026-11-12 16:06 | `fc26315` |

Everything in this repo was written inside the window. The first commit is 24 days after the announcement.

## 2. Before this repo

The founder did research, planning and experiments before the first commit, and kept doing them while the code was written. Those notes are in a private planning repo, so the list below gives only the topic and the date each note was first committed there. It lists only notes whose dates that repo records.

**Research and planning**

Before the first commit (2026-11-12 16:06):

- 2026-11-12 01:47: hackathon rules, deadline, prizes and the pre-existing-code answers (Q-001 to Q-005)
- 2026-11-12 01:55: NEAR Intents 1Click API reference, with recorded quote requests and the token list
- 2026-11-12 01:55: which parts of Folio could carry a meme-coin product (seams)
- 2026-11-12 15:57: product brainstorm for a trading app inside ChatGPT, and its digest

While the code was written:

- 2026-11-12 16:22: port plan from Folio to YEET
- 2026-11-12 18:53: Folio reuse map, file by file
- 2026-11-12 19:23: Privy setup record and its review
- 2026-11-13 04:06: signing spike (the person signs inside the ChatGPT card)
- 2026-11-13 04:07: Folio lift plan
- 2026-11-13 05:07: gas sponsorship design; 05:50 its status
- 2026-11-13 05:18: brief for the privacy policy and terms
- 2026-11-13 08:10: Privy smart wallets
- 2026-11-13 10:11: EIP-7702 with our own gas; one Solana transaction for a basket
- 2026-11-13 10:29: EIP-7702 batches on Base in production
- 2026-11-13 11:27: NEAR Intents without 1Click; 12:03 the spike that tried it
- 2026-11-13 13:38: Privy wallet unlock; 13:48 threat model for the Privy app secret
- 2026-11-13 15:30: NEAR bridges by locked value
- 2026-11-13 16:42: native USDC over CCTP

## 3. Day by day

| Date | Hours | Commits | What landed | Range |
|---|---|---|---|---|
| Thu 2026-11-12 | 16:06 to 23:54 | 37 | The router: the token catalogue from the 1Click token list, a typed 1Click client, YEET (buy) and SKEET (sell) plan builders, execution tracking, receipts, the CLI and tests on recorded 1Click payloads. The tool contract (10 tools, the cards, the error catalogue). The first cards: home, basket, receipt, portfolio, leaderboard and errors, with fixtures and tests. The prize wheel spin card that lands on the server's daily draw. Receipt replay from a statuses file. The yeet.win landing page, privacy and terms pages, favicon and web app manifest. The Kestrel brand. The first judge-facing README. | `fc26315..fa3ccc7` |
| Fri 2026-11-13 | 00:13 to 16:53 | 66 | The YEET brand on every card, amount slider, share picture and win code. Usernames. Landing page v2 to v15. The first real trade attempt (failed at signing, no funds moved). User-signed trades: the person's own Privy wallet signs inside the card. The daily wheel and the lucky wheel cards. `npm run verify`. One signature for a Solana basket and for a Base basket (EIP-7702). USDC on Base or Solana pays for a YEET. The overview tool and card, press and hold to trade, leaderboard tabs, the funding card, the stale-card line. Terms in the chat and the device check at the first trade. Legal pages with Chaintail Labs Inc. as operator. Receipts: Solana buy, Base buy, sell, 5-coin basket, intents.near balance run, EIP-7702 batch. | `adcb162..3d87a2f` |
| Sat 2026-11-14 | 03:39 to 11:26 | 25 | The welcome card and the follow-ups after the terms. Trades through the NEAR Intents ledger, approved with the same press and hold. Tool versioning. Coin prices and the coin card (11th card). Add funds: deposit address, copy, QR code or pay by card, and deposit stages. Daily reminder suggestion. Polished README and safety doc, judging facts, timed ledger-route receipts. Licence. | `0efbfc0..486a53b` |

Commits are counted by author date. In this repo the author date and the commit date fall on the same Eastern day for every commit.

## 4. Prior work, disclosed

- **Folio.** YEET is built by the Folio team, and the operator is Chaintail Labs Inc. Its design language and trading experience come from Folio, the team's earlier product. The prize wheel engine started from the wheel in Folio's event app.
- **Not in this repo.** The hosted server at `chatgpt.yeet.win` is Folio's ChatGPT connector adapted to YEET. Sign-in runs on Folio Auth, built before the hackathon (October 2026) on the open-source `oidc-provider` library. The guidance layer that steers ChatGPT's replies is Folio's. None of these are judged as code from this repo.
- **Vendored files.** `packages/widget/src/vendor/wallet-request.mjs` is copied verbatim from the YEET connector; `qr.mjs` is the funding page's own QR generator. `VENDORED.json` records the source commit and sha256 of each.
- **Third-party libraries.** zod, TypeScript, tsx, vitest and `@types/node` (router); happy-dom (card tests); esbuild and `@privy-io/js-sdk-core` (the signer build, from the connector's pinned installs). Versions are in `package-lock.json`.
- **Services.** NEAR Intents 1Click for swaps; Privy embedded wallets.
- **Type.** The logo and headings are outlines of Archivo Italic (SIL Open Font License 1.1).
- **AI.** The code was written with AI coding agents.

## 5. How to verify

From the repo root:

```sh
# Every commit, oldest first, with author time in Eastern
TZ=America/New_York git log --reverse --date=iso-local --format='%h %ad %s'

# Author day and commit day side by side, counted per day
TZ=America/New_York git log --date=short --format='%ad %cd' | sort | uniq -c

# The first commit and the total
git log --reverse --format='%h %ad' --date=iso | head -1
git rev-list --count HEAD

# Any one day's work
TZ=America/New_York git log --reverse --date=iso-local --format='%h %ad %s' \
  --since='2026-11-13 00:00' --until='2026-11-13 23:59'

# The files a range touched
git show --stat fc26315
git diff --stat adcb162^..3d87a2f
```

The first command shows no commit before 2026-11-12, which is after the 2026-10-19 announcement.
