/** The person's quote, against recorded 1Click dry quotes (test/fixtures/quote-*-dry.json) and a recorded fee. */
import { describe, expect, it } from "vitest";
import { buildIntentMessage, checkIntent } from "../src/message.js";
import { createLedger, createNearRpc } from "../src/near.js";
import { createOneClick } from "../src/oneclick.js";
import { quoteTrade } from "../src/quote.js";
import { fakeFetch, fixture, USDC, USER_ACCOUNT, USER_ADDRESS, viewOf, viewResult, WIF } from "./helpers.js";

const SALT = "2a7d9e01";
function world() {
  return fakeFetch((call) => {
    if (call.url.endsWith("/v0/quote")) return { status: 200, body: fixture(call.body.originAsset === USDC ? "quote-buy-dry.json" : "quote-sell-dry.json") };
    const v = viewOf(call);
    if (v?.method === "fee") return viewResult(1);
    if (v?.method === "current_salt") return viewResult(SALT);
    return { status: 500, body: { error: `unexpected ${call.url}` } };
  });
}
const deps = (fn: typeof fetch) => ({ client: createOneClick({ fetch: fn }), ledger: createLedger({ rpc: createNearRpc({ fetch: fn, retries: 0 }) }) });

describe("quoteTrade", () => {
  it("a buy: dry, ledger on both sides, for the person's own account; receives the minimum less the ledger fee", async () => {
    const f = world();
    const q = await quoteTrade({ ...deps(f.fn), side: "buy", account: USER_ACCOUNT, payTokenId: USDC, legs: [{ symbol: "WIF", tokenId: WIF, amountIn: 5_000_000n }] });
    const req = f.calls.find((c) => c.url.endsWith("/v0/quote"))!.body;
    expect(req).toMatchObject({ dry: true, depositType: "INTENTS", recipientType: "INTENTS", refundType: "INTENTS", recipient: USER_ACCOUNT, refundTo: USER_ACCOUNT, amount: "5000000" });
    expect(q.legs[0]!.atLeast).toBe((36_292_727n - 37n).toString());
    expect(q.exchange).toEqual({ gives: [{ tokenId: USDC, amount: "5000000" }], receives: [{ tokenId: WIF, min: "36292690" }] });
    expect(q.costPercent).toBeGreaterThan(0);
    expect(q.costPercent).toBeLessThan(3);
  });
  it("a sell prices the coin left after the ledger fee", async () => {
    const f = world();
    const q = await quoteTrade({ ...deps(f.fn), side: "sell", account: USER_ACCOUNT, payTokenId: USDC, legs: [{ symbol: "WIF", tokenId: WIF, amountIn: 35_000_000n }] });
    expect(f.calls.find((c) => c.url.endsWith("/v0/quote"))!.body.amount).toBe("34999965");
    expect(q.exchange).toEqual({ gives: [{ tokenId: WIF, amount: "35000000" }], receives: [{ tokenId: USDC, min: "4653995" }] });
  });
  it("the exchange becomes the one message the wallet signs, and it passes the wallet's own check", async () => {
    const f = world();
    const q = await quoteTrade({ ...deps(f.fn), side: "buy", account: USER_ACCOUNT, payTokenId: USDC, legs: [{ symbol: "WIF", tokenId: WIF, amountIn: 5_000_000n }] });
    const deadlineMs = Date.parse("2026-11-14T12:00:00Z");
    const m = buildIntentMessage({ address: USER_ADDRESS, exchange: q.exchange, deadlineMs, saltHex: SALT, random: new Uint8Array(15) });
    expect(JSON.parse(m.message).intents).toEqual([{ intent: "token_diff", diff: { [USDC]: "-5000000", [WIF]: "36292690" } }]);
    expect(checkIntent(m.message, { address: USER_ADDRESS, ...q.exchange, deadline: { notBefore: deadlineMs - 1000, notAfter: deadlineMs } }).signerId).toBe(USER_ACCOUNT);
  });
  it("refuses a token listed twice, an empty basket, and a quote that names a deposit account", async () => {
    const f = world();
    await expect(quoteTrade({ ...deps(f.fn), side: "buy", account: USER_ACCOUNT, payTokenId: USDC, legs: [] })).rejects.toThrow();
    await expect(quoteTrade({ ...deps(f.fn), side: "buy", account: USER_ACCOUNT, payTokenId: USDC, legs: [{ symbol: "USDC", tokenId: USDC, amountIn: 1n }] })).rejects.toThrow(/twice/);
    const bad = fakeFetch((call) => {
      if (call.url.endsWith("/v0/quote")) {
        const j = fixture("quote-buy-dry.json");
        j.quote.depositAddress = USER_ACCOUNT;
        return { status: 200, body: j };
      }
      return viewResult(1);
    });
    await expect(quoteTrade({ ...deps(bad.fn), side: "buy", account: USER_ACCOUNT, payTokenId: USDC, legs: [{ symbol: "WIF", tokenId: WIF, amountIn: 5_000_000n }] })).rejects.toThrow(/deposit account/);
  });
});
