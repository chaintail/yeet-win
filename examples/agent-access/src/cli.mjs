#!/usr/bin/env node
// yeet-agent-access: lets an agent on this computer sign with the person's own YEET wallet (README.md).
//
//   login                              device flow: prints a link and a code, waits for approval, stores the refresh token
//   wallets                            lists the wallets this agent may use (JSON)
//   sign-message <base64> [--wallet <id>]   Solana signMessage; prints the base64 signature
//   logout                             deletes the stored refresh token
//
//   YEET_PRIVY_APP_ID       the YEET Privy app id (required)
//   YEET_AGENT_CONFIG_DIR   where the token file lives (default: the user's config directory, store.mjs)
//   YEET_PRIVY_AUTH_URL     Privy's auth origin (default https://auth.privy.io; https, or http on loopback only)
import { fileURLToPath } from "node:url";
import { realpathSync } from "node:fs";
import { login, logout, openSession } from "./agent.mjs";
import { PRIVY_AUTH, PrivyError } from "./privy.mjs";
import { tokenPath } from "./store.mjs";

export const USAGE = `Usage: yeet-agent-access <command>

  login                                   approve this agent in your browser, once
  wallets                                 list the wallets this agent may use
  sign-message <base64> [--wallet <id>]   sign bytes with your Solana wallet; prints the signature (base64)
  logout                                  forget this agent's login on this computer

Environment: YEET_PRIVY_APP_ID (required).`;

export function authBase(value) {
  if (!value) return PRIVY_AUTH;
  let u;
  try {
    u = new URL(value);
  } catch {
    throw new PrivyError("usage", "YEET_PRIVY_AUTH_URL is not a URL.");
  }
  const loopback = ["127.0.0.1", "[::1]", "localhost"].includes(u.hostname);
  if (u.protocol !== "https:" && !(u.protocol === "http:" && loopback)) throw new PrivyError("usage", "YEET_PRIVY_AUTH_URL must be https (http only on loopback).");
  return u.origin;
}

/** -> exit code. `io`: {out, err} line writers; `deps`: fetch, sleep, now (tests). */
export async function main(argv, { env = process.env, out = console.log, err = console.error, fetch, sleep, now } = {}) {
  const [command, ...rest] = argv;
  if (!command || command === "help" || command === "--help" || command === "-h") {
    out(USAGE);
    return command ? 0 : 2;
  }
  try {
    const path = tokenPath(env);
    if (command === "logout") {
      out((await logout({ path })) ? `Logged out: deleted ${path}. To end this agent's access everywhere, revoke it on the approval page.` : "Not logged in.");
      return 0;
    }
    const appId = env.YEET_PRIVY_APP_ID;
    if (!appId) throw new PrivyError("usage", "Set YEET_PRIVY_APP_ID to the YEET Privy app id.");
    const base = authBase(env.YEET_PRIVY_AUTH_URL);
    if (command === "login") {
      const { path: saved } = await login({ appId, base, fetch, path, say: out, sleep, now });
      out(`Approved. This agent's login is stored in ${saved} (readable by you only).`);
      return 0;
    }
    if (command === "wallets") {
      const session = await openSession({ appId, base, fetch, path, now });
      out(JSON.stringify(await session.wallets(), null, 2));
      return 0;
    }
    if (command === "sign-message") {
      const args = [...rest];
      let walletId;
      const at = args.indexOf("--wallet");
      if (at >= 0) {
        walletId = args[at + 1];
        if (!walletId) throw new PrivyError("usage", "--wallet needs a wallet id.");
        args.splice(at, 2);
      }
      if (args.length !== 1) throw new PrivyError("usage", "sign-message takes one base64 message.");
      const session = await openSession({ appId, base, fetch, path, now });
      out((await session.signMessage(args[0], walletId)).signature);
      return 0;
    }
    err(USAGE);
    return 2;
  } catch (e) {
    err(e instanceof PrivyError ? e.message : `Failed: ${e.message}`);
    return e instanceof PrivyError && e.code === "usage" ? 2 : 1;
  }
}

const invoked = (() => {
  try {
    return realpathSync(process.argv[1]) === realpathSync(fileURLToPath(import.meta.url));
  } catch {
    return false;
  }
})();
if (invoked) process.exitCode = await main(process.argv.slice(2));
