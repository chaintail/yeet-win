import { z } from "zod";

export const DEFAULT_BASE_URL = "https://1click.chaindefuser.com/v0";

// ---------- schemas (lenient on extra fields, strict on the fields we use) ----------

/**
 * 1Click sends `null` for optional fields it has no value for yet (a pending /status answers
 * `"amountIn": null`, a settled one `"refundReason": null`). Treat a null property as an absent one,
 * so the parsed types stay `string | undefined` and list fields fall back to their default.
 */
function dropNulls(value: unknown): unknown {
  if (value === null || typeof value !== "object" || Array.isArray(value)) return value;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(value)) if (v !== null) out[k] = v;
  return out;
}
const nullsAbsent = <T extends z.ZodType>(schema: T) => z.preprocess(dropNulls, schema);

export const TokenSchema = nullsAbsent(z.looseObject({
  assetId: z.string(),
  decimals: z.number().int(),
  blockchain: z.string(),
  symbol: z.string(),
  price: z.number().optional(),
  priceUpdatedAt: z.string().optional(),
  contractAddress: z.string().optional(),
  coingeckoId: z.string().optional(),
}));
export type Token = z.infer<typeof TokenSchema>;
export const TokensSchema = z.array(TokenSchema);

export const SwapType = z.enum(["EXACT_INPUT", "EXACT_OUTPUT", "FLEX_INPUT", "ANY_INPUT"]);

export const QuoteRequestSchema = z.object({
  dry: z.boolean(),
  swapType: SwapType,
  slippageTolerance: z.number().int().min(0).max(10_000),
  originAsset: z.string(),
  depositType: z.enum(["ORIGIN_CHAIN", "INTENTS", "CONFIDENTIAL_INTENTS"]),
  destinationAsset: z.string(),
  amount: z.string().regex(/^\d+$/, "amount must be an integer string in smallest units"),
  refundTo: z.string(),
  refundType: z.enum(["ORIGIN_CHAIN", "INTENTS", "CONFIDENTIAL_INTENTS"]),
  recipient: z.string(),
  recipientType: z.enum(["DESTINATION_CHAIN", "INTENTS", "CONFIDENTIAL_INTENTS"]),
  deadline: z.string(),
  depositMode: z.enum(["SIMPLE", "MEMO"]).optional(),
  referral: z.string().optional(),
  quoteWaitingTimeMs: z.number().int().optional(),
});
export type QuoteRequest = z.infer<typeof QuoteRequestSchema>;

export const QuoteSchema = nullsAbsent(z.looseObject({
  depositAddress: z.string().optional(),
  depositMemo: z.string().optional(),
  amountIn: z.string(),
  amountInFormatted: z.string(),
  amountInUsd: z.string(),
  minAmountIn: z.string(),
  amountOut: z.string(),
  amountOutFormatted: z.string(),
  amountOutUsd: z.string(),
  minAmountOut: z.string(),
  deadline: z.string().optional(),
  timeWhenInactive: z.string().optional(),
  timeEstimate: z.number(),
  refundFee: z.string().optional(),
  withdrawFee: z.string().optional(),
}));
export type Quote = z.infer<typeof QuoteSchema>;

export const QuoteResponseSchema = z.looseObject({
  correlationId: z.string(),
  timestamp: z.string(),
  signature: z.string(),
  quoteRequest: z.looseObject({}),
  quote: QuoteSchema,
});
export type QuoteResponse = z.infer<typeof QuoteResponseSchema>;

export const STATUSES = [
  "PENDING_DEPOSIT",
  "KNOWN_DEPOSIT_TX",
  "INCOMPLETE_DEPOSIT",
  "PROCESSING",
  "SUCCESS",
  "REFUNDED",
  "FAILED",
] as const;
export const StatusSchema = z.enum(STATUSES);
export type SwapStatus = z.infer<typeof StatusSchema>;

const TxSchema = nullsAbsent(z.looseObject({ hash: z.string(), explorerUrl: z.string().optional() }));

export const SwapDetailsSchema = nullsAbsent(z.looseObject({
  intentHashes: z.array(z.string()).default([]),
  nearTxHashes: z.array(z.string()).default([]),
  amountIn: z.string().optional(),
  amountInFormatted: z.string().optional(),
  amountInUsd: z.string().optional(),
  amountOut: z.string().optional(),
  amountOutFormatted: z.string().optional(),
  amountOutUsd: z.string().optional(),
  slippage: z.number().optional(),
  originChainTxHashes: z.array(TxSchema).default([]),
  destinationChainTxHashes: z.array(TxSchema).default([]),
  refundedAmount: z.string().optional(),
  refundedAmountFormatted: z.string().optional(),
  refundReason: z.string().optional(),
  depositedAmount: z.string().optional(),
  depositedAmountFormatted: z.string().optional(),
  withdrawFee: z.string().optional(),
}));
export type SwapDetails = z.infer<typeof SwapDetailsSchema>;

export const StatusResponseSchema = nullsAbsent(z.looseObject({
  correlationId: z.string(),
  quoteResponse: z.looseObject({}).optional(),
  status: StatusSchema,
  updatedAt: z.string(),
  swapDetails: SwapDetailsSchema.optional(),
}));
export type StatusResponse = z.infer<typeof StatusResponseSchema>;

