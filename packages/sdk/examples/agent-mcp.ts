#!/usr/bin/env -S npx tsx
// examples/agent-mcp/agent.mjs on yeet-sdk: the same agent, the same options, the same dry mode.
//
//   npx tsx packages/sdk/examples/agent-mcp.ts                       dry mode: key, sign-in, budget link, a quote
//   npx tsx packages/sdk/examples/agent-mcp.ts --live --buy WIF --usdc 3
//   npx tsx packages/sdk/examples/agent-mcp.ts --account owner       the person's own YEET wallet signs (examples/agent-access)
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { YeetAuthError, createYeetAgentClient, signRequest, solanaLedgerAccount, type Signer } from "../src/index.js";
import { loadOrCreateKey, signIn } from "../src/node.js";

export interface Options {
  endpoint: string; home: string; token?: string; budget: string; coin: string; usdc: string; live: boolean; account: "agent" | "owner"; wallet?: string;
  log?: (line: string) => void; openUrl?: (url: string) => unknown; ownerSigner?: Signer & { address: string }; wait?: (ms: number) => Promise<unknown>;
}

const raw = (s: string) => { const [w, f = ""] = s.split("."); return BigInt(w!) * 1_000_000n + BigInt((f + "000000").slice(0, 6)); };
const text = (r: bigint) => { const f = (r % 1_000_000n).toString().padStart(6, "0").replace(/0+$/, ""); return f ? `${r / 1_000_000n}.${f}` : `${r / 1_000_000n}`; };
const min = (...xs: bigint[]) => xs.reduce((a, b) => (b < a ? b : a));

/** The person's own Solana wallet through examples/agent-access, as a Signer. */
async function ownerSigner(walletId?: string): Promise<Signer & { address: string }> {
  const appId = process.env.YEET_PRIVY_APP_ID;
  if (!appId) throw new Error("--account owner needs YEET_PRIVY_APP_ID and a login: node examples/agent-access/src/cli.mjs login");
  const { openSession } = await import("../../../examples/agent-access/src/agent.mjs" as string);
  const session = await openSession({ appId, ...(process.env.YEET_PRIVY_AUTH_URL ? { base: process.env.YEET_PRIVY_AUTH_URL } : {}) });
  const solana = (await session.wallets()).filter((w: any) => w.chain_type === "solana");
  const w = walletId ? solana.find((x: any) => x.id === walletId) : solana.length === 1 ? solana[0] : null;
  if (!w) throw new Error(walletId ? `No Solana wallet ${walletId}.` : solana.length ? "More than one Solana wallet: pass --wallet <id>." : "No Solana wallet on this login.");
  return { address: w.address, account: solanaLedgerAccount(w.address), sign: async (m) => (await session.signMessage(Buffer.from(m, "utf8").toString("base64"), w.id)).signature };
}

