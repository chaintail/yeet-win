/**
 * A typed client for the agent endpoint (`https://mcp.yeet.win`, contracts/yeet-agent-tools.json, guide at
 * yeet.win/agents). Coding agents connect here; the plugin for ChatGPT has its own endpoint and the two refuse each
 * other's connections (`WRONG_ROUTE`).
 *
 * The safety model is in the types. A trade has three steps the agent takes in order:
 *
 *   quote()         -> AgentQuote       a firm price; moves nothing
 *   prepareTrade()  -> PreparedTrade    checks the limits; returns the unsigned NEAR Intents message (`request`)
 *   signRequest()   -> SignedRequest    the only way to get one: the person's wallet or the agent's own key signs
 *   submitSignature(SignedRequest)      YEET checks the signature and settles
 *
 * `submitSignature` takes a `SignedRequest` only, and a `SignedRequest` is only made by `signRequest`, which refuses a
 * message addressed to another ledger account than the signer's. Nothing here holds or asks for a key.
 *
 * The agent contract has input schemas and no output schemas. The result shapes below are the fields the agent
 * guide documents and the trade path needs (`quote_id`, `trade_id`, `request`, `status`); every other field passes
 * through untyped.
 */
import { z } from "zod";
import { createMcpTransport, type McpTransportOptions, type ToolCall } from "./client.js";
import { YeetAuthError, YeetError, YeetValidationError, issuesOf } from "./errors.js";
import {
  AGENT_ENDPOINT, AGENT_ERROR_CODES, AgentQuoteId, AgentRequestId, AgentSignature, AgentTradeId, agentErrorCatalog, agentTools,
  type AgentBalanceInput, type AgentHowItWorksInput, type AgentOverviewInput, type AgentPositionsInput, type AgentPrepareTradeInput,
  type AgentQuoteInput, type AgentRegisterKeyInput, type AgentReturnBudgetInput, type AgentTradeStatusInput,
} from "./generated-agent.js";
import { ERROR_CODES, errorCatalog } from "./generated.js";
import { CallToolResult } from "./result.js";

export const DEFAULT_AGENT_URL = AGENT_ENDPOINT.url;
export type AgentToolName = keyof typeof agentTools;

/**
 * A code the agent endpoint may refuse with: its own (`AGENT_ERROR_CODES`) or one of the YEET account's checks
 * (`ERROR_CODES` of the ChatGPT contract, e.g. `TERMS_REQUIRED`), as the agent guide says.
 */
export const AgentErrorCode = z.enum([...new Set([...AGENT_ERROR_CODES, ...ERROR_CODES])] as [string, ...string[]]);
export type AgentErrorCode = (typeof AGENT_ERROR_CODES)[number] | (typeof ERROR_CODES)[number];

/** The meaning of a code: the agent guide's sentence, or the account check's message. */
export function describeAgentError(code: AgentErrorCode): string {
  return code in agentErrorCatalog ? agentErrorCatalog[code as keyof typeof agentErrorCatalog].message : errorCatalog[code as keyof typeof errorCatalog].message;
}

/** A refusal: `{error, message, retryable}`; the guide says it may add `correct_url`, `coins` or `limits`. */
export const AgentRefusal = z.looseObject({
  error: AgentErrorCode,
  message: z.string(),
  retryable: z.boolean(),
  correct_url: z.string().optional(),
  coins: z.array(z.string()).optional(),
  limits: z.record(z.string(), z.unknown()).optional(),
});
export type AgentRefusal = z.infer<typeof AgentRefusal> & { error: AgentErrorCode };

/** An agent tool refused. `code` is from the union; `failure` is the whole body. */
export class YeetAgentToolError extends YeetError {
  readonly code: AgentErrorCode;
  readonly retryable: boolean;
  constructor(readonly tool: AgentToolName, readonly failure: AgentRefusal) {
    super(`${tool}: ${failure.error}: ${failure.message}`);
    this.code = failure.error;
    this.retryable = failure.retryable;
  }
}

/** `signRequest` would not sign: the message is for another ledger account, or names none when one was required. */
export class YeetSignerMismatchError extends YeetError {
  constructor(readonly expected: string, readonly signerId: string | undefined) {
    super(signerId ? `the message is for ledger account ${signerId}, not ${expected}: not signing it` : `the message names no signer_id; expected ${expected}: not signing it`);
  }
}

// ---- documented results (agents.md), loose ----

/** `agent_overview`: `state` is `not_registered`, `awaiting_budget` or `active`; `limits` holds the values in force. */
export const AgentOverview = z.looseObject({
  state: z.string().optional(),
  budget_url: z.string().optional(),
  limits: z.looseObject({ max_trade_usdc: z.string().optional(), max_day_usdc: z.string().optional(), spent_today_usdc: z.string().optional(), left_today_usdc: z.string().optional(), coins: z.array(z.string()).optional() }).optional(),
});
export type AgentOverview = z.infer<typeof AgentOverview>;

