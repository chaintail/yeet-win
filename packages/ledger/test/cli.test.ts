/** The CLI: dry by default, and every command that commits or moves something refuses without its --confirm. */
import { describe, expect, it } from "vitest";
import { main, UsageError } from "../src/cli.js";
import { depositSetRequest } from "../src/deposits.js";
import { fakeFetch, fixture, USDC, USER_ACCOUNT, USER_ADDRESS, viewOf, viewResult } from "./helpers.js";

function run(argv: string[], handler: Parameters<typeof fakeFetch>[0] = () => ({ status: 500, body: {} }), env: Record<string, string> = {}) {
  const lines: string[] = [];
  const f = fakeFetch(handler);
  return main(argv, { fetch: f.fn, env, now: () => Date.parse("2026-11-14T10:00:00Z"), out: (l) => lines.push(l) }).then((code) => ({ code, text: lines.join("\n"), calls: f.calls }));
}
const market: Parameters<typeof fakeFetch>[0] = (call) => {
  if (call.url.endsWith("/v0/quote")) return { status: 200, body: fixture(call.body.originAsset === USDC ? "quote-buy-dry.json" : "quote-sell-dry.json") };
  const v = viewOf(call);
  if (v?.method === "fee") return viewResult(1);
  if (v?.method === "current_salt") return viewResult("2a7d9e01");
  return { status: 500, body: {} };
};

describe("yeet-ledger", () => {
  it("prints its usage", async () => {
    const r = await run(["--help"]);
    expect(r.code).toBe(0);
    expect(r.text).toMatch(/Every command is dry unless/);
  });
  it("quote buy: only dry 1Click quotes, and the message for the wallet", async () => {
    const r = await run(["quote", "buy", "--usdc", "5", "--coins", "WIF", "--address", USER_ADDRESS], market);
    expect(r.code).toBe(0);
    expect(r.calls.filter((c) => c.url.endsWith("/v0/quote")).every((c) => c.body.dry === true)).toBe(true);
    expect(r.text).toMatch(/receives at least 36\.29269 WIF/);
    expect(r.text).toContain(`"signer_id":"${USER_ACCOUNT}"`);
  });
  it("quote sell --json carries the exchange", async () => {
    const r = await run(["quote", "sell", "--coins", "WIF:35", "--json"], market);
    expect(JSON.parse(r.text).exchange.receives).toEqual([{ tokenId: USDC, min: "4653995" }]);
  });
  it("deposit-addresses without a partner key prints the ANY_INPUT request and sends nothing", async () => {
    const r = await run(["deposit-addresses", USER_ADDRESS, "--json"]);
    expect(r.calls).toEqual([]);
    expect(JSON.parse(r.text).request).toEqual(depositSetRequest(USER_ACCOUNT));
    expect(JSON.parse(r.text).request).toMatchObject({ swapType: "ANY_INPUT", depositType: "INTENTS" });
  });
  it("refuses to commit or move anything without its --confirm word", async () => {
    await expect(run(["deposit-addresses", USER_ADDRESS, "--create"], undefined, { ONECLICK_JWT: "k" })).rejects.toThrow(/--confirm create-deposit-addresses/);
    await expect(run(["deposit-once", USER_ADDRESS, "--usdc", "1"])).rejects.toThrow(/--confirm commit-quote/);
    await expect(run(["withdraw", "--coin", "WIF", "--amount", "1", "--to", USER_ADDRESS, "--address", USER_ADDRESS, "--confirm", "yes"])).rejects.toThrow(/--confirm send-withdrawal/);
    await expect(run(["withdraw", "--coin", "WIF", "--amount", "1", "--to", USER_ADDRESS, "--address", USER_ADDRESS, "--confirm", "send-withdrawal"])).rejects.toThrow(/--key-file/);
  });
  it("usage errors", async () => {
    await expect(run(["nope"])).rejects.toBeInstanceOf(UsageError);
    await expect(run(["quote", "hold", "--coins", "WIF"])).rejects.toThrow(/buy or sell/);
    await expect(run(["balances", "not-an-account"])).rejects.toThrow(/ledger account/);
    await expect(run(["status", "abc"])).rejects.toThrow(/--sender/);
  });
});
