# YEET tool contract

`yeet-tools.json` is the single source of truth for the tools a chat assistant can use with YEET, the cards
those tools show, and the errors they can return. The connector builds its runtime schemas from it and the
card runtime (`packages/widget`) reads its error copy from it.

## What is in the file

| Key | Meaning |
|---|---|
| `$defs` | Shared pieces: `usdc`, `symbol`, `proposal_id`, `trade_id`, `request_id`, `leg_in`, `quote_leg`, `proposal`, `failure`, plus small helpers (`time`, addresses, `tx_hash`, `confirm`). |
| `tools.<name>` | `priority` (P0/P1/P2), `title`, `description` (written for the model), `invocation` (tools the model sees: the short status lines ChatGPT shows while the tool runs and after, `openai/toolInvocation/invoking` and `invoked`), `inputSchema`, `outputSchema` (the `structuredContent`), `resultMeta` (card-only result `_meta`), `annotations`, `scope`, `card`, `visible` (the model can see and call it), `widgetAccessible` (the card can call it), `errors` (codes it may return). |
| `x-yeet-cards` | Card id to versioned template URI (`ui://yeet/<id>-v1.html`), title and description. |
| `x-yeet-meta` | Result `_meta` keys: `yeet/confirm` carries the one-time confirm code, `yeet/build` the server's card build (the yeet-win commit its cards were built from), `yeet/deposit` on `yeet_fund` the connected account's own deposit addresses for the Add funds card (`$defs.deposit`; no address is ever in `structuredContent` or `content`), `yeet/failure` on an error result the part of the refusal a card draws (`error`, `message`, `fund_url`, `terms.mode`, `terms.page_url`); an error result has no `structuredContent`; `yeet/chart` on `yeet_coin` the points of the coin card's 24 hour chart (`points`, oldest first), which the model never reads. |
| `x-yeet-app` | Where the person manages the app in ChatGPT (`manage_url`), the label of the refresh link and the steps. The one place that page is named; cards and server guidance read it from here. `tools_version` names the tool list this file describes (the one value `yeet_overview.app_version` allows), `tools_versions_past` the values advertised before it, `tools_hash` the shape of the list (`toolsHash()` in `validate.mjs`). The rule is in docs/CARDS.md "Tools version". `tools-1` was the list before the property existed and `tools-2` the list after the hint corrections; neither was ever advertised, so no caller can send them and they are not in the past list. |
| `x-yeet-spin` | The daily spin's draw table, mirrored from the server: `base_xp` paid on every spin, the weighted `bonus_xp` values the draw picks from, and `streak_bonus_xp` added on streak milestones. The card draws one wheel slice per `base_xp + bonus_xp` value and lands on the slice the server's `xp_won` names. The server checks its own table against this block at boot with `assertSpinTable` from `@yeet/router`. |
| `x-yeet-scopes` | What each OAuth scope allows. |
| `x-yeet-errors` | One entry per failure code: a short `title` and one-sentence `message` for the card, and `retryable`. Its keys equal `$defs.failure.properties.error.enum`. |

## Rules

- **Who can trade.** Only the person's press and hold on the card, and their own wallet's signature, move money. `execute_trade` is hidden from the model
  (`visible: false`) and needs the `yeet:prepare` scope (`yeet:trade` is its old name and is still accepted) plus a one-time code. `yeet_propose`, `yeet_quote` and
  `skeet_propose` return that code only in result `_meta["yeet/confirm"] = {code, expires_at}`. No output schema
  contains it, so it never reaches the model.
- **Schema subset.** Schemas use only `$ref` (to `#/$defs/*`), `description`, `const`, `enum`, `oneOf`, `anyOf`,
  `type` (single or array), `properties`, `required`, `additionalProperties: false`, `items`, `minItems`,
  `maxItems`, `uniqueItems`, `minLength`, `maxLength`, `pattern`, `format: "uuid"`, `minimum` and `maximum`.
  Times and URLs are checked by `pattern`, not by `format`.
- **Amounts** are decimal strings, so no amount ever passes through a float.
- **Failures** come back as tool errors whose text content is `{error, message, retryable}` (`$defs.failure`).
  A `BALANCE_LOW` failure may add `fund_url`; `yeet_home` may carry `fund_url` while `ready` is `needs_funds`. The card
  shows an **Add funds** button that opens it through the host.
- **Streak milestone.** `yeet_home.xp.next_streak_milestone` is the next streak length that pays a bonus and its
  fixed XP, or null. It is optional; the home card shows it in one line.

- **Card build.** Every tool a card may call takes an optional `card_build` (`$defs.card_build`), set by the card
  only. The server compares it with its own card build to notice a card from before a deploy.
- **Entry.** `yeet_overview` is the first call ("How do I win?", "@yeet", a returning person). Its `suggestions` are
  the next actions, most useful first.
- **Boards.** `yeet_leaderboard` takes `board` and `window`; an answer names its `measure` in one sentence.

Cards, views, states and what a card reports to the chat: [docs/CARDS.md](../docs/CARDS.md).

## Checks

`node --test contracts/*.test.mjs` checks that every `$ref` resolves, only the subset above is used, every card
a tool names exists (and, once the card runtime is present, that it renders exactly those cards), the error
catalogue matches the failure enum, and no internal words leak into the text. `validate.mjs` is a small
validator for the same subset; the card tests use it to check every fixture against the output schemas.

## The agent contract

`yeet-agent-tools.json` holds the input schemas of the agent endpoint (`https://mcp.yeet.win`, guide at
[yeet.win/agents](https://yeet.win/agents/), source `apps/landing/agents.md`): the 10 agent tools, their scopes, the
agent error codes and the default limits. It uses the same schema subset. `agent_quote` and `agent_prepare_trade`
take `account` (`$defs.account`): `owner` trades in the person's own account, signed by their own YEET wallet after
they approved the agent; `agent` trades in the agent's own account with its own key. The subset has no `default`
keyword, so the default (`agent`, when `account` is left out) is stated in the description.
`yeet-agent-tools.test.mjs` checks the schemas and that the guide lists every tool with exactly its parameters.
