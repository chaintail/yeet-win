/**
 * A small typed MCP client for the YEET server.
 *
 * The server speaks MCP over streamable HTTP: one JSON-RPC message per `POST` to the server's base URL, answered as
 * `application/json` or as a `text/event-stream` that carries the answer. Every call needs a bearer access token from
 * the server's own OAuth sign-in; without one the endpoint answers 401 and names its protected-resource metadata in
 * `WWW-Authenticate`. This client does not sign anyone in: it takes the token.
 */
import { z } from "zod";
import { YeetAuthError, YeetError, YeetHttpError, YeetRpcError, YeetValidationError, issuesOf, type ToolName } from "./errors.js";
import { CallToolResult, isToolName, parseToolInput, parseToolResult, type ToolInput, type ToolResult } from "./result.js";
import { ProtectedResource, Version } from "./version.js";

export const DEFAULT_BASE_URL = "https://chatgpt.yeet.win";
/** The MCP revision this client asks for. */
export const PROTOCOL_VERSION = "2025-06-18";

export interface YeetClientOptions {
  /** The server, e.g. `https://chatgpt.yeet.win`. The MCP endpoint is this URL itself. */
  baseUrl?: string;
  /** A bearer access token issued by the server's OAuth flow. Leave it out only for the public endpoints. */
  accessToken?: string;
  /** A `fetch` to use instead of the global one. */
  fetch?: typeof globalThis.fetch;
  /** How this client names itself in `initialize`. */
  clientInfo?: { name: string; version: string };
  /** Per request, in milliseconds. Default 30 000. */
  timeoutMs?: number;
}

/** The `initialize` answer. */
export const InitializeResult = z.looseObject({
  protocolVersion: z.string().min(1),
  capabilities: z.looseObject({}),
  serverInfo: z.looseObject({ name: z.string(), version: z.string().optional() }),
  instructions: z.string().optional(),
});
export type InitializeResult = z.infer<typeof InitializeResult>;

/** One entry of `tools/list`, as MCP defines it. */
export const ListedTool = z.looseObject({
  name: z.string().min(1),
  title: z.string().optional(),
  description: z.string().optional(),
  inputSchema: z.looseObject({ type: z.literal("object") }),
  outputSchema: z.looseObject({ type: z.literal("object") }).optional(),
  annotations: z.looseObject({}).optional(),
  _meta: z.record(z.string(), z.unknown()).optional(),
});
export type ListedTool = z.infer<typeof ListedTool>;

const ListToolsResult = z.looseObject({ tools: z.array(ListedTool), nextCursor: z.string().optional() });

const RpcResponse = z.looseObject({
  jsonrpc: z.literal("2.0"),
  id: z.union([z.number(), z.string(), z.null()]).optional(),
  result: z.unknown().optional(),
  error: z.looseObject({ code: z.number(), message: z.string(), data: z.unknown().optional() }).optional(),
});

export interface YeetClient {
  /** Opens the MCP session. Called for you by `listTools` and `callTool` when it has not been yet. */
  initialize(): Promise<InitializeResult>;
  /** Every tool the server lists for this token. */
  listTools(): Promise<ListedTool[]>;
  /**
   * Calls a tool. The arguments are validated against the contract before anything is sent; the result is validated
   * on return. A refusal is thrown as `YeetToolError` with the server's code.
   */
  callTool<N extends ToolName>(name: N, input: ToolInput<N>): Promise<ToolResult<N>>;
  /** `GET /version`: the commits the server runs, whether trading is live, and the limits. No token needed. */
  getVersion(): Promise<Version>;
  /** `GET /.well-known/oauth-protected-resource`: the authorization server and the scopes. No token needed. */
  getProtectedResource(): Promise<ProtectedResource>;
}

/** `resource_metadata="..."` of a `WWW-Authenticate: Bearer` header. */
export function resourceMetadataOf(wwwAuthenticate: string | null): string | null {
  return /\bresource_metadata="([^"]+)"/.exec(wwwAuthenticate ?? "")?.[1] ?? null;
}

/** The JSON-RPC messages of a `text/event-stream` body, in order. */
export function sseMessages(body: string): unknown[] {
  const out: unknown[] = [];
  for (const event of body.split(/\r?\n\r?\n/)) {
    const data = event.split(/\r?\n/).filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
    if (!data) continue;
    try {
      out.push(JSON.parse(data));
    } catch {
      // not a JSON-RPC message (a comment or a keep-alive)
    }
  }
  return out;
}

