/**
 * A quote on the ledger route, from the person's side: what a buy or a sell would give and receive, priced from
 * public 1Click dry quotes with `intents.near` on both sides (`depositType: INTENTS`, `recipientType: INTENTS`), and
 * the ledger's own fee read from the contract. No key, no API key, nothing that can be paid.
 *
 * The terms are the ones the route asks a person to sign: for each coin, the quote's `minAmountOut` less the ledger
 * fee on the counterparty's side (`receivedFor`). The person signs one `token_diff` for exactly those terms
 * (message.ts) and receives at least that much; the counterparty that fills it may hand over more.
 * A dry quote is a price at one moment. The firm terms of a trade come from the party that fills it.
 */
import { LEDGER_ACCOUNT, TOKEN_ID } from "./constants.js";
import { receivedFor } from "./intents.js";
import type { Exchange } from "./message.js";
import type { Ledger } from "./near.js";
import type { OneClick, QuoteResponse } from "./oneclick.js";

export interface LegQuote {
  symbol: string;
  tokenId: string;
  /** What the person gives for this leg (raw): the paying token for a buy, the coin for a sell. */
  amountIn: string;
  /** What 1Click was asked to price (raw): for a sell, the coin left after the ledger fee. */
  priced: string;
  amountOut: string;
  minAmountOut: string;
  /** The least the person receives for this leg (raw): `minAmountOut` less the ledger fee. */
  atLeast: string;
  amountInUsd: number | null;
  amountOutUsd: number | null;
  timeEstimate: number | null;
}
export interface TradeQuote {
  side: "buy" | "sell";
  account: string;
  payTokenId: string;
  feePips: number;
  slippageBps: number;
  legs: LegQuote[];
  /** The exchange the person signs: hand it to buildIntentMessage(). */
  exchange: Exchange;
  /** 1 - value out / value in, from 1Click's USD figures at `minAmountOut`, in percent; null without USD figures. */
  costPercent: number | null;
  quotedAt: string;
}

const num = (v: unknown): number | null => {
  const n = typeof v === "string" || typeof v === "number" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : null;
};

/** One dry 1Click quote, ledger to ledger, for `account`. */
export async function dryLedgerQuote(o: { client: OneClick; originAsset: string; destinationAsset: string; amount: bigint; account: string; slippageBps: number; deadlineMs: number }): Promise<QuoteResponse> {
  if (!TOKEN_ID.test(o.originAsset) || !TOKEN_ID.test(o.destinationAsset)) throw new Error("token id must be nep141:<contract>");
  if (!LEDGER_ACCOUNT.test(o.account)) throw new Error("the ledger account is 64 hex characters");
  if (o.amount <= 0n) throw new Error("amount must be positive");
  const res = await o.client.quote({ dry: true, swapType: "EXACT_INPUT", slippageTolerance: o.slippageBps, originAsset: o.originAsset, depositType: "INTENTS", destinationAsset: o.destinationAsset, amount: o.amount.toString(), refundTo: o.account, refundType: "INTENTS", recipient: o.account, recipientType: "INTENTS", deadline: new Date(o.deadlineMs).toISOString() });
  const q = res.quote;
  if (BigInt(q.amountIn) !== o.amount) throw new Error(`quote amountIn ${q.amountIn} differs from the request`);
  if (BigInt(q.minAmountOut) <= 0n || BigInt(q.minAmountOut) > BigInt(q.amountOut)) throw new Error("quote has no usable minimum");
  if (q.depositAddress) throw new Error("a dry quote returned a deposit account");
  return res;
}

/**
 * Quotes a buy (`legs[i].amountIn` of the paying token into each coin) or a sell (`legs[i].amountIn` of each coin
 * into the paying token) for the ledger account `account`.
 */
export async function quoteTrade(o: { client: OneClick; ledger: Ledger; side: "buy" | "sell"; account: string; payTokenId: string; legs: { symbol: string; tokenId: string; amountIn: bigint }[]; slippageBps?: number; now?: () => number }): Promise<TradeQuote> {
  const now = o.now ?? Date.now;
  const slippageBps = o.slippageBps ?? 100;
  if (!o.legs.length || o.legs.length > 5) throw new Error("1 to 5 coins");
  const ids = new Set([o.payTokenId]);
  for (const l of o.legs) {
    if (ids.has(l.tokenId)) throw new Error(`${l.symbol}: token listed twice`);
    ids.add(l.tokenId);
  }
  const feePips = await o.ledger.fee();
  const deadlineMs = now() + 10 * 60_000;
  const legs = await Promise.all(
    o.legs.map(async (l): Promise<LegQuote> => {
      // a sell: the counterparty holds the coin less the ledger fee, and that is what it can sell
      const priced = o.side === "buy" ? l.amountIn : receivedFor(l.amountIn, feePips);
      const [from, to] = o.side === "buy" ? [o.payTokenId, l.tokenId] : [l.tokenId, o.payTokenId];
      const r = await dryLedgerQuote({ client: o.client, originAsset: from, destinationAsset: to, amount: priced, account: o.account, slippageBps, deadlineMs });
      const q = r.quote as QuoteResponse["quote"] & { amountInUsd?: string; amountOutUsd?: string };
      const atLeast = receivedFor(q.minAmountOut, feePips);
      if (atLeast <= 0n) throw new Error(`${l.symbol}: amount too small`);
      return { symbol: l.symbol, tokenId: l.tokenId, amountIn: l.amountIn.toString(), priced: priced.toString(), amountOut: q.amountOut, minAmountOut: q.minAmountOut, atLeast: atLeast.toString(), amountInUsd: num(q.amountInUsd), amountOutUsd: num(q.amountOutUsd), timeEstimate: q.timeEstimate ?? null };
    }),
  );
  const exchange: Exchange =
    o.side === "buy"
      ? { gives: [{ tokenId: o.payTokenId, amount: legs.reduce((a, l) => a + BigInt(l.amountIn), 0n).toString() }], receives: legs.map((l) => ({ tokenId: l.tokenId, min: l.atLeast })) }
      : { gives: legs.map((l) => ({ tokenId: l.tokenId, amount: l.amountIn })), receives: [{ tokenId: o.payTokenId, min: legs.reduce((a, l) => a + BigInt(l.atLeast), 0n).toString() }] };
  // value at the minimum the person signs for, against the value given
  let costPercent: number | null = null;
  if (legs.every((l) => l.amountInUsd !== null && l.amountOutUsd !== null && BigInt(l.amountOut) > 0n)) {
    const inUsd = legs.reduce((a, l) => a + l.amountInUsd! * (Number(l.amountIn) / Number(l.priced)), 0);
    const outUsd = legs.reduce((a, l) => a + l.amountOutUsd! * (Number(l.atLeast) / Number(l.amountOut)), 0);
    if (inUsd > 0) costPercent = Math.round((1 - outUsd / inUsd) * 10_000) / 100;
  }
  return { side: o.side, account: o.account, payTokenId: o.payTokenId, feePips, slippageBps, legs, exchange, costPercent, quotedAt: new Date(now()).toISOString() };
}
