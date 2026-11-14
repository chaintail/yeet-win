import { describe, expect, it } from "vitest";
import { CATALOG, FUNDING, findToken, MAX_CATALOG_SIZE } from "../src/catalog.js";
import { buildSkeetPlan, buildYeetPlan, PlanQuoteError, PlanValidationError, quoteLegs, type YeetInput } from "../src/plan.js";
import { BASE_WALLET, clientWith, fixture, quoteReply, SOL_WALLET } from "./helpers.js";

const NOW = () => new Date("2026-11-12T08:00:00.000Z");
const input = (over: Partial<YeetInput> = {}): YeetInput => ({
  amountUsdc: 20,
  legs: [
    { symbol: "WIF", parts: 6 },
    { symbol: "BOME", parts: 4 },
  ],
  recipientSol: SOL_WALLET,
  refundBase: BASE_WALLET,
  slippageBps: 100,
  dry: true,
  ...over,
});

describe("catalog", () => {
  it("is small, unique and matches the recorded token list", () => {
    expect(CATALOG.length).toBeLessThanOrEqual(MAX_CATALOG_SIZE);
    const tokens = fixture<any[]>("tokens.json");
    for (const e of CATALOG) {
      const t = tokens.find((x) => x.assetId === e.assetId);
      expect(t, e.symbol).toBeDefined();
      expect(t.decimals).toBe(e.decimals);
      expect(t.symbol).toBe(e.listedSymbol ?? e.symbol);
    }
    expect(FUNDING.assetId).toBe("nep141:base-0x833589fcd6edb6e08f4c7c32d4f71b54bda02913.omft.near");
    expect(findToken("$wif", "solana")?.symbol).toBe("WIF");
    expect(CATALOG.filter((e) => e.kind === "meme").every((e) => e.chain === "solana")).toBe(true);
  });
});

