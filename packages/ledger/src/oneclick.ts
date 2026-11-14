/**
 * The few 1Click calls the ledger route makes, over plain fetch. A partner key, when the caller hands one over, rides
 * in the `x-api-key` header of each request and nowhere else: it is not stored, logged or put into an error.
 * API: https://docs.near-intents.org/integration/distribution-channels/1click-api
 */
import { ONECLICK_URL } from "./constants.js";

export class OneClickError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
    this.name = "OneClickError";
  }
}

export interface QuoteRequest {
  dry: boolean;
  swapType: "EXACT_INPUT" | "ANY_INPUT";
  slippageTolerance: number;
  originAsset: string;
  depositType: "INTENTS" | "ORIGIN_CHAIN";
  destinationAsset: string;
  amount: string;
  refundTo: string;
  refundType: "INTENTS" | "ORIGIN_CHAIN";
  recipient: string;
  recipientType: "INTENTS" | "DESTINATION_CHAIN";
  deadline: string;
}
export interface QuoteResponse {
  quote: {
    amountIn: string;
    amountOut: string;
    minAmountOut: string;
    amountInUsd?: string;
    amountOutUsd?: string;
    amountInFormatted?: string;
    amountOutFormatted?: string;
    timeEstimate?: number;
    deadline?: string;
    depositAddress?: string;
    depositMemo?: string;
    chainDepositAddresses?: { blockchain: string; address: string; memo?: string | null }[];
  };
  quoteRequest?: Record<string, unknown>;
  correlationId?: string;
  timestamp?: string;
  signature?: string;
}
export interface RawAnswer {
  /** HTTP status; 0 when no answer arrived. */
  status: number;
  json: any;
  message: string;
}
export interface OneClick {
  readonly authenticated: boolean;
  /** One request; never throws. */
  raw(method: "GET" | "POST", path: string, body?: unknown): Promise<RawAnswer>;
  /** POST /v0/quote. Throws OneClickError unless the answer is a quote. */
  quote(req: QuoteRequest): Promise<QuoteResponse>;
  /** GET /v0/status of a deposit address or ledger deposit account. */
  status(depositAddress: string): Promise<any>;
  /** POST /v0/deposit/submit: tells 1Click which transaction paid a quote (optional; saves it the time to notice). */
  submitDeposit(depositAddress: string, txHash: string): Promise<any>;
}

const short = (v: unknown, n = 200): string => String(v ?? "").replace(/\s+/g, " ").slice(0, n);

export function createOneClick(o: { apiKey?: string | undefined; fetch?: typeof fetch; baseUrl?: string; timeoutMs?: number } = {}): OneClick {
  const doFetch = o.fetch ?? globalThis.fetch;
  const baseUrl = o.baseUrl ?? ONECLICK_URL;
  const timeoutMs = o.timeoutMs ?? 15_000;
  const key = o.apiKey || undefined;
  if (!/^https:\/\//.test(baseUrl)) throw new Error("the 1Click url is https");

  async function raw(method: "GET" | "POST", path: string, body?: unknown): Promise<RawAnswer> {
    let res: Response;
    try {
      res = await doFetch(baseUrl + path, {
        method,
        headers: { accept: "application/json", ...(key ? { "x-api-key": key } : {}), ...(body ? { "content-type": "application/json" } : {}) },
        ...(body ? { body: JSON.stringify(body) } : {}),
        signal: AbortSignal.timeout(timeoutMs),
      });
    } catch (e) {
      const name = (e as Error)?.name;
      return { status: 0, json: null, message: name === "TimeoutError" || name === "AbortError" ? "no answer in time" : "not reachable" };
    }
    let json: any = null;
    try {
      const text = await res.text();
      json = text.length ? JSON.parse(text) : null;
    } catch {
      json = null;
    }
    const m = json?.message ?? json?.errors?.[0]?.detail ?? "";
    return { status: res.status, json, message: short([m].flat().join("; ")) };
  }
  async function ok(method: "GET" | "POST", path: string, body?: unknown): Promise<any> {
    const r = await raw(method, path, body);
    if (r.status < 200 || r.status >= 300 || r.json === null) throw new OneClickError(`1Click ${method} ${path.split("?")[0]}: ${r.status ? `HTTP ${r.status}` : ""} ${r.message}`.trim(), r.status);
    return r.json;
  }
  return {
    authenticated: Boolean(key),
    raw,
    async quote(req) {
      const j = await ok("POST", "/v0/quote", req);
      const q = j?.quote;
      if (!q || typeof q !== "object" || ![q.amountIn, q.amountOut, q.minAmountOut].every((v) => typeof v === "string" && /^\d+$/.test(v))) throw new OneClickError("1Click quote: unexpected shape", 200);
      return j as QuoteResponse;
    },
    status: (depositAddress) => ok("GET", `/v0/status?${new URLSearchParams({ depositAddress })}`),
    submitDeposit: (depositAddress, txHash) => ok("POST", "/v0/deposit/submit", { txHash, depositAddress }),
  };
}
