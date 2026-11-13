import { mkdtemp, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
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

describe("cli replay of the committed example", () => {
  const root = new URL("../../../examples/receipt/", import.meta.url).pathname;
  afterEach(() => vi.restoreAllMocks());

  it("matches its statuses file and makes no network call", async () => {
    const f = fakeFetch(() => new Error("network used"));
    vi.stubGlobal("fetch", f.fn);
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await main(["replay", `${root}receipt.json`, "--statuses", `${root}statuses.json`])).toBe(0);
    expect(f.calls).toHaveLength(0);
    const out = log.mock.calls.map((c) => String(c[0])).join("\n");
    expect(out).toMatch(/WIF {2}SUCCESS -> SUCCESS {2}match/);
    expect(out).toMatch(/BOME {2}REFUNDED -> REFUNDED {2}match/);
    expect(out).toMatch(/https:\/\/nearblocks\.io\/txns\//);
    expect(out).toMatch(/receipt matches the statuses in/);
    vi.unstubAllGlobals();
  });

  it("reports a changed fact and exits 1", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    expect(await main(["replay", `${root}receipt.json`, "--statuses", `${root}statuses-changed.json`])).toBe(1);
    expect(log.mock.calls.map((c) => String(c[0])).join("\n")).toMatch(/amountOut 24777000 -> 1/);
  });

  it("treats a leg missing from the statuses file as a difference", async () => {
    const log = vi.spyOn(console, "log").mockImplementation(() => {});
    const dir = await mkdtemp(join(tmpdir(), "yeet-st-"));
    await writeFile(`${dir}/empty.json`, "{}");
    expect(await main(["replay", `${root}receipt.json`, "--statuses", `${dir}/empty.json`])).toBe(1);
    expect(log.mock.calls.map((c) => String(c[0])).join("\n")).toMatch(/status query failed/);
  });
});
