/**
 * A local stand-in for the YEET server's HTTP surface, for the client tests: bearer check with the same 401 the
 * live server gives, MCP over streamable HTTP (JSON or event-stream answers, a session id, paged tools/list), and the
 * two public GETs. Tool results are the card fixtures of packages/widget.
 */
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { contract, fixture } from "./helpers.js";

export const TOKEN = "stub-access-token";
export const SESSION = "stub-session-1";

export const VERSION_BODY = {
  service: "yeet",
  server_commit: "617b49e",
  yeet_win_commit: "2e4068fc135be4bb54aa5325f34b8ce4a365f741",
  trading: "live",
  limits: {
    max_trade_usdc: "500",
    daily_cap_usdc: "6767",
    min_leg_usdc: "3",
    tiers: [
      { name: "Noob", min_xp: 0, max_trade_usdc: "25", daily_cap_usdc: "100" },
      { name: "Winner", min_xp: 69, max_trade_usdc: "100", daily_cap_usdc: "420" },
      { name: "VIP", min_xp: 1001, max_trade_usdc: "500", daily_cap_usdc: "6767" },
    ],
  },
  catalog_coins: 11,
};

export interface Seen {
  method: string;
  url: string;
  headers: IncomingMessage["headers"];
  body: any;
}

export interface Stub {
  baseUrl: string;
  seen: Seen[];
  /** Replace the body of GET /version for one test. */
  version: unknown;
  close(): Promise<void>;
}

function toolResult(name: string, args: Record<string, any>): { result?: unknown; error?: { code: number; message: string }; sse?: boolean } {
  switch (name) {
    case "yeet_home": return { result: fixture("home").result, sse: true };
    case "yeet_propose": return { result: fixture(args.amount_usdc === "9999" ? "error-LIMIT_EXCEEDED" : "basket").result };
    case "yeet_fund": return { result: fixture("fund").result };
    case "yeet_coin": return { result: fixture(args.symbol === "WIF" ? "coin" : "coin-error").result };
    case "yeet_overview": return { result: fixture("error-APP_OUTDATED").result };
    // Drift on purpose: a field the contract does not have, and a required one missing.
    case "yeet_portfolio": {
      const { total_usd: _total, ...rest } = fixture("portfolio").result.structuredContent;
      return { result: { structuredContent: { ...rest, surprise: true }, content: [] } };
    }
    case "yeet_leaderboard": return { result: { isError: true, content: [{ type: "text", text: "upstream timeout" }] } };
    default: return { error: { code: -32602, message: `Unknown tool: ${name}` } };
  }
}

export async function startStub(): Promise<Stub> {
  const c = contract();
  const listed = Object.entries(c.tools as Record<string, any>).map(([name, t]) => ({
    name, title: t.title, description: t.description, inputSchema: { type: "object" }, outputSchema: { type: "object" }, annotations: t.annotations,
    _meta: { "openai/widgetAccessible": t.widgetAccessible },
  }));
  const seen: Seen[] = [];
  const stub: Stub = { baseUrl: "", seen, version: VERSION_BODY, close: async () => {} };

  const json = (res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8", ...headers });
    res.end(JSON.stringify(body));
  };

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (d: Buffer) => chunks.push(d));
    req.on("end", () => {
      const text = Buffer.concat(chunks).toString("utf8");
      const body = text ? JSON.parse(text) : null;
      seen.push({ method: req.method ?? "", url: req.url ?? "", headers: req.headers, body });
      if (req.method === "GET" && req.url === "/version") return json(res, 200, stub.version);
      if (req.method === "GET" && req.url === "/.well-known/oauth-protected-resource") {
        return json(res, 200, { resource: stub.baseUrl, authorization_servers: [stub.baseUrl], scopes_supported: ["openid", "offline_access", "yeet:read", "yeet:write", "yeet:prepare"], bearer_methods_supported: ["header"] });
      }
      if (req.method !== "POST" || req.url !== "/") {
        res.writeHead(404, { "content-type": "text/plain" });
        return res.end("Not Found");
      }
      if (req.headers.authorization !== `Bearer ${TOKEN}`) {
        return json(res, 401, { error: "invalid_token" }, { "www-authenticate": `Bearer resource_metadata="${stub.baseUrl}/.well-known/oauth-protected-resource"` });
      }
      const { id, method, params } = body as { id?: number; method: string; params?: Record<string, any> };
      if (method === "initialize") {
        return json(res, 200, { jsonrpc: "2.0", id, result: { protocolVersion: params!.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "yeet", version: "stub" } } }, { "mcp-session-id": SESSION });
      }
      if (req.headers["mcp-session-id"] !== SESSION) return json(res, 400, { jsonrpc: "2.0", id: null, error: { code: -32000, message: "Bad Request: no session" } });
      if (method === "notifications/initialized") {
        res.writeHead(202);
        return res.end();
      }
      if (method === "tools/list") {
        const from = Number(params?.cursor ?? 0);
        const page = listed.slice(from, from + 12);
        return json(res, 200, { jsonrpc: "2.0", id, result: { tools: page, ...(from + 12 < listed.length ? { nextCursor: String(from + 12) } : {}) } });
      }
      if (method === "tools/call") {
        const out = toolResult(params!.name, params!.arguments ?? {});
        if (out.error) return json(res, 200, { jsonrpc: "2.0", id, error: out.error });
        if (out.sse) {
          res.writeHead(200, { "content-type": "text/event-stream" });
          res.write(`: keep-alive\n\n`);
          res.write(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", method: "notifications/message", params: { level: "info", data: "working" } })}\n\n`);
          return res.end(`event: message\ndata: ${JSON.stringify({ jsonrpc: "2.0", id, result: out.result })}\n\n`);
        }
        return json(res, 200, { jsonrpc: "2.0", id, result: out.result });
      }
      return json(res, 200, { jsonrpc: "2.0", id, error: { code: -32601, message: `Method not found: ${method}` } });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  stub.baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  stub.close = () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); });
  return stub;
}