export async function run(o: Options) {
  const log = o.log ?? console.log, owner = o.account === "owner";
  mkdirSync(o.home, { recursive: true, mode: 0o700 });
  const key = owner ? null : loadOrCreateKey(join(o.home, "key.json"));
  log(key ? `Agent key: ed25519 ${key.publicKeyHex}\nLedger account: ${key.account}` : "Account: owner (the person's own YEET wallet signs through examples/agent-access)");

  const tokenFile = join(o.home, "token");
  let token = o.token ?? (existsSync(tokenFile) ? readFileSync(tokenFile, "utf8").trim() : null);
  const fresh = async () => { token = await signIn(o.endpoint, { openUrl: o.openUrl, clientName: "YEET agent (yeet-sdk example)" }); writeFileSync(tokenFile, token + "\n", { mode: 0o600 }); log("Signed in."); };
  if (!token) await fresh();
  const yeet = createYeetAgentClient({ baseUrl: o.endpoint, getAccessToken: () => token });
  const ov = await yeet.overview().catch(async (e) => { if (!(e instanceof YeetAuthError) || e.status !== 401 || o.token) throw e; await fresh(); return yeet.overview(); });

  if (key && (ov.state === "not_registered" || (ov.state === "awaiting_budget" && !ov.budget_url))) {
    const r = await yeet.registerKey({ public_key: key.publicKeyHex, budget_usdc: o.budget });
    log(`\nBudget link for the person (open for 24 h):\n  ${r.budget_url}\nThey sign in to YEET there and approve ${r.budget_usdc} USDC to this agent. Run the agent again after that.`);
    return { state: "awaiting_budget", budget_url: r.budget_url };
  }
  if (key && ov.state === "awaiting_budget") { log(`\nWaiting for the person to approve the budget:\n  ${ov.budget_url}`); return { state: "awaiting_budget", budget_url: ov.budget_url }; }
  if (key && ov.public_key && String(ov.public_key).replace(/^ed25519:/, "") !== key.publicKeyHex && ov.agent_account !== key.account)
    throw new Error("This connection trades with another key. Use the --home that holds it, or return its budget first.");

  // The amount: what was asked, capped by the per-trade limit, what is left today and (own key) the USDC held.
  const l = ov.limits ?? {}, held = owner ? raw(o.usdc) : raw(String((ov.balance as any)?.usdc ?? "0"));
  const amount = min(raw(o.usdc), raw(l.max_trade_usdc ?? o.usdc), raw(l.left_today_usdc ?? o.usdc), held);
  if (l.coins && !l.coins.includes(o.coin)) throw new Error(`${o.coin} is not on the agent list: ${l.coins.join(", ")}`);
  if (amount <= 0n) { log("\nNothing to spend within the limits."); return { account: o.account, traded: false }; }

  const q = await yeet.quote({ side: "buy", coins: [o.coin], amount_usdc: text(amount), ...(owner ? { account: "owner" as const } : {}) });
  if (raw(String(q.amount_usdc ?? text(amount))) > amount) throw new Error("The quote spends more than the agent asked for.");
  const leg = (q.legs as any[] | undefined)?.[0];
  log(`\nQuote ${q.quote_id}${owner ? " (your own account)" : ""}: ${q.amount_usdc ?? text(amount)} USDC into ${o.coin}` + (leg ? `, at least ${leg.min_out} ${leg.symbol}` : ""));
  if (!o.live) { log("Dry mode: nothing prepared, nothing signed. Add --live to trade."); return { account: o.account, traded: false, quote_id: q.quote_id }; }

  const signer = key ?? o.ownerSigner ?? (await ownerSigner(o.wallet));
  const x = await yeet.prepareTrade(q, owner ? { account: "owner" } : {});
  if (!x.request) throw new Error(`Nothing to sign: ${x.status}`);
  await yeet.submitSignature(await signRequest(x.request, signer, { requireSignerId: owner })); // refuses a message for another account
  const st = await yeet.waitForTrade(x.trade_id, { wait: o.wait });
  log(`Trade ${x.trade_id}: ${st.status}` + (Array.isArray(st.received) && st.received.length ? `, received ${st.received.map((r: any) => `${r.amount ?? r.amount_out ?? ""} ${r.symbol}`.trim()).join(", ")}` : ""));
  return { account: o.account, traded: true, trade_id: x.trade_id, status: st.status };
}

export function parseArgs(argv: string[]): Options {
  const o: Options = { endpoint: process.env.YEET_AGENT_ENDPOINT ?? "https://mcp.yeet.win", home: process.env.YEET_AGENT_HOME ?? join(homedir(), ".yeet-agent"),
    token: process.env.YEET_AGENT_TOKEN || undefined, budget: "20", coin: "WIF", usdc: "3", live: false, account: "agent" };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => argv[++i] ?? "";
    if (a === "--live") o.live = true;
    else if (a === "--endpoint") o.endpoint = v();
    else if (a === "--home") o.home = v();
    else if (a === "--budget") o.budget = v();
    else if (a === "--buy") o.coin = v().replace(/^\$/, "").toUpperCase();
    else if (a === "--usdc") o.usdc = v();
    else if (a === "--account") o.account = v() as Options["account"];
    else if (a === "--wallet") o.wallet = v();
    else if (a === "--help" || a === "-h") { console.log("usage: agent-mcp.ts [--account agent|owner] [--live] [--buy WIF] [--usdc 3] [--budget 20] [--wallet ID] [--endpoint URL] [--home DIR]"); process.exit(0); }
    else throw new Error(`unknown option ${a}`);
  }
  if (!["agent", "owner"].includes(o.account)) throw new Error("--account is agent (the default) or owner");
  for (const k of ["budget", "usdc"] as const) if (!/^\d{1,7}(\.\d{1,6})?$/.test(o[k])) throw new Error(`--${k} is a USDC amount like 3 or 2.5`);
  return o;
}

if (process.argv[1] && import.meta.url === `file://${process.argv[1]}`) {
  run(parseArgs(process.argv.slice(2))).catch((e) => { console.error(`${e.code ? `${e.code}: ` : ""}${e.message}`); process.exit(1); });
}
