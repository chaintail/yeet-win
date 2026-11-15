# yeet-sdk

The public, typed description of YEET's two endpoints: the plugin for ChatGPT at `https://chatgpt.yeet.win` and the
agent endpoint for coding agents at `https://mcp.yeet.win`.

Both servers are built from a private repo. What they accept and what they answer is public: the tool contracts
[`contracts/yeet-tools.json`](../../contracts/README.md) and
[`contracts/yeet-agent-tools.json`](../../contracts/yeet-agent-tools.json). This package turns them into code you can
run against the servers:

| Part | File | What it is |
|---|---|---|
| Schemas | [`src/generated.ts`](src/generated.ts) | A Zod 4 schema and a TypeScript type for every one of the 24 tools: its arguments (`YeetProposeInput`), its `structuredContent` (`YeetProposeOutput`) and its card-only result `_meta` (`YeetProposeResultMeta`: `yeet/confirm`, `yeet/chart`, `yeet/deposit`, `yeet/build`). Also `tools` (scope, card, who may call it, error codes per tool), `scopes`, `cards` and the spin table. Generated; never edited by hand |
| Error model | [`src/errors.ts`](src/errors.ts) | `YeetErrorCode`, the 17 failure codes as a union, `describeError(code)` (meaning, retryable, which tools return it), `FailureMeta` (`_meta["yeet/failure"]`), and one error class per way a call can fail |
| Client | [`src/client.ts`](src/client.ts) | `createYeetClient({ baseUrl, accessToken, fetch? })`: `initialize`, `listTools`, `callTool`, `getVersion`, `getProtectedResource` |
| Public endpoints | [`src/version.ts`](src/version.ts) | Schemas for `GET /version` (commits, trading state, limits, tiers) and for the OAuth protected-resource metadata |
| Agent schemas | [`src/generated-agent.ts`](src/generated-agent.ts) | The input schema of each of the 10 agent tools (`AgentQuoteInput`, ...), `agentTools` (scope, annotations), the 16 agent failure codes with the meaning the [agent guide](../../apps/landing/agents.md) gives each, `AGENT_DEFAULT_LIMITS` and `AGENT_ENDPOINT`. Generated |
| Agent client | [`src/agent.ts`](src/agent.ts) | `createYeetAgentClient({ baseUrl, getAccessToken, call? })` with one method per agent tool, `signRequest`, `YeetAgentToolError` |
| Node helpers | [`src/node.ts`](src/node.ts) (`yeet-sdk/node`) | `signIn(endpoint)`: the MCP OAuth sign-in with a loopback redirect; `loadOrCreateKey(file)`: the agent's own ed25519 key, mode 0600 |

## Quickstart: an agent on mcp.yeet.win

```ts
import { createYeetAgentClient, signRequest, YeetAgentToolError } from "yeet-sdk";
import { loadOrCreateKey, signIn } from "yeet-sdk/node";

const key = loadOrCreateKey(".yeet-agent-key.json");          // ed25519, never leaves this machine
const token = await signIn("https://mcp.yeet.win");          // prints the sign-in link; the code returns to 127.0.0.1
const yeet = createYeetAgentClient({ getAccessToken: () => token });

const ov = await yeet.overview();
if (ov.state === "not_registered") {
  const { budget_url } = await yeet.registerKey({ public_key: key.publicKeyHex, budget_usdc: "20" });
  console.log("Approve the budget:", budget_url);             // the person signs this transfer with their own wallet
} else {
  try {
    const quote = await yeet.quote({ side: "buy", coins: ["WIF"], amount_usdc: "3" });
    const trade = await yeet.prepareTrade(quote);              // the unsigned NEAR Intents message; nothing moved
    await yeet.submitSignature(await signRequest(trade.request!, key));
    console.log((await yeet.waitForTrade(trade.trade_id)).status);
  } catch (e) {
    if (e instanceof YeetAgentToolError) console.log(e.code, e.message);  // e.g. LIMIT_EXCEEDED, TERMS_REQUIRED
    else throw e;
  }
}
```

