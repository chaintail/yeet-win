/**
 * The message a person approves, and checkIntent. The recorded messages are the ones in the public receipts
 * (docs/receipts/ledger-route/24-buy.jsonl, 25-sell.jsonl); the chain executed exactly those bytes
 * (test/fixtures/near-tx-ledger-*.json).
 */
import { describe, expect, it } from "vitest";
import { unhex } from "../src/codec.js";
import { buildBuyMessage, buildIntentMessage, buildSellMessage, checkIntent, diffOf, IntentRefused, type ExpectedIntent } from "../src/message.js";
import { buildNonce, parseNonce } from "../src/nonce.js";
import { messageHash } from "../src/sign.js";
import { BOME, chainTx, receiptLines, SOLVER_ADDRESS, testSigner, USDC, USER_ACCOUNT, USER_ADDRESS, WIF } from "./helpers.js";

const request = (name: string) => receiptLines(name).find((l) => l.step === "executed").sign_requests[0];
const BUY = request("ledger-route/24-buy.jsonl");
const SELL = request("ledger-route/25-sell.jsonl");

/** What the receipt's request states next to its message, as checkIntent takes it. */
function stated(req: any, over: Partial<ExpectedIntent> = {}): ExpectedIntent {
  const end = Date.parse(req.deadline);
  return {
    address: req.wallet,
    gives: req.gives.map((g: any) => ({ tokenId: g.token_id, amount: g.amount_raw })),
    receives: req.receives.map((r: any) => ({ tokenId: r.token_id, min: r.min_raw })),
    deadline: { notBefore: Date.parse(req.expires_at), notAfter: end },
    ...over,
  };
}
const refusal = (fn: () => unknown): string => {
  try {
    fn();
  } catch (e) {
    if (e instanceof IntentRefused) return e.reason;
    throw e;
  }
  return "ACCEPTED";
};

describe("nonce", () => {
  it("the receipts' nonces are versioned, carry a salt and end with their message", () => {
    for (const req of [BUY, SELL]) {
      const m = JSON.parse(req.message);
      const n = parseNonce(m.nonce);
      if (!n.versioned) throw new Error("legacy nonce");
      expect(n.deadlineMs).toBe(Date.parse(m.deadline));
      expect(n.saltHex).toMatch(/^[0-9a-f]{8}$/);
      expect(buildNonce({ saltHex: n.saltHex, deadlineMs: n.deadlineMs, random: unhex(n.randomHex) })).toBe(m.nonce);
    }
  });
  it("a random 32-byte value is a legacy nonce; another length is refused", () => {
    expect(parseNonce(Buffer.alloc(32, 7).toString("base64"))).toEqual({ versioned: false });
    expect(() => parseNonce(Buffer.alloc(31).toString("base64"))).toThrow(/32 bytes/);
    expect(() => buildNonce({ saltHex: "2528", deadlineMs: 1 })).toThrow(/salt/);
    expect(() => buildNonce({ saltHex: "252812b3", deadlineMs: 1.5 })).toThrow(/deadline/);
  });
  it("two nonces for the same deadline differ", () => {
    const a = buildNonce({ saltHex: "252812b3", deadlineMs: 1_800_000_000_000 });
    expect(buildNonce({ saltHex: "252812b3", deadlineMs: 1_800_000_000_000 })).not.toBe(a);
  });
});

