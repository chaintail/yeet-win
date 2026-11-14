/**
 * NEAR JSON-RPC, read side, and the ledger's view methods. Plain fetch against public endpoints: no key, no cost.
 * RPC reference: https://docs.near.org/api/rpc/contracts#call-a-contract-function (`query` / `call_function`).
 * Views used (near/intents dbad9c8): `simulate_intents`, `current_salt`, `fee`, NEP-245 `mt_batch_balance_of` and
 * `mt_tokens_for_owner`, `is_nonce_used`.
 */
import { NEAR_RPC_URLS, VERIFIER, type Stage } from "./constants.js";
import type { SignedPayload } from "./sign.js";

export class NearRpcError extends Error {
  constructor(
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "NearRpcError";
  }
}
/** A view call that ran and panicked: `panic` is the contract's message. */
export class ViewPanic extends Error {
  constructor(
    readonly panic: string,
    readonly raw: string,
  ) {
    super(panic);
    this.name = "ViewPanic";
  }
}

export interface NearRpc {
  readonly urls: readonly string[];
  /** Result of an RPC method; throws NearRpcError with the node's error object in `.data`. */
  call(method: string, params: unknown): Promise<any>;
  /** JSON result of a view method. A contract panic becomes ViewPanic. */
  view(account: string, method: string, args?: unknown): Promise<any>;
}
export interface NearRpcOptions {
  urls?: readonly string[];
  fetch?: typeof fetch;
  timeoutMs?: number;
  retries?: number;
  retryDelayMs?: number;
}

/** The contract's own words out of the node's wrapping (`... GuestPanic { panic_msg: "…" }`). */
export function panicMessage(text: string): string {
  const m = /panic_msg:\s*\\?"((?:[^"\\]|\\.)*?)\\?"\s*}/.exec(text) ?? /Smart contract panicked: (.*)/.exec(text);
  return (m ? m[1]! : text).replace(/\\+"/g, '"').slice(0, 600);
}

/** An RPC client over a list of endpoints; an endpoint that fails at the transport level is skipped. */
export function createNearRpc(o: NearRpcOptions = {}): NearRpc {
  const urls = o.urls ?? NEAR_RPC_URLS;
  const doFetch = o.fetch ?? globalThis.fetch;
  const timeoutMs = o.timeoutMs ?? 20_000;
  const retries = o.retries ?? 3;
  const retryDelayMs = o.retryDelayMs ?? 2000;
  if (!urls.length) throw new Error("no NEAR RPC url");
  for (const u of urls) if (!/^https:\/\//.test(u)) throw new Error("NEAR RPC urls are https");

  async function once(url: string, method: string, params: unknown): Promise<any> {
    const res = await doFetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }), signal: AbortSignal.timeout(timeoutMs) });
    if (!res.ok) throw new NearRpcError(`NEAR RPC HTTP ${res.status}`);
    return res.json();
  }
  async function call(method: string, params: unknown): Promise<any> {
    let last: NearRpcError | undefined;
    // the public endpoints rate-limit (HTTP 429): when every endpoint refused at the transport level, wait and go round again
    for (let round = 0; round <= retries; round++) {
      if (round) await new Promise((r) => setTimeout(r, retryDelayMs * round));
      for (const url of urls) {
        let body: any;
        try {
          body = await once(url, method, params);
        } catch (e) {
          last = e instanceof NearRpcError ? e : new NearRpcError(`NEAR RPC unreachable: ${(e as Error)?.message ?? e}`);
          continue;
        }
        if (body?.error) throw new NearRpcError(String(body.error?.data?.message ?? body.error?.cause?.name ?? body.error?.message ?? "NEAR RPC error").slice(0, 400), body.error);
        return body.result;
      }
    }
    throw last ?? new NearRpcError("NEAR RPC unreachable");
  }
  async function view(account: string, method: string, args: unknown = {}): Promise<any> {
    let r: any;
    try {
      r = await call("query", { request_type: "call_function", finality: "final", account_id: account, method_name: method, args_base64: Buffer.from(JSON.stringify(args)).toString("base64") });
    } catch (e) {
      const text = e instanceof NearRpcError ? JSON.stringify(e.data ?? e.message) : "";
      if (/GuestPanic|wasm execution failed|CONTRACT_EXECUTION_ERROR|FunctionCallError/.test(text)) throw new ViewPanic(panicMessage(text), text);
      throw e;
    }
    if (r?.error) throw new ViewPanic(panicMessage(String(r.error)), String(r.error));
    if (!Array.isArray(r?.result)) throw new NearRpcError("view call returned no result");
    const text = Buffer.from(r.result).toString("utf8");
    return text.length ? JSON.parse(text) : null;
  }
  return { call, view, urls };
}

/**
 * The check that refused, from the contract's message (`DefuseError` texts, contracts/defuse/core/src/error.rs), in
 * the order `Engine::execute_signed_intent` runs them (constants.ts STAGES).
 */
