# YEET tool contract

`yeet-tools.json` is the single source of truth for the tools a chat assistant can use with YEET, the cards
those tools show, and the errors they can return. The connector builds its runtime schemas from it and the
card runtime (`packages/widget`) reads its error copy from it.

## What is in the file

| Key | Meaning |
|---|---|
| `$defs` | Shared pieces: `usdc`, `symbol`, `proposal_id`, `trade_id`, `request_id`, `leg_in`, `quote_leg`, `proposal`, `failure`, plus small helpers (`time`, addresses, `tx_hash`, `confirm`). |
| `tools.<name>` | `priority` (P0/P1/P2), `title`, `description` (written for the model), `inputSchema`, `outputSchema` (the `structuredContent`), `resultMeta` (card-only result `_meta`), `annotations`, `scope`, `card`, `visible` (the model can see and call it), `widgetAccessible` (the card can call it), `errors` (codes it may return). |
| `x-yeet-cards` | Card id to versioned template URI (`ui://yeet/<id>-v1.html`), title and description. |
| `x-yeet-meta` | Result `_meta` keys: `yeet/confirm` carries the one-time confirm code. |
| `x-yeet-spin` | The daily spin's draw table, mirrored from the server: `base_xp` paid on every spin, the weighted `bonus_xp` values the draw picks from, and `streak_bonus_xp` added on streak milestones. The card draws one wheel slice per `base_xp + bonus_xp` value and lands on the slice the server's `xp_won` names. The server checks its own table against this block at boot with `assertSpinTable` from `@yeet/router`. |
| `x-yeet-scopes` | What each OAuth scope allows. |
| `x-yeet-errors` | One entry per failure code: a short `title` and one-sentence `message` for the card, and `retryable`. Its keys equal `$defs.failure.properties.error.enum`. |

## Rules

- **Who can trade.** Only the person's tap moves money. `execute_trade` is hidden from the model
  (`visible: false`) and needs the `yeet:trade` scope plus a one-time code. `yeet_propose`, `yeet_quote` and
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

## Checks

`node --test contracts/*.test.mjs` checks that every `$ref` resolves, only the subset above is used, every card
a tool names exists (and, once the card runtime is present, that it renders exactly those cards), the error
catalogue matches the failure enum, and no internal words leak into the text. `validate.mjs` is a small
validator for the same subset; the card tests use it to check every fixture against the output schemas.