describe("buildYeetPlan", () => {
  it("quotes each leg in parallel with exact base-unit amounts", async () => {
    const { client, calls } = clientWith((c) => quoteReply(c));
    const plan = await buildYeetPlan(input(), { client, now: NOW });

    expect(calls.map((c) => c.body.amount)).toEqual(["12000000", "8000000"]);
    for (const c of calls) {
      expect(c.body).toMatchObject({
        dry: true,
        swapType: "EXACT_INPUT",
        slippageTolerance: 100,
        originAsset: FUNDING.assetId,
        depositType: "ORIGIN_CHAIN",
        refundTo: BASE_WALLET,
        refundType: "ORIGIN_CHAIN",
        recipient: SOL_WALLET,
        recipientType: "DESTINATION_CHAIN",
        deadline: "2026-11-12T08:30:00.000Z",
      });
    }
    expect(calls[0]!.body.destinationAsset).toBe(findToken("WIF", "solana")!.assetId);
    expect(calls[1]!.body.destinationAsset).toBe(findToken("BOME", "solana")!.assetId);

    expect(plan.dry).toBe(true);
    expect(plan.id).toMatch(/^yeet_[0-9a-f]{24}$/);
    expect(plan.legs.map((l) => [l.symbol, l.parts, l.amountIn])).toEqual([
      ["WIF", 6, "12000000"],
      ["BOME", 4, "8000000"],
    ]);
    expect(plan.legs.every((l) => l.depositAddress === undefined)).toBe(true);
    expect(plan.legs[0]!.deadline).toBe("2026-11-12T08:30:00.000Z");
    expect(plan.totals.amountIn).toBe("20000000");
    expect(plan.totals.amountInFormatted).toBe("20");
    expect(plan.totals.amountOut).toBeUndefined(); // different tokens: no meaningful sum
    expect(plan.totals.timeEstimate).toBe(35);
    expect(Number(plan.totals.amountInUsd)).toBeCloseTo(19.99, 1);
  });

  it("splits by any ratio of whole parts, leaves coins at 0 out, and keeps the remainder on the largest leg", async () => {
    const a = clientWith((c) => quoteReply(c));
    const plan = await buildYeetPlan(
      input({ amountUsdc: 20, legs: [{ symbol: "WIF", parts: 3 }, { symbol: "BOME", parts: 1 }, { symbol: "PENGU", parts: 1 }] }),
      { client: a.client, now: NOW },
    );
    expect(plan.legs.map((l) => [l.symbol, l.parts, l.amountIn])).toEqual([
      ["WIF", 3, "12000000"],
      ["BOME", 1, "4000000"],
      ["PENGU", 1, "4000000"],
    ]);
    // 10 USDC at 1:2: floors 3333333 + 6666666, the 1 micro-unit remainder goes to the 2-part leg.
    const b = clientWith((c) => quoteReply(c));
    const odd = await buildYeetPlan(input({ amountUsdc: 10, legs: [{ symbol: "WIF", parts: 1 }, { symbol: "BOME", parts: 2 }] }), { client: b.client, now: NOW });
    expect(odd.legs.map((l) => l.amountIn)).toEqual(["3333333", "6666667"]);
    // A coin at 0 parts is not quoted and not traded.
    const c = clientWith((q) => quoteReply(q));
    const zero = await buildYeetPlan(input({ legs: [{ symbol: "WIF", parts: 6 }, { symbol: "BOME", parts: 0 }, { symbol: "PENGU", parts: 2 }] }), { client: c.client, now: NOW });
    expect(c.calls.length).toBe(2);
    expect(zero.legs.map((l) => [l.symbol, l.parts, l.amountIn])).toEqual([
      ["WIF", 6, "15000000"],
      ["PENGU", 2, "5000000"],
    ]);
    // A request whose parts sum to 10 is planned exactly as before (same legs, same amounts, same plan id).
    const d = clientWith((q) => quoteReply(q));
    const ten = await buildYeetPlan(input(), { client: d.client, now: NOW });
    expect(ten.legs.map((l) => l.amountIn)).toEqual(["12000000", "8000000"]);
  });

  it("derives a stable plan id from the canonical request", async () => {
    const { client } = clientWith((c) => quoteReply(c));
    const a = await buildYeetPlan(input(), { client, now: NOW });
    const b = await buildYeetPlan(input({ amountUsdc: "20.000000" }), { client, now: () => new Date() });
    const c = await buildYeetPlan(input({ slippageBps: 150 }), { client, now: NOW });
    expect(b.id).toBe(a.id);
    expect(c.id).not.toBe(a.id);
  });

  it("carries deposit addresses on live plans", async () => {
    const { client } = clientWith((c) => quoteReply(c, { depositAddress: "0x" + "ab".repeat(20) }));
    const plan = await buildYeetPlan(input({ dry: false }), { client, now: NOW });
    expect(plan.dry).toBe(false);
    expect(plan.legs.every((l) => l.depositAddress === "0x" + "ab".repeat(20))).toBe(true);
  });

  it("refuses a dry response that carries a deposit address, and a live one that lacks it", async () => {
    const a = clientWith((c) => quoteReply(c, { depositAddress: "0xabc" }));
    await expect(buildYeetPlan(input(), { client: a.client })).rejects.toThrow(/unexpectedly returned a depositAddress/);
    const b = clientWith((c) => quoteReply(c));
    await expect(buildYeetPlan(input({ dry: false }), { client: b.client })).rejects.toThrow(/no depositAddress/);
  });

  it.each([
    [{ legs: [{ symbol: "WIF", parts: 0 }, { symbol: "BOME", parts: 0 }] }, /at least one coin needs 1 or more parts/],
    [{ legs: [{ symbol: "WIF", parts: 6.5 }, { symbol: "BOME", parts: 3.5 }] }, /whole number from 0 to 99/],
    [{ legs: [{ symbol: "WIF", parts: -1 }, { symbol: "BOME", parts: 4 }] }, /whole number from 0 to 99/],
    [{ legs: [{ symbol: "WIF", parts: 100 }] }, /whole number from 0 to 99/],
    [{ legs: [{ symbol: "WIF", parts: 0 }, { symbol: "$WIF", parts: 5 }] }, /appears twice/],
    [{ legs: [{ symbol: "WIF", parts: 5 }, { symbol: "$WIF", parts: 5 }] }, /appears twice/],
    [{ legs: [{ symbol: "DOGE", parts: 10 }] }, /unknown Solana token/],
    [{ legs: [] }, /at least one leg/],
    [{ amountUsdc: 0 }, /greater than zero/],
    [{ amountUsdc: "20.0000001" }, /decimal places/],
    [{ amountUsdc: "-5" }, /amountUsdc/],
    [{ amountUsdc: "0.000009", legs: Array.from({ length: 10 }, (_, i) => ({ symbol: CATALOG.filter((e) => e.chain === "solana")[i % 10]?.symbol ?? "WIF", parts: 1 })) }, /too small/],
    [{ amountUsdc: "0.000001", legs: [{ symbol: "WIF", parts: 0 }, { symbol: "BOME", parts: 1 }, { symbol: "TRUMP", parts: 1 }] }, /legs\[2\]: amount too small to split/],
    [{ recipientSol: "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v" }, /token mint, not a wallet/],
    [{ recipientSol: BASE_WALLET }, /not a Solana address/],
    [{ recipientSol: "G4Xr9SPQWYmkXnTB7r4tienHXYU19TYfsff7wfScjNR0" }, /not a Solana address/],
    [{ refundBase: "0x000000000000000000000000000000000000dEaD" }, /burn address/],
    [{ refundBase: "0x833589fcd6edb6e08f4c7c32d4f71b54bda02913" }, /token contract/],
    [{ refundBase: SOL_WALLET }, /not an EVM address/],
    [{ slippageBps: 5000 }, /slippageBps/],
    [{ slippageBps: 12.5 }, /slippageBps/],
  ] as [Partial<YeetInput>, RegExp][])("rejects %j before calling the API", async (over, re) => {
    const { client, calls } = clientWith((c) => quoteReply(c));
    const err = await buildYeetPlan(input(over), { client }).catch((e) => e);
    expect(err).toBeInstanceOf(PlanValidationError);
    expect(err.message).toMatch(re);
    expect(calls).toHaveLength(0);
  });

  it("reports which leg failed, with the 1Click correlationId", async () => {
    const bome = findToken("BOME", "solana")!.assetId;
    const { client } = clientWith((c) =>
      c.body.destinationAsset === bome ? { status: 400, body: fixture("quote1-A-chainaddr-res.json") } : quoteReply(c),
    );
    const err = await buildYeetPlan(input(), { client }).catch((e) => e);
    expect(err).toBeInstanceOf(PlanQuoteError);
    expect(err.failures.map((f: any) => f.symbol)).toEqual(["BOME"]);
    expect(err.message).toContain("1869563a-1d24-4ffb-a7fb-3d9975a67c07");
  });
});

