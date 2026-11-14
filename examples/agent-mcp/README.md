# YEET agent over MCP

A small Node script that trades on YEET as an agent, through the agent endpoint `https://mcp.yeet.win`. The full
guide is [yeet.win/agents](https://yeet.win/agents/) ([markdown](https://yeet.win/agents.md)); the input schemas are
in [`contracts/yeet-agent-tools.json`](../../contracts/yeet-agent-tools.json).

No dependencies: Node 24 and its built-in `crypto`, `http` and `fetch`.

## What it does

1. **Key.** Makes an ed25519 key pair and keeps it in `~/.yeet-agent/key.json` (mode 0600). The private key never
   leaves this machine. The agent's NEAR Intents ledger account is the 64 hex characters of the public key.
2. **Sign-in.** The standard MCP OAuth flow: it registers itself with a loopback redirect on `127.0.0.1`, prints the
   sign-in link, and the person signs in to YEET in the browser. The token is kept in `~/.yeet-agent/token` (mode 0600).
3. **Budget.** On the first run it calls `agent_register_key` and prints `budget_url`. The person opens it, signs in
   and approves one transfer of the budget from their YEET balance to the agent's account.
4. **Trade.** Once `agent_overview` reads `active`, it buys one coin for the asked amount, capped by the per-trade
   limit, what is left of today's limit and the USDC it holds. In `--live` mode it prepares the trade, checks the
   message is for its own account, signs the UTF-8 bytes of `message` with its key, submits the signature and reads
   the status until `success` or `failed`.

## Run

```sh
node examples/agent-mcp/agent.mjs                          # dry mode: key, sign-in, budget link, one quote
node examples/agent-mcp/agent.mjs --budget 20              # ask for a 20 USDC budget on the first run
node examples/agent-mcp/agent.mjs --live --buy WIF --usdc 3
```

Dry mode is the default. It registers the key and quotes, and never prepares, signs or submits a trade.

| Option | Default | Meaning |
|---|---|---|
| `--live` | off | Prepare, sign and submit the trade. |
| `--buy SYMBOL` | `WIF` | The coin to buy. It must be in `limits.coins`. |
| `--usdc N` | `3` | The most to spend on this trade. |
| `--budget N` | `20` | The budget the first run asks for. |
| `--endpoint URL` | `https://mcp.yeet.win` | Also `YEET_AGENT_ENDPOINT`. |
| `--home DIR` | `~/.yeet-agent` | Where the key and the token live. Also `YEET_AGENT_HOME`. |

`YEET_AGENT_TOKEN` skips the sign-in and uses that bearer token.

To give the budget back, call `agent_return_budget` from any MCP client connected as this agent, sign the returned
`message` with the same key and send it with `agent_submit_signature`.

## Test

```sh
node --test examples/agent-mcp/*.test.mjs
```

The tests run the script against a local stand-in for the endpoint: metadata discovery, client registration with a
loopback redirect, PKCE, the `resource` parameter, the budget link, dry mode, and a live trade whose signature the
stand-in verifies against the registered key.
