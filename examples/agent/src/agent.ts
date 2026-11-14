import { createHash } from "node:crypto";
import { mkdir, readdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
  buildYeetPlan,
  DEFAULT_SLIPPAGE_BPS,
  findToken,
  formatUnits,
  MAX_PARTS,
  parseUnits,
  PlanQuoteError,
  PlanValidationError,
  type OneClickClient,
  type YeetPlan,
} from "@yeet/router";
import { USDC_DECIMALS, type LoadedPolicy } from "./policy.js";
import { parseTask, TaskError, toParts, type Task } from "./task.js";

export const RECEIPT_KIND = "yeet-agent-receipt";

/** Every rule the agent can refuse on. A refusal always names one of these. */
export type Rule =
  | "task.readable"
  | "task.split"
  | "allowedCoins"
  | "budget.perTaskUsdc"
  | "budget.perDayUsdc"
  | "maxSlippageBps"
  | "maxCostPct"
  | "router.validation";

export interface Check {
  rule: Rule;
  ok: boolean;
  /** What the policy allows. */
  limit: string;
  /** What the task or the quote asked for. */
  actual: string;
  message: string;
}

export interface QuoteLine {
  symbol: string;
  usdcIn: string;
  amountOut: string;
  minAmountOut: string;
  usdIn: string;
  usdOut: string;
  costPct: string;
  timeEstimate: number;
  correlationId: string;
  signature: string;
  quoteTimestamp: string;
}

export interface AgentReceipt {
  version: 1;
  kind: typeof RECEIPT_KIND;
  taskId: string;
  createdAt: string;
  /** UTC day the daily budget counts this task in. */
  day: string;
  /** "dry": real 1Click quotes, no deposit address, nothing moves. */
  mode: "dry";
  task: { text: string; buys: { symbol: string; usdc: string }[]; slippageBps: number | null };
  policy: LoadedPolicy;
  budget: {
    perTaskUsdc: string;
    perDayUsdc: string;
    taskUsdc: string;
    /** USDC of the tasks already approved this UTC day, read from the receipts in the same folder. */
    approvedTodayBeforeUsdc: string;
    approvedTodayAfterUsdc: string;
    remainingTodayAfterUsdc: string;
    /** How many earlier approved receipts of this day were counted. */
    countedReceipts: number;
  };
  /** approved: inside every rule. refused: broke at least one. error: 1Click gave no quote, so nothing was decided. */
  decision: "approved" | "refused" | "error";
  /** The rules the task broke, by name. Empty unless refused. */
  brokenRules: Rule[];
  checks: Check[];
  planId: string | null;
  quotes: QuoteLine[];
  /** The router's plan, as built. Null when the task was refused before any quote was asked for. */
  plan: YeetPlan | null;
  /** The agent holds no key. These stay false and 0 on every receipt it writes. */
  execution: { fundsMoved: false; depositAddresses: 0 };
  error: string | null;
}

export interface AgentDeps {
  client: OneClickClient;
  policy: LoadedPolicy;
  /** Folder the receipts are written to. It is also the record the daily budget is read from. */
  receiptsDir: string;
  now?: () => Date;
}

export interface AgentResult {
  receipt: AgentReceipt;
  /** Where the receipt was written. */
  file: string;
}

export class LedgerError extends Error {
  override readonly name = "LedgerError";
}

const u = (v: bigint) => formatUnits(v, USDC_DECIMALS);
const toUnits = (v: string) => parseUnits(v, USDC_DECIMALS);

/**
 * USDC already approved on `day`, read from the receipts in `dir`. A file there that is not a readable receipt
 * stops the agent: it will not approve spending against a record it cannot add up.
 */
export async function approvedOn(dir: string, day: string): Promise<{ total: bigint; count: number }> {
  let names: string[];
  try {
    names = await readdir(dir);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === "ENOENT") return { total: 0n, count: 0 };
    throw e;
  }
  let total = 0n;
  let count = 0;
  for (const name of names.filter((n) => n.endsWith(".json")).sort()) {
    let r: Partial<AgentReceipt>;
    try {
      r = JSON.parse(await readFile(join(dir, name), "utf8")) as Partial<AgentReceipt>;
      if (r.kind !== RECEIPT_KIND || typeof r.day !== "string" || typeof r.decision !== "string") throw new Error("not an agent receipt");
      if (r.decision === "approved" && r.day === day) {
        total += toUnits(r.budget!.taskUsdc);
        count += 1;
      }
    } catch (e) {
      throw new LedgerError(`${join(dir, name)}: ${(e as Error).message}. The daily budget is read from this folder; fix or move the file.`);
    }
  }
  return { total, count };
}

/** (USD in - USD out) / USD in, in percent. */
export function costPct(usdIn: string, usdOut: string): number {
  const i = Number(usdIn);
  const o = Number(usdOut);
  if (!Number.isFinite(i) || !Number.isFinite(o) || i <= 0) return Number.POSITIVE_INFINITY;
  return ((i - o) / i) * 100;
}