/** `agent_register_key`: the link the person opens to approve the budget. */
export const AgentRegistration = z.looseObject({ budget_url: z.string() });
export type AgentRegistration = z.infer<typeof AgentRegistration>;

/** `agent_quote`: a firm quote. It moves nothing. */
export const AgentQuote = z.looseObject({ quote_id: AgentQuoteId });
export type AgentQuote = z.infer<typeof AgentQuote>;

/** The unsigned NEAR Intents message (`raw_ed25519`): sign the exact UTF-8 bytes of `message`. */
export const AgentSignRequest = z.looseObject({
  request_id: AgentRequestId,
  message: z.string().min(1),
  signer_id: z.string().optional(),
  standard: z.string().optional(),
  sign_before: z.string().optional(),
});
export type AgentSignRequest = z.infer<typeof AgentSignRequest>;

/** `agent_prepare_trade`: the trade id and, when there is something to sign, `request`. */
export const PreparedTrade = z.looseObject({ trade_id: AgentTradeId, status: z.string().optional(), request: AgentSignRequest.optional() });
export type PreparedTrade = z.infer<typeof PreparedTrade>;

/** `agent_trade_status`: `status` ends at `success` or `failed`. */
export const AgentTradeStatus = z.looseObject({ trade_id: AgentTradeId.optional(), status: z.string() });
export type AgentTradeStatus = z.infer<typeof AgentTradeStatus>;

/** Any other agent result: plain JSON. */
export const AgentResult = z.record(z.string(), z.unknown());
export type AgentResult = z.infer<typeof AgentResult>;

// ---- signing ----

declare const signedBrand: unique symbol;
/** A signature over one `AgentSignRequest`. Only `signRequest` makes one; `submitSignature` accepts nothing else. */
export type SignedRequest = { readonly request_id: string; readonly signature: string; readonly [signedBrand]: true };
const signedByUs = new WeakSet<object>();

/** Whoever signs: the agent's own ed25519 key, or the person's own YEET wallet through examples/agent-access. */
export interface Signer {
  /** The NEAR Intents ledger account of the key: the 64 hex characters of its 32-byte public key. */
  account: string;
  /** The ed25519 signature over the UTF-8 bytes of `message`, base64 or hex. */
  sign(message: string): string | Promise<string>;
}

/**
 * Signs one request. Refuses (YeetSignerMismatchError) when the message is addressed to another ledger account, and,
 * with `requireSignerId` (the person's own wallet), when it names none.
 */
export async function signRequest(request: AgentSignRequest, signer: Signer, options: { requireSignerId?: boolean } = {}): Promise<SignedRequest> {
  const req = AgentSignRequest.parse(request);
  if ((req.signer_id ?? (options.requireSignerId ? undefined : signer.account)) !== signer.account) throw new YeetSignerMismatchError(signer.account, req.signer_id);
  const signature = AgentSignature.parse(await signer.sign(req.message));
  const signed = Object.freeze({ request_id: req.request_id, signature }) as SignedRequest;
  signedByUs.add(signed);
  return signed;
}

/** A Solana address (base58 of a 32-byte ed25519 public key) as its NEAR Intents ledger account (64 hex). */
export function solanaLedgerAccount(address: string): string {
  const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let n = 0n;
  for (const ch of address) {
    const d = B58.indexOf(ch);
    if (d < 0) throw new YeetError(`${address} is not a base58 address`);
    n = n * 58n + BigInt(d);
  }
  const hex = n.toString(16).padStart(64, "0");
  if (hex.length !== 64) throw new YeetError(`${address} is not a 32-byte key`);
  return hex;
}

// ---- the client ----

export interface YeetAgentClientOptions extends McpTransportOptions {
  /** Default `https://mcp.yeet.win`. */
  baseUrl?: string;
  /** Call tools through a connection the caller already holds (any MCP host) instead of HTTP. */
  call?: ToolCall;
}

type Args<T> = {} extends T ? [input?: T] : [input: T];

export interface YeetAgentClient {
  overview(...input: Args<AgentOverviewInput>): Promise<AgentOverview>;
  howItWorks(...input: Args<AgentHowItWorksInput>): Promise<AgentResult>;
  registerKey(input: AgentRegisterKeyInput): Promise<AgentRegistration>;
  balance(...input: Args<AgentBalanceInput>): Promise<AgentResult>;
  quote(input: AgentQuoteInput): Promise<AgentQuote>;
  /** Takes the quote itself (or its id). Returns the unsigned message; nothing moves until a signature is submitted. */
  prepareTrade(quote: AgentQuote | AgentPrepareTradeInput, options?: Omit<AgentPrepareTradeInput, "quote_id">): Promise<PreparedTrade>;
  /** Takes the output of `signRequest` only. */
  submitSignature(signed: SignedRequest): Promise<AgentResult>;
  tradeStatus(input: AgentTradeStatusInput): Promise<AgentTradeStatus>;
  positions(...input: Args<AgentPositionsInput>): Promise<AgentResult>;
  returnBudget(...input: Args<AgentReturnBudgetInput>): Promise<AgentResult>;
  /** Reads `agent_trade_status` until `success` or `failed`, or `polls` reads. */
  waitForTrade(tradeId: string, options?: { polls?: number; intervalMs?: number; wait?: (ms: number) => Promise<unknown> }): Promise<AgentTradeStatus>;
  /** Any agent tool by name: input validated, result returned as plain JSON. */
  callTool(name: AgentToolName, input: Record<string, unknown>): Promise<AgentResult>;
}

