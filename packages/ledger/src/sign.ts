/**
 * Accounts and signatures for the ledger, in the two standards the route uses.
 * Sources: contracts/defuse/core/src/payload/{multi,raw,nep413}.rs, core/src/public_key.rs,
 * crates/signatures/nep413/src/lib.rs (near/intents dbad9c8),
 * https://docs.near-intents.org/integration/verifier-contract/signing-intents.md
 *
 *   standard      wire object                                             bytes the key signs
 *   raw_ed25519   {standard, payload:"<json>", public_key, signature}     the UTF-8 bytes of `payload`, no prefix, no hash
 *   nep413        {standard, payload:{message,nonce,recipient}, public_key, signature}
 *                                                                         sha256(borsh(u32 2147484061, message, nonce[32], recipient, Option callback_url))
 *
 * The person signs `raw_ed25519` (one plain "sign message" call of a Solana wallet); the counterparty that settles it signs `nep413`, which this package can verify.
 * Keys and signatures travel as `ed25519:<base58>`. The account an ed25519 key owns is the hex of its 32 bytes
 * (`PublicKey::to_implicit_account_id`): for a Solana wallet, the address bytes in hex. It needs no registration.
 *
 * This module never holds a key. A signer is something the caller implements: bytes in, 64 signature bytes out.
 */
import { createHash, createPublicKey, verify as nodeVerify } from "node:crypto";
import { b58bytes, base58Encode, concat, curved, hex, str, u32, u8, unb64, uncurved, utf8 } from "./codec.js";
import { NEP413_TAG, VERIFIER } from "./constants.js";

/** What the package asks of a key holder. `address` is the base58 of the 32 public key bytes (a Solana address). */
export interface Ed25519Signer {
  readonly address: string;
  /** Signs exactly these bytes with ed25519 and returns the 64 signature bytes. */
  sign(bytes: Uint8Array): Promise<Uint8Array> | Uint8Array;
}

export interface RawEd25519Payload {
  standard: "raw_ed25519";
  payload: string;
  public_key: string;
  signature: string;
}
export interface Nep413Payload {
  standard: "nep413";
  payload: { message: string; nonce: string; recipient: string; callbackUrl?: string };
  public_key: string;
  signature: string;
}
export type SignedPayload = RawEd25519Payload | Nep413Payload;

const SPKI_PREFIX = Buffer.from("302a300506032b6570032100", "hex");
const sha256 = (b: Uint8Array): Uint8Array => Uint8Array.from(createHash("sha256").update(b).digest());

/** ed25519 verification over raw bytes. `key` = the 32 public key bytes. Never throws. */
export function ed25519Verify(key: Uint8Array, message: Uint8Array, signature: Uint8Array): boolean {
  try {
    if (key.length !== 32 || signature.length !== 64) return false;
    return nodeVerify(null, message, createPublicKey({ key: Buffer.concat([SPKI_PREFIX, Buffer.from(key)]), format: "der", type: "spki" }), signature);
  } catch {
    return false;
  }
}

/** The ledger account an ed25519 key owns, from the key as a Solana address: the hex of its 32 bytes. */
export const ledgerAccountOf = (address: string): string => hex(b58bytes(address, 32));
/** The Solana address (base58 public key) of an implicit ledger account (64 hex). */
export function addressOfAccount(account: string): string {
  if (!/^[0-9a-f]{64}$/.test(account)) throw new Error("not an implicit ledger account (64 hex)");
  return base58Encode(Uint8Array.from(Buffer.from(account, "hex")));
}

/** Whether `signature` (64 bytes) is `address`'s signature over the message's UTF-8 bytes, with no prefix and no hash. */
export function verifyIntentSignature(message: string, address: string, signature: Uint8Array): boolean {
  let key: Uint8Array;
  try {
    key = b58bytes(address, 32);
  } catch {
    return false;
  }
  return ed25519Verify(key, utf8(message), signature);
}