const ErrorBodySchema = z.looseObject({
  message: z.union([z.string(), z.array(z.string())]).optional(),
  correlationId: z.string().optional(),
});

// ---------- errors ----------

export type OneClickErrorKind = "http" | "network" | "timeout" | "invalid-response";

export class OneClickError extends Error {
  override readonly name = "OneClickError";
  constructor(
    message: string,
    readonly kind: OneClickErrorKind,
    readonly status: number | undefined,
    readonly correlationId: string | undefined,
    readonly path: string,
  ) {
    super(message);
  }

  /** 5xx, network and timeout failures are worth one retry; 4xx are not. */
  get retryable(): boolean {
    return this.kind === "network" || this.kind === "timeout" || (this.status !== undefined && this.status >= 500);
  }

  toJSON() {
    return { name: this.name, message: this.message, kind: this.kind, status: this.status, correlationId: this.correlationId, path: this.path };
  }
}

// ---------- client ----------

export interface OneClickOptions {
  baseUrl?: string;
  /** Partner JWT. Defaults to env ONECLICK_JWT; never logged. */
  jwt?: string | undefined;
  timeoutMs?: number;
  /** Delay before the single retry. */
  retryDelayMs?: number;
  fetch?: typeof fetch;
}

export class OneClickClient {
  readonly baseUrl: string;
  readonly #jwt: string | undefined;
  readonly #timeoutMs: number;
  readonly #retryDelayMs: number;
  readonly #fetch: typeof fetch;

  constructor(opts: OneClickOptions = {}) {
    this.baseUrl = (opts.baseUrl ?? DEFAULT_BASE_URL).replace(/\/+$/, "");
    this.#jwt = "jwt" in opts ? opts.jwt : process.env.ONECLICK_JWT || undefined;
    this.#timeoutMs = opts.timeoutMs ?? 20_000;
    this.#retryDelayMs = opts.retryDelayMs ?? 750;
    this.#fetch = opts.fetch ?? globalThis.fetch;
  }

  get authenticated(): boolean {
    return Boolean(this.#jwt);
  }

  getTokens(): Promise<Token[]> {
    return this.#call("GET", "/tokens", undefined, TokensSchema);
  }

  async quote(req: QuoteRequest): Promise<QuoteResponse> {
    const body = QuoteRequestSchema.parse(req);
    return this.#call("POST", "/quote", body, QuoteResponseSchema);
  }

  submitDeposit(depositAddress: string, txHash: string, memo?: string): Promise<StatusResponse> {
    const body: Record<string, string> = { txHash, depositAddress };
    if (memo) body.memo = memo;
    return this.#call("POST", "/deposit/submit", body, StatusResponseSchema);
  }

  status(depositAddress: string, depositMemo?: string): Promise<StatusResponse> {
    const qs = new URLSearchParams({ depositAddress });
    if (depositMemo) qs.set("depositMemo", depositMemo);
    return this.#call("GET", `/status?${qs}`, undefined, StatusResponseSchema);
  }

  async #call<T extends z.ZodType>(method: string, path: string, body: unknown, schema: T): Promise<z.infer<T>> {
    try {
      return await this.#once(method, path, body, schema);
    } catch (err) {
      if (err instanceof OneClickError && err.retryable) {
        await new Promise((r) => setTimeout(r, this.#retryDelayMs));
        return this.#once(method, path, body, schema);
      }
      throw err;
    }
  }

  async #once<T extends z.ZodType>(method: string, path: string, body: unknown, schema: T): Promise<z.infer<T>> {
    const headers: Record<string, string> = { accept: "application/json" };
    if (body !== undefined) headers["content-type"] = "application/json";
    if (this.#jwt) headers["x-api-key"] = this.#jwt;
    const bare = path.split("?")[0] ?? path;

    let res: Response;
    try {
      res = await this.#fetch(this.baseUrl + path, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(this.#timeoutMs),
      });
    } catch (err) {
      const e = err as Error;
      if (e?.name === "TimeoutError" || e?.name === "AbortError") {
        throw new OneClickError(`1Click ${method} ${bare} timed out after ${this.#timeoutMs} ms`, "timeout", undefined, undefined, bare);
      }
      throw new OneClickError(`1Click ${method} ${bare} network error: ${e?.message ?? String(err)}`, "network", undefined, undefined, bare);
    }

    const text = await res.text();
    let json: unknown;
    try {
      json = text.length ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }

    if (!res.ok) {
      const parsed = ErrorBodySchema.safeParse(json);
      const msg = parsed.success && parsed.data.message !== undefined
        ? [parsed.data.message].flat().join("; ")
        : text.slice(0, 200) || res.statusText || "request failed";
      const correlationId = (parsed.success ? parsed.data.correlationId : undefined) ?? res.headers.get("x-correlation-id") ?? undefined;
      throw new OneClickError(msg, "http", res.status, correlationId, bare);
    }

    const parsed = schema.safeParse(json);
    if (!parsed.success) {
      const cid = (json as { correlationId?: unknown } | undefined)?.correlationId;
      throw new OneClickError(
        `1Click ${method} ${bare} returned an unexpected body: ${z.prettifyError(parsed.error).slice(0, 300)}`,
        "invalid-response",
        res.status,
        typeof cid === "string" ? cid : undefined,
        bare,
      );
    }
    return parsed.data;
  }
}