/** The JSON of a result: `structuredContent`, or the first text block. */
function jsonOf(tool: AgentToolName, env: z.infer<typeof CallToolResult>): unknown {
  if (env.structuredContent !== undefined) return env.structuredContent;
  const text = (env.content ?? []).find((b) => b.type === "text" && typeof b.text === "string")?.text;
  if (text === undefined) throw new YeetValidationError(env.isError ? "failure" : "output", tool, ["$.content: no text block"]);
  try {
    return JSON.parse(text);
  } catch {
    throw new YeetValidationError(env.isError ? "failure" : "output", tool, [`$.content: the text is not JSON: ${text.slice(0, 120)}`]);
  }
}

/** Validates an agent tool result: a refusal becomes YeetAgentToolError, a shape the guide does not describe YeetValidationError. */
export function parseAgentResult<T>(tool: AgentToolName, raw: unknown, schema: z.ZodType<T>): T {
  const env = CallToolResult.safeParse(raw);
  if (!env.success) throw new YeetValidationError("protocol", tool, issuesOf(env.error));
  const body = jsonOf(tool, env.data);
  if (env.data.isError) {
    const failure = AgentRefusal.safeParse(body);
    if (!failure.success) throw new YeetValidationError("failure", tool, issuesOf(failure.error));
    throw new YeetAgentToolError(tool, failure.data as AgentRefusal);
  }
  const out = schema.safeParse(body);
  if (!out.success) throw new YeetValidationError("output", tool, issuesOf(out.error));
  return out.data;
}

export function createYeetAgentClient(options: YeetAgentClientOptions = {}): YeetAgentClient {
  const call: ToolCall = options.call ?? createMcpTransport({ clientInfo: { name: "yeet-sdk-agent", version: "0.1.0" }, ...options, baseUrl: options.baseUrl ?? DEFAULT_AGENT_URL }).call;

  async function run<T>(name: AgentToolName, input: unknown, schema: z.ZodType<T>): Promise<T> {
    const args = (agentTools[name].input as z.ZodType).safeParse(input ?? {});
    if (!args.success) throw new YeetValidationError("input", name, issuesOf(args.error));
    let raw: unknown;
    try {
      raw = await call(name, args.data as Record<string, unknown>);
    } catch (e) {
      // WRONG_ROUTE arrives as HTTP 403 with a JSON-RPC error whose data carries the code and the right endpoint.
      const data = e instanceof YeetAuthError ? AgentRefusal.partial({ message: true, retryable: true }).safeParse(e.rpcData) : null;
      if (data?.success) throw new YeetAgentToolError(name, { message: e instanceof Error ? e.message : "", retryable: false, ...data.data } as AgentRefusal);
      throw e;
    }
    return parseAgentResult(name, raw, schema);
  }

  const client: YeetAgentClient = {
    overview: (input) => run("agent_overview", input, AgentOverview),
    howItWorks: (input) => run("agent_how_it_works", input, AgentResult),
    registerKey: (input) => run("agent_register_key", input, AgentRegistration),
    balance: (input) => run("agent_balance", input, AgentResult),
    quote: (input) => run("agent_quote", input, AgentQuote),
    prepareTrade: (quote, extra = {}) => run("agent_prepare_trade", { quote_id: quote.quote_id, ...("revision" in quote && quote.revision !== undefined ? { revision: quote.revision } : {}), ...("account" in quote && quote.account ? { account: quote.account } : {}), ...extra }, PreparedTrade),
    async submitSignature(signed) {
      if (!signedByUs.has(signed)) throw new YeetError("submitSignature takes the result of signRequest only");
      return run("agent_submit_signature", { request_id: signed.request_id, signature: signed.signature }, AgentResult);
    },
    tradeStatus: (input) => run("agent_trade_status", input, AgentTradeStatus),
    positions: (input) => run("agent_positions", input, AgentResult),
    returnBudget: (input) => run("agent_return_budget", input, AgentResult),
    async waitForTrade(tradeId, { polls = 40, intervalMs = 3000, wait = (ms: number) => new Promise((r) => setTimeout(r, ms)) } = {}) {
      let st = await client.tradeStatus({ trade_id: tradeId });
      for (let i = 1; i < polls && !["success", "failed"].includes(st.status); i++) {
        await wait(intervalMs);
        st = await client.tradeStatus({ trade_id: tradeId });
      }
      return st;
    },
    callTool: (name, input) => {
      if (!Object.hasOwn(agentTools, name)) return Promise.reject(new YeetValidationError("input", String(name), ["not a tool of the YEET agent contract"]));
      return run(name, input, AgentResult);
    },
  };
  return client;
}
