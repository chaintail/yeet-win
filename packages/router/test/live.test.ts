/**
 * Opt-in: RUN_LIVE=1 npx vitest run test/live.test.ts
 * Calls the real 1Click API with dry:true quotes only (no deposit address is created, no funds move).
 * Addresses are freshly generated random bytes: well-formed, never a token mint or burn address.
 */
import { describe, expect, it } from "vitest";
import { randomEvmAddress, randomSolanaAddress } from "../src/address.js";
import { OneClickClient } from "../src/oneclick.js";
import { buildSkeetPlan, buildYeetPlan } from "../src/plan.js";
import { compareCatalog } from "../scripts/refresh-catalog.js";

describe.runIf(process.env.RUN_LIVE === "1")("1Click live (dry quotes only; skipped unless RUN_LIVE=1, needs network)", () => {
  const client = new OneClickClient();

  it("every catalogue entry is still listed with the same decimals", async () => {
    const drift = compareCatalog(await client.getTokens());
    expect(drift).toEqual([]);
  }, 30_000);

  it("YEET: 20 USDC on Base -> WIF 6 / BOME 4 on Solana", async () => {
    const plan = await buildYeetPlan(
      {
        amountUsdc: 20,
        legs: [
          { symbol: "WIF", parts: 6 },
          { symbol: "BOME", parts: 4 },
        ],
        recipientSol: randomSolanaAddress(),
        refundBase: randomEvmAddress(),
        slippageBps: 100,
        dry: true,
      },
      { client },
    );
    expect(plan.dry).toBe(true);
    expect(plan.legs.map((l) => l.amountIn)).toEqual(["12000000", "8000000"]);
    for (const l of plan.legs) {
      expect(l.depositAddress).toBeUndefined();
      expect(BigInt(l.amountOut)).toBeGreaterThan(0n);
      expect(BigInt(l.minAmountOut)).toBeLessThanOrEqual(BigInt(l.amountOut));
      expect(l.timeEstimate).toBeGreaterThan(0);
    }
    console.log(
      "LIVE YEET " +
        plan.legs.map((l) => `${l.symbol} in ${l.amountInFormatted} USDC out ${l.amountOutFormatted} (min ${l.minAmountOutFormatted}, $${l.amountOutUsd}) eta ${l.timeEstimate}s cid ${l.correlationId}`).join(" | ") +
        ` | total $${plan.totals.amountInUsd} -> $${plan.totals.amountOutUsd}`,
    );
  }, 60_000);

  it("SKEET: WIF -> USDC on Base", async () => {
    const plan = await buildSkeetPlan(
      { legs: [{ symbol: "WIF", amount: "50" }], recipientBase: randomEvmAddress(), refundSol: randomSolanaAddress(), dry: true },
      { client },
    );
    const l = plan.legs[0]!;
    expect(l.depositAddress).toBeUndefined();
    expect(BigInt(plan.totals.amountOut!)).toBeGreaterThan(0n);
    console.log(`LIVE SKEET 50 WIF -> ${l.amountOutFormatted} USDC (min ${l.minAmountOutFormatted}) eta ${l.timeEstimate}s cid ${l.correlationId}`);
  }, 60_000);
});