describe("buildSkeetPlan", () => {
  it("quotes Solana tokens back to USDC on Base and sums the USDC out", async () => {
    const { client, calls } = clientWith((c) => quoteReply(c));
    const plan = await buildSkeetPlan(
      { legs: [{ symbol: "WIF", amount: "50" }, { symbol: "TRUMP", amount: "2.5" }], recipientBase: BASE_WALLET, refundSol: SOL_WALLET },
      { client, now: NOW },
    );
    expect(calls.map((c) => [c.body.originAsset, c.body.amount, c.body.destinationAsset])).toEqual([
      [findToken("WIF", "solana")!.assetId, "50000000", FUNDING.assetId],
      [findToken("TRUMP", "solana")!.assetId, "2500000", FUNDING.assetId],
    ]);
    expect(calls[0]!.body).toMatchObject({ recipient: BASE_WALLET, refundTo: SOL_WALLET, dry: true });
    expect(plan.id).toMatch(/^skeet_/);
    expect(plan.totals.amountIn).toBeUndefined();
    expect(BigInt(plan.totals.amountOut!)).toBe(plan.legs.reduce((a, l) => a + BigInt(l.amountOut), 0n));
    expect(plan.totals.minAmountOut).toBeDefined();
  });

  it("validates direction-specific addresses and token precision", async () => {
    const { client, calls } = clientWith((c) => quoteReply(c));
    const base = { legs: [{ symbol: "WIF", amount: "1" }], recipientBase: BASE_WALLET, refundSol: SOL_WALLET };
    await expect(buildSkeetPlan({ ...base, recipientBase: SOL_WALLET }, { client })).rejects.toThrow(/recipientBase/);
    await expect(buildSkeetPlan({ ...base, refundSol: BASE_WALLET }, { client })).rejects.toThrow(/refundSol/);
    await expect(buildSkeetPlan({ ...base, legs: [{ symbol: "WIF", amount: "0.0000001" }] }, { client })).rejects.toThrow(/decimal places/);
    await expect(buildSkeetPlan({ ...base, legs: [{ symbol: "USDC", amount: "1" }] }, { client })).resolves.toBeDefined(); // USDC on Solana is a major
    expect(calls).toHaveLength(1);
  });
});

