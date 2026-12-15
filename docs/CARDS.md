# YEET cards: which card, which tool, which states

One runtime (`packages/widget/src/yeet-card.js`) is stamped into one template per card. A card answers one thing the
person asked for; ChatGPT's own messages and follow-ups carry the rest. Terms: a **card** is one template, a **view**
is what a card shows for one kind of result, a **state** is one condition of a view.

| Card (template) | Shown by | Views and states |
|---|---|---|
| `overview` | `yeet_overview` | **welcome**: "Welcome back," ("Welcome," before the terms are accepted) and the name, large, with a short entrance (the mark strikes in, then the glow keeps breathing; still under reduced motion); USDC as one number, XP with the tier, streak, chips (daily check-in open, the holding that is up the most, trading paused). The same card for every account and every device: it never asks for anything. |
| `basket` | `yeet_propose`, `yeet_quote`, `skeet_propose` | **basket** (YEET or SKEET): amount chips, parts, estimates, cost; the trade button is press and hold; states live, updating, held back (a coin under the minimum), expired, not enough USDC (button shut, reason under it), sign-in. **progress**: the same card after the hold, one row per coin until every coin is final. **done**: YEETED or SKEETED with the share picture. **problem**: a refusal, with Refresh quote when that helps. |
| `receipt` | `trade_status` (and the card-only `execute_trade`, `submit_trade_signature`) | **progress**, **done**, as on the basket card. Only shown as its own card when the assistant is asked for a trade's status. |
| `portfolio` | `yeet_portfolio` | **bag**: total, USDC, coins with YEET more and SKEET (each opens a basket in place), share picture. |
| `coin` | `yeet_coin` | **coin**: the coin's square logo, its ticker large with the name under it, the price, a chart of the last 24 hours, the change over 1 hour, 6 hours and 24 hours, the holding line when the person holds it, "Meme coins can go to zero." and one button, YEET {SYMBOL}; states priced, no price (a dash, no chips, no chart), held, asked. An unknown coin is the **problem** card. |
| `leaderboard` | `yeet_leaderboard` | **board**: tabs for XP, Winners, Best %, Losers, Coins and for Today, 7 days, All time (XP only); rows, your own row, the server's sentence on how the board is measured; states loading, empty, could not load. |
| `wheel` | `yeet_checkin` (and the card-only `daily_spin`) | The daily check-in. **wheel**: ready, spinning, landed with an extra spin left, spent. **stamps**: every coin's card of 7. |
| `lucky` | `lucky_wheel` (and the card-only `lucky_spin`) | A trading offer. **wheel**: ready, spinning, landed (the press-and-hold YEET offer), claimed (rests; the bonus spin waits on the daily wheel). **basket / progress / done** in place once the offer is taken. |
| `fund` | `yeet_fund` (`method`: `crypto`, `card`, or left out) | Add funds. **choose** (no method): USDC as one number and two buttons, Send USDC and Pay by card. **send** (`crypto`): the person's YEET deposit address in full, a QR code, Copy address (then Copied), a two-option network switch when the account can be funded on two networks, and the one network line. **pay** (`card`): amount presets and one action that opens the YEET funding page. States: idle, watching the balance, USDC arrived. See "Add funds". |
| `home` | `yeet_home` | Readiness and USDC as one number (`usdc`, or `funding` summed), with the daily wheel under it. No wallet, network or address is shown or carried; the entry is `overview`. |

Every card can also show the small line **"YEET was updated. Refresh YEET in ChatGPT"** (see "A stale card").

## Yeet Check and the check on a quote

