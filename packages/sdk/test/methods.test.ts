import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { YeetError, YeetRpcError, YeetToolError, YeetValidationError, createYeetClient, toolMethodName, tools, type ToolCall } from "../src/index.js";
import { fixture } from "./helpers.js";
import { TOKEN, startStub, type Stub } from "./stub-server.js";

let stub: Stub;
beforeAll(async () => { stub = await startStub(); });
afterAll(async () => { await stub.close(); });

const TERMS = {
  accepted: false, version: "2026-11-15", accepted_at: null,
  statements: [{ id: "interface", text: "YEET is an interface.", url: "https://yeet.win/terms/", required: true }],
  terms_url: "https://yeet.win/terms/", privacy_url: "https://yeet.win/privacy/", mode: "page", page_url: "https://yeet.win/terms/accept",
};

/** A host's own callTool: answers from the card fixtures, the way a card inside ChatGPT receives results. */
function hostCall(calls: [string, unknown][] = []): ToolCall {
  return async (name, args) => {
    calls.push([name, args]);
    if (name === "yeet_coins") return fixture("coin").result; // the wrong shape for yeet_coins on purpose
    if (name === "yeet_coin") return fixture(args.symbol === "WIF" ? "coin" : "coin-error").result;
    if (name === "yeet_home") return { isError: true, content: [{ type: "text", text: JSON.stringify({ error: "TERMS_REQUIRED", message: "Accept the YEET terms in the chat to continue.", retryable: false, terms: TERMS }) }] };
    if (name === "yeet_propose") return fixture("basket").result;
    throw new Error(`host has no tool ${name}`);
  };
}

describe("one typed method per tool", () => {
  it("names every one of the 24 tools without a clash with the client's own methods", () => {
    const names = Object.keys(tools).map(toolMethodName);
    expect(new Set(names).size).toBe(24);
    expect(names).toEqual(expect.arrayContaining(["overview", "coins", "coin", "propose", "quote", "executeTrade", "submitTradeSignature", "tradeStatus", "skeetPropose", "dailySpin", "applyReferral", "howItWorks"]));
    for (const own of ["initialize", "listTools", "callTool", "getVersion", "getProtectedResource"]) expect(names).not.toContain(own);
    const client = createYeetClient({ call: hostCall() }) as unknown as Record<string, unknown>;
    for (const n of names) expect(typeof client[n], n).toBe("function");
  });

  it("over HTTP: the method sends tools/call with the tool name and the token from getAccessToken", async () => {
    let asked = 0;
    const yeet = createYeetClient({ baseUrl: stub.baseUrl, getAccessToken: async () => { asked++; return TOKEN; } });
    const coin = await yeet.coin({ symbol: "WIF" });
    expect(coin.structuredContent).toEqual(fixture("coin").result.structuredContent);
    const home = await yeet.home();
    expect(home.structuredContent.ready).toBe("ready");
    expect(asked).toBeGreaterThanOrEqual(4); // initialize, initialized, two calls
    const call = stub.seen.filter((s) => s.body?.method === "tools/call").map((s) => s.body.params.name);
    expect(call).toEqual(["yeet_coin", "yeet_home"]);
  });

  it("through a host's call function: success, validated", async () => {
    const calls: [string, unknown][] = [];
    const yeet = createYeetClient({ call: hostCall(calls) });
    const p = await yeet.propose({ request_id: "r-1", amount_usdc: "20", legs: [{ symbol: "WIF", parts: 4 }, { symbol: "BOME", parts: 3 }, { symbol: "PENGU", parts: 3 }] });
    expect(p.structuredContent.proposal_id).toMatch(/^p_/);
    expect(calls[0]![0]).toBe("yeet_propose");
  });

  it("through a host's call function: a contract failure is YeetToolError with the terms link", async () => {
    const err = await createYeetClient({ call: hostCall() }).home().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(YeetToolError);
    expect(err).toBeInstanceOf(YeetError);
    const e = err as YeetToolError;
    expect(e.code).toBe("TERMS_REQUIRED");
    expect(e.failure.terms?.page_url).toBe("https://yeet.win/terms/accept");
    expect(e.documented).toBe(true);
  });

  it("through a host's call function: a malformed result is a validation error, an unknown tool is refused before calling", async () => {
    const calls: [string, unknown][] = [];
    const yeet = createYeetClient({ call: hostCall(calls) });
    await expect(yeet.coins()).rejects.toMatchObject({ where: "output", subject: "yeet_coins" });
    // @ts-expect-error not a tool of the contract
    const unknown = await yeet.callTool("withdraw_all", {}).catch((e: unknown) => e);
    expect(unknown).toBeInstanceOf(YeetValidationError);
    // @ts-expect-error symbol is required
    await expect(yeet.coin({})).rejects.toMatchObject({ where: "input" });
    expect(calls.map((c) => c[0])).toEqual(["yeet_coins"]);
    await expect(yeet.listTools()).rejects.toThrow(/options.call/);
  });

  it("over HTTP: a tool the server does not know is YeetRpcError", async () => {
    const err = await createYeetClient({ baseUrl: stub.baseUrl, accessToken: TOKEN }).coins().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(YeetRpcError);
  });
});
