# Agent access: sign with your own YEET wallet from an agent

`yeet-agent-access` lets an agent on your computer (Claude Code, Codex, a script of your own) sign with **your** YEET wallet, the same Privy embedded wallet you trade with in ChatGPT. The agent gets no key of its own and no YEET or Privy app secret. You approve it once in your browser and can revoke it at any time.

It is built on Privy's OAuth device authorization for agents ("CLI and agent access", [Privy's guide](https://docs.privy.io/recipes/agent-integrations/agent-authorization.md)), the same pattern GitHub's command line tool uses to sign in.

## How it works

```
agent                         Privy (auth.privy.io)                 you, in a browser
  | login                          |                                      |
  |-- device_authorization ------->|                                      |
  |<-- user code + link -----------|                                      |
  |   prints the link and code ------------------------------------------>| opens https://chatgpt.yeet.win/agent/approve?user_code=...
  |                                |<-- device_verify (approve) ----------| signs in to YEET, checks the code, presses Approve
  |-- token (polls every 5 s) ---->|                                      |
  |<-- access token + refresh token|                                      |
  |                                                                       |
  | sign-message                                                          |
  |-- token (refresh) ------------>|  new access token, new refresh token |
  |-- wallets/authenticate ------->|  signing key, encrypted to the agent |
  |-- wallets/{id}/rpc (signed) -->|  signature from your wallet          |
```

1. **login** asks Privy for a device code. Privy answers with a short user code and the YEET approval link. The tool prints both and waits.
2. You open the link. The page (served by YEET at `https://chatgpt.yeet.win/agent/approve`) asks you to sign in with your YEET account and shows the code. Approve only if it is the code your agent printed. The page sends your answer straight to Privy with your own sign-in; YEET's server sees nothing of it.
3. The tool polls Privy every 5 seconds (longer if Privy asks it to slow down). Once you approve, Privy issues an access token and a refresh token. The tool writes the refresh token to a file only you can read.
4. For each command after that, the tool:
   - trades the refresh token for a new access token (Privy rotates the refresh token on every use; the new one is written to disk first);
   - makes a one-time HPKE key pair (P-256, HKDF-SHA256, ChaCha20-Poly1305) and sends its public key to Privy's `wallets/authenticate`. Privy returns the wallet signing key encrypted to that key, and the tool decrypts it in memory;
   - signs the wallet request with that key (the `privy-authorization-signature` header: ECDSA P-256 over the RFC 8785 JSON of the request) and calls Privy's wallet RPC. Privy signs with your wallet and returns the signature.

## What the agent holds

| What | Where | Lifetime |
| - | - | - |
| Refresh token | `agent-access.json` in your config directory, mode 0600, directory 0700 | 30 days, replaced on every use |
| Access token | memory, one run | 15 minutes |
| Wallet signing key | memory, one run, never written or printed | until Privy's `expires_at`, about 15 minutes |
| HPKE private key | memory, one request | one request |

There is **no app secret** anywhere: every call carries only the public Privy app id (`privy-app-id`). The YEET server holds nothing that can sign for your wallet, and it plays no part in this flow beyond serving the approval page.

The token file is at:

- Linux: `$XDG_CONFIG_HOME/yeet/agent-access.json`, else `~/.config/yeet/agent-access.json`
- macOS: `~/Library/Application Support/yeet/agent-access.json`
- Windows: `%APPDATA%\yeet\agent-access.json`
- anywhere you like with `YEET_AGENT_CONFIG_DIR`

Privy's guide recommends keeping the tokens in an OS credential store (the macOS keychain, an encrypted secrets store on Linux). This tool uses a file readable only by you, so it stays free of native dependencies. If your machine has a keychain you prefer, store the refresh token there instead (`src/store.mjs` is the only module that touches it). Anyone who can read the file can use the agent's access until you revoke it.

## Use it

Node 20 or newer.

```
cd examples/agent-access
npm ci
export YEET_PRIVY_APP_ID=<the YEET Privy app id>

node src/cli.mjs login
#   Open this link to approve this agent: https://chatgpt.yeet.win/agent/approve?user_code=BCDF-GHJK
#   Code: BCDF-GHJK (approve only if the page shows this same code)
#   Waiting for approval (the code is valid 10 minutes)…
#   Approved. This agent's login is stored in /home/you/.config/yeet/agent-access.json (readable by you only).

node src/cli.mjs wallets
#   [ { "id": "…", "address": "0x…", "chain_type": "ethereum" },
#     { "id": "…", "address": "…", "chain_type": "solana" } ]

node src/cli.mjs sign-message "$(printf 'hello' | base64)"
#   <base64 Ed25519 signature, 64 bytes>

node src/cli.mjs logout
```

- `sign-message <base64> [--wallet <id>]`: Solana `signMessage` over the bytes the base64 stands for. With one Solana wallet it is used; with several, pass `--wallet`. The output is the base64 signature (Solana tools usually show signatures in base58, which is the same 64 bytes).
- An agent can also import `src/agent.mjs` (`login`, `openSession`, `logout`) and keep one session for many requests: the access token and signing key are then reused until they expire.

Exit codes: 0 done, 1 failed (Privy refused, denied, expired, unreachable), 2 wrong usage.

## Revoke it

- **Everywhere:** open `https://chatgpt.yeet.win/agent/approve`, sign in, and press **Revoke** next to the agent under **Agents with access**. Privy invalidates that agent's refresh tokens at once. An access token or signing key it already holds keeps working until it runs out, at most 15 minutes. The agent's next command then fails with "This agent's access ended … Run login again."
- **On this computer:** `node src/cli.mjs logout` deletes the token file. That stops this tool from using the access, but the grant itself stays listed on the approval page until you revoke it there (or it expires after 30 days without use).

Only approve a code you started yourself. Someone who sends you an approval link with their code is asking for access to your wallet.

## Tests

```
npm test
```

The tests run every command against a local stand-in for Privy's auth host (`test/fake-privy.mjs`, 127.0.0.1 only). It checks the app id, bearer token and `privy-grant-type` on every call, encrypts a real P-256 signing key to the tool's HPKE public key, verifies the `privy-authorization-signature` with its own canonical JSON, and signs Solana messages with a real Ed25519 key. They cover polling (pending, slow down, approval, denial, expiry), refresh rotation, HPKE decryption and a damaged ciphertext, a 401 retry, revoked access, wallet selection, input checks and logout.

## Settings

| Variable | Meaning |
| - | - |
| `YEET_PRIVY_APP_ID` | The YEET Privy app id. Required. |
| `YEET_AGENT_CONFIG_DIR` | Directory of the token file. Optional. |
| `YEET_PRIVY_AUTH_URL` | Privy's auth origin, default `https://auth.privy.io`. Only https, or http on loopback (the tests use this). |
