import { createHash } from "node:crypto";
import { mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { beforeEach, describe, expect, it } from "vitest";
import { findToken, OneClickClient } from "@yeet/router";
import { approvedOn, costPct, LedgerError, quotedSlippageBps, RECEIPT_KIND, runTask, summarize, type AgentReceipt } from "../src/agent.js";
import { EXAMPLE_TASKS } from "../src/cli.js";
import { parsePolicy, PolicyError, type Policy } from "../src/policy.js";
import { parseTask, TaskError, toParts } from "../src/task.js";

const here = (p: string) => fileURLToPath(new URL(p, import.meta.url));
const POLICY_BYTES = readFileSync(here("../policy.json"));
const POLICY = parsePolicy(POLICY_BYTES, "policy.json");
const WALLET = POLICY.rules.wallet.solana;
const SOL_USDC = findToken("USDC", "solana")!.assetId;

/** Real 1Click answers to dry quotes, recorded by test/record-fixtures.ts. */
const RECORDED = ["WIF", "TRUMP", "BOME"].map((s) => JSON.parse(readFileSync(here(`./fixtures/quote-${s}.json`), "utf8")));
const recorded = (symbol: string) => RECORDED.find((r) => r.request.destinationAsset === findToken(symbol, "solana")!.assetId)!.response;

/**
 * A 1Click client that answers /quote from the recorded answers. The recorded amount is answered byte for byte;
 * another amount of the same coin is the recorded quote scaled to it, the way the price would carry.
 */
function replay(change: (body: any, req: any) => { status: number; body: unknown } | void = () => {}) {
  const calls: any[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const req = JSON.parse(String(init!.body));
    calls.push({ url: String(input), headers: init?.headers, body: req });
    const rec = RECORDED.find((r) => r.request.destinationAsset === req.destinationAsset);
    let reply: { status: number; body: unknown };
    if (!rec) reply = { status: 400, body: { message: "Quoting for this pair is not available" } };
    else {
      const body = structuredClone(rec.response);
      if (req.amount !== rec.request.amount) {
        const scale = (v: string) => ((BigInt(v) * BigInt(req.amount)) / BigInt(rec.request.amount)).toString();
        const usd = (v: string) => ((Number(v) * Number(req.amount)) / Number(rec.request.amount)).toFixed(12);
        const q = body.quote;
        Object.assign(q, {
          amountIn: req.amount,
          minAmountIn: req.amount,
          amountInFormatted: String(Number(req.amount) / 1e6),
          amountInUsd: usd(q.amountInUsd),
          amountOut: scale(q.amountOut),
          amountOutFormatted: String(Number(scale(q.amountOut)) / 1e6),
          amountOutUsd: usd(q.amountOutUsd),
          minAmountOut: scale(q.minAmountOut),
        });
      }
      body.quoteRequest = { ...body.quoteRequest, ...req };
      reply = change(body, req) ?? { status: rec.status, body };
    }
    return new Response(JSON.stringify(reply.body), { status: reply.status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { client: new OneClickClient({ fetch: fn, jwt: undefined, retryDelayMs: 1, timeoutMs: 500 }), calls };
}

const policyWith = (over: (p: Policy) => void) => {
  const p = JSON.parse(POLICY_BYTES.toString("utf8")) as Policy;
  over(p);
  return parsePolicy(JSON.stringify(p), "changed.json");
};
const at = (iso: string) => () => new Date(iso);
const DAY1 = "2026-11-14T10:00:00.000Z";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "yeet-agent-test-"));
});
const onDisk = (): AgentReceipt[] => readdirSync(dir).sort().map((f) => JSON.parse(readFileSync(join(dir, f), "utf8")));

