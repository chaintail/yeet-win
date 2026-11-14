import { describe, expect, it } from "vitest";
import { OneClickClient, OneClickError, QuoteRequestSchema, QuoteResponseSchema, QuoteSchema, StatusResponseSchema, TokensSchema } from "../src/oneclick.js";
import { clientWith, fixture } from "./helpers.js";

const quoteReq = () => fixture("quote2-D-chainaddr-randomsol-req.json");

describe("schemas against recorded 1Click payloads", () => {
  it("parses the live token list", () => {
    const tokens = TokensSchema.parse(fixture("tokens.json"));
    expect(tokens.length).toBe(230);
  });

  it("accepts the working chain-address request and the recorded quote responses", () => {
    expect(QuoteRequestSchema.parse(quoteReq()).recipientType).toBe("DESTINATION_CHAIN");
    for (const f of ["quote1-B-intents-res.json", "quote2-B-intents-res.json", "quote3-B-intents-res.json"]) {
      const r = QuoteResponseSchema.parse(fixture(f));
      expect(r.quote.depositAddress).toBeUndefined();
      expect(r.correlationId).toMatch(/^[0-9a-f-]{36}$/);
    }
  });
});

describe("OneClickClient", () => {
  it("returns a parsed quote on 201", async () => {
    const { client, calls } = clientWith(() => ({ status: 201, body: fixture("quote2-B-intents-res.json") }));
    const r = await client.quote(quoteReq());
    expect(r.quote.amountOut).toBe("24997083");
    expect(calls).toHaveLength(1);
    expect(calls[0]!.url).toBe("https://1click.chaindefuser.com/v0/quote");
    expect(calls[0]!.body.dry).toBe(true);
  });

  it("maps a 400 to OneClickError with message and correlationId, without retrying", async () => {
    const { client, calls } = clientWith(() => ({ status: 400, body: fixture("quote2-A-chainaddr-res.json") }));
    const err = await client.quote(quoteReq()).catch((e) => e);
    expect(err).toBeInstanceOf(OneClickError);
    expect(err.message).toBe("refundTo is not valid");
    expect(err.correlationId).toBe("85ec6cbc-c344-4c41-aeed-46fb65c4529e");
    expect(err.status).toBe(400);
    expect(err.kind).toBe("http");
    expect(err.retryable).toBe(false);
    expect(calls).toHaveLength(1);
  });

  it("maps the 404 for an unknown deposit address", async () => {
    const { client } = clientWith(() => ({ status: 404, body: fixture("status-unknown-404.json") }));
    const err = await client.status("0x2b55ed6c22f72d8829e235aec3b0972b01728332").catch((e) => e);
    expect(err).toBeInstanceOf(OneClickError);
    expect(err.status).toBe(404);
    expect(err.message).toMatch(/not found/);
    expect(err.correlationId).toBeUndefined();
    expect(err.path).toBe("/status");
  });

  it("retries once on 5xx and succeeds", async () => {
    const { client, calls } = clientWith((_c, n) =>
      n === 1 ? { status: 502, body: { message: "Bad gateway", correlationId: "x" } } : { status: 200, body: fixture("tokens.json") },
    );
    expect((await client.getTokens()).length).toBe(230);
    expect(calls).toHaveLength(2);
  });

  it("gives up after one retry", async () => {
    const { client, calls } = clientWith(() => ({ status: 503, body: { message: "busy", correlationId: "cid-503" } }));
    const err = await client.getTokens().catch((e) => e);
    expect(err).toMatchObject({ kind: "http", status: 503, correlationId: "cid-503", message: "busy" });
    expect(calls).toHaveLength(2);
  });

  it("retries once on network errors", async () => {
    const { client, calls } = clientWith(() => new TypeError("fetch failed"));
    const err = await client.getTokens().catch((e) => e);
    expect(err).toMatchObject({ kind: "network" });
    expect(err.message).toMatch(/fetch failed/);
    expect(calls).toHaveLength(2);
  });

  it("times out", async () => {
    const fetchHang = ((_: unknown, init?: RequestInit) =>
      new Promise((_, reject) => init?.signal?.addEventListener("abort", () => reject(init.signal!.reason)))) as typeof fetch;
    const client = new OneClickClient({ fetch: fetchHang, timeoutMs: 20, retryDelayMs: 1, jwt: undefined });
    const err = await client.getTokens().catch((e) => e);
    expect(err).toMatchObject({ kind: "timeout", retryable: true });
  });

  it("rejects bodies that do not match the schema", async () => {
    const { client } = clientWith(() => ({ status: 201, body: { correlationId: "cid-bad", quote: { amountIn: 1 } } }));
    const err = await client.quote(quoteReq()).catch((e) => e);
    expect(err).toMatchObject({ kind: "invalid-response", correlationId: "cid-bad" });
  });

  it("validates the request before sending", async () => {
    const { client, calls } = clientWith(() => ({ status: 201, body: {} }));
    await expect(client.quote({ ...quoteReq(), amount: "0.01" })).rejects.toThrow(/smallest units/);
    expect(calls).toHaveLength(0);
  });

  it("sends the JWT only when configured", async () => {
    const a = clientWith(() => ({ status: 200, body: [] }), { jwt: "test-jwt" });
    await a.client.getTokens();
    expect(a.calls[0]!.headers["x-api-key"]).toBe("test-jwt");
    const b = clientWith(() => ({ status: 200, body: [] }));
    await b.client.getTokens();
    expect(b.calls[0]!.headers["x-api-key"]).toBeUndefined();
  });

  it("builds status and deposit/submit requests", async () => {
    const { client, calls } = clientWith(() => ({ status: 200, body: fixture("status-processing.json") }));
    const s = await client.status("abc", "m1");
    expect(s.status).toBe("PROCESSING");
    expect(calls[0]!.url).toBe("https://1click.chaindefuser.com/v0/status?depositAddress=abc&depositMemo=m1");
    await client.submitDeposit("abc", "0xhash");
    expect(calls[1]).toMatchObject({ method: "POST", body: { txHash: "0xhash", depositAddress: "abc" } });
  });
});

