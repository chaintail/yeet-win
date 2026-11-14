import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { signerFromSeed } from "../src/keyfile.js";
import type { SignedPayload } from "../src/sign.js";

export function fixture<T = any>(name: string): T {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), "utf8")) as T;
}
/** Path of a receipt this repository publishes under docs/receipts. */
export const receiptPath = (name: string): string => fileURLToPath(new URL(`../../../docs/receipts/${name}`, import.meta.url));
export const receiptText = (name: string): string => readFileSync(receiptPath(name), "utf8");
export const receiptJson = <T = any>(name: string): T => JSON.parse(receiptText(name)) as T;
/** The lines of a .jsonl receipt. */
export const receiptLines = (name: string): any[] => receiptText(name).split("\n").filter((l) => l.trim()).map((l) => JSON.parse(l));

/** The public accounts of the receipts. */
export const USER_ADDRESS = "3pdbUF2a37ANMsnvCHK4PdtvHCnxobF81ULE3rht8mVq";
export const USER_ACCOUNT = "29eb0c97d49c255120301d371e4eff981d1c3a42381badc6267e0bb79616d940";
export const SOLVER_ADDRESS = "At8cFXdbLNEBZ8pTzngsJCagEv8ECf6JuK5iGW3zbvau";
export const SOLVER_ACCOUNT = "92d267dde43be0993edf88347b17ce7aeec183eef0a5f87a0d55a60ea58cc902";

export const USDC = "nep141:sol-5ce3bf3a31af18be40ba30f721101b4341690186.omft.near";
export const WIF = "nep141:sol-b9c68f94ec8fd160137af8cdfe5e61cd68e2afba.omft.near";
export const BOME = "nep141:sol-57d087fd8c460f612f8701f5499ad8b2eec5ab68.omft.near";
export const TRUMP = "nep141:sol-c58e6539c2f2e097c251f8edf11f9c03e581f8d4.omft.near";

/** A settlement transaction as recorded from the chain: its `execute_intents` payloads and the ledger's own events. */
export function chainTx(name: string) {
  const f = fixture(`near-tx-${name}.json`);
  const fc = f.transaction.actions[0].FunctionCall;
  const signed: SignedPayload[] = JSON.parse(Buffer.from(fc.args, "base64").toString("utf8")).signed;
  const events: any[] = f.receipts_outcome.flatMap((o: any) => o.outcome.logs).filter((l: string) => l.startsWith("EVENT_JSON:")).map((l: string) => JSON.parse(l.slice("EVENT_JSON:".length)));
  const executed: { intent_hash: string; account_id: string; nonce: string }[] = events.find((e) => e.event === "intents_executed").data;
  return { raw: f, fc, signed, events, executed };
}

/** Keys made for these tests alone, from fixed bytes: they hold nothing anywhere. */
export const testSigner = (fill: number) => signerFromSeed(new Uint8Array(32).fill(fill));

export interface Call {
  method: string;
  url: string;
  headers: Record<string, string>;
  body: any;
}
type Reply = { status: number; body: unknown } | Error;
/** fetch stand-in: records calls and answers from a handler. */
export function fakeFetch(handler: (call: Call, n: number) => Reply | Promise<Reply>) {
  const calls: Call[] = [];
  const fn = (async (input: string | URL | Request, init?: RequestInit) => {
    const call: Call = { method: init?.method ?? "GET", url: String(input), headers: (init?.headers ?? {}) as Record<string, string>, body: init?.body ? JSON.parse(String(init.body)) : undefined };
    calls.push(call);
    const r = await handler(call, calls.length);
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { fn, calls };
}
/** A NEAR RPC answer for a view call returning `value`. */
export const viewResult = (value: unknown) => ({ status: 200, body: { jsonrpc: "2.0", id: 1, result: { result: [...Buffer.from(JSON.stringify(value))], logs: [] } } });
/** The view method and arguments a NEAR RPC request asks for. */
export function viewOf(call: Call): { method: string; args: any } | null {
  const p = call.body?.params;
  if (call.body?.method !== "query" || p?.request_type !== "call_function") return null;
  return { method: p.method_name, args: JSON.parse(Buffer.from(p.args_base64, "base64").toString("utf8")) };
}