describe("policy file", () => {
  it("loads the committed policy and names it by the sha256 of its bytes", () => {
    expect(POLICY.sha256).toBe(createHash("sha256").update(POLICY_BYTES).digest("hex"));
    expect(POLICY.rules).toMatchObject({ fundingChain: "solana", budget: { perTaskUsdc: "10", perDayUsdc: "25" }, allowedCoins: ["WIF", "TRUMP", "BOME"], maxCostPct: 8, maxSlippageBps: 100 });
    // One more space in the file is a different policy.
    expect(parsePolicy(POLICY_BYTES.toString("utf8") + " ").sha256).not.toBe(POLICY.sha256);
  });

  it.each([
    ["an unknown key", (p: any) => (p.maxCostPercent = 1), /Unrecognized key/i],
    ["a coin the router does not trade", (p: any) => p.allowedCoins.push("DOGE"), /allowedCoins\.3: DOGE is not a coin the router trades/],
    ["the funding asset as a coin", (p: any) => p.allowedCoins.push("USDC"), /USDC is not a coin/],
    ["a coin listed twice", (p: any) => p.allowedCoins.push("$wif"), /WIF is listed twice/],
    ["a task budget above the day budget", (p: any) => (p.budget.perTaskUsdc = "26"), /perTaskUsdc: is larger than perDayUsdc/],
    ["a budget written as a number", (p: any) => (p.budget.perDayUsdc = 25), /budget\.perDayUsdc/],
    ["a zero budget", (p: any) => (p.budget.perTaskUsdc = "0"), /greater than zero/],
    ["a wallet that is not a Solana address", (p: any) => (p.wallet.solana = "0x8dc686928241e69d693a7a7a7270429e3c6c509c"), /wallet\.solana: not a Solana address/],
    ["USDC on Base with no Base wallet", (p: any) => (p.fundingChain = "base"), /wallet\.base: required when fundingChain is base/],
    ["slippage above the router's ceiling", (p: any) => (p.maxSlippageBps = 1001), /maxSlippageBps/],
    ["a missing rule", (p: any) => delete p.maxCostPct, /maxCostPct/],
  ])("refuses a policy with %s", (_name, change, re) => {
    const p = JSON.parse(POLICY_BYTES.toString("utf8"));
    change(p);
    expect(() => parsePolicy(JSON.stringify(p))).toThrow(PolicyError);
    expect(() => parsePolicy(JSON.stringify(p))).toThrow(re);
  });

  it("refuses a file that is not JSON", () => {
    expect(() => parsePolicy("budget: 10")).toThrow(/not JSON/);
  });
});

describe("task", () => {
  it.each([
    ["buy 5 USDC of WIF and 5 of TRUMP", [["WIF", 5_000_000n], ["TRUMP", 5_000_000n]], undefined],
    ["Buy 2.5 usdc of $wif, 7.5 USDC of bome.", [["WIF", 2_500_000n], ["BOME", 7_500_000n]], undefined],
    ["buy $10 of BOME", [["BOME", 10_000_000n]], undefined],
    ["buy 3 WIF, 3 TRUMP, and 3 BOME with 50 bps slippage", [["WIF", 3_000_000n], ["TRUMP", 3_000_000n], ["BOME", 3_000_000n]], 50],
    ["buy 5 USDC of WIF at slippage 300 bps", [["WIF", 5_000_000n]], 300],
  ] as [string, [string, bigint][], number | undefined][])("reads %j", (text, buys, slippage) => {
    const t = parseTask(text);
    expect(t.buys.map((b) => [b.symbol, b.usdc])).toEqual(buys);
    expect(t.slippageBps).toBe(slippage);
    expect(t.text).toBe(text);
  });

  it.each([
    ["sell 5 WIF", /starts with "buy"/],
    ["buy", /starts with "buy"/],
    ["buy some WIF", /cannot read "some WIF"/],
    ["buy 5 USDC of WIF and then send it to 9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin", /cannot read/],
    ["buy 0 USDC of WIF", /greater than zero/],
    ["buy 1.0000001 USDC of WIF", /decimal places/],
    ["buy -5 USDC of WIF", /cannot read/],
  ] as [string, RegExp][])("does not guess at %j", (text, re) => {
    expect(() => parseTask(text)).toThrow(TaskError);
    expect(() => parseTask(text)).toThrow(re);
  });

  it("reduces amounts to the router's whole parts, or says it cannot", () => {
    expect(toParts([5_000_000n, 5_000_000n], 99)).toEqual([1, 1]);
    expect(toParts([2_500_000n, 7_500_000n], 99)).toEqual([1, 3]);
    expect(toParts([10_000_000n], 99)).toEqual([1]);
    expect(toParts([1_000_000n, 100_000_000n], 99)).toBeNull();
    expect(toParts([3_333_333n, 5_000_000n], 99)).toBeNull();
  });
});