describe("USDC on Solana as the funding asset", () => {
  const SOL_USDC = findToken("USDC", "solana")!;
  const solInput = (over: Partial<YeetInput> = {}): YeetInput => ({
    amountUsdc: 10,
    legs: [
      { symbol: "WIF", parts: 1 },
      { symbol: "TRUMP", parts: 1 },
    ],
    recipientSol: SOL_WALLET,
    fundingChain: "solana",
    refundSol: SOL_WALLET,
    ...over,
  });

  it("the Base plan id of `npm run quote` is the one the README prints", async () => {
    const { client } = clientWith((c) => quoteReply(c));
    const plan = await buildYeetPlan(
      {
        amountUsdc: "20",
        legs: [{ symbol: "WIF", parts: 6 }, { symbol: "BOME", parts: 4 }],
        recipientSol: "7x3qiZtcsqC2paa7p7XnfUffedPDNP7GvZVuMD7VXvDe",
        refundBase: "0x8dc686928241e69d693a7a7a7270429e3c6c509c",
        dry: true,
      },
      { client, now: NOW },
    );
    expect(plan.id).toBe("yeet_6d597398985d0c7e72d0a06c");
    // Naming the default chain changes nothing.
    const named = await buildYeetPlan(input({ fundingChain: "base" }), { client, now: NOW });
    const plain = await buildYeetPlan(input(), { client, now: NOW });
    expect(named.id).toBe(plain.id);
  });

  it("YEET: spends USDC on Solana and refunds to a Solana wallet", async () => {
    const { client, calls } = clientWith((c) => quoteReply(c));
    const plan = await buildYeetPlan(solInput(), { client, now: NOW });
    expect(calls.map((c) => [c.body.originAsset, c.body.amount, c.body.destinationAsset])).toEqual([
      [SOL_USDC.assetId, "5000000", findToken("WIF", "solana")!.assetId],
      [SOL_USDC.assetId, "5000000", findToken("TRUMP", "solana")!.assetId],
    ]);
    for (const c of calls) expect(c.body).toMatchObject({ refundTo: SOL_WALLET, refundType: "ORIGIN_CHAIN", recipient: SOL_WALLET, dry: true });
    expect(plan.legs.every((l) => l.origin.chain === "solana" && l.origin.assetId === SOL_USDC.assetId)).toBe(true);
    expect(plan.refundTo).toBe(SOL_WALLET);
    expect(plan.totals.amountInFormatted).toBe("10");
    // Same coins and amounts funded from Base are a different request, so a different plan id.
    const base = await buildYeetPlan(solInput({ fundingChain: "base", refundSol: undefined, refundBase: BASE_WALLET }), { client, now: NOW });
    expect(base.id).not.toBe(plan.id);
  });

  it.each([
    [{ refundSol: undefined }, /refundSol: required when the USDC is on Solana/],
    [{ refundSol: BASE_WALLET }, /refundSol: not a Solana address/],
    [{ refundSol: undefined, refundBase: BASE_WALLET }, /refundSol: required/],
    [{ legs: [{ symbol: "USDC", parts: 1 }] }, /USDC is the funding asset/],
    [{ fundingChain: "near" as never }, /fundingChain/],
    [{ fundingChain: "base" as const, refundSol: SOL_WALLET }, /refundBase: required when the USDC is on Base/],
  ] as [Partial<YeetInput>, RegExp][])("YEET rejects %j before calling the API", async (over, re) => {
    const { client, calls } = clientWith((c) => quoteReply(c));
    const err = await buildYeetPlan(solInput(over), { client }).catch((e) => e);
    expect(err).toBeInstanceOf(PlanValidationError);
    expect(err.message).toMatch(re);
    expect(calls).toHaveLength(0);
  });

  it("SKEET: pays USDC out on Solana to a Solana wallet", async () => {
    const { client, calls } = clientWith((c) => quoteReply(c));
    const sell = { legs: [{ symbol: "WIF", amount: "50" }], fundingChain: "solana" as const, recipientSol: SOL_WALLET, refundSol: SOL_WALLET };
    const plan = await buildSkeetPlan(sell, { client, now: NOW });
    expect(calls[0]!.body).toMatchObject({ originAsset: findToken("WIF", "solana")!.assetId, destinationAsset: SOL_USDC.assetId, recipient: SOL_WALLET, refundTo: SOL_WALLET });
    expect(plan.legs[0]!.destination.chain).toBe("solana");
    const toBase = await buildSkeetPlan({ legs: sell.legs, recipientBase: BASE_WALLET, refundSol: SOL_WALLET }, { client, now: NOW });
    expect(toBase.id).not.toBe(plan.id);
    await expect(buildSkeetPlan({ ...sell, recipientSol: undefined }, { client })).rejects.toThrow(/recipientSol: required/);
    await expect(buildSkeetPlan({ ...sell, legs: [{ symbol: "USDC", amount: "1" }] }, { client })).rejects.toThrow(/USDC is the funding asset/);
    await expect(buildSkeetPlan({ legs: sell.legs, refundSol: SOL_WALLET }, { client })).rejects.toThrow(/recipientBase: required/);
    expect(calls).toHaveLength(2);
  });

  it("quoteLegs is exported and quotes the legs it is given", async () => {
    const { client, calls } = clientWith((c) => quoteReply(c));
    const legs = await quoteLegs(
      { client },
      [{ symbol: "WIF", origin: SOL_USDC, destination: findToken("WIF", "solana")!, amount: 3_000_000n }],
      { recipient: SOL_WALLET, refundTo: SOL_WALLET, slippageBps: 50, dry: true, deadline: "2026-11-12T08:30:00.000Z" },
    );
    expect(calls).toHaveLength(1);
    expect(calls[0]!.body).toMatchObject({ originAsset: SOL_USDC.assetId, amount: "3000000", slippageTolerance: 50 });
    expect(legs[0]).toMatchObject({ index: 0, symbol: "WIF", amountIn: "3000000" });
  });
});