A quote can carry `_meta["yeet/check"]` (the server's `docs/COINGECKO-CHECKS.md`). Preview then shows **Coin check** above the trade
button: one line per coin with its level, the numbers and flags when unfolded, "Data powered by CoinGecko" and the time. Nothing
there changes the trade button. Without the block the card is as before; with an empty one it says CoinGecko did not answer in time.
`check-v1.html` is the Yeet Check card, of the server's own `yeet_check` tool: the verdict on one token, the tokens that share a name, or the
trending pools. For one token: the status, a headline, what $100 gets back if sold again at once, the short address, and one fold with every check, the full address and the sources. It has two looks,
`src/check-calm.css` and `src/check-bold.css`; `YEET_CHECK_LOOK=bold` at build time picks the second. The
YEET button asks the chat for a basket ("YEET WIF"), as the coin card's does; it stays with a bad verdict and is gone on a copy, unless YEET
sells the real coin. Full addresses come in `_meta["yeet/check"]` and are never in what the model reads. Every sentence is the server's.
It is not in the contract's card list, so the tools version stays. Source: `src/check-panel.*`, `src/check-card.*`.

## Rules every card follows

- **Press and hold.** A button that leads to a trade (YEET, SKEET, the lucky YEET) fills for 0.8 s while held and
  runs at the end; letting go, leaving the button, moving more than 12 px or a scroll cancels. Space or Enter held
  works the same. An activation with no pointer and no key (a screen reader) arms it, the second one runs it.
- **The wallet's act is never named.** No card, label or fixture says sign, signing or signature. A trade reads
  Getting it ready, Sending, On its way, Landed. (`test/hold.test.mjs` checks every fixture and every sentence.)
- **One card per trade.** The basket becomes the progress in place; the card runs `execute_trade`,
  `submit_trade_signature` and `trade_status` itself.
- **The daily wheel and the lucky wheel are separate cards.** The daily wheel never draws a lucky wheel; the lucky
  wheel never spins the daily wheel.
- **No wallet and no network on any card, with one exception.** USDC is one number; the route on a basket or a trade reads USDC, Swap, the coins, with how far the trade is (Quote, On its way, Swapping, Landed, Refunded) and never a network; no card shows an address. The exception is the Add funds card's Send USDC view: it shows the person's own YEET deposit address and names the one network to send on (see "Add funds"). It says "your YEET deposit address", never "wallet".
- **ChatGPT never types an address.** No result the model reads (`structuredContent`, `content`) carries a deposit address or any account address: `yeet_home` has no `wallets`, `yeet_portfolio` no `address`. A mistyped character loses the money, so an address only ever reaches a person through a card, from card-only `_meta`. (`contracts/yeet-tools.test.mjs` walks every model-visible output schema; `test/templates.test.mjs` scans every fixture.)

## What a card tells ChatGPT

`tell(kind, key, text)` in `yeet-card.js`. Every report updates the model context (`ui/update-model-context`, the last
six reports together, and the same text as widget state `modelContent`). The kinds in `SAY` also post one chat message
(`window.openai.sendFollowUpMessage`, else `ui/message`), prefixed `YEET card:`, so ChatGPT answers at once. One report
per event; the keys already told survive a reload of the card in widget state.

| Event | Kind | Chat message | What it says |
|---|---|---|---|
| Trusted devices, at a trade | `signin` | no | The person added this device at the first hold, or the code was for another account. Never before a trade. |
| Daily spin landed | `spin` | yes | Coin, XP, stamp count (n of 7), a completed set, streak, extra spins earned, XP total. |
| Lucky wheel landed | `lucky` | no | The coin and the offer. |
| Trade refused or stopped | `refused` | yes | The reason in one sentence (cost too high, price moved, paused, limit, not enough USDC, expired, not sent) and that nothing left the wallet. |
| Trade finished | `trade` | yes | What landed, what was refunded, the XP. Only for a trade this card saw before it was final. |
| USDC arrived (Add funds card, either view) | `funds` | yes | The amount and the new total. Never an address or a network. |
| Stale card | `refresh` | no | That the card is older than the server, with the refresh link and the steps. |

## Add funds

`yeet_fund` takes an optional `method`. `method` is `crypto` or `card`; the answer echoes it and the card opens on that view. Without it the
card shows both choices as two buttons. A person can switch in the card ("Pay by card instead", "Send USDC instead").

| View | What it shows |
|---|---|
| Send USDC (`crypto`) | "Your YEET deposit address", the address in full (selectable, never shortened), its QR code, **Copy address** (reads "Copied" for 2 s; where the frame may not copy: "Copying isn’t allowed here. Press and hold the address to copy it."), and the line "**Send USDC on Solana only.** Other networks or coins sent here are lost." (or Base). With two networks a switch sits above the address; each network has its own address and its own line. |
| Pay by card (`card`) | Amount presets and "Pay $25 by card", which opens the account's own funding page link (`fund_url`, `?amount=`) through the host. |

- **Where the address comes from.** Card-only result `_meta["yeet/deposit"]` (contract `$defs.deposit`,
  `tools.yeet_fund.resultMeta`): `{default, networks: [{network, address}]}`, the connected account's own addresses
  as the server holds them (the same record the funding page shows). The card shows nothing else: an address in the
  answer itself is ignored, and one that does not fit its network is dropped (then: "Your YEET deposit address isn’t
  available right now. Ask in the chat to try again.").
- **Which network first.** `default` is the network a first YEET spends from; the server decides it (the connector's
  `depositNetworks`), the card only opens on it. A network whose USDC cannot pay a YEET is not offered at all.
- **Watching.** While the address is up (10 minutes from showing it or from a copy, every 10 s, and whenever the person
  comes back to the chat) and after the funding page was opened (5 minutes), the card calls `yeet_fund` again. When the
  USDC number went up it says "$25.00 arrived. You’re ready to YEET." and reports once to the chat.
- **A deposit the server follows.** When the answer carries `watch` (contract `$defs.deposit_watch`), the server itself
  watches the person's deposit address and the card draws its stages under the address, as rows like the coins of a
  running trade. With a server that reads the deposit's own network there are three: "Waiting for your deposit",
  "Detected" (`detected`: the USDC was seen arriving at the deposit address; the row shows the amount when
  `detected_usdc` is given, and the card says "Deposit detected. It will be ready to trade shortly."), "Ready" (with
  the new USDC number). The older four ("Deposit found", "Getting it ready to trade" between the two) are still drawn
  when listed. With `min_deposit_usdc` on the answer the network line reads "**Send at least 5 USDC on Solana to this
  address.**" (the network is the chosen one; it is information only, a smaller deposit is still credited and the card
  never warns). `watch.steps` lists the stages to draw: a server that can see no more than the balance lists two (`waiting`,
  `ready`), and the card never draws one it was not given. `watch.stage` is where it is now; `other_coin` with `coin`
  shows "We received SOL. It is in your account, but YEET trades from USDC." and claims no stage. The second half of
  the network line then reads "YEET trades from USDC." (nothing sent to a followed address is lost). The card reads
  for 30 minutes (180 reads), then says "Still waiting. This card will update when your USDC arrives; you can come
  back later." and reads again whenever the person comes back. Nothing in the card speaks of an end date: the
  address is permanent.
- **The ways an account can use.** `methods` (left out: both) names them. A way that is not listed is never offered:
  with `["crypto"]` the card opens on the address and has no "Pay by card"; with `[]` it says "Adding funds isn’t
  available here yet." and nothing else.
- **The QR code** is drawn in the card by the funding page's own generator (`src/vendor/qr.mjs`, verbatim from the
  connector, recorded in `src/vendor/VENDORED.json`); only the fund template carries it. No request leaves the card.