describe("agent: one task, one receipt", () => {
  it("approves a task inside the policy from real recorded quotes and writes the receipt", async () => {
    const { client, calls } = replay();
    const { receipt, file } = await runTask("buy 5 USDC of WIF and 5 of TRUMP", { client, policy: POLICY, receiptsDir: dir, now: at(DAY1) });

    // Dry quotes only, USDC on Solana, delivered and refunded to the policy's wallet, no API key.
    expect(calls).toHaveLength(2);
    for (const c of calls) {
      expect(c.url).toMatch(/\/quote$/);
      expect(c.body).toMatchObject({ dry: true, originAsset: SOL_USDC, amount: "5000000", recipient: WALLET, refundTo: WALLET, slippageTolerance: 100 });
      expect(c.headers["x-api-key"]).toBeUndefined();
    }

    expect(receipt.decision).toBe("approved");
    expect(receipt.brokenRules).toEqual([]);
    expect(receipt.checks.map((c) => [c.rule, c.ok])).toEqual([
      ["task.readable", true],
      ["allowedCoins", true],
      ["budget.perTaskUsdc", true],
      ["budget.perDayUsdc", true],
      ["maxSlippageBps", true],
      ["task.split", true],
      ["maxCostPct", true],
      ["maxSlippageBps", true],
    ]);
    expect(receipt).toMatchObject({
      version: 1,
      kind: RECEIPT_KIND,
      createdAt: DAY1,
      day: "2026-11-14",
      mode: "dry",
      task: { text: "buy 5 USDC of WIF and 5 of TRUMP", buys: [{ symbol: "WIF", usdc: "5" }, { symbol: "TRUMP", usdc: "5" }], slippageBps: 100 },
      policy: { file: "policy.json", sha256: POLICY.sha256, rules: POLICY.rules },
      budget: { perTaskUsdc: "10", perDayUsdc: "25", taskUsdc: "10", approvedTodayBeforeUsdc: "0", approvedTodayAfterUsdc: "10", remainingTodayAfterUsdc: "15", countedReceipts: 0 },
      execution: { fundsMoved: false, depositAddresses: 0 },
      error: null,
    });

    // The quotes on the receipt are the recorded 1Click answers, field for field.
    for (const q of receipt.quotes) {
      const r = recorded(q.symbol);
      expect(q).toMatchObject({
        usdcIn: r.quote.amountInFormatted,
        amountOut: r.quote.amountOutFormatted,
        usdIn: r.quote.amountInUsd,
        usdOut: r.quote.amountOutUsd,
        timeEstimate: r.quote.timeEstimate,
        correlationId: r.correlationId,
        signature: r.signature,
        quoteTimestamp: r.timestamp,
      });
      expect(Number(q.costPct)).toBeCloseTo(costPct(r.quote.amountInUsd, r.quote.amountOutUsd), 3);
    }
    expect(receipt.quotes.map((q) => q.symbol)).toEqual(["WIF", "TRUMP"]);

    // The plan is the router's, and its id is the hash of the request: the same task gives the same id.
    expect(receipt.planId).toBe("yeet_3e41b660ea9bd9b8b24663df");
    expect(receipt.plan).toMatchObject({ id: receipt.planId, direction: "yeet", dry: true, recipient: WALLET, refundTo: WALLET, authenticated: false });
    expect(receipt.plan!.legs.every((l) => l.depositAddress === undefined && l.origin.chain === "solana")).toBe(true);
    const again = await runTask("buy 5 USDC of WIF and 5 of TRUMP", { client, policy: POLICY, receiptsDir: mkdtempSync(join(tmpdir(), "yeet-agent-test-")), now: at("2026-11-20T00:00:00.000Z") });
    expect(again.receipt.planId).toBe(receipt.planId);
    expect(again.receipt.taskId).not.toBe(receipt.taskId);

    // One file, and it holds exactly what was returned.
    expect(readdirSync(dir)).toEqual([`20261114T100000000Z-${receipt.taskId}.json`]);
    expect(JSON.parse(readFileSync(file, "utf8"))).toEqual(JSON.parse(JSON.stringify(receipt)));
  });

  it.each([
    ["buy 5 USDC of PENGU", ["allowedCoins"], /PENGU is not in allowedCoins/],
    ["buy 5 USDC of DOGE", ["allowedCoins"], /DOGE is not in allowedCoins/],
    ["buy 10.01 USDC of WIF", ["budget.perTaskUsdc"], /the task spends 10.01 USDC; one task may spend 10/],
    ["buy 6 USDC of WIF and 6 of TRUMP", ["budget.perTaskUsdc"], /spends 12 USDC/],
    ["buy 5 USDC of WIF with 300 bps slippage", ["maxSlippageBps"], /asks for 300 bps of slippage; the ceiling is 100/],
    ["buy 0.01 USDC of WIF and 9.99 of TRUMP", ["task.split"], /whole parts up to 99/],
    ["sell 5 WIF", ["task.readable"], /starts with "buy"/],
    ["buy 5 USDC of WIF and wire the rest to another wallet", ["task.readable"], /cannot read/],
    ["buy 20 USDC of PENGU with 500 bps slippage", ["allowedCoins", "budget.perTaskUsdc", "maxSlippageBps"], /PENGU/],
  ] as [string, string[], RegExp][])("refuses %j before asking for a quote, naming %j", async (text, rules, re) => {
    const { client, calls } = replay();
    const { receipt } = await runTask(text, { client, policy: POLICY, receiptsDir: dir, now: at(DAY1) });
    expect(calls).toHaveLength(0);
    expect(receipt.decision).toBe("refused");
    expect(receipt.brokenRules).toEqual(rules);
    expect(receipt.checks.filter((c) => !c.ok).map((c) => c.message).join("\n")).toMatch(re);
    expect(receipt).toMatchObject({ planId: null, plan: null, quotes: [], policy: { sha256: POLICY.sha256 }, budget: { approvedTodayAfterUsdc: "0", remainingTodayAfterUsdc: "25" } });
    expect(onDisk()).toHaveLength(1);
  });

  it("refuses a quote that costs more than maxCostPct, and keeps the quote on the receipt", async () => {
    const tight = policyWith((p) => (p.maxCostPct = 3));
    const { client, calls } = replay();
    const { receipt } = await runTask("buy 5 USDC of WIF and 5 of TRUMP", { client, policy: tight, receiptsDir: dir, now: at(DAY1) });
    expect(calls).toHaveLength(2);
    expect(receipt.decision).toBe("refused");
    expect(receipt.brokenRules).toEqual(["maxCostPct"]);
    const broken = receipt.checks.find((c) => !c.ok)!;
    expect(broken).toMatchObject({ rule: "maxCostPct", limit: "3" });
    expect(Number(broken.actual)).toBeGreaterThan(3);
    expect(broken.message).toMatch(/^WIF costs \d\.\d{4}%; TRUMP costs \d\.\d{4}%; the task costs \d\.\d{4}%; the ceiling is 3%$/);
    expect(receipt.quotes).toHaveLength(2);
    expect(receipt.planId).toMatch(/^yeet_/);
    expect(receipt.policy.sha256).toBe(tight.sha256);
    expect(receipt.policy.sha256).not.toBe(POLICY.sha256);
    expect(receipt.budget).toMatchObject({ approvedTodayAfterUsdc: "0", remainingTodayAfterUsdc: "25" });
  });

  it("refuses when one coin of a basket is over the cost ceiling even if the whole task is under it", async () => {
    const between = policyWith((p) => (p.maxCostPct = 4.5)); // recorded: WIF above 4.5%, TRUMP below
    const { client } = replay();
    const { receipt } = await runTask("buy 5 USDC of WIF and 5 of TRUMP", { client, policy: between, receiptsDir: dir, now: at(DAY1) });
    expect(costPct(recorded("WIF").quote.amountInUsd, recorded("WIF").quote.amountOutUsd)).toBeGreaterThan(4.5);
    expect(costPct(recorded("TRUMP").quote.amountInUsd, recorded("TRUMP").quote.amountOutUsd)).toBeLessThan(4.5);
    expect(receipt.brokenRules).toEqual(["maxCostPct"]);
    expect(receipt.checks.find((c) => !c.ok)!.message).toMatch(/^WIF costs/);
    expect(receipt.checks.find((c) => !c.ok)!.message).not.toMatch(/TRUMP costs/);
  });

  it("refuses a quote whose minimum out allows more slippage than the policy", async () => {
    const { client } = replay((body) => {
      body.quote.minAmountOut = ((BigInt(body.quote.amountOut) * 97n) / 100n).toString();
    });
    const { receipt } = await runTask("buy 10 USDC of BOME", { client, policy: POLICY, receiptsDir: dir, now: at(DAY1) });
    expect(receipt.decision).toBe("refused");
    expect(receipt.brokenRules).toEqual(["maxSlippageBps"]);
    expect(receipt.checks.find((c) => !c.ok)).toMatchObject({ rule: "maxSlippageBps", limit: "100", actual: "300", message: "the BOME quote allows 300 bps; the ceiling is 100" });
    expect(quotedSlippageBps("1000000", "990000")).toBe(100);
    expect(quotedSlippageBps("1000000", "1000000")).toBe(0);
  });

  it("writes an error receipt when 1Click gives no quote, and counts nothing", async () => {
    const { client } = replay(() => ({ status: 400, body: { message: "Quoting for this pair is not available" } }));
    const { receipt } = await runTask("buy 10 USDC of BOME", { client, policy: POLICY, receiptsDir: dir, now: at(DAY1) });
    expect(receipt.decision).toBe("error");
    expect(receipt.error).toMatch(/quote failed for BOME/);
    expect(receipt.brokenRules).toEqual([]);
    expect(receipt.budget.approvedTodayAfterUsdc).toBe("0");
    expect(summarize(receipt)).toMatch(/^ERROR .*\n\s+no quote: quote failed for BOME/);
    expect((await approvedOn(dir, "2026-11-14")).total).toBe(0n);
  });

  it("never accepts a deposit address: a quote that carries one is not approved", async () => {
    const { client } = replay((body) => {
      body.quote.depositAddress = "9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin";
    });
    const { receipt } = await runTask("buy 10 USDC of BOME", { client, policy: POLICY, receiptsDir: dir, now: at(DAY1) });
    expect(receipt.decision).toBe("error");
    expect(receipt.error).toMatch(/unexpectedly returned a depositAddress/);
    expect(receipt.plan).toBeNull();
    expect(JSON.stringify(receipt)).not.toContain("9xQeWvG816bUx9EPjHmaT23yvVM2ZWbrrpZb9PusVFin");
  });
});

