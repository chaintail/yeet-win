/**
 * The one message a person approves for a trade on the ledger route, and the check that a message about to be signed
 * is exactly the stated exchange and nothing else.
 *
 * One message per trade, whatever the number of coins: a single `token_diff` intent, signed `raw_ed25519`.
 *   buy:  -total of the paying token, +minimum of each coin
 *   sell: -amount of each coin, +minimum of the paying token
 * The signer id is the hex of the ed25519 public key: the person's own account inside `intents.near`. The message
 * names no other receiver, cannot move anything else, and stops being valid at its deadline.
 */
import { b64, utf8 } from "./codec.js";
import { LEDGER_ACCOUNT, TOKEN_ID, VERIFIER } from "./constants.js";
import { payloadString, tokenDiff, type Amount, type Diff } from "./intents.js";
import { buildNonce, parseNonce } from "./nonce.js";
import { ledgerAccountOf, messageHash } from "./sign.js";

export interface Gives {
  tokenId: string;
  /** Raw amount given, positive. */
  amount: Amount;
}
export interface Receives {
  tokenId: string;
  /** Raw minimum received, positive. */
  min: Amount;
}
export interface Exchange {
  gives: Gives[];
  receives: Receives[];
}
export interface IntentMessage {
  standard: "raw_ed25519";
  /** The person's ledger account: hex of the 32 public key bytes. */
  signerId: string;
  verifyingContract: string;
  /** ISO time the message stops being valid. */
  deadline: string;
  nonce: string;
  /** The exact text to sign: its UTF-8 bytes, no prefix, no hash. */
  message: string;
  messageBase64: string;
  /** The hash the contract will report for it (`intent_hash`). */
  hash: string;
  gives: { tokenId: string; amount: string }[];
  receives: { tokenId: string; min: string }[];
}

const UINT = /^(0|[1-9][0-9]{0,38})$/;
const iso = (ms: number): string => new Date(ms).toISOString();

/** The token_diff an exchange states: token id -> signed amount. Throws when a token is listed twice or an amount is not positive. */
export function diffOf(x: Exchange): Diff {
  const d: Diff = {};
  if (!x.gives?.length || !x.receives?.length) throw new Error("an exchange gives and receives something");
  const put = (id: string, raw: Amount, sign: bigint) => {
    if (!TOKEN_ID.test(id)) throw new Error(`token id must be nep141:<contract>: ${id}`);
    if (!UINT.test(String(raw)) || BigInt(raw) === 0n) throw new Error("amounts are positive integers");
    if (d[id] !== undefined) throw new Error("token listed twice");
    d[id] = sign * BigInt(raw);
  };
  for (const g of x.gives) put(g.tokenId, g.amount, -1n);
  for (const r of x.receives) put(r.tokenId, r.min, 1n);
  return d;
}

/**
 * Builds the message. `address` is the person's Solana wallet address (their ed25519 public key in base58);
 * `saltHex` is the ledger's `current_salt`; the nonce ends with the message.
 */
export function buildIntentMessage(o: { address: string; exchange: Exchange; deadlineMs: number; saltHex: string; random?: Uint8Array }): IntentMessage {
  const signerId = ledgerAccountOf(o.address);
  const deadline = iso(o.deadlineMs);
  const nonce = buildNonce({ saltHex: o.saltHex, deadlineMs: o.deadlineMs, random: o.random });
  const message = payloadString({ signerId, deadline, nonce, intents: [tokenDiff(diffOf(o.exchange))] });
  return {
    standard: "raw_ed25519",
    signerId,
    verifyingContract: VERIFIER,
    deadline,
    nonce,
    message,
    messageBase64: b64(utf8(message)),
    hash: messageHash(message),
    gives: o.exchange.gives.map((g) => ({ tokenId: g.tokenId, amount: BigInt(g.amount).toString() })),
    receives: o.exchange.receives.map((r) => ({ tokenId: r.tokenId, min: BigInt(r.min).toString() })),
  };
}
/** A buy: one paying token for the whole basket, a minimum of every coin. */
export function buildBuyMessage(o: { address: string; pay: Gives; receive: Receives[]; deadlineMs: number; saltHex: string; random?: Uint8Array }): IntentMessage {
  return buildIntentMessage({ address: o.address, exchange: { gives: [o.pay], receives: o.receive }, deadlineMs: o.deadlineMs, saltHex: o.saltHex, random: o.random });
}
/** A sell: each coin given, a minimum of one paying token received. */
export function buildSellMessage(o: { address: string; give: Gives[]; receive: Receives; deadlineMs: number; saltHex: string; random?: Uint8Array }): IntentMessage {
  return buildIntentMessage({ address: o.address, exchange: { gives: o.give, receives: [o.receive] }, deadlineMs: o.deadlineMs, saltHex: o.saltHex, random: o.random });
}

