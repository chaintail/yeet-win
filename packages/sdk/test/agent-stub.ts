/**
 * A local stand-in for the agent endpoint (mcp.yeet.win): OAuth metadata, client registration with a loopback
 * redirect, PKCE, the token, and the agent tools over MCP. Results follow the agent guide (apps/landing/agents.md) and
 * the stand-in of examples/agent-mcp/agent.test.mjs. A submitted signature is verified against the signer's key.
 */
import { createHash, createPublicKey, verify } from "node:crypto";
import { createServer, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

export interface AgentStub {
  url: string;
  token: string;
  /** Tokens of a ChatGPT connection: refused with WRONG_ROUTE. */
  chatgptToken: string;
  state: { key: string | null; registered: string; usdc: string; signer: string | null; message: string | null; ownerAccount: string | null; calls: [string, any][]; resourceSeen: (string | null)[]; malformed: boolean };
  close(): Promise<void>;
}

export async function startAgentStub(): Promise<AgentStub> {
  const clients = new Map<string, any>();
  const codes = new Map<string, string>();
  const s: AgentStub["state"] = { key: null, registered: "not_registered", usdc: "0", signer: null, message: null, ownerAccount: null, calls: [], resourceSeen: [], malformed: false };
  const stub = { url: "", token: "tok_agent", chatgptToken: "tok_chatgpt", state: s, close: async () => {} } as AgentStub;
  const send = (res: ServerResponse, code: number, obj: unknown, h: Record<string, string> = {}) => { res.writeHead(code, { "content-type": "application/json", ...h }); res.end(JSON.stringify(obj)); };
  const limits = { max_trade_usdc: "10", max_day_usdc: "50", spent_today_usdc: "48", left_today_usdc: "2", max_budget_usdc: "100", coins: ["WIF", "BOME"] };
  const T = "t_" + "t".repeat(20);

  const server = createServer(async (req, res) => {
    const u = new URL(req.url ?? "/", "http://x");
    const base = stub.url;
    const body = await new Promise<string>((r) => { let b = ""; req.on("data", (c) => (b += c)); req.on("end", () => r(b)); });
    if (u.pathname === "/.well-known/oauth-protected-resource") return send(res, 200, { resource: base, authorization_servers: [base], scopes_supported: ["yeet:read", "yeet:write", "yeet:prepare"] });
    if (u.pathname === "/.well-known/oauth-authorization-server") return send(res, 200, { issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, registration_endpoint: `${base}/reg` });
    if (u.pathname === "/reg") {
      const c = JSON.parse(body);
      if (!c.redirect_uris.every((r: string) => /^http:\/\/127\.0\.0\.1:\d+\//.test(r))) return send(res, 400, { error: "invalid_redirect_uri" });
      const id = "c_" + clients.size; clients.set(id, c); return send(res, 201, { client_id: id, ...c });
    }
    if (u.pathname === "/authorize") {
      const p = u.searchParams, c = clients.get(p.get("client_id") ?? "");
      s.resourceSeen.push(p.get("resource"));
      if (!c || !c.redirect_uris.includes(p.get("redirect_uri")) || p.get("code_challenge_method") !== "S256") return send(res, 400, { error: "invalid_request" });
      const code = "code_" + codes.size; codes.set(code, p.get("code_challenge") ?? "");
      res.writeHead(302, { location: `${p.get("redirect_uri")}?code=${code}&state=${p.get("state")}` }); return res.end();
    }
    if (u.pathname === "/token") {
      const p = new URLSearchParams(body), ch = codes.get(p.get("code") ?? "");
      if (!ch || createHash("sha256").update(p.get("code_verifier") ?? "").digest("base64url") !== ch) return send(res, 400, { error: "invalid_grant" });
      return send(res, 200, { access_token: stub.token, token_type: "Bearer", expires_in: 3600 });
    }
    if (u.pathname !== "/" || req.method !== "POST") return send(res, 404, {});
    const m = JSON.parse(body);
    if (req.headers.authorization === `Bearer ${stub.chatgptToken}`) {
      return send(res, 403, { jsonrpc: "2.0", id: m.id ?? null, error: { code: -32001, message: "WRONG_ROUTE: this is the agent endpoint", data: { error: "WRONG_ROUTE", correct_url: "https://chatgpt.yeet.win" } } });
    }
    if (req.headers.authorization !== `Bearer ${stub.token}`) return send(res, 401, {}, { "www-authenticate": `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"` });
    if (!m.id) { res.writeHead(202).end(); return; }
    const ok = (result: unknown) => send(res, 200, { jsonrpc: "2.0", id: m.id, result }, { "mcp-session-id": "agent-sess" });
    if (m.method === "initialize") return ok({ protocolVersion: "2025-06-18", capabilities: { tools: {} }, serverInfo: { name: "yeet-agent", version: "stub" } });
    if (req.headers["mcp-session-id"] !== "agent-sess") return send(res, 400, { jsonrpc: "2.0", id: m.id, error: { code: -32000, message: "no session" } });
    const { name, arguments: a } = m.params;
    s.calls.push([name, a]);
    const out = (data: unknown) => ok({ content: [{ type: "text", text: JSON.stringify(data) }] });
    const refuse = (error: string, message: string, extra = {}) => ok({ isError: true, content: [{ type: "text", text: JSON.stringify({ error, message, retryable: false, ...extra }) }] });
    switch (name) {
      case "agent_overview":
        return out(s.registered === "not_registered" ? { state: "not_registered", limits } : { state: s.registered, agent_account: s.key, balance: { usdc: s.usdc, coins: [] }, limits, ...(s.registered === "awaiting_budget" ? { budget_url: "https://mcp.yeet.win/budget?id=b1" } : {}) });
      case "agent_register_key": s.key = a.public_key; s.registered = "awaiting_budget";
        return out({ state: "awaiting_budget", agent_account: a.public_key, budget_usdc: a.budget_usdc, budget_url: "https://mcp.yeet.win/budget?id=b1" });
      case "agent_quote":
        if (Number(a.amount_usdc) > 10) return refuse("LIMIT_EXCEEDED", "An agent trade is at most 10 USDC.", { limits });
        if (a.coins.includes("ZZZ")) return refuse("TERMS_REQUIRED", "Accept the YEET terms in the chat to continue.");
        return out({ quote_id: "p_" + "q".repeat(20), revision: 1, side: a.side, amount_usdc: a.amount_usdc, legs: [{ symbol: a.coins[0], min_out: "12.5" }] });
      case "agent_prepare_trade":
        s.signer = a.account === "owner" ? s.ownerAccount : s.key;
        s.message = JSON.stringify({ signer_id: s.signer, intents: [{ intent: "token_diff" }], nonce: "n1" });
        return out({ trade_id: T, status: "awaiting_signature", request: { request_id: `${T}.${"f".repeat(64)}`, standard: "raw_ed25519", message: s.message, signer_id: s.signer } });
      case "agent_submit_signature": {
        const pub = createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: Buffer.from(s.signer ?? "", "hex").toString("base64url") }, format: "jwk" });
        if (!verify(null, Buffer.from(s.message ?? "", "utf8"), pub, Buffer.from(a.signature, "base64"))) return refuse("SIGNATURE_INVALID", "Bad signature.");
        return out({ request_id: a.request_id, kind: "trade", trade_id: T, status: "pending" });
      }
      case "agent_trade_status": return out({ trade_id: a.trade_id, status: s.calls.filter((c) => c[0] === "agent_trade_status").length > 1 ? "success" : "pending", received: [{ symbol: "WIF", amount: "12.6" }] });
      case "agent_balance": return s.malformed ? ok({ content: [{ type: "text", text: "upstream timeout" }] }) : out({ usdc: s.usdc, coins: [] });
      case "agent_positions": return out({ quote_id: "not-a-quote" });
      case "agent_how_it_works": return refuse("SOMETHING_NEW", "a code no contract names");
    }
    return send(res, 200, { jsonrpc: "2.0", id: m.id, error: { code: -32602, message: `Unknown tool: ${name}` } });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  stub.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  stub.close = () => new Promise<void>((r) => { server.closeAllConnections(); server.close(() => r()); });
  return stub;
}