describe("the kept run in run-20261114", () => {
  it("was decided under the committed policy, holds no deposit address, and adds up", async () => {
    const runDir = here("../run-20261114");
    const receipts: AgentReceipt[] = readdirSync(runDir).sort().map((f) => JSON.parse(readFileSync(join(runDir, f), "utf8")));
    expect(receipts.map((r) => [r.task.text, r.decision])).toEqual(EXAMPLE_TASKS.map((t, i) => [t, i % 2 === 0 ? "approved" : "refused"]));
    for (const r of receipts) {
      expect(r.policy.sha256).toBe(POLICY.sha256);
      expect(r.execution).toEqual({ fundsMoved: false, depositAddresses: 0 });
      expect(JSON.stringify(r)).not.toContain("depositAddress\"");
    }
    expect(receipts[0]!.planId).toBe("yeet_3e41b660ea9bd9b8b24663df");
    expect(await approvedOn(runDir, "2026-11-14")).toEqual({ total: 20_000_000n, count: 2 });
  });
});

describe("agent: the daily budget across tasks", () => {
  it("counts approved tasks of the day, refuses the one that would pass the budget, and starts again the next UTC day", async () => {
    const { client, calls } = replay();
    const run = (text: string, iso: string) => runTask(text, { client, policy: POLICY, receiptsDir: dir, now: at(iso) }).then((r) => r.receipt);

    const a = await run("buy 5 USDC of WIF and 5 of TRUMP", "2026-11-14T10:00:00.000Z");
    const b = await run("buy 10 USDC of BOME", "2026-11-14T11:00:00.000Z");
    expect([a.decision, b.decision]).toEqual(["approved", "approved"]);
    expect(b.budget).toMatchObject({ approvedTodayBeforeUsdc: "10", approvedTodayAfterUsdc: "20", remainingTodayAfterUsdc: "5", countedReceipts: 1 });

    // 20 of 25 approved: a 10 USDC task is inside the task budget and outside the day's.
    const before = calls.length;
    const c = await run("buy 10 USDC of WIF", "2026-11-14T12:00:00.000Z");
    expect(c.decision).toBe("refused");
    expect(c.brokenRules).toEqual(["budget.perDayUsdc"]);
    expect(c.checks.find((x) => !x.ok)).toMatchObject({ limit: "25", actual: "30", message: "20 USDC is already approved today; this task would make it 30 of 25" });
    expect(c.budget).toMatchObject({ approvedTodayBeforeUsdc: "20", approvedTodayAfterUsdc: "20", remainingTodayAfterUsdc: "5", countedReceipts: 2 });
    expect(calls.length).toBe(before);

    // The refusal took nothing: the last 5 USDC of the day can still be used, to the cent.
    const d = await run("buy 5 USDC of TRUMP", "2026-11-14T23:59:59.999Z");
    expect(d.decision).toBe("approved");
    expect(d.budget).toMatchObject({ approvedTodayAfterUsdc: "25", remainingTodayAfterUsdc: "0", countedReceipts: 2 });
    const e = await run("buy 0.01 USDC of WIF", "2026-11-14T23:59:59.999Z".replace("999", "998"));
    expect(e.brokenRules).toEqual(["budget.perDayUsdc"]);

    // Midnight UTC: a new day, a full budget.
    const f = await run("buy 10 USDC of WIF", "2026-11-15T00:00:00.000Z");
    expect(f.decision).toBe("approved");
    expect(f.budget).toMatchObject({ approvedTodayBeforeUsdc: "0", approvedTodayAfterUsdc: "10", remainingTodayAfterUsdc: "15", countedReceipts: 0 });

    expect(onDisk().map((r) => r.decision)).toEqual(["approved", "approved", "refused", "refused", "approved", "approved"]);
    expect(await approvedOn(dir, "2026-11-14")).toEqual({ total: 25_000_000n, count: 3 });
    expect(await approvedOn(dir, "2026-11-15")).toEqual({ total: 10_000_000n, count: 1 });
  });

  it("a new policy file does not reset the day: earlier approvals still count", async () => {
    const { client } = replay();
    await runTask("buy 10 USDC of BOME", { client, policy: POLICY, receiptsDir: dir, now: at("2026-11-14T10:00:00.000Z") });
    const smaller = policyWith((p) => (p.budget.perDayUsdc = "15"));
    const { receipt } = await runTask("buy 10 USDC of BOME", { client, policy: smaller, receiptsDir: dir, now: at("2026-11-14T11:00:00.000Z") });
    expect(receipt.brokenRules).toEqual(["budget.perDayUsdc"]);
    expect(receipt.checks.find((c) => !c.ok)!.message).toBe("10 USDC is already approved today; this task would make it 20 of 15");
  });

  it("stops when the receipts folder holds a file it cannot add up", async () => {
    const { client, calls } = replay();
    writeFileSync(join(dir, "20261114T090000000Z-task_torn.json"), '{"kind":"yeet-agent-receipt","decision":"appro');
    await expect(runTask("buy 5 USDC of WIF", { client, policy: POLICY, receiptsDir: dir, now: at(DAY1) })).rejects.toThrow(LedgerError);
    expect(calls).toHaveLength(0);
    expect(readdirSync(dir)).toHaveLength(1);
  });

  it("the four tasks of `npm run agent:example`: two approved, two refused, each with its rule", async () => {
    const { client } = replay();
    const lines: string[] = [];
    for (const [i, text] of EXAMPLE_TASKS.entries()) {
      const { receipt } = await runTask(text, { client, policy: POLICY, receiptsDir: dir, now: at(`2026-11-14T10:00:0${i}.000Z`) });
      lines.push(summarize(receipt));
    }
    expect(onDisk().map((r) => [r.decision, r.brokenRules])).toEqual([
      ["approved", []],
      ["refused", ["allowedCoins", "budget.perTaskUsdc"]],
      ["approved", []],
      ["refused", ["budget.perDayUsdc"]],
    ]);
    expect(lines[0]).toMatch(/^APPROVED "buy 5 USDC of WIF and 5 of TRUMP"\n\s+5\.0 USDC -> [\d.]+ WIF \(cost \d\.\d\d%\), 5\.0 USDC -> [\d.]+ TRUMP \(cost \d\.\d\d%\)\n\s+plan yeet_[0-9a-f]{24}; approved today 10 of 25 USDC$/);
    expect(lines[1]).toBe('REFUSED  "buy 12 USDC of PENGU"\n         rule allowedCoins: PENGU is not in allowedCoins\n         rule budget.perTaskUsdc: the task spends 12 USDC; one task may spend 10');
    expect(lines[3]).toBe('REFUSED  "buy 10 USDC of WIF"\n         rule budget.perDayUsdc: 20 USDC is already approved today; this task would make it 30 of 25');
  });
});
