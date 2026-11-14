import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import type { StatusResponse, SwapStatus } from "../src/oneclick.js";
import { buildYeetPlan, type Plan } from "../src/plan.js";
import { applyStatus, backoffDelay, isStop, isTerminal, ReceiptSchema, REPLAY_SETTLED_FIELDS, replay, trackPlan, transitionAnomaly } from "../src/receipt.js";
import { BASE_WALLET, clientWith, fixture, quoteReply, SOL_WALLET } from "./helpers.js";

const DEP_WIF = "0x" + "aa".repeat(20);
const DEP_BOME = "0x" + "bb".repeat(20);

async function livePlan(): Promise<Plan> {
  const { client } = clientWith((c) => quoteReply(c, { depositAddress: c.body.amount === "12000000" ? DEP_WIF : DEP_BOME }));
  return buildYeetPlan(
    { amountUsdc: 20, legs: [{ symbol: "WIF", parts: 6 }, { symbol: "BOME", parts: 4 }], recipientSol: SOL_WALLET, refundBase: BASE_WALLET, dry: false },
    { client, now: () => new Date("2026-11-12T08:00:00.000Z") },
  );
}

const tmp = () => mkdtemp(join(tmpdir(), "yeet-receipt-"));

/** Status server scripted per deposit address: each poll pops the next fixture (the last one repeats). */
function scripted(script: Record<string, string[]>) {
  const pos: Record<string, number> = {};
  return clientWith((c) => {
    const addr = new URL(c.url).searchParams.get("depositAddress")!;
    const seq = script[addr]!;
    const i = Math.min(pos[addr] ?? 0, seq.length - 1);
    pos[addr] = i + 1;
    const name = seq[i]!;
    if (name === "404") return { status: 404, body: fixture("status-unknown-404.json") };
    return { status: 200, body: fixture(name) };
  });
}

describe("status state machine", () => {
  it("classifies terminal and stop states", () => {
    const all: SwapStatus[] = ["PENDING_DEPOSIT", "KNOWN_DEPOSIT_TX", "INCOMPLETE_DEPOSIT", "PROCESSING", "SUCCESS", "REFUNDED", "FAILED"];
    expect(all.filter(isTerminal)).toEqual(["SUCCESS", "REFUNDED", "FAILED"]);
    expect(all.filter(isStop)).toEqual(["INCOMPLETE_DEPOSIT", "SUCCESS", "REFUNDED", "FAILED"]);
  });

  it("flags backwards and post-terminal transitions only", () => {
    expect(transitionAnomaly(undefined, "PENDING_DEPOSIT")).toBeUndefined();
    expect(transitionAnomaly("PENDING_DEPOSIT", "KNOWN_DEPOSIT_TX")).toBeUndefined();
    expect(transitionAnomaly("KNOWN_DEPOSIT_TX", "INCOMPLETE_DEPOSIT")).toBeUndefined();
    expect(transitionAnomaly("INCOMPLETE_DEPOSIT", "PROCESSING")).toBeUndefined();
    expect(transitionAnomaly("PROCESSING", "REFUNDED")).toBeUndefined();
    expect(transitionAnomaly("PROCESSING", "PENDING_DEPOSIT")).toMatch(/backwards/);
    expect(transitionAnomaly("SUCCESS", "PROCESSING")).toMatch(/left terminal/);
    expect(transitionAnomaly("SUCCESS", "SUCCESS")).toBeUndefined();
  });

  it("backs off geometrically up to a cap", () => {
    const b = { initialMs: 1000, maxMs: 5000, factor: 2 };
    expect([0, 1, 2, 3, 4].map((a) => backoffDelay(a, b))).toEqual([1000, 2000, 4000, 5000, 5000]);
  });
});

