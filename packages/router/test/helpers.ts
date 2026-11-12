import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { OneClickClient } from "../src/oneclick.js";

export function fixture<T = any>(name: string): T {
  return JSON.parse(readFileSync(fileURLToPath(new URL(`./fixtures/${name}`, import.meta.url)), "utf8")) as T;
}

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
    const call: Call = {
      method: init?.method ?? "GET",
      url: String(input),
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body ? JSON.parse(String(init.body)) : undefined,
    };
    calls.push(call);
    const r = await handler(call, calls.length);
    if (r instanceof Error) throw r;
    return new Response(JSON.stringify(r.body), { status: r.status, headers: { "content-type": "application/json" } });
  }) as typeof fetch;
  return { fn, calls };
}

export function clientWith(handler: Parameters<typeof fakeFetch>[0], opts: { jwt?: string } = {}) {
  const f = fakeFetch(handler);
  const client = new OneClickClient({ fetch: f.fn, jwt: opts.jwt, retryDelayMs: 1, timeoutMs: 200 });
  return { client, calls: f.calls };
}

/** Answer a /quote call the way 1Click does: echo the request, scale the recorded quote to the requested amount. */
export function quoteReply(call: Call, opts: { depositAddress?: string } = {}) {
  const tpl = fixture("quote2-B-intents-res.json");
  const req = call.body;
  const ratio = Number(req.amount) / Number(tpl.quote.amountIn);
  const out = BigInt(Math.floor(Number(tpl.quote.amountOut) * ratio));
  const quote: Record<string, unknown> = {
    ...tpl.quote,
    amountIn: req.amount,
    amountInFormatted: String(Number(req.amount) / 1e6),
    amountInUsd: (Number(tpl.quote.amountInUsd) * ratio).toFixed(12),
    minAmountIn: req.amount,
    amountOut: out.toString(),
    amountOutFormatted: String(Number(out) / 1e6),
    amountOutUsd: (Number(tpl.quote.amountOutUsd) * ratio).toFixed(12),
    minAmountOut: ((out * 99n) / 100n).toString(),
  };
  if (opts.depositAddress) {
    quote.depositAddress = opts.depositAddress;
    quote.deadline = req.deadline;
  }
  return { status: 201, body: { ...tpl, quoteRequest: req, quote, correlationId: `cid-${req.destinationAsset.slice(-12)}` } };
}

// Well-formed addresses (random bytes, not funded wallets).
export const SOL_WALLET = "G4Xr9SPQWYmkXnTB7r4tienHXYU19TYfsff7wfScjNRt";
export const BASE_WALLET = "0x17602fd697f91d31fe551b26a3b12b113789477e";