To trade in the person's own account instead, pass `account: "owner"` to `quote` and `prepareTrade` and sign with
their YEET wallet through [`examples/agent-access`](../../examples/agent-access/README.md):
`signRequest(trade.request, wallet, { requireSignerId: true })`. The full agent, both accounts and dry mode, is
[`examples/agent-mcp.ts`](examples/agent-mcp.ts) (100 lines; the same agent without the SDK,
[`examples/agent-mcp/agent.mjs`](../../examples/agent-mcp/agent.mjs), is 277).

**What the types guarantee.**

- Arguments are checked against the contract before anything is sent: `amount_usdc: 3` does not compile, and does not leave the process.
- `quote` and `prepareTrade` move nothing. `submitSignature` accepts a `SignedRequest` only, and only `signRequest` makes one.
- `signRequest` refuses a message addressed to another ledger account than the signer's (`YeetSignerMismatchError`).
- Every refusal is `YeetAgentToolError` with `code` from `AgentErrorCode`: the 16 agent codes plus the account checks such as `TERMS_REQUIRED`; `WRONG_ROUTE` carries `failure.correct_url`.
- A result without the fields the trade path needs (`quote_id`, `trade_id`, `request.message`) is `YeetValidationError`, not a silent `undefined`.

The agent contract has input schemas only. The agent results are typed for the fields the [agent
guide](../../apps/landing/agents.md) documents and the trade path reads; other fields pass through as plain JSON.

## Use it with the plugin for ChatGPT

```ts
import { createYeetClient, YeetToolError } from "yeet-sdk";

const yeet = createYeetClient({ baseUrl: "https://chatgpt.yeet.win", getAccessToken: () => process.env.YEET_ACCESS_TOKEN });

const version = await yeet.getVersion();                 // no token needed
console.log(version.trading, version.limits.tiers.map((t) => `${t.name} ${t.max_trade_usdc}`));

try {
  const quote = await yeet.propose({                     // one method per tool; arguments are checked before anything is sent
    request_id: crypto.randomUUID(),
    amount_usdc: "20",                                   // a decimal string; a number does not compile
    legs: [{ symbol: "WIF", parts: 6 }, { symbol: "BOME", parts: 4 }],
  });
  for (const leg of quote.structuredContent.legs) console.log(leg.symbol, leg.amount_in, leg.est_out);
  console.log(quote.structuredContent.totals.cost_pct);  // typed and validated on return
} catch (e) {
  if (e instanceof YeetToolError) console.log(e.code, e.retryable, e.failure.fund_url);  // e.g. BALANCE_LOW
  else throw e;
}
```

Every tool has its method: `yeet.coins()`, `yeet.coin({ symbol: "WIF" })`, `yeet.quote(...)`, `yeet.tradeStatus(...)`;
`callTool(name, input)` is the same by name. Inside a host that already holds the connection (a card in ChatGPT, any
MCP client), pass `call: (name, args) => host.callTool(name, args)` instead of a token; validation is the same.

**Sign-in.** The client takes a bearer access token and does not sign anyone in. A token comes from the server's own
OAuth 2.1 flow (Folio Auth, see the root README, "Authentication, security and privacy"), which is what ChatGPT runs
when a person connects YEET. Without a token the MCP endpoint answers `401` with
`WWW-Authenticate: Bearer resource_metadata="https://chatgpt.yeet.win/.well-known/oauth-protected-resource"`; the
client throws `YeetAuthError` carrying that URL, and `getProtectedResource()` reads it (authorization server, scopes).

**Moving money.** A quote does not trade. `execute_trade` needs the one-time code that a quote returns in
`_meta["yeet/confirm"]`, the `yeet:prepare` scope, and then the person's own wallet signature in the card
([docs/safety.md](../../docs/safety.md)). The schemas show it: no output schema has a field for the code, and
`tools.execute_trade.visible` is `false`.

## What can go wrong, by type

