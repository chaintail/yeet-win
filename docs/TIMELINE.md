# What was built when

Every date and time on this page is US Eastern time (EST, UTC-5), read from git with `TZ=America/New_York git log --date=iso-local`. The table covers the history up to commit `486a53b`.

## 1. The hackathon window

| Event | Date | Source |
|---|---|---|
| NEAR Hackathon announced; the build window opens | 2026-10-19 | Rules Q-001: "from the announcement on 2026-10-19 ... The window runs from then to 2026-11-14. Earlier commits are baseline." |
| Submission deadline | 2026-11-14 23:59 UTC (18:59 Eastern) | `HACKATHON.md` on nearhackathon.com |
| First commit in this repo | 2026-11-12 16:06 | `fc26315` |
| Submitted state: the tag `hackathon-deadline` | 2026-11-14 18:31 | `git checkout hackathon-deadline` |

The work submitted to the NEAR Hackathon is the tag `hackathon-deadline`. Every commit up to it is dated inside the build window, 2026-11-12 to 2026-11-14 UTC; the first commit is 24 days after the announcement. The commits after the tag continue the product and are not part of the submission; they are listed in [After the submission close](#6-after-the-submission-close).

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

## 6. After the submission close

These commits came after the tag `hackathon-deadline` and are not part of the submission. The first one is dated 18:55 Eastern on 2026-11-14, four minutes before the close, and was pushed after it; every other one was made after the close. Oldest first, with the Eastern date:

- 2026-11-14: Landing: blog post page and header link
- 2026-11-14: Landing: https in the copy link, 5 add steps, new start phrase, note under the start button
- 2026-11-14: Landing: start phrase everywhere
- 2026-11-14: Terms card: The yeet rules, one checkbox per statement, Accept and start; tools-9
- 2026-11-14: Landing: memecoins as one word
- 2026-11-14: README: plugin and memecoins wording
- 2026-11-15: Basket: coins and shares at rest, detail behind Preview
- 2026-11-15: Fund card: the header shows the arrival in the same update
- 2026-11-15: Daily spin report: offer a streak reminder with two fixed choices
- 2026-11-15: Trust box: Email me a code; page hand-off: Open the YEET page button, no Sending before signing, time-ran-out state
- 2026-11-15: Basket: edit in place, Preview YEET locks the shares and shows the estimated output
- 2026-11-15: Page box: the Open the YEET page label reads dark on the volt button
- 2026-11-15: Merge feat/terms-card (586cc24) into ship/20261115: terms card and tools-9 on the in-place basket, trust box, page hand-off, fund header and spin reminder
- 2026-11-15: SDK: rename to @yeet/sdk, generate script, Node 20+
- 2026-11-15: Revert the @yeet/sdk rename: the package stays yeet-sdk
- 2026-11-15: SDK: generate agent endpoint schemas from contracts/yeet-agent-tools.json
- 2026-11-15: SDK: one typed method per tool, getAccessToken, pluggable call transport
- 2026-11-15: SDK: agent endpoint client with quote, prepare, sign, submit as distinct types
- 2026-11-15: SDK: examples/agent-mcp ported to yeet-sdk (277 -> 100 lines)
- 2026-11-15: SDK docs: agent quickstart for mcp.yeet.win, per-tool methods, test counts 93 -> 118
- 2026-11-15: Merge branch 'feat/sdk' into ship/20261115
- 2026-11-15: Count drift: SDK 121, widget 303, 12 cards, 60 fixtures, 76 previews, 699 tests, 56 verify checks
- 2026-11-15: README: cards list with terms card, in-place basket, Repositories section, server code points to yeet-server

The commit that adds this section was also made after the close. The same list in a clone:

```sh
git log --reverse --format='%ad %s' --date=short hackathon-deadline..main
```