- **Not here:** no device step, no emailed code, nothing about trusted devices, and never the words sign, signing or
  signature. Motion: the choices and the address box arrive once per view (`popin`, `arrive`), the main button keeps
  its beat and the watch dot breathes; all of it is off under `prefers-reduced-motion`.

## The coin card

`yeet_coin` shows one coin and moves nothing. The price and the three changes come from the result the model also
reads; a window the server has no number for is not drawn, and with no price the card shows a dash and "No price right
now", never a guess. The chart's points are card-only (`_meta["yeet/chart"].points`, oldest first, about one an hour):
an inline SVG line that draws once, green when the coin is up over 24 hours and red when it is down, left out when the
points are missing or unsound. What the coin's project says about itself (`description`, `website`, `x`) and the market
numbers are for ChatGPT to tell in its own words; the card never draws them and holds no link. The one button, YEET
{SYMBOL}, is a tap, not a press and hold, because it trades nothing: it posts the person's own words ("YEET WIF") as one
chat message (`window.openai.sendFollowUpMessage`, else `ui/message`), the same words as the result's `yeet`
suggestion, and ChatGPT answers with a basket. It is not a `YEET card:` report (the model calls no tool for those). On
a host that takes no message the card says what to type. The template declares no network access.

## A stale card

ChatGPT keeps a card template and the tool list for a while after a deploy. Every template carries the yeet-win commit
it was built from (`YEET_CARD_BUILD`, set by the connector's vendoring script; a local build carries none). A card sends
it as `card_build` with every tool call it makes, and compares it with the server's card build in result
`_meta["yeet/build"]`. When they differ, or the host answers that a tool the card calls is unknown, the card shows the
refresh line (the link opens the contract's `x-yeet-app.manage_url` through the host) and reports it to the model.

## Tools version

ChatGPT also keeps the tool list. `yeet_overview` takes `app_version`: its schema allows one value, the contract's
`x-yeet-app.tools_version`, and tells the model to copy it. A call from an older tool list carries an older value (or
none, from a list older than the property).

- The current value: the overview as always.
- A value in `x-yeet-app.tools_versions_past`: nothing is loaded. The answer is the failure `APP_OUTDATED`, and the
  welcome card shows "Update YEET", one sentence and the button that opens `x-yeet-app.manage_url` through the host.
- No value, or one the server does not know: the overview as always (never refused), with `app_refresh`.

**The rule.** `x-yeet-app.tools_hash` is `toolsHash()` (contracts/validate.mjs): tool names, input and output shapes,
hints, scopes, cards and who may call each tool. Wording (titles, descriptions, status lines) is not part of it. When
a change moves that hash, raise `tools_version` (`tools-N` to `tools-N+1`), put the old value at the end of
`tools_versions_past`, set the one `app_version` enum value to the new one, then record the new hash. The contract
test fails until all four agree.

## Terms not accepted

Every tool except `yeet_overview`, `yeet_terms` and `yeet_how_it_works` answers the failure `TERMS_REQUIRED` (contract `$defs.failure`, with
`terms`) until the person accepted the current version of the YEET terms. A card that is handed that answer, or gets
it from its own call, shows one line and no error card:

- `terms.mode: "chat"`: "Accept the YEET terms in the chat to continue". The terms are accepted in the terms card
  (`yeet_terms`, below), or by ChatGPT with `yeet_accept_terms` where no card is shown.
- `terms.mode: "page"`: "Accept the YEET terms to continue." and the link "Open the YEET terms" (`terms.page_url`,
  opened through the host).

The card tells the model once (context only). The next successful answer brings the card back. The server sends the
refusal as an error result: `isError`, the JSON text, and no `structuredContent` (the tools' output schemas describe
successes only, and an MCP client checks any `structuredContent` against them). The card reads the text; where the
host hands it only `window.openai.toolOutput` and the result's `_meta`, it reads the card-only copy in
`_meta["yeet/failure"]` (`error`, `message`, `fund_url`, `terms.mode`, `terms.page_url`). Only the terms card and the
welcome card draw the statements themselves.

## The terms card

`yeet_terms` carries the terms card (`terms-v1.html`). The welcome card shows the same card in its place while
`terms.accepted` is false and `terms.mode` is `chat`, so the overview of a new account, or of anyone after a new
terms version, opens with the terms and nothing else.

- Header "The yeet rules" and the version date, one line of intro.
- One row per statement in `terms.statements`, in the server's order, with the server's text: the whole row is the
  checkbox, and "Read" opens that statement's `url`. Rows with `required: false` (product emails) sit in their own
  "Optional" group and never hold the button back. There is no control that ticks several rows.
- "3 of 8 ticked" counts the required rows. "Accept and start" stays disabled until all of them are ticked.
- On a tap the card calls `yeet_accept_terms` (`widgetAccessible: true`) with `terms.version` and exactly the ticked
  ids, shows "Accepting…", then "You're in." and posts one report ("YEET card: The person ticked every required
  statement and accepted the YEET terms, version …, in the card. Optional statements ticked: …"). The welcome card
  turns into the welcome with the overview that answer carries.
- A failure shows "That didn't go through" and "Try again", ticks kept. A `TERMS_REQUIRED` answer with newer terms
  replaces the rows, unticked. Terms already accepted (or reported from this card before) show the accepted state.
- Page mode (`terms.mode: "page"`) keeps the welcome card and the page link.

## The win code card

`yeet_referral` shows one input that starts with `WIN`, Apply and Skip. The card applies the code or records the skip
through the card-only tool `apply_referral`, shows the result and posts one report ("YEET card: The person applied the
win code …" or "… skipped the win code."). An applied code stays; a
skipped one can still be typed later.

## Trusted devices (only at the trade)

`yeet_overview` shows the welcome card, and nothing before a trade mentions devices, codes or wallets: not the welcome
card, not a tool, not the guidance. The step appears just in time, inside the trade card, at the first hold of YEET or
SKEET: "Trusted devices", "This ChatGPT isn't on your trusted devices yet. Add it to trade right in the chat?" (the
card says "This phone", "This tablet" or "This computer" when the host names the device type in
`window.openai.userAgent.device.type`), one button "Add this device", then "Enter the code we emailed to
p•••@y•••.example.", "6-digit code", "Trust this device" and "Send again". "Trade on the YEET page instead" is always beside
it, so the card never says "not yet" without a button that gets the trade done. The address comes from the server in
card-only `_meta["yeet/account"]`; the person never types one and the model never reads it. After the code the card
says "This device is trusted. Your trade is on its way." and the same trade continues; the model is told once.

Account match: the wallet in the card must belong to the account connected in ChatGPT. If it does not, the card signs
out of it at once, shows "That is a different YEET account than the one in your ChatGPT. Use p•••@y•••.example, or
trade on the YEET page.", uses nothing from it, and tells the model.

### Finishing a trade on the YEET page

When the card cannot sign a trade itself (for example an account that connected with Google or Apple, which the card's
frame cannot show), the trade finishes on YEET's own page in the browser, opened with `window.openai.openExternal`.
The card says so before the person touches the button:

| The card | The button |
|---|---|
| can finish the trade itself | YEET / SKEET, **press and hold** ("Press and hold to YEET") |
| hands the trade to the page | the same YEET / SKEET with its mark **plus a small lock**, a plain **tap**, and one line under it: "Opens secure trading on the YEET page." |

The tap only makes the trade and opens the page. Nothing that moves funds runs on a tap: the press and hold for this
trade is on the page.

| State | The card shows | Then |
|---|---|---|
| The page is open | Title "Finish on the YEET page"; "The YEET page is open", "Press and hold there to send this trade. This card continues by itself."; "Open the YEET page" and Cancel | The card asks `trade_status` every 3 s for up to 15 minutes. |
| Approved on the page | the trade's progress, then the result | The model gets the usual trade report. |
| Back in the chat, trade still open | "Not finished yet", "Nothing has moved. Open the YEET page again to finish, or cancel." | The card looks at once when it becomes visible again. "Open the YEET page" opens the same trade. |
| Cancel | Title "Stopped", every coin "Not sent", "You stopped this trade. Nothing was sent. Your funds are still in your wallet." | The card stops following (after one last look: a trade that was approved meanwhile is followed, never called stopped). The model is told. The server closes the unfinished trade by itself. |

The model is told once per trade, context only, that the trade finishes on the YEET page and that there is nothing
to ask. Nothing on the card says sign, signing or signature. On the page the person confirms it is them, presses and
holds, and reads "Done. Go back to ChatGPT.". Once the account can receive the emailed code, later trades finish inside
ChatGPT with the trusted-device step above, and the card tells the model once.

## Template size

`index.mjs` `PARTS` names which views carry the wheel card and the trade run; `//#if a,b` ... `//#end` blocks in the
runtime and `/*#if a,b*/` ... `/*#end*/` in the stylesheet stay only in those views. The share picture carries only the
outlines of the lines it sets (`SHARE_WORDS`). Every template is under 320 KB (`build.mjs`).