describe("trackPlan", () => {
  it("polls each leg until terminal and writes a receipt", async () => {
    const plan = await livePlan();
    const { client, calls } = scripted({
      [DEP_WIF]: ["status-pending.json", "status-processing.json", "status-success.json"],
      [DEP_BOME]: ["404", "status-pending.json", "status-refunded.json"],
    });
    const dir = await tmp();
    const sleeps: number[] = [];
    const { receipt, path } = await trackPlan(plan, {
      client,
      dir,
      backoff: { initialMs: 100, factor: 2, maxMs: 1000 },
      sleep: async (ms) => void sleeps.push(ms),
    });

    expect(sleeps).toEqual([100, 200]);
    expect(calls).toHaveLength(6);
    expect(receipt.complete).toBe(true);
    expect(receipt.timedOut).toBe(false);
    expect(receipt.planId).toBe(plan.id);

    const [wif, bome] = receipt.legs;
    expect(wif).toMatchObject({ symbol: "WIF", depositAddress: DEP_WIF, status: "SUCCESS", final: true });
    expect(wif!.history.map((h) => h.status)).toEqual(["PENDING_DEPOSIT", "PROCESSING", "SUCCESS"]);
    expect(wif!.originTxHashes).toEqual(["0x1111111111111111111111111111111111111111111111111111111111111111"]);
    expect(wif!.destinationTxHashes).toHaveLength(1);
    expect(wif!.settled.amountOut).toBe("24777000");
    expect(wif!.correlationIds[0]).toBe(plan.legs[0]!.correlationId);
    expect(wif!.correlationIds).toContain("c0000000-0000-4000-8000-000000000003");
    expect(wif!.quote.signature).toBe(plan.legs[0]!.signature);

    expect(bome).toMatchObject({ symbol: "BOME", status: "REFUNDED", final: true, settled: { refundReason: "PARTIAL_DEPOSIT", refundedAmount: "20000000" } });
    expect(bome!.lastError).toBeUndefined();

    const onDisk = ReceiptSchema.parse(JSON.parse(await readFile(path, "utf8")));
    expect(onDisk).toEqual(receipt);
    expect(path).toBe(join(dir, `${plan.id}-20261112T080000Z.json`));
  });

  it("stops at INCOMPLETE_DEPOSIT without marking it final", async () => {
    const plan = await livePlan();
    const { client } = scripted({ [DEP_WIF]: ["status-success.json"], [DEP_BOME]: ["status-incomplete.json"] });
    const { receipt } = await trackPlan(plan, { client, dir: await tmp(), sleep: async () => {} });
    expect(receipt.legs[1]).toMatchObject({ status: "INCOMPLETE_DEPOSIT", final: false });
    expect(receipt.complete).toBe(false);
    expect(receipt.timedOut).toBe(false);
  });

  it("writes a partial receipt on timeout", async () => {
    const plan = await livePlan();
    const { client } = scripted({ [DEP_WIF]: ["status-processing.json"], [DEP_BOME]: ["status-success.json"] });
    let t = Date.parse("2026-11-12T09:00:00Z");
    const { receipt } = await trackPlan(plan, {
      client,
      dir: await tmp(),
      timeoutMs: 60_000,
      now: () => new Date(t),
      sleep: async (ms) => void (t += ms),
    });
    expect(receipt.timedOut).toBe(true);
    expect(receipt.complete).toBe(false);
    expect(receipt.legs.map((l) => l.status)).toEqual(["PROCESSING", "SUCCESS"]);
  });

  it("refuses dry plans", async () => {
    const { client } = clientWith((c) => quoteReply(c));
    const dry = await buildYeetPlan(
      { amountUsdc: 5, legs: [{ symbol: "WIF", parts: 10 }], recipientSol: SOL_WALLET, refundBase: BASE_WALLET },
      { client },
    );
    await expect(trackPlan(dry, { client, dir: await tmp() })).rejects.toThrow(/dry plan/);
  });

  it("records anomalies when a terminal leg changes state", () => {
    const leg: any = { status: null, final: false, updatedAt: null, history: [], anomalies: [], correlationIds: [], originTxHashes: [], destinationTxHashes: [], nearTxHashes: [], settled: {} };
    applyStatus(leg, fixture<StatusResponse>("status-success.json"), "t1");
    applyStatus(leg, fixture<StatusResponse>("status-processing.json"), "t2");
    expect(leg.anomalies).toEqual(["t2: left terminal state SUCCESS for PROCESSING"]);
  });
});