| Thrown | When |
|---|---|
| `YeetValidationError` (`where: "input"`) | The arguments do not match the tool's input schema. Nothing was sent |
| `YeetAuthError` | HTTP 401 or 403: no token, an expired token, or a token without the tool's scope |
| `YeetToolError` | The tool refused. `code` is one of the 17 `YeetErrorCode` values, `retryable` says whether the same call may work later, `failure` is the full body (`fund_url` with `BALANCE_LOW`, `terms` with `TERMS_REQUIRED`, `app_refresh` with `APP_OUTDATED`) |
| `YeetValidationError` (`where: "output"`, `"meta"`, `"failure"`, `"version"`, `"protocol"`) | The server answered something the contract does not describe. Each issue names the field |
| `YeetRpcError`, `YeetHttpError` | A JSON-RPC error object, or another HTTP status |

## Generated from the contract

```bash
npm run gen -w yeet-sdk     # rewrites src/generated.ts and src/generated-agent.ts from the two contracts
```

[`scripts/gen.ts`](scripts/gen.ts) reads the contract's JSON-schema subset and writes Zod. A keyword outside the
subset stops the generator; none is dropped. `test/generated.test.ts` and `test/generated-agent.test.ts` regenerate and
compare, so a change to either contract, or to the agent guide's list of codes, without `npm run gen` fails `npm test`. `CONTRACT_SHA256` in the generated file is the hash of the contract
it came from, and `TOOLS_HASH` is the contract's own hash of the tool list.

## Tests

```bash
npm test -w yeet-sdk          # 121 tests, no network
npm run test:live -w yeet-sdk # 2 tests against https://chatgpt.yeet.win, public endpoints only
```

- **Fixtures.** All 57 results in [`packages/widget/fixtures`](../widget/fixtures) (the ones the cards are tested
  with) validate against the schema of their tool: 39 successes with their `_meta`, 18 refusals with a failure the
  tool documents.
- **Agreement with the contract's validator.** For every fixture, and for every fixture with one field removed or one
  unknown field added (over 300 variants), the Zod schema and [`contracts/validate.mjs`](../../contracts/validate.mjs)
  give the same verdict.
- **Client.** Against a local server that stands in for the HTTP surface: the bearer check and its 401, JSON and
  event-stream answers, the session id, paged `tools/list`, refusals, a drifted result, JSON-RPC errors.
- **Agent client.** Against a local stand-in for `mcp.yeet.win` ([`test/agent-stub.ts`](test/agent-stub.ts)): the loopback
  sign-in with PKCE, quote to settled trade with a signature the stand-in verifies, a message for another account
  that is never signed, a forged `SignedRequest`, refusals with their codes, `WRONG_ROUTE`, malformed results, unknown
  tools. The ported example runs against the same stand-in in both accounts.
- **Live.** `GET /version` validates against `Version`; an `initialize` without sign-in gets 401, and the metadata it
  points to advertises `yeet:read`, `yeet:write` and `yeet:prepare`. Skipped unless `RUN_LIVE=1`, and when the network
  cannot be reached.

## What this proves, and what it does not

It proves:

- The interface is fully specified. Every tool's arguments and results have a schema strict enough to refuse an
  unknown field, and every fixture the cards are built on passes it.
- The public surface of the live server matches: `/version` has the documented shape, tiers and limits, and the MCP
  endpoint refuses a call without sign-in and advertises the documented scopes. Anyone can rerun this with
  `npm run test:live -w yeet-sdk`.
- Anyone with an access token can check the rest themselves. `callTool` validates every answer of the live server
  against the contract and throws on the first field that differs, so a server that drifted from this repo cannot
  answer through this client unnoticed.

It does not prove:

- What the server does behind the interface: how it issues and checks the confirm code, enforces limits, counts XP
  or pays fees. That code is private; [docs/safety.md](../../docs/safety.md) describes it and
  [docs/judging.md](../../docs/judging.md) lists what can be checked from outside.
- That the authenticated tools of the live server match the schemas today. The tests here have no account: the tool
  results they validate are the repo's fixtures, and the authenticated client paths run against the local stand-in,
  which follows the MCP streamable HTTP specification, not against a recording of the live server.
- That the server runs the commit `/version` reports.

## Licence

MIT, copyright Chaintail Labs Inc.: see [LICENSE](LICENSE). The rest of this repository is not under this licence; see the [root LICENSE](../../LICENSE).