/** NEP-413 prehash (`Nep413::prehash`). `nonce` is 32 bytes. */
export function nep413Hash(o: { message: string; nonce: Uint8Array; recipient: string; callbackUrl?: string | null }): Uint8Array {
  if (o.nonce.length !== 32) throw new Error("nonce is 32 bytes");
  return sha256(concat(u32(NEP413_TAG), str(o.message), o.nonce, str(o.recipient), o.callbackUrl == null ? u8(0) : concat(u8(1), str(o.callbackUrl))));
}

/** The hash the contract reports for a signed payload, base58 (`intent_hash` in its events). */
export function intentHash(mp: Pick<RawEd25519Payload, "standard" | "payload"> | Pick<Nep413Payload, "standard" | "payload">): string {
  if (mp.standard === "raw_ed25519") return base58Encode(sha256(utf8(mp.payload)));
  if (mp.standard === "nep413") return base58Encode(nep413Hash({ message: mp.payload.message, nonce: unb64(mp.payload.nonce), recipient: mp.payload.recipient, callbackUrl: mp.payload.callbackUrl }));
  throw new Error(`unsupported standard ${(mp as { standard?: unknown }).standard}`);
}
/** The intent hash of a `raw_ed25519` message before it is signed: base58 of sha256 over its bytes. */
export const messageHash = (message: string): string => base58Encode(sha256(utf8(message)));

/**
 * The `raw_ed25519` wire object from a 64-byte signature over the message's UTF-8 bytes (a Solana wallet's
 * "sign message"). Throws when the signature does not verify against `address`: a wallet that prefixes or hashes
 * the message fails here, before anything reaches the ledger.
 */
export function rawEd25519Payload(message: string, address: string, signature: Uint8Array): RawEd25519Payload {
  const sig = Uint8Array.from(signature);
  if (sig.length !== 64) throw new Error("ed25519 signature is 64 bytes");
  if (!verifyIntentSignature(message, address, sig)) throw new Error("ed25519 signature does not verify over the raw message bytes");
  return { standard: "raw_ed25519", payload: message, public_key: `ed25519:${address}`, signature: curved("ed25519", sig) };
}
/** Signs a message as `raw_ed25519` with the caller's signer and checks the result. */
export async function signRawEd25519(signer: Ed25519Signer, message: string): Promise<RawEd25519Payload> {
  return rawEd25519Payload(message, signer.address, await signer.sign(utf8(message)));
}
/** Signs a NEP-413 payload with the caller's signer (the bytes handed over are the 32-byte prehash) and checks the result. */
export async function signNep413(signer: Ed25519Signer, o: { message: string; nonce: string; recipient?: string }): Promise<Nep413Payload> {
  const recipient = o.recipient ?? VERIFIER;
  const digest = nep413Hash({ message: o.message, nonce: unb64(o.nonce), recipient });
  const sig = Uint8Array.from(await signer.sign(digest));
  if (!ed25519Verify(b58bytes(signer.address, 32), digest, sig)) throw new Error("NEP-413 signature does not verify");
  return { standard: "nep413", payload: { message: o.message, nonce: o.nonce, recipient }, public_key: `ed25519:${signer.address}`, signature: curved("ed25519", sig) };
}

/**
 * Checks a wire object locally, as the contract does (`SignedPayload::verify`), and returns the key it would accept,
 * the implicit account that key owns, and the intent hash. Throws on an invalid signature.
 */
export function verifySignedPayload(mp: SignedPayload): { publicKey: string; accountId: string; hash: string } {
  const key = uncurved("ed25519", mp.public_key, 32);
  const sig = uncurved("ed25519", mp.signature, 64);
  if (mp.standard === "raw_ed25519") {
    if (typeof mp.payload !== "string" || !ed25519Verify(key, utf8(mp.payload), sig)) throw new Error("invalid signature");
  } else if (mp.standard === "nep413") {
    const digest = nep413Hash({ message: mp.payload.message, nonce: unb64(mp.payload.nonce), recipient: mp.payload.recipient, callbackUrl: mp.payload.callbackUrl });
    if (!ed25519Verify(key, digest, sig)) throw new Error("invalid signature");
  } else throw new Error(`unsupported standard ${(mp as { standard?: unknown }).standard}`);
  return { publicKey: mp.public_key, accountId: hex(key), hash: intentHash(mp) };
}
