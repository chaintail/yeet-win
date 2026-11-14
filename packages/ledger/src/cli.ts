#!/usr/bin/env node
import { realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import { LEDGER_ACCOUNT, NEAR_RPC_URLS } from "./constants.js";
import { depositSetRequest, ensureDepositSet, listDepositSets, oneTimeDeposit } from "./deposits.js";
import { loadKeyFile } from "./keyfile.js";
import { buildIntentMessage, checkIntent, IntentRefused, type IntentMessage } from "./message.js";
import { createLedger, createNearRpc, type Ledger } from "./near.js";
import { nearBalance } from "./near-tx.js";
import { createOneClick, type OneClick } from "./oneclick.js";
import { quoteTrade, type TradeQuote } from "./quote.js";
import { ledgerAccountOf, verifyIntentSignature } from "./sign.js";
import { depositStatus, settlementStatus } from "./status.js";
import { formatAmount, parseAmount, tokenById, tokenBySymbol, USDC_SOL, type LedgerToken } from "./tokens.js";
import { createOmni, planWithdraw, sendExecuteIntents, senderShortfall, signWithdraw, type Omni } from "./withdraw.js";

const USAGE = `yeet-ledger <command>

Every command is dry unless it says otherwise: it reads public state and prints, and moves nothing.

  balances <ledger account | solana wallet> [--json]
        What an account holds inside intents.near, and the NEAR its implicit account holds for gas.
  quote buy  --usdc <amount> --coins SYM[,SYM...]   [--address <solana wallet>] [--slippage <bps>] [--json]
  quote sell --coins SYM:amount[,SYM:amount...]     [--address <solana wallet>] [--slippage <bps>] [--json]
        Dry 1Click quotes with intents.near on both sides, less the ledger's fee: what the trade gives and receives
        at least. With --address also the exact token_diff message that wallet would sign.
  check <file> [--at <ISO time>] [--max-valid-s 600] [--signature <base64>]
        Checks that a message about to be signed is exactly the exchange stated next to it. <file> is a JSON sign
        request ({wallet, message, gives, receives, deadline, expires_at}) or a .jsonl receipt that holds one.
  status <near tx hash> --sender <account>    |    status --deposit <deposit address>
        Whether an execute_intents transaction settled and what moved; or 1Click's status of a deposit address.
  deposit-addresses <solana wallet> [--json]
        The permanent deposit addresses of the wallet's ledger account (1Click ANY_INPUT, depositType INTENTS).
        Without ONECLICK_JWT: prints the request that makes the set. With it: lists a set that exists.
  withdraw --coin SYM --amount <amount> --to <solana address> --address <solana wallet> [--key-file <file>] [--json]
        The ft_withdraw payload that takes a coin out to Solana through the Omni bridge, its relayer fee, and whether
        the sending account is ready. With --key-file the payload is signed and run through simulate_intents.

  Commands that commit or move something need their own --confirm value:
  deposit-addresses <solana wallet> --create --confirm create-deposit-addresses
        Makes the permanent set (needs the 1Click partner key in ONECLICK_JWT). Never makes a second one.
  deposit-once <solana wallet> --usdc <amount> --confirm commit-quote
        A one-time USDC deposit address on Solana for the wallet's ledger account (keyless).
  withdraw ... --key-file <file> --confirm send-withdrawal
        Sends the signed withdrawal in execute_intents from the key's own implicit NEAR account. Moves funds.

Key file: JSON {version: 1, near: {seed_base64, address, account_id}}, mode 0600, read only with --key-file.
Environment: NEAR_RPC_URL (optional, tried first), ONECLICK_JWT (deposit-addresses only).`;

/** A quote without --address is priced for an account that holds nothing: the price does not depend on it. */
const ANY_ACCOUNT = "0".repeat(63) + "1";

export class UsageError extends Error {}

export interface CliDeps {
  fetch?: typeof fetch;
  env?: Record<string, string | undefined>;
  now?: () => number;
  out?: (line: string) => void;
  /** Stand-in for reading a key file (tests). */
  loadKey?: typeof loadKeyFile;
}

const OPTIONS = {
  usdc: { type: "string" },
  coins: { type: "string" },
  coin: { type: "string" },
  amount: { type: "string" },
  to: { type: "string" },
  address: { type: "string" },
  sender: { type: "string" },
  deposit: { type: "string" },
  slippage: { type: "string" },
  json: { type: "boolean" },
  at: { type: "string" },
  "max-valid-s": { type: "string" },
  signature: { type: "string" },
  create: { type: "boolean" },
  confirm: { type: "string" },
  "key-file": { type: "string" },
  help: { type: "boolean", short: "h" },
} as const;

const bigJson = (v: unknown): string => JSON.stringify(v, (_k, x) => (typeof x === "bigint" ? x.toString() : x), 2);
const show = (tokenId: string, raw: bigint | string): string => {
  const t = tokenById(tokenId);
  return t ? `${formatAmount(BigInt(raw), t.decimals)} ${t.symbol}` : `${raw} of ${tokenId}`;
};
function coin(symbol: string): LedgerToken {
  const t = tokenBySymbol(symbol);
  if (!t || t.tokenId === USDC_SOL) throw new UsageError(`unknown coin ${symbol}`);
  return t;
}
/** The ledger account of an argument that is either the account (64 hex) or a Solana wallet address. */
function accountOf(arg: string | undefined): string {
  if (!arg) throw new UsageError("an account or a Solana wallet address is needed");
  if (LEDGER_ACCOUNT.test(arg)) return arg;
  try {
    return ledgerAccountOf(arg);
  } catch {
    throw new UsageError("not a ledger account (64 hex) or a Solana wallet address");
  }
}
function walletOf(arg: string | undefined, what: string): string {
  if (!arg || LEDGER_ACCOUNT.test(arg)) throw new UsageError(`${what} is a Solana wallet address`);
  accountOf(arg);
  return arg;
}
function confirmed(values: { confirm?: string | undefined }, word: string): void {
  if (values.confirm !== word) throw new UsageError(`this command commits or moves something: pass --confirm ${word}`);
}

interface Parsed {
  side: "buy" | "sell";
  legs: { symbol: string; tokenId: string; amountIn: bigint }[];
  slippageBps: number;
}
function tradeArgs(side: string | undefined, values: { usdc?: string | undefined; coins?: string | undefined; slippage?: string | undefined }): Parsed {
  if (side !== "buy" && side !== "sell") throw new UsageError("say buy or sell");
  const list = String(values.coins ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (!list.length || list.length > 5) throw new UsageError("--coins takes 1 to 5 coins");
  const slippageBps = values.slippage === undefined ? 100 : Number(values.slippage);
  if (!Number.isInteger(slippageBps) || slippageBps < 1 || slippageBps > 1000) throw new UsageError("--slippage is 1..1000 bps");
  if (side === "buy") {
    if (!values.usdc) throw new UsageError("a buy needs --usdc <amount>");
    const total = parseAmount(values.usdc, 6);
    const each = total / BigInt(list.length);
    if (each <= 0n) throw new UsageError("the amount is too small");
    // equal shares; the remainder of the division goes to the first coin
    return { side, slippageBps, legs: list.map((s, i) => ({ symbol: coin(s).symbol, tokenId: coin(s).tokenId, amountIn: each + (i === 0 ? total - each * BigInt(list.length) : 0n) })) };
  }
  return {
    side,
    slippageBps,
    legs: list.map((item) => {
      const [s, amount] = item.split(":");
      if (!s || !amount) throw new UsageError("a sell lists SYM:amount");
      const t = coin(s);
      return { symbol: t.symbol, tokenId: t.tokenId, amountIn: parseAmount(amount, t.decimals) };
    }),
  };
}

function quoteLines(q: TradeQuote, message: IntentMessage | null): string[] {
  const lines = [`${q.side === "buy" ? "BUY" : "SELL"} on the ledger route (dry quote: nothing can be paid)`, `  ledger account    ${q.account}`, `  ledger fee        ${q.feePips} pip${q.feePips === 1 ? "" : "s"} (1 pip = 1/1,000,000)`];
  for (const l of q.legs) {
    const [from, to] = q.side === "buy" ? [q.payTokenId, l.tokenId] : [l.tokenId, q.payTokenId];
    lines.push(`  ${l.symbol.padEnd(8)} ${show(from, l.amountIn)} -> about ${show(to, l.amountOut)}, at least ${show(to, l.atLeast)}${l.timeEstimate ? `, about ${l.timeEstimate} s` : ""}`);
  }
  lines.push(`  gives             ${q.exchange.gives.map((g) => show(g.tokenId, String(g.amount))).join(" + ")}`);
  lines.push(`  receives at least ${q.exchange.receives.map((r) => show(r.tokenId, String(r.min))).join(" + ")}`);
  if (q.costPercent !== null) lines.push(`  cost at the minimum ${q.costPercent}% (1Click USD figures)`);
  if (message) lines.push(`  valid until       ${message.deadline}`, `  intent hash       ${message.hash}`, `  message to sign (raw_ed25519, its UTF-8 bytes as they are):`, `  ${message.message}`);
  return lines;
}

/** Pulls a sign request out of a JSON file or a .jsonl receipt. */
function findSignRequest(text: string): any {
  const candidates: any[] = [];
  try {
    candidates.push(JSON.parse(text));
  } catch {
    for (const line of text.split("\n")) {
      if (!line.trim()) continue;
      try {
        candidates.push(JSON.parse(line));
      } catch {
        /* not a JSON line */
      }
    }
  }
  for (const c of candidates) {
    if (c && typeof c.message === "string") return c;
    const r = Array.isArray(c?.sign_requests) ? c.sign_requests.find((x: any) => typeof x?.message === "string") : null;
    if (r) return r;
  }
  throw new UsageError("no sign request with a message in this file");
}

export async function main(argv: string[], deps: CliDeps = {}): Promise<number> {
  const env = deps.env ?? process.env;
  const now = deps.now ?? Date.now;
  const out = deps.out ?? ((line: string) => console.log(line));
  let parsed;
  try {
    parsed = parseArgs({ args: argv, options: OPTIONS, allowPositionals: true });
  } catch (e) {
    throw new UsageError((e as Error).message);
  }
  const { values, positionals } = parsed;
  const [command, arg1] = positionals;
  if (!command || values.help) {
    out(USAGE);
    return command || values.help ? 0 : 1;
  }
  const rpcUrl = env.NEAR_RPC_URL?.trim();
  const rpc = () => createNearRpc({ fetch: deps.fetch, ...(rpcUrl ? { urls: [rpcUrl, ...NEAR_RPC_URLS] } : {}) });
  const ledger = (): Ledger => createLedger({ rpc: rpc() });
  const keyless = (): OneClick => createOneClick({ fetch: deps.fetch });
  const omni = (): Omni => createOmni({ rpc: rpc(), ...(deps.fetch ? { fetch: deps.fetch } : {}) });

  switch (command) {
    case "quote": {
      const t = tradeArgs(arg1, values);
      const l = ledger();
      const account = values.address ? accountOf(walletOf(values.address, "--address")) : ANY_ACCOUNT;
      const q = await quoteTrade({ client: keyless(), ledger: l, side: t.side, account, payTokenId: USDC_SOL, legs: t.legs, slippageBps: t.slippageBps, now });
      let message: IntentMessage | null = null;
      if (values.address) {
        const deadlineMs = now() + 180_000;
        message = buildIntentMessage({ address: values.address, exchange: q.exchange, deadlineMs, saltHex: await l.currentSalt() });
        // the same check a wallet holder runs before signing
        checkIntent(message.message, { address: values.address, ...q.exchange, deadline: { notBefore: now(), notAfter: deadlineMs } });
      }
      out(values.json ? bigJson({ ...q, message }) : quoteLines(q, message).join("\n"));
      return 0;
    }
    case "balances": {
      const account = accountOf(arg1);
      const r = rpc();
      const [holdings, near] = await Promise.all([createLedger({ rpc: r }).holdings(account), nearBalance(r, account)]);
      if (values.json) out(bigJson({ account, holdings: holdings.map((h) => ({ ...h, symbol: tokenById(h.tokenId)?.symbol ?? null })), near_yocto: near }));
      else {
        out(`ledger account ${account} inside intents.near`);
        if (!holdings.length) out("  holds nothing");
        for (const h of holdings) out(`  ${show(h.tokenId, h.amount).padEnd(28)} ${h.tokenId}`);
        out(`  NEAR for gas (the account itself, outside the ledger): ${formatAmount(near, 24)}`);
      }
      return 0;
    }
    case "check": {
      if (!arg1) throw new UsageError("check needs a file");
      const req = findSignRequest(await readFile(arg1, "utf8"));
      const at = values.at ? Date.parse(values.at) : now();
      const maxValid = Number(values["max-valid-s"] ?? 600);
      if (!Number.isFinite(at) || !Number.isFinite(maxValid) || maxValid <= 0) throw new UsageError("--at is an ISO time, --max-valid-s a number of seconds");
      const expires = req.expires_at ? Date.parse(req.expires_at) : at;
      const signature = values.signature ?? req.signature;
      try {
        if (!Number.isFinite(expires)) throw new IntentRefused("expires_at");
        const gives = (Array.isArray(req.gives) ? req.gives : []).map((g: any) => ({ tokenId: g.token_id ?? g.tokenId, amount: g.amount_raw ?? g.amount }));
        const receives = (Array.isArray(req.receives) ? req.receives : []).map((r: any) => ({ tokenId: r.token_id ?? r.tokenId, min: r.min_raw ?? r.min }));
        const c = checkIntent(req.message, { address: req.wallet ?? req.address, gives, receives, deadline: { notBefore: Math.max(at, expires), notAfter: at + maxValid * 1000 } });
        if (req.deadline !== undefined && req.deadline !== c.deadline) throw new IntentRefused("the stated deadline is not the message's");
        if (signature !== undefined) {
          const sig = Buffer.from(String(signature), "base64");
          if (sig.length !== 64 || !verifyIntentSignature(req.message, req.wallet ?? req.address, Uint8Array.from(sig))) throw new IntentRefused("the signature does not verify over the message bytes");
        }
        out(`OK: the message is exactly the stated exchange`);
        out(`  ledger account  ${c.signerId}`);
        out(`  gives           ${gives.map((g: any) => show(g.tokenId, g.amount)).join(" + ")}`);
        out(`  receives at least ${receives.map((r: any) => show(r.tokenId, r.min)).join(" + ")}`);
        out(`  valid until     ${c.deadline}`);
        out(`  intent hash     ${c.hash}`);
        if (signature !== undefined) out(`  signature       verifies for ${req.wallet ?? req.address}`);
        return 0;
      } catch (e) {
        if (!(e instanceof IntentRefused)) throw e;
        out(`REFUSED: ${e.reason}`);
        return 2;
      }
    }
    case "status": {
      if (values.deposit) {
        const s = await depositStatus(keyless(), values.deposit);
        out(values.json ? bigJson(s) : [`deposit ${s.depositAddress}: ${s.status ?? "unknown"}`, ...(s.amountOut ? [`  credited ${s.amountOut} raw`] : []), ...s.originTxs.map((h) => `  origin tx ${h}`)].join("\n"));
        return 0;
      }
      if (!arg1) throw new UsageError("status needs a NEAR transaction hash and --sender, or --deposit <address>");
      if (!values.sender) throw new UsageError("status needs --sender <account that sent the transaction>");
      const s = await settlementStatus(rpc(), arg1, values.sender);
      if (values.json) out(bigJson(s));
      else {
        out(`${s.hash}: ${!s.found ? "not found" : s.settled === true ? "settled" : s.settled === false ? `failed (${s.failure})` : "not final yet"}`);
        for (const e of s.executed) out(`  executed intent ${e.intentHash} signed by ${e.accountId}`);
        for (const m of s.moved) out(`  ${show(m.tokenId, m.amount).padEnd(28)} ${m.from.slice(0, 12)}... -> ${m.to.slice(0, 12)}...`);
        for (const w of s.withdrawn) out(`  withdrawn ${show(w.tokenId, w.amount)} from ${w.owner.slice(0, 12)}...`);
        out(`  ${s.explorer}`);
      }
      return s.settled === false ? 2 : 0;
    }
    case "deposit-addresses": {
      const account = accountOf(walletOf(arg1, "deposit-addresses <wallet>"));
      const key = env.ONECLICK_JWT?.trim();
      if (values.create) {
        confirmed(values, "create-deposit-addresses");
        if (!key) throw new UsageError("--create needs the 1Click partner key in ONECLICK_JWT");
      }
      if (!key) {
        out(values.json ? bigJson({ ledger_account: account, request: depositSetRequest(account) }) : [`ledger account ${account}`, `  the permanent set is made once with this 1Click request (POST /v0/quote, partner key):`, `  ${JSON.stringify(depositSetRequest(account))}`, `  set ONECLICK_JWT to list an existing set; add --create --confirm create-deposit-addresses to make it`].join("\n"));
        return 0;
      }
      const client = createOneClick({ fetch: deps.fetch, apiKey: key });
      if (!values.create) {
        const sets = await listDepositSets(client, account);
        if (!sets?.length) {
          out(sets === null ? "could not list the partner key's sets" : "no set for this account yet");
          return 2;
        }
        const s = sets[0]!;
        out(values.json ? bigJson({ ledger_account: account, ...s }) : [`permanent deposit addresses of ledger account ${account} (${s.addresses.length} networks)`, ...s.addresses.map((a) => `  ${a.blockchain.padEnd(10)} ${a.address}${a.memo ? "  (memo required)" : ""}`)].join("\n"));
        return 0;
      }
      const r = await ensureDepositSet({ client, account, create: true });
      if (!r.ok) {
        out(`no address set: ${r.why}`);
        return 2;
      }
      out(values.json ? bigJson({ ledger_account: account, ...r.set }) : [`permanent deposit addresses of ledger account ${account} (${r.set.source}, ${r.set.addresses.length} networks)`, ...r.set.addresses.map((a) => `  ${a.blockchain.padEnd(10)} ${a.address}${a.memo ? "  (memo required)" : ""}`)].join("\n"));
      return 0;
    }
    case "deposit-once": {
      const wallet = walletOf(arg1, "deposit-once <wallet>, the address that will send the USDC,");
      const account = accountOf(wallet);
      if (!values.usdc) throw new UsageError("deposit-once needs --usdc <amount>");
      confirmed(values, "commit-quote");
      const d = await oneTimeDeposit({ client: keyless(), tokenId: USDC_SOL, amount: parseAmount(values.usdc, 6), account, refundTo: wallet, now });
      out(values.json ? bigJson(d) : [`send exactly ${show(USDC_SOL, d.amountIn)} on Solana to ${d.depositAddress}`, `  before          ${d.deadline}`, `  credited to     ledger account ${account} (at least ${show(USDC_SOL, d.minAmountOut)})`, `  refunds go to   ${wallet}`].join("\n"));
      return 0;
    }
    case "withdraw": {
      const t = tokenBySymbol(values.coin ?? "");
      if (!t || t.chain !== "solana") throw new UsageError("--coin is a Solana coin of the token table");
      if (!values.amount) throw new UsageError("withdraw needs --amount <amount>");
      const to = walletOf(values.to, "--to");
      const keyFile = values["key-file"];
      if (values.confirm !== undefined) {
        confirmed(values, "send-withdrawal");
        if (!keyFile) throw new UsageError("--confirm send-withdrawal needs --key-file");
      }
      const key = keyFile ? (deps.loadKey ?? loadKeyFile)(keyFile) : null;
      const address = key ? key.signer.address : walletOf(values.address, "--address (or --key-file)");
      if (key && values.address && values.address !== key.signer.address) throw new UsageError("--address and the key file name different wallets");
      const r = rpc();
      const o = omni();
      const l = createLedger({ rpc: r });
      const plan = await planWithdraw({ ledger: l, omni: o, address, tokenId: t.tokenId, amount: parseAmount(values.amount, t.decimals), recipient: to, deadlineMs: now() + 180_000 });
      const sender = await senderShortfall({ omni: o, sender: plan.account, nativeFee: BigInt(plan.nativeFee) });
      const report: Record<string, unknown> = { ...plan, sender: { account: plan.account, ...sender } };
      if (key) {
        const signed = await signWithdraw(key.signer, plan);
        const sim = await l.simulate([signed]);
        report.simulation = sim.ok ? { ok: true } : { ok: false, stage: sim.stage, code: sim.code, message: sim.message };
        if (values.confirm === "send-withdrawal") {
          if (!sim.ok) throw new Error(`simulate_intents refused the withdrawal: ${sim.code}`);
          if (sender.short > 0n) throw new Error(`the sending account needs ${sender.short} more yoctoNEAR available on ${"omni.bridge.near"}`);
          report.sent = await sendExecuteIntents({ rpc: r, sender: key.signer, signed: [signed] });
        }
      }
      if (values.json) out(bigJson(report));
      else {
        out(`withdraw ${show(plan.tokenId, plan.amount)} from ledger account ${plan.account} to ${plan.recipient} on Solana (Omni bridge)`);
        out(`  held            ${show(plan.tokenId, plan.balance)}`);
        out(`  relayer fee     ${formatAmount(BigInt(plan.nativeFee), 24)} NEAR${plan.feeUsd !== null ? ` (about ${plan.feeUsd} USD)` : ""}, paid by the sending account`);
        out(`  sending account ${plan.account}: ${sender.registered ? "registered" : "not registered"} on omni.bridge.near, ${sender.short === 0n ? "enough storage balance" : `short ${formatAmount(sender.short, 24)} NEAR`}`);
        out(`  valid until     ${plan.deadline}`);
        out(`  intent hash     ${plan.hash}`);
        out(`  message to sign (raw_ed25519):`);
        out(`  ${plan.message}`);
        if (report.simulation) out(`  simulate_intents ${(report.simulation as { ok: boolean; code?: string }).ok ? "accepts it" : `refuses it: ${(report.simulation as { code?: string }).code}`}`);
        if (report.sent) out(`  sent            ${(report.sent as { hash: string }).hash}`);
      }
      return 0;
    }
    default:
      throw new UsageError(`unknown command ${command}`);
  }
}

const invoked = (() => {
  try {
    return process.argv[1] !== undefined && import.meta.url === pathToFileURL(realpathSync(process.argv[1])).href;
  } catch {
    return false;
  }
})();
if (invoked) {
  main(process.argv.slice(2)).then(
    (code) => {
      process.exitCode = code;
    },
    (e) => {
      if (e instanceof UsageError) {
        console.error(`${e.message}\n\n${USAGE}`);
        process.exitCode = 1;
      } else {
        console.error(e instanceof Error ? e.message : String(e));
        process.exitCode = 1;
      }
    },
  );
}
