import { afterEach, describe, expect, it, vi } from "vitest";
import { main, UsageError } from "../src/cli.js";
import { BASE_WALLET, fakeFetch, quoteReply, SOL_WALLET } from "./helpers.js";

const QUOTE = ["quote", "--usdc", "20", "--legs", "WIF:6,BOME:4", "--to", SOL_WALLET, "--refund", BASE_WALLET];

describe("cli live gate", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });

  function stub() {
    const f = fakeFetch((c) => quoteReply(c));
    vi.stubGlobal("fetch", f.fn);
    vi.spyOn(console, "log").mockImplementation(() => {});
    return f.calls;
  }

  it("quotes dry by default", async () => {
    const calls = stub();
    vi.stubEnv("YEET_ALLOW_LIVE", "1");
    expect(await main(QUOTE)).toBe(0);
    expect(calls.map((c) => c.body.dry)).toEqual([true, true]);
  });

  it("refuses --live without YEET_ALLOW_LIVE=1, before any request", async () => {
    const calls = stub();
    vi.stubEnv("YEET_ALLOW_LIVE", "");
    await expect(main([...QUOTE, "--live"])).rejects.toThrow(UsageError);
    vi.stubEnv("YEET_ALLOW_LIVE", "true");
    await expect(main([...QUOTE, "--live"])).rejects.toThrow(/YEET_ALLOW_LIVE=1/);
    await expect(main(["skeet", "--sell", "WIF:5", "--to", BASE_WALLET, "--refund", SOL_WALLET, "--live"])).rejects.toThrow(/YEET_ALLOW_LIVE=1/);
    expect(calls).toHaveLength(0);
  });

  it("rejects malformed legs", async () => {
    const calls = stub();
    await expect(main(["quote", "--usdc", "20", "--legs", "WIF6", "--to", SOL_WALLET, "--refund", BASE_WALLET])).rejects.toThrow(/SYM:value/);
    expect(calls).toHaveLength(0);
  });
});