describe("building the message", () => {
  it("rebuilds the buy of receipt 24 byte for byte, and its hash is the intent_hash the ledger logged", () => {
    const m = JSON.parse(BUY.message);
    const n = parseNonce(m.nonce);
    if (!n.versioned) throw new Error("legacy nonce");
    const built = buildBuyMessage({ address: BUY.wallet, pay: { tokenId: USDC, amount: BUY.gives[0].amount_raw }, receive: [{ tokenId: WIF, min: BUY.receives[0].min_raw }], deadlineMs: Date.parse(BUY.deadline), saltHex: n.saltHex, random: unhex(n.randomHex) });
    expect(built.message).toBe(BUY.message);
    expect(built.signerId).toBe(USER_ACCOUNT);
    expect(built.signerId).toBe(BUY.to);
    expect(built.deadline).toBe(BUY.deadline);
    expect(Buffer.from(built.messageBase64, "base64").toString("utf8")).toBe(BUY.message);
    const tx = chainTx("ledger-buy");
    expect((tx.signed[1] as any).payload).toBe(BUY.message);
    expect(tx.executed.find((e) => e.account_id === USER_ACCOUNT)!.intent_hash).toBe(built.hash);
    expect(tx.executed.find((e) => e.account_id === USER_ACCOUNT)!.nonce).toBe(built.nonce);
  });
  it("rebuilds the sell of receipt 25 byte for byte, and its hash is the intent_hash the ledger logged", () => {
    const m = JSON.parse(SELL.message);
    const n = parseNonce(m.nonce);
    if (!n.versioned) throw new Error("legacy nonce");
    const built = buildSellMessage({ address: SELL.wallet, give: [{ tokenId: WIF, amount: SELL.gives[0].amount_raw }], receive: { tokenId: USDC, min: SELL.receives[0].min_raw }, deadlineMs: Date.parse(SELL.deadline), saltHex: n.saltHex, random: unhex(n.randomHex) });
    expect(built.message).toBe(SELL.message);
    const tx = chainTx("ledger-sell");
    expect((tx.signed[1] as any).payload).toBe(SELL.message);
    expect(tx.executed.find((e) => e.account_id === USER_ACCOUNT)!.intent_hash).toBe(built.hash);
  });
  it("the 05-buy receipt, another trade, passes the check against its own stated terms", () => {
    const b5 = request("ledger-route/05-buy.jsonl");
    expect(b5.message).not.toBe(BUY.message);
    expect(refusal(() => checkIntent(b5.message, stated(b5)))).toBe("ACCEPTED");
  });
  it("a basket is still one message with one token_diff", () => {
    const b = buildBuyMessage({ address: USER_ADDRESS, pay: { tokenId: USDC, amount: 6_000_000n }, receive: [{ tokenId: WIF, min: 10n }, { tokenId: BOME, min: 20n }], deadlineMs: 1_800_000_000_000, saltHex: "252812b3" });
    const m = JSON.parse(b.message);
    expect(Object.keys(m)).toEqual(["signer_id", "verifying_contract", "deadline", "nonce", "intents"]);
    expect(m.intents).toHaveLength(1);
    expect(m.intents[0]).toEqual({ intent: "token_diff", diff: { [BOME]: "20", [USDC]: "-6000000", [WIF]: "10" } });
    expect(m.verifying_contract).toBe("intents.near");
    expect(b.hash).toBe(messageHash(b.message));
  });
  it("refuses an exchange that lists a token twice, a zero amount or a foreign token id", () => {
    const base = { address: USER_ADDRESS, deadlineMs: 1_800_000_000_000, saltHex: "252812b3" };
    expect(() => buildIntentMessage({ ...base, exchange: { gives: [{ tokenId: USDC, amount: 1n }], receives: [{ tokenId: USDC, min: 1n }] } })).toThrow(/twice/);
    expect(() => buildIntentMessage({ ...base, exchange: { gives: [{ tokenId: USDC, amount: 0n }], receives: [{ tokenId: WIF, min: 1n }] } })).toThrow(/positive/);
    expect(() => buildIntentMessage({ ...base, exchange: { gives: [{ tokenId: USDC, amount: -5 }], receives: [{ tokenId: WIF, min: 1n }] } })).toThrow(/positive/);
    expect(() => buildIntentMessage({ ...base, exchange: { gives: [{ tokenId: "usdc", amount: 1n }], receives: [{ tokenId: WIF, min: 1n }] } })).toThrow(/nep141/);
    expect(() => buildIntentMessage({ ...base, exchange: { gives: [], receives: [{ tokenId: WIF, min: 1n }] } })).toThrow();
    expect(() => buildIntentMessage({ ...base, address: "not-an-address", exchange: { gives: [{ tokenId: USDC, amount: 1n }], receives: [{ tokenId: WIF, min: 1n }] } })).toThrow();
    expect(diffOf({ gives: [{ tokenId: USDC, amount: "3000000" }], receives: [{ tokenId: WIF, min: "21174196" }] })).toEqual({ [USDC]: -3_000_000n, [WIF]: 21_174_196n });
  });
});

describe("checkIntent accepts the stated exchange", () => {
  it("the recorded buy and sell requests", () => {
    const b = checkIntent(BUY.message, stated(BUY));
    expect(b).toMatchObject({ signerId: USER_ACCOUNT, deadline: BUY.deadline, hash: "DUTrRnb2fS8bBrsVWBLU1Jc4aEuCyyaDM738EuoHVwJv" });
    expect(checkIntent(SELL.message, stated(SELL)).hash).toBe("7JTBRcVYnRv8Xxb8Le2xEQS4B5Argit1Udd8WSx4y6zL");
  });
  it("a freshly built message, with the salt it was built with", () => {
    const now = 1_800_000_000_000;
    const exchange = { gives: [{ tokenId: USDC, amount: 5_000_000n }], receives: [{ tokenId: WIF, min: 36_292_690n }, { tokenId: BOME, min: 7n }] };
    const m = buildIntentMessage({ address: USER_ADDRESS, exchange, deadlineMs: now + 180_000, saltHex: "252812b3" });
    expect(checkIntent(m.message, { address: USER_ADDRESS, ...exchange, deadline: { notBefore: now, notAfter: now + 600_000 }, saltHex: "252812b3" }).nonce).toBe(m.nonce);
  });
});

