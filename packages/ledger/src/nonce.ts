/**
 * The ledger's versioned nonce (contracts/defuse/core/src/nonce/versioned.rs, salted.rs, expirable.rs):
 *   32 bytes = magic 56 28 f6 c6 | version 00 | salt (4 bytes) | deadline (i64 NANOSECONDS, little-endian) | 15 random bytes
 * sent as standard base64. The engine requires: the salt is one the contract still accepts, intent deadline <= nonce
 * deadline, nonce deadline not in the past. The nonce is committed once per account, so a second use fails with
 * "nonce was already used".
 */
import { randomBytes } from "node:crypto";
import { b64, concat, hex, i64, unb64, unhex } from "./codec.js";
import { NONCE_MAGIC, NONCE_V1 } from "./constants.js";

const MS_TO_NS = 1_000_000n;

/** base64 nonce for `saltHex` (8 hex chars from the `current_salt` view) expiring at `deadlineMs` (epoch ms). */
export function buildNonce(o: { saltHex: string; deadlineMs: number; random?: Uint8Array }): string {
  const salt = unhex(o.saltHex);
  const random = o.random ?? Uint8Array.from(randomBytes(15));
  if (salt.length !== 4) throw new Error("salt is 4 bytes");
  if (random.length !== 15) throw new Error("nonce tail is 15 bytes");
  if (!Number.isSafeInteger(o.deadlineMs) || o.deadlineMs <= 0) throw new Error("deadline is epoch milliseconds");
  return b64(concat(NONCE_MAGIC, Uint8Array.of(NONCE_V1), salt, i64(BigInt(o.deadlineMs) * MS_TO_NS), random));
}

export type ParsedNonce =
  | { versioned: false }
  | { versioned: true; saltHex: string; deadlineNs: bigint; deadlineMs: number; randomHex: string };

/** The parts of a base64 nonce; `{versioned: false}` for a legacy random one. Throws when it is not 32 bytes. */
export function parseNonce(nonceB64: string): ParsedNonce {
  const b = unb64(nonceB64);
  if (b.length !== 32) throw new Error("nonce is 32 bytes");
  if (!NONCE_MAGIC.every((x, i) => b[i] === x) || b[4] !== NONCE_V1) return { versioned: false };
  const deadlineNs = Buffer.from(b.subarray(9, 17)).readBigInt64LE();
  return { versioned: true, saltHex: hex(b.subarray(5, 9)), deadlineNs, deadlineMs: Number(deadlineNs / MS_TO_NS), randomHex: hex(b.subarray(17)) };
}
