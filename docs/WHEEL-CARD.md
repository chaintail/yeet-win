# Wheel card

The daily wheel card in the chat (the check-in): every slice is a coin, a spin lands on one, pays XP and adds a stamp of
that coin. The lucky wheel (a trading offer: five coins picked at random, YEET into the landed coin) is its own card, drawn by the
same rotor code and never inside the daily wheel: the lucky wheel spins only its own draw, and the bonus spin a lucky
YEET earns is spun on the daily wheel. Cards, tools and states: [CARDS.md](CARDS.md).

- Component: `packages/widget/src/wheel-card.js` (state logic plus the DOM), `packages/widget/src/wheel-card.css`.
- Wiring: `packages/widget/src/yeet-card.js`. Card `wheel` (tool `yeet_checkin`, card-only `daily_spin`) is the daily
  wheel alone; the home card still stacks it under the wallet card. Card `lucky` (tool `lucky_wheel`, card-only
  `lucky_spin`) is the lucky wheel; its YEET offer is press and hold and opens the basket in place.
- Server contract: the private connector's wheel and stamps spec. Field names below are that document's.

## Owner spec (13 Nov 2026) and where it is

| Spec point | Done |
|---|---|
| A different coin on every slice; a spin collects a stamp of that coin (39239) | Yes. Slices are `wheel[]` (or, before the first spin, the coins of `stamps[]`). |
| Collect "6, 7": cards of 7, no promise of what stamps do (39239) | Yes. 7-slot rail and a stamps view. The 30 XP set bonus is shown only when `set_bonus_xp` pays it. |
| Random XP plus the collectible (39239) | Yes. The slice shows its XP, the rail shows the stamp. |
| Burst of coins on a win (39243) | Yes. The landed coin pops out of the hub, a shower of that coin falls. |
| Stamp row "poker chips on rails" sliding out from the bottom left of the wheel (39243) | Yes. The rail slides in from the left under the wheel, chips pop in, the new one last. |
| Wheel cut off about 10% at the top and 20% on the right, right-aligned, room on the left (39243) | Yes. `--D` is the wheel size; `top: -.1D`, `right: -.2D`. |
| Tap the centre of the wheel to spin (39243) | Yes. The hub is the button. |
| The XP flies off the slice into the total XP, top left, which ticks up; particles (39243) | Yes. One chip per award part (slice, streak bonus, set bonus) flies to the total, then the total counts up. |
| Daily streak with milestones on day 3 and 7, repeating; each milestone gives an extra spin that day (39247) | Yes. The streak row is the 7-day block holding today; days 3 and 7 carry the wheel mark. |
| Lucky wheel: five coins picked at random (the card says "Today’s 5 lucky coins"), spin, YEET $5 into the landed coin for a bonus spin (XP and a stamp) (39247) | Yes. The card is driven by the server's `lucky_wheel` and `lucky_spin` results. |
| Earlier wheel notes: near-miss landing that settles to the slice centre; one size, no zoom; numbers say XP | Yes. Same landing math as `src/wheel.js` (a test keeps them equal); no zoom; every number on a slice reads `+N XP`. |