export function createYeetClient(options: YeetClientOptions = {}): YeetClient {
  const base = (options.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
  const endpoint = `${base}/`;
  const doFetch = options.fetch ?? globalThis.fetch;
  const timeoutMs = options.timeoutMs ?? 30_000;
  const clientInfo = options.clientInfo ?? { name: "@yeet/sdk", version: "0.1.0" };
  let nextId = 1;
  let sessionId: string | null = null;
  let negotiated: string | null = null;
  let opening: Promise<InitializeResult> | null = null;

  const headers = (): Record<string, string> => ({
    "content-type": "application/json",
    accept: "application/json, text/event-stream",
    ...(options.accessToken ? { authorization: `Bearer ${options.accessToken}` } : {}),
    ...(sessionId ? { "mcp-session-id": sessionId } : {}),
    ...(negotiated ? { "mcp-protocol-version": negotiated } : {}),
  });

  async function post(message: Record<string, unknown>): Promise<Response> {
    const res = await doFetch(endpoint, { method: "POST", headers: headers(), body: JSON.stringify(message), signal: AbortSignal.timeout(timeoutMs) });
    if (res.status === 401 || res.status === 403) {
      const www = res.headers.get("www-authenticate");
      const body = (await res.json().catch(() => null)) as { error?: unknown } | null;
      throw new YeetAuthError(res.status, www, resourceMetadataOf(www), typeof body?.error === "string" ? body.error : null);
    }
    if (!res.ok) throw new YeetHttpError(res.status, (await res.text().catch(() => "")).slice(0, 500), endpoint);
    return res;
  }

  async function request(method: string, params?: Record<string, unknown>): Promise<unknown> {
    const id = nextId++;
    const res = await post({ jsonrpc: "2.0", id, method, ...(params ? { params } : {}) });
    const session = res.headers.get("mcp-session-id");
    if (session) sessionId = session;
    const type = res.headers.get("content-type") ?? "";
    const text = await res.text();
    let messages: unknown[];
    if (type.includes("text/event-stream")) messages = sseMessages(text);
    else {
      try {
        messages = [JSON.parse(text)];
      } catch {
        throw new YeetValidationError("protocol", method, [`the answer is not JSON (${type || "no content type"})`]);
      }
    }
    const answers = messages.map((m) => RpcResponse.safeParse(m)).flatMap((p) => (p.success && p.data.id === id ? [p.data] : []));
    const answer = answers[0];
    if (!answer) throw new YeetValidationError("protocol", method, [`no JSON-RPC answer with id ${id}`]);
    if (answer.error) throw new YeetRpcError(answer.error.code, answer.error.message, answer.error.data);
    if (answer.result === undefined) throw new YeetValidationError("protocol", method, ["an answer with neither result nor error"]);
    return answer.result;
  }

  const shaped = <T>(schema: z.ZodType<T>, value: unknown, where: "protocol" | "version", subject: string): T => {
    const parsed = schema.safeParse(value);
    if (!parsed.success) throw new YeetValidationError(where, subject, issuesOf(parsed.error));
    return parsed.data;
  };

  async function getJson(path: string): Promise<unknown> {
    const url = `${base}${path}`;
    const res = await doFetch(url, { headers: { accept: "application/json" }, signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new YeetHttpError(res.status, (await res.text().catch(() => "")).slice(0, 500), url);
    try {
      return await res.json();
    } catch {
      throw new YeetValidationError("protocol", path, ["the answer is not JSON"]);
    }
  }

  function initialize(): Promise<InitializeResult> {
    opening ??= (async () => {
      const result = shaped(InitializeResult, await request("initialize", { protocolVersion: PROTOCOL_VERSION, capabilities: {}, clientInfo }), "protocol", "initialize");
      negotiated = result.protocolVersion;
      const ack = await post({ jsonrpc: "2.0", method: "notifications/initialized" });
      await ack.body?.cancel();
      return result;
    })().catch((error: unknown) => {
      opening = null;
      throw error;
    });
    return opening;
  }

  return {
    initialize,
    async listTools() {
      await initialize();
      const all: ListedTool[] = [];
      let cursor: string | undefined;
      for (let page = 0; page < 50; page++) {
        const result = shaped(ListToolsResult, await request("tools/list", cursor ? { cursor } : undefined), "protocol", "tools/list");
        all.push(...result.tools);
        cursor = result.nextCursor;
        if (!cursor) return all;
      }
      throw new YeetError("tools/list: more than 50 pages");
    },
    async callTool(name, input) {
      if (!isToolName(name)) throw new YeetValidationError("input", String(name), ["not a tool of the YEET contract"]);
      const args = parseToolInput(name, input);
      await initialize();
      const raw = shaped(CallToolResult, await request("tools/call", { name, arguments: args as Record<string, unknown> }), "protocol", name);
      return parseToolResult(name, raw);
    },
    async getVersion() {
      return shaped(Version, await getJson("/version"), "version", "/version");
    },
    async getProtectedResource() {
      return shaped(ProtectedResource, await getJson("/.well-known/oauth-protected-resource"), "protocol", "/.well-known/oauth-protected-resource");
    },
  };
}
