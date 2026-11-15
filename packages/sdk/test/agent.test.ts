import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import {
  DEFAULT_AGENT_URL, YeetAgentToolError, YeetError, YeetRpcError, YeetSignerMismatchError, YeetValidationError, createYeetAgentClient,
  describeAgentError, signRequest, solanaLedgerAccount, type SignedRequest,
} from "../src/index.js";
import { keySigner, loadOrCreateKey, signIn } from "../src/node.js";
import { startAgentStub, type AgentStub } from "./agent-stub.js";

let stub: AgentStub;
beforeAll(async () => { stub = await startAgentStub(); });
afterAll(async () => { await stub.close(); });
beforeEach(() => { stub.state.calls.length = 0; stub.state.malformed = false; });

const agent = (token = stub.token) => createYeetAgentClient({ baseUrl: stub.url, getAccessToken: () => token });
const browser = async (url: string) => { const r = await fetch(url, { redirect: "manual" }); await (await fetch(r.headers.get("location")!)).text(); };

describe("createYeetAgentClient against a local agent endpoint", () => {
  it("defaults to https://mcp.yeet.win", () => {
    expect(DEFAULT_AGENT_URL).toBe("https://mcp.yeet.win");
  });

  it("signIn: loopback redirect, PKCE and the resource parameter; the token then opens the endpoint", async () => {
    const token = await signIn(stub.url, { openUrl: browser });
    expect(token).toBe(stub.token);
    expect(stub.state.resourceSeen.at(-1)).toBe(stub.url);
    expect((await agent(token).overview()).state).toBeTypeOf("string");
  });

  it("quote -> prepare -> sign -> submit -> status: the signature verifies on the endpoint", async () => {
    const key = keySigner(generateKeyPairSync("ed25519").privateKey);
    const yeet = agent();
    const reg = await yeet.registerKey({ public_key: key.publicKeyHex, budget_usdc: "20" });
    expect(reg.budget_url).toMatch(/^https:/);
    const quote = await yeet.quote({ side: "buy", coins: ["WIF"], amount_usdc: "2" });
    const prepared = await yeet.prepareTrade(quote);
    expect(stub.state.calls.at(-1)).toEqual(["agent_prepare_trade", { quote_id: quote.quote_id, revision: 1 }]);
    const signed = await signRequest(prepared.request!, key);
    await yeet.submitSignature(signed);
    const st = await yeet.waitForTrade(prepared.trade_id, { wait: async () => {} });
    expect(st.status).toBe("success");
  });

  it("the person's own wallet: signRequest refuses a message for another account, and one with no signer_id when required", async () => {
    const mine = keySigner(generateKeyPairSync("ed25519").privateKey);
    const other = keySigner(generateKeyPairSync("ed25519").privateKey);
    stub.state.ownerAccount = other.account;
    const yeet = agent();
    const prepared = await yeet.prepareTrade(await yeet.quote({ side: "buy", coins: ["WIF"], amount_usdc: "2", account: "owner" }), { account: "owner" });
    await expect(signRequest(prepared.request!, mine)).rejects.toBeInstanceOf(YeetSignerMismatchError);
    const { signer_id: _s, ...anonymous } = prepared.request!;
    await expect(signRequest(anonymous, mine, { requireSignerId: true })).rejects.toBeInstanceOf(YeetSignerMismatchError);
  });

  it("submitSignature takes only what signRequest made", async () => {
    const forged = { request_id: "t_" + "t".repeat(20) + ".x", signature: "A".repeat(88) } as unknown as SignedRequest;
    await expect(agent().submitSignature(forged)).rejects.toThrow(/signRequest only/);
    // @ts-expect-error a plain object is not a SignedRequest
    await expect(agent().submitSignature({ request_id: "x".repeat(12), signature: "A".repeat(88) })).rejects.toBeInstanceOf(YeetError);
    expect(stub.state.calls.filter((c) => c[0] === "agent_submit_signature")).toHaveLength(0);
  });

  it("a contract failure is YeetAgentToolError with the code and the extra fields", async () => {
    const err = (await agent().quote({ side: "buy", coins: ["WIF"], amount_usdc: "9" + "9" }).catch((e: unknown) => e)) as YeetAgentToolError;
    expect(err).toBeInstanceOf(YeetAgentToolError);
    expect(err).toMatchObject({ code: "LIMIT_EXCEEDED", retryable: false, tool: "agent_quote" });
    expect(err.failure.limits?.max_trade_usdc).toBe("10");
    const terms = (await agent().quote({ side: "buy", coins: ["ZZZ"], amount_usdc: "1" }).catch((e: unknown) => e)) as YeetAgentToolError;
    expect(terms.code).toBe("TERMS_REQUIRED");
    expect(describeAgentError("TERMS_REQUIRED")).toMatch(/terms/);
    expect(describeAgentError("WRONG_ROUTE")).toMatch(/other endpoint/);
  });

  it("WRONG_ROUTE: a ChatGPT connection gets the code and the right endpoint", async () => {
    const err = (await agent(stub.chatgptToken).overview().catch((e: unknown) => e)) as YeetAgentToolError;
    expect(err).toBeInstanceOf(YeetAgentToolError);
    expect(err.code).toBe("WRONG_ROUTE");
    expect(err.failure.correct_url).toBe("https://chatgpt.yeet.win");
  });

  it("a malformed result, a quote without quote_id, and a code no contract names are validation errors", async () => {
    stub.state.malformed = true;
    await expect(agent().balance()).rejects.toMatchObject({ where: "output", subject: "agent_balance" });
    const viaCall = createYeetAgentClient({ call: async () => ({ content: [{ type: "text", text: JSON.stringify({ quote: "p_1" }) }] }) });
    await expect(viaCall.quote({ side: "buy", coins: ["WIF"], amount_usdc: "1" })).rejects.toMatchObject({ where: "output" });
    await expect(agent().howItWorks()).rejects.toMatchObject({ where: "failure" });
  });

  it("an unknown tool is refused before sending; one the server does not know is YeetRpcError", async () => {
    // @ts-expect-error not an agent tool
    await expect(agent().callTool("agent_withdraw_all", {})).rejects.toBeInstanceOf(YeetValidationError);
    // @ts-expect-error amount is a decimal string
    await expect(agent().quote({ side: "buy", coins: ["WIF"], amount_usdc: 3 })).rejects.toMatchObject({ where: "input" });
    expect(stub.state.calls).toHaveLength(0);
    const host = createYeetAgentClient({ call: async () => { throw new YeetRpcError(-32602, "Unknown tool: agent_positions"); } });
    await expect(host.positions()).rejects.toBeInstanceOf(YeetRpcError);
  });

  it("helpers: the key file is 0600 and stable, a Solana address maps to its ledger account", () => {
    const file = join(mkdtempSync(join(tmpdir(), "yeet-sdk-")), "key.json");
    const a = loadOrCreateKey(file), b = loadOrCreateKey(file);
    expect(a.account).toBe(b.account);
    expect(a.account).toMatch(/^[0-9a-f]{64}$/);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(solanaLedgerAccount("11111111111111111111111111111111")).toBe("0".repeat(64));
    expect(() => solanaLedgerAccount("0OIl")).toThrow();
  });
});
