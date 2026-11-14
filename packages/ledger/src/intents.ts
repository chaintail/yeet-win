/**
 * The intents a ledger trade is made of, and the fee arithmetic that makes two sides net to zero.
 * Sources (near/intents dbad9c8): contracts/defuse/core/src/intents/{mod,token_diff,tokens}.rs,
 * core/src/payload/{mod,nep413}.rs, core/src/engine/state/deltas.rs;
 * https://docs.near-intents.org/integration/verifier-contract/intent-types-and-execution.md
 *
 * token_diff: `diff` maps a token id (`nep141:<contract>`) to a signed amount string. Each delta is applied to the
 * signer; on every NEGATIVE delta the contract takes fee = ceil(|delta| * fee_pips / 1,000,000) for its fee
 * collector. After the whole batch every token must net to zero across all signers and the collector, else the call
 * fails with `invariant violated`. So for one giver and one taker: taker receives = given - ceil(given * fee / 1e6).
 *
 * transfer: moves balances from the signer to `receiver_id` inside the contract; no fee; not to the signer itself.
 *
 *
 * ft_withdraw: burns the signer's balance inside the ledger and calls the token contract (`ft_transfer`, or
 * `ft_transfer_call` when `msg` is set). It takes no part in the invariant. Used here to take coins out to Solana.
 *
 * This module holds only what the person's own side signs. How a counterparty fills a trade is not part of it.
 */
import { b58bytes } from "./codec.js";
import { PIPS, TOKEN_ID, VERIFIER } from "./constants.js";

export type Amount = bigint | number | string;
/** A token_diff as numbers: token id -> signed raw amount. */
export type Diff = Record<string, bigint>;

export interface TokenDiffIntent {
  intent: "token_diff";
  diff: Record<string, string>;
}
export interface TransferIntent {
  intent: "transfer";
  receiver_id: string;
  tokens: Record<string, string>;
}
export interface FtWithdrawIntent {
  intent: "ft_withdraw";
  token: string;
  receiver_id: string;
  amount: string;
  msg?: string;
  memo?: string;
  min_gas?: string;
}
export type Intent = TokenDiffIntent | TransferIntent | FtWithdrawIntent;

const big = (v: Amount): bigint => BigInt(v);
const ACCOUNT = /^(?:[0-9a-f]{64}|0x[0-9a-f]{40}|[a-z0-9._-]{2,64})$/;
const sorted = <T>(o: Record<string, T>): [string, T][] => Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));

// ---- fee arithmetic ----
/** Fee the contract takes from an amount given: ceil(amount * feePips / 1e6). */
export const feeCeil = (amount: Amount, feePips: Amount): bigint => (big(amount) * big(feePips) + PIPS - 1n) / PIPS;
/** What the counterparty receives when `given` is given. */
export const receivedFor = (given: Amount, feePips: Amount): bigint => big(given) - feeCeil(given, feePips);
/** The smallest amount to give so that the counterparty receives exactly `want`. */
export function giveFor(want: Amount, feePips: Amount): bigint {
  const w = big(want);
  const f = big(feePips);
  if (w <= 0n) throw new Error("amount must be positive");
  if (f < 0n || f >= PIPS) throw new Error("fee out of range");
  let s = (w * PIPS + (PIPS - f) - 1n) / (PIPS - f);
  while (receivedFor(s, f) > w) s--;
  while (receivedFor(s, f) < w) s++;
  if (receivedFor(s, f) !== w) throw new Error("no exact closure for this amount");
  return s;
}
// ---- intents ----
/** `token_diff` intent. Keys are written sorted (the contract keeps a BTreeMap). */
export function tokenDiff(diff: Diff): TokenDiffIntent {
  const entries = sorted(diff);
  if (!entries.length) throw new Error("empty diff");
  const out: Record<string, string> = {};
  for (const [id, d] of entries) {
    if (!TOKEN_ID.test(id)) throw new Error(`token id must be nep141:<contract>: ${id}`);
    if (d === 0n) throw new Error("zero delta");
    out[id] = d.toString();
  }
  return { intent: "token_diff", diff: out };
}
/** `transfer` intent: moves `tokens` from the signer to `receiverId` inside the ledger. */
export function transferIntent(o: { receiverId: string; tokens: Record<string, Amount> }): TransferIntent {
  if (!ACCOUNT.test(o.receiverId)) throw new Error("receiver is not an account id");
  const entries = sorted(o.tokens);
  if (!entries.length) throw new Error("nothing to transfer");
  const out: Record<string, string> = {};
  for (const [id, v] of entries) {
    if (!TOKEN_ID.test(id)) throw new Error(`token id must be nep141:<contract>: ${id}`);
    if (big(v) <= 0n) throw new Error("amount must be positive");
    out[id] = big(v).toString();
  }
  return { intent: "transfer", receiver_id: o.receiverId, tokens: out };
}