describe("checkIntent refuses anything that is not exactly the stated exchange", () => {
  const alter = (fn: (m: any) => void): string => {
    const m = JSON.parse(BUY.message);
    fn(m);
    return JSON.stringify(m);
  };
  const cases: [string, string, RegExp][] = [
    ["one unit more given", alter((m) => (m.intents[0].diff[USDC] = "-3000001")), /not the stated exchange/],
    ["one unit less received", alter((m) => (m.intents[0].diff[WIF] = "21174195")), /not the stated exchange/],
    ["the signs swapped", alter((m) => ((m.intents[0].diff[USDC] = "3000000"), (m.intents[0].diff[WIF] = "-21174196"))), /not the stated exchange/],
    ["another token taken as well", alter((m) => (m.intents[0].diff[BOME] = "-1")), /not the stated exchange/],
    ["the received coin replaced", alter((m) => (delete m.intents[0].diff[WIF], (m.intents[0].diff[BOME] = "21174196"))), /not the stated exchange/],
    ["an amount written as a number", alter((m) => (m.intents[0].diff[USDC] = -3000000)), /not the stated exchange/],
    ["a transfer to another account added", alter((m) => m.intents.push({ intent: "transfer", receiver_id: "a".repeat(64), tokens: { [USDC]: "1" } })), /not one token_diff/],
    ["a withdrawal added", alter((m) => m.intents.push({ intent: "ft_withdraw", token: "wrap.near", receiver_id: "x.near", amount: "1" })), /not one token_diff/],
    ["the token_diff replaced by a transfer", alter((m) => (m.intents = [{ intent: "transfer", receiver_id: "a".repeat(64), tokens: { [USDC]: "3000000" } }])), /not one token_diff/],
    ["no intent at all", alter((m) => (m.intents = [])), /not one token_diff/],
    ["a referral on the token_diff", alter((m) => (m.intents[0].referral = "x.near")), /not one token_diff/],
    ["a memo on the token_diff", alter((m) => (m.intents[0].memo = "hi")), /not one token_diff/],
    ["another signer", alter((m) => (m.signer_id = "a".repeat(64))), /own ledger account/],
    ["a named account as signer", alter((m) => (m.signer_id = "solver.near")), /own ledger account/],
    ["another contract", alter((m) => (m.verifying_contract = "intents.evil.near")), /verifying contract/],
    ["an extra top-level field", alter((m) => (m.extra = 1)), /message fields/],
    ["no nonce", alter((m) => delete m.nonce), /message fields/],
    ["a legacy random nonce", alter((m) => (m.nonce = Buffer.alloc(32, 9).toString("base64"))), /versioned/],
    ["a nonce that is not 32 bytes", alter((m) => (m.nonce = "AAAA")), /nonce/],
    ["a later deadline", alter((m) => (m.deadline = "2026-11-14T16:48:39.303Z")), /too long/],
    ["a deadline years away", alter((m) => (m.deadline = "2038-01-01T00:00:00.000Z")), /too long/],
    ["an earlier deadline", alter((m) => (m.deadline = "2026-11-14T15:40:00.000Z")), /ends before/],
    ["a deadline that is not a time", alter((m) => (m.deadline = "soon")), /ISO time/],
    ["a deadline in another notation", alter((m) => (m.deadline = "2026-11-14T15:48:39.303+00:00")), /ISO time/],
    ["whitespace added", JSON.stringify(JSON.parse(BUY.message), null, 1), /not written as/],
    ["the keys in another order", JSON.stringify(Object.fromEntries(Object.entries(JSON.parse(BUY.message)).reverse())), /not written as/],
    ["the diff keys in another order", alter((m) => (m.intents[0].diff = Object.fromEntries(Object.entries(m.intents[0].diff).reverse()))), /not written as/],
    ["a duplicated key that hides a first value", BUY.message.replace('"intents":', `"intents":[{"intent":"transfer","receiver_id":"${"a".repeat(64)}","tokens":{"${USDC}":"1"}}],"intents":`), /not written as/],
    ["an escaped character", BUY.message.replace("token_diff", "token\\u005fdiff"), /not written as/],
    ["not JSON", "hello", /not JSON/],
    ["an array", "[]", /not an object/],
    ["an empty message", "", /message/],
    ["a message of unreasonable size", " ".repeat(5000), /message/],
  ];
  it.each(cases)("%s", (_name, message, why) => {
    expect(refusal(() => checkIntent(message, stated(BUY)))).toMatch(why);
  });

  it("the nonce may not end before the message does", () => {
    const m = JSON.parse(BUY.message);
    const n = parseNonce(m.nonce);
    if (!n.versioned) throw new Error("legacy nonce");
    m.nonce = buildNonce({ saltHex: n.saltHex, deadlineMs: n.deadlineMs - 1000, random: unhex(n.randomHex) });
    expect(refusal(() => checkIntent(JSON.stringify(m), stated(BUY)))).toMatch(/nonce ends before/);
  });
  it("a true message against a misstated exchange is refused just the same", () => {
    const s = stated(BUY);
    expect(refusal(() => checkIntent(BUY.message, { ...s, gives: [{ tokenId: USDC, amount: "2999999" }] }))).toMatch(/not the stated exchange/);
    expect(refusal(() => checkIntent(BUY.message, { ...s, receives: [{ tokenId: WIF, min: "21174197" }] }))).toMatch(/not the stated exchange/);
    expect(refusal(() => checkIntent(BUY.message, { ...s, receives: [...s.receives, { tokenId: BOME, min: "1" }] }))).toMatch(/not the stated exchange/);
    expect(refusal(() => checkIntent(BUY.message, { ...s, receives: [] }))).toMatch(/stated exchange/);
    expect(refusal(() => checkIntent(BUY.message, { ...s, gives: [{ tokenId: USDC, amount: "0" }] }))).toMatch(/stated exchange/);
  });
  it("a message for another wallet's account is refused: the solver's key, a fresh key, a malformed address", () => {
    expect(refusal(() => checkIntent(BUY.message, stated(BUY, { address: SOLVER_ADDRESS })))).toMatch(/own ledger account/);
    expect(refusal(() => checkIntent(BUY.message, stated(BUY, { address: testSigner(3).address })))).toMatch(/own ledger account/);
    expect(refusal(() => checkIntent(BUY.message, stated(BUY, { address: "0x8dc686928241e69d693a7a7a7270429e3c6c509c" })))).toMatch(/wallet address/);
  });
  it("deadline bounds: already over, valid for too long, bounds missing or upside down", () => {
    const end = Date.parse(BUY.deadline);
    expect(refusal(() => checkIntent(BUY.message, stated(BUY, { deadline: { notBefore: end + 1, notAfter: end + 1000 } })))).toMatch(/ends before/);
    expect(refusal(() => checkIntent(BUY.message, stated(BUY, { deadline: { notBefore: end - 1000, notAfter: end - 1 } })))).toMatch(/too long/);
    expect(refusal(() => checkIntent(BUY.message, stated(BUY, { deadline: { notBefore: end, notAfter: end - 1 } })))).toMatch(/bounds/);
    expect(refusal(() => checkIntent(BUY.message, stated(BUY, { deadline: undefined as never })))).toMatch(/bounds/);
    expect(refusal(() => checkIntent(BUY.message, stated(BUY, { deadline: { notBefore: end, notAfter: end } })))).toBe("ACCEPTED");
  });
  it("a salt other than the stated one is refused", () => {
    const n = parseNonce(JSON.parse(BUY.message).nonce);
    if (!n.versioned) throw new Error("legacy nonce");
    expect(refusal(() => checkIntent(BUY.message, stated(BUY, { saltHex: n.saltHex })))).toBe("ACCEPTED");
    expect(refusal(() => checkIntent(BUY.message, stated(BUY, { saltHex: "00000000" })))).toMatch(/salt/);
  });
  it("every single-character change of the recorded message is refused", () => {
    const s = stated(BUY);
    const accepted: number[] = [];
    for (let i = 0; i < BUY.message.length; i++) {
      const c = BUY.message[i]!;
      const swapped = BUY.message.slice(0, i) + (c === "1" ? "2" : "1") + BUY.message.slice(i + 1);
      if (refusal(() => checkIntent(swapped, s)) === "ACCEPTED") accepted.push(i);
    }
    // only the deadline (inside the stated window) and the nonce (salt unstated here, random bytes) may change
    const m = JSON.parse(BUY.message);
    const span = (v: string) => [BUY.message.indexOf(v), BUY.message.indexOf(v) + v.length] as const;
    const [d0, d1] = span(m.deadline);
    const [n0, n1] = span(m.nonce);
    expect(accepted.length).toBeGreaterThan(0);
    expect(accepted.filter((i) => !((i >= d0 && i < d1) || (i >= n0 && i < n1)))).toEqual([]);
    for (let i = 0; i < BUY.message.length; i++) {
      const cut = BUY.message.slice(0, i) + BUY.message.slice(i + 1);
      expect(refusal(() => checkIntent(cut, s))).not.toBe("ACCEPTED");
    }
  });
});
