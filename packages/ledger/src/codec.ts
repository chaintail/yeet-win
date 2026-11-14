/**
 * Byte helpers for the ledger's wire formats: hex, base64, base58 with a curve prefix, and the few borsh primitives
 * a NEAR transaction and a NEP-413 prehash need (little-endian integers, u32-length-prefixed strings and byte
 * vectors: https://borsh.io).
 */
const B58 = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";

export const hex = (b: Uint8Array): string => Buffer.from(b).toString("hex");
export function unhex(s: string): Uint8Array {
  if (!/^([0-9a-f]{2})*$/i.test(s)) throw new Error("not hex");
  return Uint8Array.from(Buffer.from(s, "hex"));
}
export const b64 = (b: Uint8Array): string => Buffer.from(b).toString("base64");
export function unb64(s: string): Uint8Array {
  const b = Buffer.from(s, "base64");
  if (b.toString("base64") !== s) throw new Error("not canonical base64");
  return Uint8Array.from(b);
}
export const utf8 = (s: string): Uint8Array => Uint8Array.from(Buffer.from(s, "utf8"));

export function base58Encode(bytes: Uint8Array): string {
  let n = 0n;
  for (const b of bytes) n = (n << 8n) | BigInt(b);
  let out = "";
  while (n > 0n) {
    out = B58[Number(n % 58n)] + out;
    n /= 58n;
  }
  for (const b of bytes) {
    if (b !== 0) break;
    out = "1" + out;
  }
  return out;
}
export function base58Decode(s: string): Uint8Array {
  let n = 0n;
  for (const c of s) {
    const i = B58.indexOf(c);
    if (i < 0) throw new Error("not base58");
    n = n * 58n + BigInt(i);
  }
  const body: number[] = [];
  while (n > 0n) {
    body.unshift(Number(n & 0xffn));
    n >>= 8n;
  }
  let zeros = 0;
  for (const c of s) {
    if (c !== "1") break;
    zeros++;
  }
  return Uint8Array.from([...new Array<number>(zeros).fill(0), ...body]);
}
/** base58 -> exactly `n` bytes (the contract's `checked_base58_decode_array`, crates/crypto/src/fmt.rs). */
export function b58bytes(s: string, n: number): Uint8Array {
  let b: Uint8Array | null = null;
  try {
    b = typeof s === "string" && s.length > 0 && s.length <= 128 ? base58Decode(s) : null;
  } catch {
    b = null;
  }
  if (!b || b.length !== n) throw new Error(`base58 value is not ${n} bytes`);
  return b;
}
/** `<curve>:<base58>` as the contract prints keys and signatures. */
export const curved = (curve: string, bytes: Uint8Array): string => `${curve}:${base58Encode(bytes)}`;
/** Parses `<curve>:<base58>` into exactly `n` bytes; the curve must match. */
export function uncurved(curve: string, s: string, n: number): Uint8Array {
  const text = String(s);
  const i = text.indexOf(":");
  if (i < 0 || text.slice(0, i) !== curve) throw new Error(`expected a ${curve}: value`);
  return b58bytes(text.slice(i + 1), n);
}

export const u8 = (v: number): Uint8Array => Uint8Array.of(v);
export function u32(v: number): Uint8Array {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(v);
  return Uint8Array.from(b);
}
export function u64(v: bigint | number): Uint8Array {
  const b = Buffer.alloc(8);
  b.writeBigUInt64LE(BigInt(v));
  return Uint8Array.from(b);
}
export function i64(v: bigint | number): Uint8Array {
  const b = Buffer.alloc(8);
  b.writeBigInt64LE(BigInt(v));
  return Uint8Array.from(b);
}
export function u128(v: bigint | number | string): Uint8Array {
  const n = BigInt(v);
  if (n < 0n || n >= 1n << 128n) throw new Error("u128 out of range");
  const b = Buffer.alloc(16);
  b.writeBigUInt64LE(n & 0xffffffffffffffffn, 0);
  b.writeBigUInt64LE(n >> 64n, 8);
  return Uint8Array.from(b);
}
export function concat(...parts: Uint8Array[]): Uint8Array {
  const out = new Uint8Array(parts.reduce((a, p) => a + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}
export const bytesVec = (b: Uint8Array): Uint8Array => concat(u32(b.length), b);
export const str = (s: string): Uint8Array => bytesVec(utf8(s));
