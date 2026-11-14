/**
 * The CLI's key file reader. Only `yeet-ledger` uses it, and only for a path given with `--key-file`; the library
 * itself (index.ts) never reads a key. File: JSON `{version: 1, near: {seed_base64, address, account_id}}`, where
 * `address` is the base58 public key and `account_id` its hex. The file must be readable by its owner alone.
 */
import { createPrivateKey, createPublicKey, sign as nodeSign } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import { b58bytes, base58Encode, hex } from "./codec.js";
import type { Ed25519Signer } from "./sign.js";

const PKCS8_PREFIX = Buffer.from("302e020100300506032b657004220420", "hex");

/** A signer over a 32-byte ed25519 seed. The seed is kept inside the returned closure's key object only. */
export function signerFromSeed(seed: Uint8Array): Ed25519Signer {
  if (seed.length !== 32) throw new Error("an ed25519 seed is 32 bytes");
  const key = createPrivateKey({ key: Buffer.concat([PKCS8_PREFIX, Buffer.from(seed)]), format: "der", type: "pkcs8" });
  const pub = createPublicKey(key).export({ format: "der", type: "spki" });
  const address = base58Encode(Uint8Array.from(pub.subarray(pub.length - 32)));
  return Object.freeze({ address, sign: (bytes: Uint8Array) => Uint8Array.from(nodeSign(null, bytes, key)) });
}

export function loadKeyFile(path: string): { accountId: string; signer: Ed25519Signer } {
  const mode = statSync(path).mode & 0o777;
  if (mode & 0o077) throw new Error(`the key file must be mode 0600 (is ${mode.toString(8)})`);
  const j = JSON.parse(readFileSync(path, "utf8"));
  if (j?.version !== 1) throw new Error("key file: unknown version");
  const seed = Buffer.from(String(j.near?.seed_base64 ?? ""), "base64");
  let signer: Ed25519Signer;
  try {
    signer = signerFromSeed(Uint8Array.from(seed));
  } finally {
    seed.fill(0);
  }
  const own = hex(b58bytes(signer.address, 32));
  if (signer.address !== j.near.address || own !== j.near.account_id) throw new Error("key file: the address does not match its key");
  return { accountId: own, signer };
}
