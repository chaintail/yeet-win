/** Signatures and intent hashes, against the four settlements recorded from the chain. */
import { describe, expect, it } from "vitest";
import { hex, uncurved, utf8 } from "../src/codec.js";
import { ed25519Verify, intentHash, ledgerAccountOf, messageHash, nep413Hash, rawEd25519Payload, signNep413, signRawEd25519, verifyIntentSignature, verifySignedPayload, type Nep413Payload, type RawEd25519Payload } from "../src/sign.js";
import { chainTx, receiptLines, SOLVER_ADDRESS, testSigner, USER_ACCOUNT, USER_ADDRESS, SOLVER_ACCOUNT } from "./helpers.js";

const TXS = ["ledger-buy", "ledger-sell", "spike-buy", "spike-sell"] as const;

describe("what the chain executed", () => {
  it.each(TXS)("%s: both signatures verify, and each intent hash is the one the ledger logged", (name) => {
    const tx = chainTx(name);
    expect(tx.signed.map((s) => s.standard)).toEqual(["nep413", "raw_ed25519"]);
    const [solver, user] = tx.signed.map((s) => verifySignedPayload(s));
    expect(solver!.accountId).toBe(SOLVER_ACCOUNT);
    expect(user!.accountId).toBe(USER_ACCOUNT);
    expect(tx.executed).toEqual([
      { intent_hash: solver!.hash, account_id: SOLVER_ACCOUNT, nonce: (tx.signed[0] as Nep413Payload).payload.nonce },
      { intent_hash: user!.hash, account_id: USER_ACCOUNT, nonce: JSON.parse((tx.signed[1] as RawEd25519Payload).payload).nonce },
    ]);
  });
  it("the intent hash in docs/receipts/intents-live/06-jit-buy-inside.jsonl is the hash of the person's message on chain", () => {
    const step = receiptLines("intents-live/06-jit-buy-inside.jsonl").find((l) => l.stage === "user_signed");
    const user = chainTx("spike-buy").signed[1] as RawEd25519Payload;
    expect(intentHash(user)).toBe(step.user_intent_hash);
    expect(messageHash(user.payload)).toBe(step.user_intent_hash);
  });
  it("the person's signature is over the raw bytes of the message: no prefix, no hash", () => {
    const user = chainTx("ledger-buy").signed[1] as RawEd25519Payload;
    const sig = uncurved("ed25519", user.signature, 64);
    expect(verifyIntentSignature(user.payload, USER_ADDRESS, sig)).toBe(true);
    expect(rawEd25519Payload(user.payload, USER_ADDRESS, sig)).toEqual(user);
    expect(verifyIntentSignature(user.payload.replace("-3000000", "-3000001"), USER_ADDRESS, sig)).toBe(false);
    expect(verifyIntentSignature(user.payload + " ", USER_ADDRESS, sig)).toBe(false);
    expect(verifyIntentSignature(user.payload, SOLVER_ADDRESS, sig)).toBe(false);
    expect(verifyIntentSignature(user.payload, "not an address", sig)).toBe(false);
    expect(() => rawEd25519Payload(user.payload, SOLVER_ADDRESS, sig)).toThrow(/does not verify/);
    expect(() => rawEd25519Payload(user.payload, USER_ADDRESS, sig.subarray(0, 63))).toThrow(/64 bytes/);
  });
  it("a changed payload, signature or key no longer verifies", () => {
    const [solver, user] = chainTx("ledger-sell").signed as [Nep413Payload, RawEd25519Payload];
    expect(() => verifySignedPayload({ ...user, payload: user.payload.replace("2916640", "2916641") })).toThrow(/invalid signature/);
    expect(() => verifySignedPayload({ ...user, public_key: solver.public_key })).toThrow(/invalid signature/);
    expect(() => verifySignedPayload({ ...user, signature: solver.signature })).toThrow(/invalid signature/);
    expect(() => verifySignedPayload({ ...solver, payload: { ...solver.payload, message: solver.payload.message.replace("-2916643", "-1") } })).toThrow(/invalid signature/);
    expect(() => verifySignedPayload({ ...solver, payload: { ...solver.payload, recipient: "other.near" } })).toThrow(/invalid signature/);
    expect(() => verifySignedPayload({ ...user, standard: "erc191" } as never)).toThrow(/unsupported/);
  });
});

describe("signing with a signer the caller implements", () => {
  it("raw_ed25519: the signer is handed the message's bytes and nothing else", async () => {
    const key = testSigner(1);
    const seen: Uint8Array[] = [];
    const signer = { address: key.address, sign: (b: Uint8Array) => (seen.push(b), key.sign(b)) };
    const message = '{"signer_id":"x"}';
    const mp = await signRawEd25519(signer, message);
    expect(seen.map(hex)).toEqual([hex(utf8(message))]);
    expect(verifySignedPayload(mp)).toEqual({ publicKey: `ed25519:${key.address}`, accountId: ledgerAccountOf(key.address), hash: messageHash(message) });
  });
  it("nep413: the signer is handed the 32-byte prehash", async () => {
    const key = testSigner(2);
    const seen: Uint8Array[] = [];
    const signer = { address: key.address, sign: (b: Uint8Array) => (seen.push(b), key.sign(b)) };
    const nonce = Buffer.alloc(32, 5).toString("base64");
    const mp = await signNep413(signer, { message: "{}", nonce });
    expect(seen).toHaveLength(1);
    expect(hex(seen[0]!)).toBe(hex(nep413Hash({ message: "{}", nonce: new Uint8Array(32).fill(5), recipient: "intents.near" })));
    expect(mp.payload.recipient).toBe("intents.near");
    expect(verifySignedPayload(mp).accountId).toBe(ledgerAccountOf(key.address));
  });
  it("a signer that answers with another key's signature, or a prefixed one, is refused before anything is sent", async () => {
    const other = testSigner(4);
    const lying = { address: testSigner(1).address, sign: (b: Uint8Array) => other.sign(b) };
    await expect(signRawEd25519(lying, "{}")).rejects.toThrow(/does not verify/);
    await expect(signNep413(lying, { message: "{}", nonce: Buffer.alloc(32).toString("base64") })).rejects.toThrow(/does not verify/);
    const key = testSigner(1);
    const prefixing = { address: key.address, sign: (b: Uint8Array) => key.sign(Buffer.concat([Buffer.from("\x19Signed Message:\n"), b])) };
    await expect(signRawEd25519(prefixing, "{}")).rejects.toThrow(/does not verify/);
  });
  it("ed25519Verify never throws on malformed input", () => {
    expect(ed25519Verify(new Uint8Array(31), new Uint8Array(1), new Uint8Array(64))).toBe(false);
    expect(ed25519Verify(new Uint8Array(32), new Uint8Array(1), new Uint8Array(10))).toBe(false);
  });
});