// Regression: docs/receipts/intents-live/02-fund-near.jsonl and 05-deposit-user.jsonl record this client refusing
// real 1Click answers ("expected string, received null -> at swapDetails.amountIn"). 1Click sends null, not an
// absent key, for optional fields it has no value for yet.
describe("nullable fields in 1Click answers", () => {
  it("accepts a pending /status whose swapDetails fields are all null, and reads them as absent", async () => {
    const { client } = clientWith(() => ({ status: 200, body: fixture("status-pending-nulls.json") }));
    const r = await client.status("0x2b55ed6c22f72d8829e235aec3b0972b01728332");
    expect(r.status).toBe("PENDING_DEPOSIT");
    expect(r.swapDetails).toEqual({ intentHashes: [], nearTxHashes: [], originChainTxHashes: [], destinationChainTxHashes: [] });
  });

  it("accepts the same body from POST /deposit/submit", async () => {
    const { client } = clientWith(() => ({ status: 200, body: fixture("status-pending-nulls.json") }));
    const r = await client.submitDeposit("0x2b55ed6c22f72d8829e235aec3b0972b01728332", "0xabc");
    expect(r.swapDetails?.amountIn).toBeUndefined();
  });

  it("accepts the recorded /status of the first settled trade (refundReason: null)", async () => {
    const body = fixture("status-live-settled-nulls.json");
    expect(body.swapDetails.refundReason).toBeNull();
    const { client } = clientWith(() => ({ status: 200, body }));
    const r = await client.status("2eVTzn362e89mTJTpp6Le247JUUZxL2sXaA8PrzPm3wh");
    expect(r.status).toBe("SUCCESS");
    expect(r.swapDetails).not.toHaveProperty("refundReason");
    expect(r.swapDetails?.amountOut).toBe("31358427");
    expect(r.swapDetails?.nearTxHashes).toHaveLength(4);
    expect(r.swapDetails?.destinationChainTxHashes[0]?.hash).toMatch(/^4mkAHcUY/);
  });

  it("reads null hash lists as empty lists and null top-level optionals as absent", () => {
    const r = StatusResponseSchema.parse({
      correlationId: "c",
      status: "PROCESSING",
      updatedAt: "2026-11-13T12:57:00.000Z",
      quoteResponse: null,
      swapDetails: { intentHashes: null, nearTxHashes: null, originChainTxHashes: [{ hash: "h", explorerUrl: null }], destinationChainTxHashes: null },
    });
    expect(r).not.toHaveProperty("quoteResponse");
    expect(r.swapDetails).toEqual({ intentHashes: [], nearTxHashes: [], originChainTxHashes: [{ hash: "h" }], destinationChainTxHashes: [] });
  });

  it("reads null optional quote and token fields as absent", () => {
    const q = QuoteSchema.parse({ ...fixture("quote2-B-intents-res.json").quote, depositAddress: null, depositMemo: null, deadline: null, timeWhenInactive: null, refundFee: null, withdrawFee: null });
    for (const k of ["depositAddress", "depositMemo", "deadline", "timeWhenInactive", "refundFee", "withdrawFee"]) expect(q).not.toHaveProperty(k);
    const t = TokensSchema.parse([{ assetId: "a", decimals: 6, blockchain: "sol", symbol: "X", price: null, contractAddress: null }]);
    expect(t[0]).toEqual({ assetId: "a", decimals: 6, blockchain: "sol", symbol: "X" });
  });

  it("still refuses null in a required field", async () => {
    const body = { ...fixture("status-pending-nulls.json"), status: null };
    const { client } = clientWith(() => ({ status: 200, body }));
    const err = await client.status("x").catch((e) => e);
    expect(err).toBeInstanceOf(OneClickError);
    expect(err.kind).toBe("invalid-response");
  });
});