// ---- payload ----
/**
 * The string a `raw_ed25519` key signs: compact JSON of DefusePayload (core/src/payload/mod.rs). The bytes signed are
 * the bytes sent, so it is serialised once, here, in this field order.
 */
export function payloadString(o: { signerId: string; deadline: string; nonce: string; intents: Intent[]; verifyingContract?: string }): string {
  return JSON.stringify({ signer_id: o.signerId, verifying_contract: o.verifyingContract ?? VERIFIER, deadline: o.deadline, nonce: o.nonce, intents: o.intents });
}
/** The `message` of a NEP-413 payload (`Nep413DefuseMessage`): nonce and recipient travel in the NEP-413 envelope. */
export function nep413Message(o: { signerId: string; deadline: string; intents: Intent[] }): string {
  return JSON.stringify({ deadline: o.deadline, intents: o.intents, signer_id: o.signerId });
}


// ---- withdrawal to Solana ----
// Omni bridge (every `sol-*.omft.near` coin YEET trades has moved to it): SDK intents-sdk omni-bridge-utils.ts
// `createWithdrawIntentsPrimitive`. The bridge burns the amount and its relayer pays the coin out on Solana, keeping
// `native_token_fee` (NEAR). In 'signer' mode that fee and the message storage come from the storage balance on
// omni.bridge.near of the NEAR account that SIGNS the execute_intents transaction; no extra intent is needed.
// PoA bridge (`*.omft.near` tokens not moved to Omni, e.g. USDC on Base): `ft_transfer` to the token contract with
// memo `WITHDRAW_TO:<address>`.
export const OMNI_BRIDGE = "omni.bridge.near";
export const OMNI_MIN_GAS = "37400000000000";
export const POA_MIN_GAS = "17050000000000";

/** Contract id of a `nep141:` token id (what ft_withdraw wants). */
export function contractOf(tokenId: string): string {
  if (!TOKEN_ID.test(tokenId)) throw new Error(`token id must be nep141:<contract>: ${tokenId}`);
  return tokenId.slice("nep141:".length);
}
/** The intent that withdraws `amount` of `tokenId` to a Solana address through the Omni bridge ('signer' fee mode). */
export function omniWithdrawToSolana(o: { tokenId: string; amount: Amount; recipient: string; nativeFee: Amount; externalId: string }): FtWithdrawIntent {
  b58bytes(o.recipient, 32);
  const a = big(o.amount);
  const nf = big(o.nativeFee);
  if (a <= 0n) throw new Error("amount must be positive");
  if (nf < 0n) throw new Error("native fee must not be negative");
  if (!o.externalId || Buffer.byteLength(o.externalId, "utf8") > 64) throw new Error("external_id is 1 to 64 bytes");
  return { intent: "ft_withdraw", token: contractOf(o.tokenId), receiver_id: OMNI_BRIDGE, amount: a.toString(), msg: JSON.stringify({ recipient: `sol:${o.recipient}`, fee: "0", native_token_fee: nf.toString(), external_id: o.externalId }), min_gas: OMNI_MIN_GAS };
}
/** PoA bridge withdrawal of a `*.omft.near` token that has not moved to Omni. */
export function poaWithdraw(o: { tokenId: string; amount: Amount; address: string }): FtWithdrawIntent {
  const token = contractOf(o.tokenId);
  if (!token.endsWith(".omft.near")) throw new Error("not a PoA token");
  if (big(o.amount) <= 0n) throw new Error("amount must be positive");
  return { intent: "ft_withdraw", token, receiver_id: token, amount: big(o.amount).toString(), memo: `WITHDRAW_TO:${o.address}`, min_gas: POA_MIN_GAS };
}
