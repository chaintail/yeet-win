# An agent with a budget

A headless agent built on `@yeet/router`. It works from a written spending policy, takes a buy task in plain words, asks NEAR Intents' 1Click API for real quotes, refuses anything outside the policy and names the rule, and writes one receipt per task.

It holds no key. Every quote is asked with `dry: true`: 1Click prices the trade, creates no deposit address, and nothing moves. What the agent decides is whether a task is inside the policy; "approved" on a receipt means that, not that a trade was paid. This repo has no headless signing path (trades in YEET are signed in the person's own wallet, in the card), so the agent has no way to pay, by design.

## Run it

From the repo root, after `npm ci`. No key, no wallet, no funds.

```bash
npm run agent:example
```

Four tasks in a row against the live 1Click quote API, under [policy.json](policy.json):

```text
policy examples/agent/policy.json  sha256 3f634b5737059b76
       10 USDC a task, 25 USDC a day; coins WIF, TRUMP, BOME; cost up to 8%; slippage up to 100 bps
APPROVED "buy 5 USDC of WIF and 5 of TRUMP"
         5.0 USDC -> 34.951488 WIF (cost 5.04%), 5.0 USDC -> 4.844919 TRUMP (cost 4.48%)
         plan yeet_3e41b660ea9bd9b8b24663df; approved today 10 of 25 USDC
REFUSED  "buy 12 USDC of PENGU"
         rule allowedCoins: PENGU is not in allowedCoins
         rule budget.perTaskUsdc: the task spends 12 USDC; one task may spend 10
APPROVED "buy 10 USDC of BOME"
         10.0 USDC -> 19372.234122 BOME (cost 2.66%)
         plan yeet_1c527d6167155b10c1943368; approved today 20 of 25 USDC
REFUSED  "buy 10 USDC of WIF"
         rule budget.perDayUsdc: 20 USDC is already approved today; this task would make it 30 of 25
4 tasks: 2 approved, 2 refused, 0 without a quote. Approved 20 of 25 USDC. Dry quotes: nothing moved.
4 receipts in examples/agent/run-20261114
```

Prices and costs move between runs; the plan ids do not, because a plan id is a hash of the request. The run above was written to [run-20261114/](run-20261114/) with `--receipts`, and its four receipts are kept there; without that flag each run gets a new folder under `examples/agent/receipts/`. If 1Click answers "Quoting for this pair is not available", that task gets a receipt with `decision: "error"`, counts nothing, and the command exits 1; run it again.

One task of your own:

```bash
npm run agent -- run "buy 2.5 USDC of WIF and 7.5 of BOME with 50 bps slippage"
npm run agent -- run "buy 5 USDC of WIF" --policy my-policy.json --receipts my-receipts
```

`run` exits 0 when the task is approved, 2 when it is refused, 1 when there was no quote.

## The policy

[policy.json](policy.json), checked by `PolicySchema` in [src/policy.ts](src/policy.ts). An unknown key is an error, so a misspelt rule cannot switch itself off.

| Field | Rule |
|---|---|
| `budget.perTaskUsdc` | Most USDC one task may spend |
| `budget.perDayUsdc` | Most USDC all approved tasks of one UTC day may spend |
| `allowedCoins` | The only coins the agent may buy; each must be in the router's catalogue |
| `maxCostPct` | Most a quote may cost, (USD in - USD out) / USD in, for each coin and for the whole task |
| `maxSlippageBps` | Most slippage a task may ask for, and most a quote's minimum out may allow |
| `wallet.solana` | The only wallet a purchase is delivered to. A task cannot name another |
| `fundingChain` | Where the USDC is spent from: `solana` or `base` (`wallet.base` then takes refunds) |

Every receipt carries the sha256 of the policy file's bytes and a copy of its rules.

## The task

A fixed grammar, no model ([src/task.ts](src/task.ts)): `buy <amount> USDC of <COIN>`, more coins joined by `and` or commas, optionally ending `with <n> bps slippage`. Anything else is refused under the rule `task.readable`; the agent does not guess.

## What it refuses on

Rules that need no quote are checked first, and a task that breaks one never reaches the network.

| Rule on the receipt | Checked | Broken when |
|---|---|---|
| `task.readable` | before quoting | the words are not a buy task |
| `allowedCoins` | before quoting | a coin is not in the policy's list |
| `budget.perTaskUsdc` | before quoting | the task spends more than one task may |
| `budget.perDayUsdc` | before quoting | today's approved tasks plus this one pass the day's budget |
| `maxSlippageBps` | before quoting, and on the quote | the task asks for more slippage than the ceiling, or a quote's minimum out sits further below its amount out |
| `task.split` | before quoting | the amounts do not reduce to the router's whole parts (up to 99 a coin) |
| `router.validation` | by the router | the router rejects the request before quoting |
| `maxCostPct` | on the quote | any coin, or the task as a whole, costs more than the ceiling |

A receipt lists every check with its limit, the actual value and whether it passed, and names the broken rules in `brokenRules`.

## Receipts and the daily budget

One JSON file per task, written once and never overwritten: `examples/agent/receipts/` for `run`, a new `receipts/run-<time>/` folder for each `agent:example` (both are git-ignored). A receipt holds the task as read, the policy hash and rules, the budget before and after, every check, the decision (`approved`, `refused` or `error`), the 1Click quotes with their `correlationId` and signature, the router's plan and its plan id, and `execution: { fundsMoved: false, depositAddresses: 0 }`.

The daily budget is read from the receipts folder itself: the agent adds up the approved receipts of the current UTC day before each task (`approvedOn` in [src/agent.ts](src/agent.ts)). Refused tasks and tasks without a quote count nothing. A new policy file does not reset the day. If the folder holds a file the agent cannot read as a receipt, it stops rather than approve against a record it cannot add up. One agent, one folder: two processes writing to the same folder at once are not guarded against.

## Tests

`npm run test:agent` (46 tests, part of `npm test`), offline. The quotes are real 1Click answers to dry requests, stored in [test/fixtures](test/fixtures) by [test/record-fixtures.ts](test/record-fixtures.ts). They cover policy files the agent will not load, the task grammar, an approved receipt field by field, each refusal with its rule, the day's budget across tasks and across midnight UTC, a quote that arrives with a deposit address (not approved), and the kept run.
