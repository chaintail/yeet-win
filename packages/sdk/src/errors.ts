/**
 * The server's error model.
 *
 * A tool that refuses answers with an MCP error result: `isError: true`, one text block whose text is the JSON
 * `{error, message, retryable, ...}` (`Failure`, from the contract's `$defs.failure`), and no `structuredContent`.
 * The codes are the contract's `x-yeet-errors`; each tool lists the ones it may return (`tools[name].errors`).
 * Transport-level refusals (no sign-in, a JSON-RPC error) are separate classes below.
 */
import { z } from "zod";
import { ERROR_CODES, Failure, HttpsUrl, errorCatalog, tools } from "./generated.js";

/** A failure code of the YEET server. */
export const YeetErrorCode = z.enum(ERROR_CODES);
export type YeetErrorCode = z.infer<typeof YeetErrorCode>;

export type ToolName = keyof typeof tools;

export interface YeetErrorInfo {
  code: YeetErrorCode;
  /** The card's short title for it. */
  title: string;
  /** What it means, in one sentence. */
  message: string;
  /** true: the same call may succeed later without a change. */
  retryable: boolean;
  /** The tools that may return it. */
  tools: ToolName[];
}

/** The documented meaning of a code, and which tools may return it. */
export function describeError(code: YeetErrorCode): YeetErrorInfo {
  const entry = errorCatalog[code];
  const names = (Object.keys(tools) as ToolName[]).filter((name) => (tools[name].errors as readonly string[]).includes(code));
  return { code, title: entry.title, message: entry.message, retryable: entry.retryable, tools: names };
}

export const isYeetErrorCode = (value: unknown): value is YeetErrorCode => YeetErrorCode.safeParse(value).success;

/**
 * Result `_meta["yeet/failure"]` on an error result: the part of the refusal a card draws, for hosts that hand the
 * card only the result's `_meta` (docs/CARDS.md). The model never reads it.
 */
export const FailureMeta = z.strictObject({
  error: YeetErrorCode,
  message: z.string().min(1).max(500),
  fund_url: HttpsUrl.optional(),
  terms: z.strictObject({ mode: z.enum(["chat", "page"]), page_url: HttpsUrl.optional() }).optional(),
});
export type FailureMeta = z.infer<typeof FailureMeta>;

/** Base class of everything this SDK throws. */
export class YeetError extends Error {
  constructor(message: string, options?: ErrorOptions) {
    super(message, options);
    this.name = new.target.name;
  }
}

/** A tool refused: the server's own failure, validated against the contract. */
export class YeetToolError extends YeetError {
  readonly code: YeetErrorCode;
  readonly retryable: boolean;
  /** true when the contract lists this code for the tool. */
  readonly documented: boolean;
  constructor(
    readonly tool: ToolName,
    readonly failure: Failure,
    /** The card-only copy, when the server sent one. */
    readonly failureMeta?: FailureMeta,
  ) {
    super(`${tool}: ${failure.error}: ${failure.message}`);
    this.code = failure.error;
    this.retryable = failure.retryable;
    this.documented = (tools[tool].errors as readonly string[]).includes(failure.error);
  }
}

/** HTTP 401 or 403 from the MCP endpoint: no sign-in, an expired token, or a token without the tool's scope. */
export class YeetAuthError extends YeetError {
  constructor(
    readonly status: number,
    /** The `WWW-Authenticate` header, as sent. */
    readonly wwwAuthenticate: string | null,
    /** `resource_metadata` from that header: where the server says how to sign in. */
    readonly resourceMetadataUrl: string | null,
    /** The OAuth error in the body (`invalid_token`, `insufficient_scope`), when there is one. */
    readonly oauthError: string | null,
    /** `error.data` of a JSON-RPC error in the body, e.g. `{error: "WRONG_ROUTE", correct_url}` from the agent endpoint. */
    readonly rpcData?: unknown,
  ) {
    super(`YEET server answered HTTP ${status}${oauthError ? ` (${oauthError})` : ""}: sign in through the server's OAuth flow and pass the access token`);
  }
}

/** Any other HTTP status that is not a success. */
export class YeetHttpError extends YeetError {
  constructor(readonly status: number, readonly body: string, readonly url: string) {
    super(`${url} answered HTTP ${status}`);
  }
}

/** A JSON-RPC error object from the server (unknown method, unknown tool, malformed params). */
export class YeetRpcError extends YeetError {
  constructor(readonly code: number, message: string, readonly data?: unknown) {
    super(`JSON-RPC error ${code}: ${message}`);
  }
}

/**
 * A value does not have the shape the contract gives it. `where` says which side: `input` is checked before anything
 * is sent; `output`, `meta`, `failure`, `protocol` and `version` are what the server answered.
 */
export class YeetValidationError extends YeetError {
  constructor(
    readonly where: "input" | "output" | "meta" | "failure" | "protocol" | "version",
    readonly subject: string,
    /** One "path: reason" line per problem. */
    readonly issues: string[],
  ) {
    super(`${subject}: ${where} does not match the contract: ${issues.slice(0, 5).join("; ")}${issues.length > 5 ? ` (+${issues.length - 5} more)` : ""}`);
  }
}

export function issuesOf(error: z.ZodError): string[] {
  return error.issues.map((i) => `${["$", ...i.path].join(".")}: ${i.message}`);
}