export function classifyPanic(message: string): { stage: Stage; code: string } {
  const t = String(message);
  const rules: [RegExp, Stage, string][] = [
    [/invalid signature/, "signature", "INVALID_SIGNATURE"],
    [/wrong verifying_contract/, "verifying_contract", "WRONG_VERIFYING_CONTRACT"],
    [/deadline has expired/, "deadline", "DEADLINE_EXPIRED"],
    [/doesn't exist for account/, "public_key", "PUBLIC_KEY_NOT_EXIST"],
    [/invalid salt/, "nonce_salt", "INVALID_SALT"],
    [/deadline is greater than nonce/, "nonce_deadline", "DEADLINE_GREATER_THAN_NONCE"],
    [/nonce was already expired/, "nonce_expiry", "NONCE_EXPIRED"],
    [/nonce was already used/, "nonce_unused", "NONCE_USED"],
    [/insufficient balance or overflow/, "intent_execution", "INSUFFICIENT_BALANCE"],
    [/invalid intent/, "intent_execution", "INVALID_INTENT"],
    [/invariant violated/, "invariant", "INVARIANT_VIOLATED"],
    [/JSON: |deserialize|invalid type|unknown variant|missing field/i, "payload_json", "BAD_ENCODING"],
  ];
  for (const [re, stage, code] of rules) if (re.test(t)) return { stage, code };
  return { stage: "unknown", code: "UNKNOWN" };
}

export type Simulation =
  | { ok: true; output: unknown }
  | { ok: false; stage: Stage; code: string; message: string; output?: unknown };

export interface Ledger {
  readonly contract: string;
  /** Current 4-byte salt, hex (rotates; read before building a nonce). */
  currentSalt(): Promise<string>;
  /** Protocol fee in pips (1/1,000,000). */
  fee(): Promise<number>;
  /** Balances of `tokenIds` for `accountId`, in order. */
  balances(accountId: string, tokenIds: string[]): Promise<bigint[]>;
  /** Every token id `accountId` holds (NEP-245 enumeration, paged). */
  tokensForOwner(accountId: string): Promise<string[]>;
  /** The account's whole portfolio inside the ledger; zero balances left out. */
  holdings(accountId: string): Promise<{ tokenId: string; amount: bigint }[]>;
  isNonceUsed(accountId: string, nonce: string): Promise<boolean>;
  /**
   * `simulate_intents`: a free view call that runs the same engine as `execute_intents` on a copy of the state.
   *   {ok: true}                                  every payload passed every check and all tokens net to zero
   *   {ok: false, code: 'INVARIANT_VIOLATED'}     every payload passed; the diffs do not net to zero (a lone side)
   *   {ok: false, stage, code, message}           the contract panicked: the first check that refused, in its own words
   */
  simulate(signed: SignedPayload[]): Promise<Simulation>;
}

/** The ledger's views over an RPC client. */
export function createLedger(o: { rpc?: NearRpc; contract?: string } = {}): Ledger {
  const rpc = o.rpc ?? createNearRpc();
  const contract = o.contract ?? VERIFIER;
  const view = (method: string, args?: unknown) => rpc.view(contract, method, args);
  const ledger: Ledger = {
    contract,
    currentSalt: async () => {
      const s = await view("current_salt");
      if (typeof s !== "string" || !/^[0-9a-f]{8}$/.test(s)) throw new NearRpcError("current_salt returned an unexpected shape");
      return s;
    },
    fee: async () => {
      const f = Number(await view("fee"));
      if (!Number.isInteger(f) || f < 0 || f >= 1_000_000) throw new NearRpcError("fee returned an unexpected shape");
      return f;
    },
    async balances(accountId, tokenIds) {
      if (!tokenIds.length) return [];
      const r = await view("mt_batch_balance_of", { account_id: accountId, token_ids: tokenIds });
      if (!Array.isArray(r) || r.length !== tokenIds.length) throw new NearRpcError("mt_batch_balance_of returned an unexpected shape");
      return r.map((x: string) => BigInt(x));
    },
    async tokensForOwner(accountId) {
      const ids: string[] = [];
      const pageSize = 100;
      for (let page = 0; page < 10; page++) {
        const r = await view("mt_tokens_for_owner", { account_id: accountId, from_index: String(ids.length), limit: pageSize });
        if (!Array.isArray(r)) throw new NearRpcError("mt_tokens_for_owner returned an unexpected shape");
        ids.push(...r.map((t: { token_id: string }) => t.token_id));
        if (r.length < pageSize) break;
      }
      return ids;
    },
    async holdings(accountId) {
      const ids = await ledger.tokensForOwner(accountId);
      if (!ids.length) return [];
      const bal = await ledger.balances(accountId, ids);
      return ids.map((tokenId, i) => ({ tokenId, amount: bal[i]! })).filter((h) => h.amount > 0n);
    },
    isNonceUsed: async (accountId, nonce) => Boolean(await view("is_nonce_used", { account_id: accountId, nonce })),
    async simulate(signed) {
      let output: any;
      try {
        output = await view("simulate_intents", { signed });
      } catch (e) {
        if (!(e instanceof ViewPanic)) throw e;
        return { ok: false, ...classifyPanic(e.panic), message: e.panic };
      }
      if (output?.invariant_violated) return { ok: false, stage: "invariant", code: "INVARIANT_VIOLATED", message: "token deltas do not net to zero", output };
      return { ok: true, output };
    },
  };
  return ledger;
}