/** Slippage a quote allows, in whole basis points: how far minAmountOut sits below amountOut. 1Click rounds minAmountOut down to a whole unit, so a fraction of a basis point is dropped. */
export function quotedSlippageBps(amountOut: string, minAmountOut: string): number {
  const out = BigInt(amountOut);
  const min = BigInt(minAmountOut);
  if (out <= 0n) return Number.POSITIVE_INFINITY;
  if (min >= out) return 0;
  return Number(((out - min) * 10_000n) / out);
}

const pct = (n: number) => (Number.isFinite(n) ? n.toFixed(4) : "unknown");

/**
 * One task, start to finish: read it, check it against the policy and today's receipts, ask 1Click for dry quotes,
 * check the quotes, and write one receipt. Rules that need no quote are checked first; a task that breaks one
 * never reaches the network. Every quote is `dry: true`: no deposit address is created and nothing moves.
 */
export async function runTask(taskText: string, deps: AgentDeps): Promise<AgentResult> {
  const { policy, client, receiptsDir } = deps;
  const rules = policy.rules;
  const now = (deps.now ?? (() => new Date()))();
  const createdAt = now.toISOString();
  const day = createdAt.slice(0, 10);
  const perTask = toUnits(rules.budget.perTaskUsdc);
  const perDay = toUnits(rules.budget.perDayUsdc);
  const before = await approvedOn(receiptsDir, day);

  const checks: Check[] = [];
  const check = (rule: Rule, ok: boolean, limit: string, actual: string, message: string) => checks.push({ rule, ok, limit, actual, message });

  let task: Task = { text: taskText, buys: [] };
  let readable = true;
  try {
    task = parseTask(taskText);
    check("task.readable", true, "a buy task in plain words", "read", "task read");
  } catch (e) {
    if (!(e instanceof TaskError)) throw e;
    readable = false;
    check("task.readable", false, "a buy task in plain words", "unreadable", e.message);
  }

  const total = task.buys.reduce((a, b) => a + b.usdc, 0n);
  const slippageBps = task.slippageBps ?? Math.min(DEFAULT_SLIPPAGE_BPS, rules.maxSlippageBps);
  let parts: number[] | null = null;

  if (readable) {
    const allowed = new Set(rules.allowedCoins.map((s) => findToken(s, "solana")!.symbol));
    const named = task.buys.map((b) => findToken(b.symbol, "solana")?.symbol ?? b.symbol);
    const outside = [...new Set(named.filter((s) => !allowed.has(s)))];
    check(
      "allowedCoins",
      outside.length === 0,
      [...allowed].join(", "),
      [...new Set(named)].join(", "),
      outside.length ? `${outside.join(", ")} ${outside.length > 1 ? "are" : "is"} not in allowedCoins` : "every coin is allowed",
    );
    check(
      "budget.perTaskUsdc",
      total <= perTask,
      u(perTask),
      u(total),
      total <= perTask ? "inside the budget for one task" : `the task spends ${u(total)} USDC; one task may spend ${u(perTask)}`,
    );
    const left = perDay - before.total;
    check(
      "budget.perDayUsdc",
      total <= left,
      u(perDay),
      u(before.total + total),
      total <= left
        ? "inside the budget for the day"
        : `${u(before.total)} USDC is already approved today; this task would make it ${u(before.total + total)} of ${u(perDay)}`,
    );
    check(
      "maxSlippageBps",
      slippageBps <= rules.maxSlippageBps,
      String(rules.maxSlippageBps),
      String(slippageBps),
      slippageBps <= rules.maxSlippageBps ? "slippage asked for is inside the ceiling" : `the task asks for ${slippageBps} bps of slippage; the ceiling is ${rules.maxSlippageBps}`,
    );
    parts = toParts(task.buys.map((b) => b.usdc), MAX_PARTS);
    check(
      "task.split",
      parts !== null,
      `amounts in a whole ratio of at most ${MAX_PARTS} parts a coin`,
      task.buys.map((b) => u(b.usdc)).join(" : "),
      parts ? `split ${parts.join(" : ")}` : `the router splits a basket by whole parts up to ${MAX_PARTS}; these amounts do not reduce to that`,
    );
  }

  let plan: YeetPlan | null = null;
  let quotes: QuoteLine[] = [];
  let error: string | null = null;

  if (checks.every((c) => c.ok) && parts) {
    try {
      plan = await buildYeetPlan(
        {
          amountUsdc: u(total),
          legs: task.buys.map((b, i) => ({ symbol: b.symbol, parts: parts![i]! })),
          recipientSol: rules.wallet.solana,
          fundingChain: rules.fundingChain,
          ...(rules.fundingChain === "solana" ? { refundSol: rules.wallet.solana } : { refundBase: rules.wallet.base }),
          slippageBps,
          dry: true,
        },
        { client, now: () => now },
      );
    } catch (e) {
      if (e instanceof PlanValidationError) check("router.validation", false, "a request the router accepts", e.field, e.message);
      else if (e instanceof PlanQuoteError) error = e.message;
      else throw e;
    }
  }

  if (plan) {
    quotes = plan.legs.map((l) => ({
      symbol: l.symbol,
      usdcIn: l.amountInFormatted,
      amountOut: l.amountOutFormatted,
      minAmountOut: l.minAmountOutFormatted,
      usdIn: l.amountInUsd,
      usdOut: l.amountOutUsd,
      costPct: pct(costPct(l.amountInUsd, l.amountOutUsd)),
      timeEstimate: l.timeEstimate,
      correlationId: l.correlationId,
      signature: l.signature,
      quoteTimestamp: l.quoteTimestamp,
    }));
    // The whole task and each coin on its own must be inside the cost ceiling.
    const costs = [
      ...plan.legs.map((l) => ({ name: l.symbol, cost: costPct(l.amountInUsd, l.amountOutUsd) })),
      { name: "the task", cost: costPct(plan.totals.amountInUsd, plan.totals.amountOutUsd) },
    ];
    const worst = costs.reduce((a, b) => (b.cost > a.cost ? b : a));
    const over = costs.filter((c) => !(c.cost <= rules.maxCostPct));
    check(
      "maxCostPct",
      over.length === 0,
      String(rules.maxCostPct),
      pct(worst.cost),
      over.length ? over.map((c) => `${c.name} costs ${pct(c.cost)}%`).join("; ") + `; the ceiling is ${rules.maxCostPct}%` : `highest cost ${pct(worst.cost)}% (${worst.name})`,
    );
    const slips = plan.legs.map((l) => ({ name: l.symbol, bps: quotedSlippageBps(l.amountOut, l.minAmountOut) }));
    const widest = slips.reduce((a, b) => (b.bps > a.bps ? b : a));
    const wide = slips.filter((s) => !(s.bps <= rules.maxSlippageBps));
    check(
      "maxSlippageBps",
      wide.length === 0,
      String(rules.maxSlippageBps),
      String(widest.bps),
      wide.length ? wide.map((s) => `the ${s.name} quote allows ${s.bps} bps`).join("; ") + `; the ceiling is ${rules.maxSlippageBps}` : `widest quote allows ${widest.bps} bps (${widest.name})`,
    );
  }

  const brokenRules = [...new Set(checks.filter((c) => !c.ok).map((c) => c.rule))];
  const decision: AgentReceipt["decision"] = brokenRules.length ? "refused" : plan ? "approved" : "error";
  const after = decision === "approved" ? before.total + total : before.total;
  const taskId = "task_" + createHash("sha256").update(`${policy.sha256}\n${createdAt}\n${taskText}`).digest("hex").slice(0, 16);

  const receipt: AgentReceipt = {
    version: 1,
    kind: RECEIPT_KIND,
    taskId,
    createdAt,
    day,
    mode: "dry",
    task: { text: taskText, buys: task.buys.map((b) => ({ symbol: b.symbol, usdc: u(b.usdc) })), slippageBps: readable ? slippageBps : null },
    policy,
    budget: {
      perTaskUsdc: u(perTask),
      perDayUsdc: u(perDay),
      taskUsdc: u(total),
      approvedTodayBeforeUsdc: u(before.total),
      approvedTodayAfterUsdc: u(after),
      remainingTodayAfterUsdc: u(perDay - after),
      countedReceipts: before.count,
    },
    decision,
    brokenRules,
    checks,
    planId: plan?.id ?? null,
    quotes,
    plan,
    execution: { fundsMoved: false, depositAddresses: 0 },
    error,
  };

  await mkdir(receiptsDir, { recursive: true });
  const file = join(receiptsDir, `${createdAt.replace(/[-:.]/g, "")}-${taskId}.json`);
  // "wx": a receipt is written once and never overwritten.
  await writeFile(file, JSON.stringify(receipt, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
  return { receipt, file };
}

/** One line a person can read: the decision, the money, and the rule broken if any. */
export function summarize(r: AgentReceipt): string {
  const head = `${r.decision.toUpperCase().padEnd(8)} ${JSON.stringify(r.task.text)}`;
  if (r.decision === "approved") {
    const legs = r.quotes.map((q) => `${q.usdcIn} USDC -> ${q.amountOut} ${q.symbol} (cost ${Number(q.costPct).toFixed(2)}%)`).join(", ");
    return `${head}\n         ${legs}\n         plan ${r.planId}; approved today ${r.budget.approvedTodayAfterUsdc} of ${r.budget.perDayUsdc} USDC`;
  }
  if (r.decision === "refused") {
    return `${head}\n` + r.checks.filter((c) => !c.ok).map((c) => `         rule ${c.rule}: ${c.message}`).join("\n");
  }
  return `${head}\n         no quote: ${r.error}`;
}
