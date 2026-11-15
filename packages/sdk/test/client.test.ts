import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { PROTOCOL_VERSION, YeetAuthError, YeetHttpError, YeetRpcError, YeetToolError, YeetValidationError, createYeetClient, resourceMetadataOf, sseMessages, tools } from "../src/index.js";
import { TOOLS_VERSION } from "../src/generated.js";
import { contract, fixture } from "./helpers.js";
import { SESSION, TOKEN, VERSION_BODY, startStub, type Stub } from "./stub-server.js";

let stub: Stub;
beforeAll(async () => { stub = await startStub(); });
afterAll(async () => { await stub.close(); });
beforeEach(() => { stub.seen.length = 0; stub.version = VERSION_BODY; });

const client = (accessToken: string | undefined = TOKEN) => createYeetClient({ baseUrl: stub.baseUrl, accessToken });
const calls = (method: string) => stub.seen.filter((s) => s.body?.method === method);

describe("createYeetClient against a local stub server", () => {
  it("initialize: POSTs JSON-RPC to the base URL with the bearer token, then confirms with notifications/initialized", async () => {
    const init = await client().initialize();
    expect(init.protocolVersion).toBe(PROTOCOL_VERSION);
    expect(init.serverInfo.name).toBe("yeet");
    const [first, second] = stub.seen;
    expect(first).toMatchObject({ method: "POST", url: "/", body: { jsonrpc: "2.0", method: "initialize", params: { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo: { name: "@yeet/sdk" } } } });
    expect(first!.headers.authorization).toBe(`Bearer ${TOKEN}`);
    expect(first!.headers.accept).toBe("application/json, text/event-stream");
    expect(second!.body).toEqual({ jsonrpc: "2.0", method: "notifications/initialized" });
    expect(second!.headers["mcp-session-id"]).toBe(SESSION);
    expect(second!.headers["mcp-protocol-version"]).toBe(PROTOCOL_VERSION);
  });

  it("initialize runs once however many calls share the client", async () => {
    const c = client();
    await Promise.all([c.listTools(), c.callTool("yeet_fund", {}), c.initialize()]);
    expect(calls("initialize")).toHaveLength(1);
  });

  it("without a token the endpoint answers 401 and the error names the protected-resource metadata", async () => {
    const err = await client("").initialize().catch((e: unknown) => e);
    expect(err).toBeInstanceOf(YeetAuthError);
    expect(err).toMatchObject({ status: 401, oauthError: "invalid_token", resourceMetadataUrl: `${stub.baseUrl}/.well-known/oauth-protected-resource` });
    expect(stub.seen[0]!.headers.authorization).toBeUndefined();
    const wrong = await client("some-other-token").callTool("yeet_home", {}).catch((e: unknown) => e);
    expect(wrong).toBeInstanceOf(YeetAuthError);
  });

  it("listTools: follows the cursor and returns all 24 tools of the contract", async () => {
    const listed = await client().listTools();
    expect(listed.map((t) => t.name)).toEqual(Object.keys(contract().tools));
    expect(listed.map((t) => t.name)).toEqual(Object.keys(tools));
    expect(calls("tools/list").map((s) => s.body.params?.cursor)).toEqual([undefined, "12"]);
  });

  it("callTool: a typed, validated result, with the card-only confirm code in meta and never in structuredContent", async () => {
    const res = await client().callTool("yeet_propose", { request_id: "r-1", amount_usdc: "20", legs: [{ symbol: "WIF", parts: 4 }, { symbol: "BOME", parts: 3 }, { symbol: "PENGU", parts: 3 }] });
    expect(res.structuredContent.proposal_id).toBe("p_k3m9x2q7v4b8n1c5z6wa");
    expect(res.structuredContent.legs.map((l) => l.symbol)).toEqual(["WIF", "BOME", "PENGU"]);
    expect(res.meta["yeet/confirm"]?.code).toHaveLength(43);
    expect(JSON.stringify(res.structuredContent)).not.toContain(res.meta["yeet/confirm"]!.code);
    expect(calls("tools/call")[0]!.body.params).toEqual({ name: "yeet_propose", arguments: { request_id: "r-1", amount_usdc: "20", legs: [{ symbol: "WIF", parts: 4 }, { symbol: "BOME", parts: 3 }, { symbol: "PENGU", parts: 3 }] } });
  });

  it("callTool: reads an answer sent as an event stream, past notifications and keep-alives", async () => {
    const res = await client().callTool("yeet_home", {});
    expect(res.structuredContent).toEqual(fixture("home").result.structuredContent);
    expect(res.structuredContent.ready).toBe("ready");
  });

  it("callTool: the deposit addresses arrive in meta only", async () => {
    const res = await client().callTool("yeet_fund", { method: "crypto" });
    expect(res.meta["yeet/deposit"]?.networks.map((n) => n.network)).toEqual(["solana", "base"]);
    expect(JSON.stringify(res.structuredContent)).not.toMatch(/0x[0-9a-fA-F]{40}/);
  });

  it("callTool: invalid arguments are refused before anything is sent", async () => {
    const c = client();
    await c.initialize();
    stub.seen.length = 0;
    // @ts-expect-error amount_usdc is a decimal string, never a number
    const float = await c.callTool("yeet_propose", { request_id: "r-2", amount_usdc: 20, legs: [{ symbol: "WIF", parts: 1 }] }).catch((e: unknown) => e);
    expect(float).toBeInstanceOf(YeetValidationError);
    expect(float).toMatchObject({ where: "input", subject: "yeet_propose" });
    expect((float as YeetValidationError).issues[0]).toMatch(/^\$\.amount_usdc: /);
    // @ts-expect-error execute_trade takes exactly proposal_id, revision and confirm
    const extra = await c.callTool("execute_trade", { proposal_id: "p_k3m9x2q7v4b8n1c5z6wa", revision: 1, confirm: "LUAOPkTEnNxnZAiF64GzUIXLZmxkxRQsVN3tbGYmhZ8", amount_usdc: "500" }).catch((e: unknown) => e);
    expect(extra).toMatchObject({ where: "input" });
    const six = await c.callTool("yeet_propose", { request_id: "r-3", amount_usdc: "20", legs: ["WIF", "BOME", "PENGU", "SPX", "TRUMP", "MELANIA"].map((symbol) => ({ symbol, parts: 1 })) }).catch((e: unknown) => e);
    expect(six).toMatchObject({ where: "input" });
    // @ts-expect-error not a tool of the contract
    const unknown = await c.callTool("withdraw_all", {}).catch((e: unknown) => e);
    expect(unknown).toMatchObject({ where: "input" });
    expect(stub.seen).toHaveLength(0);
  });

  it("callTool: a refusal is thrown with the server's code", async () => {
    const limit = await client().callTool("yeet_propose", { request_id: "r-4", amount_usdc: "9999", legs: [{ symbol: "WIF", parts: 1 }] }).catch((e: unknown) => e);
    expect(limit).toBeInstanceOf(YeetToolError);
    expect(limit).toMatchObject({ code: "LIMIT_EXCEEDED", retryable: false, documented: true, tool: "yeet_propose" });
    const outdated = await client().callTool("yeet_overview", { app_version: TOOLS_VERSION }).catch((e: unknown) => e);
    expect(outdated).toMatchObject({ code: "APP_OUTDATED", failureMeta: { error: "APP_OUTDATED" } });
    expect((outdated as YeetToolError).failure.app_refresh?.url).toBe("https://chatgpt.com/plugins?directoryTab=personal");
  });

  it("callTool: a result that drifted from the contract is a validation error naming each field", async () => {
    const err = (await client().callTool("yeet_portfolio", {}).catch((e: unknown) => e)) as YeetValidationError;
    expect(err).toBeInstanceOf(YeetValidationError);
    expect(err.where).toBe("output");
    expect(err.issues.join("\n")).toMatch(/\$\.total_usd: /);
    expect(err.issues.join("\n")).toMatch(/surprise/);
    const text = await client().callTool("yeet_leaderboard", { board: "xp", window: "7d" }).catch((e: unknown) => e);
    expect(text).toBeInstanceOf(YeetValidationError);
  });

  it("callTool: a JSON-RPC error from the server is YeetRpcError", async () => {
    const err = await client().callTool("yeet_coins", {}).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(YeetRpcError);
    expect(err).toMatchObject({ code: -32602 });
  });

  it("getVersion: commits, trading state and the tiers, with no token sent", async () => {
    const v = await createYeetClient({ baseUrl: stub.baseUrl }).getVersion();
    expect(v.trading).toBe("live");
    expect(v.limits.tiers.map((t) => [t.name, t.min_xp, t.max_trade_usdc, t.daily_cap_usdc])).toEqual([["Noob", 0, "25", "100"], ["Winner", 69, "100", "420"], ["VIP", 1001, "500", "6767"]]);
    expect(v.limits.min_leg_usdc).toBe("3");
    expect(stub.seen[0]).toMatchObject({ method: "GET", url: "/version" });
    expect(stub.seen[0]!.headers.authorization).toBeUndefined();
  });

  it("getVersion: a version body without tiers, or with a float amount, is refused", async () => {
    stub.version = { ...VERSION_BODY, limits: { ...VERSION_BODY.limits, tiers: [] } };
    await expect(client().getVersion()).rejects.toMatchObject({ where: "version" });
    stub.version = { ...VERSION_BODY, limits: { ...VERSION_BODY.limits, min_leg_usdc: 3 } };
    await expect(client().getVersion()).rejects.toBeInstanceOf(YeetValidationError);
    stub.version = { ...VERSION_BODY, extra_field: "fine" };
    await expect(client().getVersion()).resolves.toMatchObject({ extra_field: "fine" });
  });

  it("getProtectedResource: the authorization server and the scopes, yeet:prepare among them", async () => {
    const meta = await client().getProtectedResource();
    expect(meta.scopes_supported).toEqual(expect.arrayContaining(["yeet:read", "yeet:write", "yeet:prepare"]));
    expect(meta.authorization_servers).toEqual([stub.baseUrl]);
  });

  it("uses the fetch it is given, trims a trailing slash, and reports other HTTP statuses", async () => {
    const urls: string[] = [];
    const c = createYeetClient({ baseUrl: `${stub.baseUrl}//`, accessToken: TOKEN, fetch: (input, init) => { urls.push(String(input)); return fetch(input, init); } });
    await c.getVersion();
    await c.initialize();
    expect(urls).toEqual([`${stub.baseUrl}/version`, `${stub.baseUrl}/`, `${stub.baseUrl}/`]);
    const down = createYeetClient({ baseUrl: stub.baseUrl, fetch: async () => new Response("Bad Gateway", { status: 502 }) });
    await expect(down.getVersion()).rejects.toBeInstanceOf(YeetHttpError);
    await expect(down.initialize()).rejects.toMatchObject({ status: 502 });
  });

  it("helpers: resource_metadata from WWW-Authenticate, JSON-RPC messages from an event stream", () => {
    expect(resourceMetadataOf('Bearer resource_metadata="https://chatgpt.yeet.win/.well-known/oauth-protected-resource"')).toBe("https://chatgpt.yeet.win/.well-known/oauth-protected-resource");
    expect(resourceMetadataOf(null)).toBeNull();
    expect(sseMessages(': ping\r\n\r\nevent: message\r\ndata: {"jsonrpc":"2.0",\r\ndata: "id":1,"result":{}}\r\n\r\n')).toEqual([{ jsonrpc: "2.0", id: 1, result: {} }]);
  });
});
