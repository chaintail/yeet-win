// examples/agent-mcp.ts, the SDK port of examples/agent-mcp/agent.mjs, against the local agent endpoint.
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { parseArgs, run } from "../examples/agent-mcp.js";
import { keySigner } from "../src/node.js";
import { startAgentStub, type AgentStub } from "./agent-stub.js";

let stub: AgentStub;
beforeAll(async () => { stub = await startAgentStub(); });
afterAll(async () => { await stub.close(); });

const browser = async (url: string) => { const r = await fetch(url, { redirect: "manual" }); await (await fetch(r.headers.get("location")!)).text(); };
const opts = (extra: Partial<ReturnType<typeof parseArgs>> = {}) => ({ ...parseArgs([]), endpoint: stub.url, home: mkdtempSync(join(tmpdir(), "yeet-sdk-ex-")), openUrl: browser, log: () => {}, wait: async () => {}, ...extra });

describe("examples/agent-mcp.ts", () => {
  it("first run: signs in, registers the key and returns the budget link; dry mode then quotes and signs nothing", async () => {
    const o = opts();
    expect(await run(o)).toEqual({ state: "awaiting_budget", budget_url: "https://mcp.yeet.win/budget?id=b1" });
    stub.state.registered = "active"; stub.state.usdc = "5";
    stub.state.calls.length = 0;
    const dry = await run(o);
    expect(dry).toMatchObject({ traded: false, quote_id: "p_" + "q".repeat(20) });
    expect(stub.state.calls.map((c) => c[0])).toEqual(["agent_overview", "agent_quote"]);
    expect(stub.state.calls[1]![1]).toEqual({ side: "buy", coins: ["WIF"], amount_usdc: "2" }); // capped by left_today_usdc
  });

  it("--live with its own key: the endpoint verifies the signature and the trade settles", async () => {
    const o = opts();
    stub.state.registered = "not_registered";
    await run(o);
    stub.state.registered = "active";
    stub.state.calls.length = 0;
    const live = await run({ ...o, live: true });
    expect(live).toMatchObject({ traded: true, status: "success" });
    expect(stub.state.calls.map((c) => c[0])).toContain("agent_submit_signature");
  });

  it("--account owner --live: the person's wallet signs; a message for another account is never signed", async () => {
    const wallet = { address: "x", ...keySigner(generateKeyPairSync("ed25519").privateKey) };
    stub.state.ownerAccount = wallet.account;
    expect(await run(opts({ account: "owner", live: true, ownerSigner: wallet }))).toMatchObject({ account: "owner", traded: true, status: "success" });
    stub.state.ownerAccount = "f".repeat(64);
    stub.state.calls.length = 0;
    await expect(run(opts({ account: "owner", live: true, ownerSigner: wallet }))).rejects.toThrow(/not \w+|not signing/);
    expect(stub.state.calls.map((c) => c[0])).not.toContain("agent_submit_signature");
  });
});