export class IntentRefused extends Error {
  readonly code = "INTENT_REFUSED";
  constructor(readonly reason: string) {
    super(`intent refused: ${reason}`);
    this.name = "IntentRefused";
  }
}
const refuse = (why: string): never => {
  throw new IntentRefused(why);
};

export interface ExpectedIntent extends Exchange {
  /** The wallet that is about to sign (Solana address). The message must be for this wallet's own ledger account. */
  address: string;
  deadline: {
    /** The message must still be valid at this time (epoch ms): e.g. now, or the time the approval request itself ends. */
    notBefore: number;
    /** The message must have ended by this time (epoch ms): bounds how long an approval stays usable. */
    notAfter: number;
  };
  /** When given, the nonce must carry this salt (the ledger's `current_salt`). */
  saltHex?: string;
}
export interface CheckedIntent {
  signerId: string;
  deadline: string;
  deadlineMs: number;
  nonce: string;
  hash: string;
}

/**
 * Throws IntentRefused unless `message` is exactly the stated exchange and nothing else:
 *   - one `token_diff` intent and no other intent, field or key;
 *   - for the signing wallet's own ledger account, on `intents.near`;
 *   - giving exactly `gives` and receiving at least exactly `receives`, token for token;
 *   - with a deadline inside `deadline.notBefore..notAfter` and a versioned nonce that ends no earlier;
 *   - written byte for byte as the builder writes it, so no second reading of the text exists.
 * Run it where the key is, before the wallet is asked: a server that misstates the message is refused there.
 */
export function checkIntent(message: string, expected: ExpectedIntent): CheckedIntent {
  if (typeof message !== "string" || !message.length || message.length > 4000) refuse("message");
  let m: any;
  try {
    m = JSON.parse(message);
  } catch {
    refuse("message is not JSON");
  }
  if (!m || typeof m !== "object" || Array.isArray(m)) refuse("message is not an object");
  let own = "";
  try {
    own = ledgerAccountOf(expected.address);
  } catch {
    refuse("wallet address");
  }
  if (!LEDGER_ACCOUNT.test(own) || m.signer_id !== own) refuse("not the own ledger account of this wallet");
  if (m.verifying_contract !== VERIFIER) refuse("verifying contract");
  if (Object.keys(m).sort().join() !== "deadline,intents,nonce,signer_id,verifying_contract") refuse("message fields");
  if (typeof m.nonce !== "string" || typeof m.deadline !== "string") refuse("message fields");

  const end = Date.parse(m.deadline);
  if (!Number.isFinite(end) || new Date(end).toISOString() !== m.deadline) refuse("deadline is not an ISO time");
  const { notBefore, notAfter } = expected.deadline ?? ({} as ExpectedIntent["deadline"]);
  if (!Number.isFinite(notBefore) || !Number.isFinite(notAfter) || notBefore > notAfter) refuse("deadline bounds");
  if (end < notBefore) refuse("the message ends before it can be used");
  if (end > notAfter) refuse("the message stays valid for too long");

  let nonce: ReturnType<typeof parseNonce>;
  try {
    nonce = parseNonce(m.nonce);
  } catch {
    return refuse("nonce");
  }
  if (!nonce.versioned) return refuse("nonce is not a versioned nonce");
  if (nonce.deadlineMs < end) refuse("the nonce ends before the message");
  if (expected.saltHex !== undefined && nonce.saltHex !== expected.saltHex) refuse("nonce salt");

  const it = Array.isArray(m.intents) && m.intents.length === 1 ? m.intents[0] : null;
  if (!it || typeof it !== "object" || it.intent !== "token_diff" || Object.keys(it).sort().join() !== "diff,intent" || !it.diff || typeof it.diff !== "object" || Array.isArray(it.diff))
    refuse("not one token_diff");

  let want: Diff = {};
  try {
    want = diffOf(expected);
  } catch (e) {
    refuse(`stated exchange: ${(e as Error).message}`);
  }
  const ids = Object.keys(it.diff);
  if (ids.length !== Object.keys(want).length || ids.some((id) => typeof it.diff[id] !== "string" || want[id] === undefined || it.diff[id] !== want[id]!.toString()))
    refuse("the message is not the stated exchange");

  // Byte for byte: duplicated keys, another key order, whitespace or escapes would all leave room for a second reading.
  const canonical = payloadString({ signerId: own, deadline: m.deadline, nonce: m.nonce, intents: [tokenDiff(want)] });
  if (canonical !== message) refuse("the message is not written as the stated exchange is");
  return { signerId: own, deadline: m.deadline, deadlineMs: end, nonce: m.nonce, hash: messageHash(message) };
}