describe("replay", () => {
  async function storedReceipt() {
    const plan = await livePlan();
    const { client } = scripted({ [DEP_WIF]: ["status-success.json"], [DEP_BOME]: ["status-pending.json", "status-refunded.json"] });
    return trackPlan(plan, { client, dir: await tmp(), sleep: async () => {} });
  }

  it("reports a match when 1Click still agrees", async () => {
    const { path } = await storedReceipt();
    const { client } = scripted({ [DEP_WIF]: ["status-success.json"], [DEP_BOME]: ["status-refunded.json"] });
    const r = await replay(path, { client });
    expect(r.matches).toBe(true);
    expect(r.legs.map((l) => [l.symbol, l.currentStatus, l.matches])).toEqual([
      ["WIF", "SUCCESS", true],
      ["BOME", "REFUNDED", true],
    ]);
  });

  it("reports differences when status or settlement changed", async () => {
    const { path } = await storedReceipt();
    const changed = fixture("status-success.json");
    changed.swapDetails.amountOut = "1";
    changed.swapDetails.destinationChainTxHashes = [];
    const { client } = clientWith((c) =>
      c.url.includes(DEP_WIF) ? { status: 200, body: changed } : { status: 404, body: fixture("status-unknown-404.json") },
    );
    const r = await replay(path, { client });
    expect(r.matches).toBe(false);
    expect(r.legs[0]!.differences).toEqual(["destination tx hashes differ", "amountOut 24777000 -> 1"]);
    expect(r.legs[1]!.currentStatus).toBeNull();
    expect(r.legs[1]!.differences[0]).toMatch(/not found/);
  });

  // A receipt edited after it was written must not replay as a match: one test per compared fact.
  const tamper: Array<[string, (leg: any) => void, RegExp]> = [
    ["status", (l) => void (l.status = "REFUNDED"), /^status REFUNDED -> SUCCESS$/],
    ["originTxHashes", (l) => void (l.originTxHashes = ["0x" + "9".repeat(64)]), /^origin tx hashes differ$/],
    ["destinationTxHashes", (l) => void l.destinationTxHashes.push("extra"), /^destination tx hashes differ$/],
    ["nearTxHashes", (l) => void (l.nearTxHashes = ["Forged"]), /^NEAR tx hashes differ$/],
    ["nearTxHashes (removed)", (l) => void (l.nearTxHashes = []), /^NEAR tx hashes differ$/],
    ["settled.amountIn", (l) => void (l.settled.amountIn = "1"), /^amountIn 1 -> 25000000$/],
    ["settled.amountOut", (l) => void (l.settled.amountOut = "99999999"), /^amountOut 99999999 -> 24777000$/],
    ["settled.refundedAmount", (l) => void (l.settled.refundedAmount = "5"), /^refundedAmount 5 -> -$/],
    ["settled.refundReason", (l) => void (l.settled.refundReason = "NONE"), /^refundReason NONE -> -$/],
    ["settled.slippage", (l) => void (l.settled.slippage = 0), /^slippage 0 -> 12$/],
  ];
  for (const [field, edit, expected] of tamper) {
    it(`reports a receipt whose ${field} was altered`, async () => {
      const { path } = await storedReceipt();
      const stored = JSON.parse(await readFile(path, "utf8"));
      edit(stored.legs[0]);
      await writeFile(path, JSON.stringify(stored));
      const { client } = scripted({ [DEP_WIF]: ["status-success.json"], [DEP_BOME]: ["status-refunded.json"] });
      const r = await replay(path, { client });
      expect(r.matches).toBe(false);
      expect(r.legs[0]!.matches).toBe(false);
      expect(r.legs[0]!.differences).toHaveLength(1);
      expect(r.legs[0]!.differences[0]).toMatch(expected);
      expect(r.legs[1]!.matches).toBe(true);
    });
  }

  it("covers every field replay compares", () => {
    const covered = tamper.map(([f]) => f.replace(/^settled\./, "").replace(/ \(.*$/, ""));
    for (const f of [...REPLAY_SETTLED_FIELDS, "status", "originTxHashes", "destinationTxHashes", "nearTxHashes"]) expect(covered).toContain(f);
  });

  it("rejects files that are not receipts", async () => {
    const dir = await tmp();
    const p = join(dir, "x.json");
    await writeFile(p, JSON.stringify({ hello: 1 }));
    const { client } = clientWith(() => ({ status: 500, body: {} }));
    await expect(replay(p, { client })).rejects.toThrow();
  });
});