Not built: sound (the old XP wheel had synthesized sound; the owner's wheel-card spec does not ask for it). The
"number on the wheel ticks down" variant was the owner's alternative to the flying XP; the card does the flying XP.

## What the card shows

- **Slice value** = `base_xp` (contract `x-yeet-spin`) + `wheel[i].xp`, so a slice shows what landing on it pays.
  The streak part (`streak_xp`) and the set bonus (`set_bonus_xp`) fly to the total as their own chips. The chips add
  up to `xp_won + set_bonus_xp`, the change in `total`.
- **Phases**: ready (a spin is left, nothing spun yet), spinning, extra (landed, `spins_available > 0`), spent
  (landed, `spins_available == 0`, "Next spin in 7h 12m" from `next_spin_at`), lucky-ready, lucky-landed, lucky-claimed.
- **Extra spin line**: `extra_spin_reason == streak_milestone` gives "Day 7 streak: 1 extra spin today";
  `trade_bonus` gives "Bonus spin from your YEET".
- **Streak caption**: the next milestone day and "extra spin", plus its XP (`next_streak_milestone.xp`, else the
  contract's `streak_bonus_xp`).
- **Already spun**: a reopened card rests on today's spin, from widget state, or by reading `daily_spin` back, but only
  when `spins_available` is 0 (with a spin left, calling it would use the spin).
- **Stamps view**: every coin of `stamps[]`, its card of 7 (`progress` of `slots`), `card` when past the first, and
  completed sets; the newest stamp is outlined.

## Motion and performance

Transform and opacity only (rotor, pointer, burst, chips, rail; Web Animations API and CSS keyframes). The frame loop
runs only while the wheel moves. The wheel face is one static SVG, drawn again only when its slices change. No
`@property`, no animated box-shadow, background-position or filter, no backdrop-filter. With
`prefers-reduced-motion: reduce` the wheel jumps to the result, with no burst, no flight and no slide. The card no
longer carries the landing page's wheel engine (`src/wheel.js` stays as the landing page's source).

## Contract fields for the wheel cards (`contracts/yeet-tools.json`)

All optional, so an older server still validates:

- `daily_spin` output: `wheel`, `slice`, `stamp`, `set_bonus_xp`, `stamps`, `sets_completed`, `spin_kind`,
  `spin_reason`, `spins_available`, `extra_spin_reason`.
- `yeet_home.xp`: `spins_available`, `extra_spin_reason`, `stamps`, `sets_completed`.
- `$defs`: `wheel_slice`, `stamp_count`, `spin_reason`.
- Fair wheel ([FAIR-WHEEL.md](FAIR-WHEEL.md), `tools-8`): `daily_spin` input `spin_id`, `client_seed`; output `fair`,
  `fair_next`; `yeet_home.xp.fair_next`; `x-yeet-spin.bonus_weights`, `fair_version`; `$defs` `fair_spin_id`,
  `fair_client_seed`, `fair_next`, `fair_reveal`. Without them the card calls `daily_spin` with `{}` and shows no
  Verify disclosure.

Under every wheel the card says "*winning is not guaranteed."

## Server additions needed

1. **Today's wheel before the spin** (small): `yeet_home.xp.wheel`, the same `[{coin, xp}]` the day's next spin will
   return (the draw is keyed per account and day, so the server knows it). Without it the card shows the coins with
   their symbols and fills in the XP values when the draw arrives, during the fast part of the spin.
2. **Lucky wheel** (done: `lucky_wheel`, `lucky_spin`, the `lucky` output and `yeet_propose.lucky_id` are in
   `contracts/yeet-tools.json`, with the fixtures `lucky.json` and `lucky-landed.json`; the spec it was built from):
   - Tool `lucky_wheel` (visible to the model, card `home`), input `{}`. Output:
     `{"lucky": {"lucky_id": "l_7k2m9q4x8v1b", "wheel": [{"coin": "WIF"}, {"coin": "BOME"}, {"coin": "PENGU"}, {"coin": "TRUMP"}, {"coin": "NEARKAT"}], "slice": null, "amount_usdc": "5", "claimed": false, "expires_at": "2026-11-14T00:00:00Z"}}`.
     `lucky_id` matches `^l_[a-z0-9]{8,40}$`; `wheel` is the server's five coins of the day (picked at random, not by popularity), 2 to 8 entries.
   - Tool `lucky_spin` (card only, `widgetAccessible`), input `{lucky_id}`. Output: the same object with `slice` set,
     drawn by the server (keyed like the daily coin draw, for example HMAC(secret, `account|day|lucky`)). A repeat
     returns the same slice.
   - `yeet_propose` input gains optional `lucky_id`. The card sends
     `{request_id, amount_usdc: lucky.amount_usdc, legs: [{symbol: <landed coin>, parts: 1}], lucky_id}`; the person
     still taps YEET on the basket card. When that trade settles with at least `amount_usdc` into the landed coin, the
     server calls `grantSpin(account, day, 'trade_bonus', lucky_id)` (one grant per `lucky_id`) and sets `claimed: true`.
   - The bonus spin is an ordinary extra spin through `daily_spin` (`spin_kind: extra`, `spin_reason: trade_bonus`),
     with its own XP and stamp. In `lucky-claimed` the hub spins it.
   - Contract: both tools, the `lucky` output object and `yeet_propose.lucky_id` are in `yeet-tools.json`, and the
     card tests read the `lucky` fixtures.

## Checks

- `npm test` (repo root): contract tests plus `@yeet/widget` (card behaviour on both bridges, templates, wheel logic).
- `node --test packages/widget/test/wheel-card.test.mjs`: the state logic alone, and the landing math against `src/wheel.js`.
- Pictures: `node packages/widget/scripts/wheel-previews.mjs <dir>` writes one page per state and `wheel-preview.html`
  (both wheels in a chat, interactive); `node packages/widget/scripts/capture-wheel-card.mjs <dir>/states <dir>`
  screenshots each state at 390 px, light and dark (needs playwright-core and Chrome).
