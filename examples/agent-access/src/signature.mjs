// The privy-authorization-signature header for a wallet request, as Privy's request signing describes it
// (https://docs.privy.io/controls/authorization-keys/using-owners/sign/direct-implementation.md):
//   payload  {version: 1, method, url (full, no trailing slash), body, headers: {privy-app-id, and
//            privy-idempotency-key / privy-request-expiry only when the request carries them}}
//   bytes    the payload canonicalized per RFC 8785 (JSON Canonicalization Scheme)
//   sign     ECDSA P-256 with SHA-256 under the decrypted signing key, DER, base64
import { createPrivateKey, createPublicKey, sign as nodeSign } from "node:crypto";

/** RFC 8785 for JSON values: object keys sorted by UTF-16 code units, ECMAScript number and string serialization. */
export function canonicalize(value) {
  if (value === null || typeof value === "boolean") return JSON.stringify(value);
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw Error("Cannot canonicalize a non-finite number");
    return JSON.stringify(value);
  }
  if (typeof value === "string") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((v) => canonicalize(v === undefined ? null : v)).join(",")}]`;
  if (typeof value === "object") {
    const keys = Object.keys(value).filter((k) => value[k] !== undefined).sort();
    return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalize(value[k])}`).join(",")}}`;
  }
  throw Error(`Cannot canonicalize a ${typeof value}`);
}

/** The headers that are signed: privy-app-id, plus the two optional ones Privy names when they are present. */
export const SIGNED_HEADERS = Object.freeze(["privy-app-id", "privy-idempotency-key", "privy-request-expiry"]);

export function signaturePayload({ method = "POST", url, body, headers }) {
  const signed = {};
  for (const h of SIGNED_HEADERS) if (headers?.[h] !== undefined) signed[h] = headers[h];
  if (!signed["privy-app-id"]) throw Error("privy-app-id is required in the signed headers");
  return { version: 1, method, url: String(url).replace(/\/+$/, ""), body, headers: signed };
}

/**
 * The decrypted signing key as a node KeyObject. Privy's keys are base64 PKCS#8 DER, sometimes with a
 * "wallet-auth:" prefix (authorization keys); a PEM text is taken too.
 */
export function signingKey(text) {
  if (typeof text !== "string" || !text.trim()) throw Error("Empty signing key");
  const t = text.trim().replace(/^wallet-auth:/, "");
  const key = t.startsWith("-----BEGIN")
    ? createPrivateKey({ key: t, format: "pem" })
    : createPrivateKey({ key: Buffer.from(t, "base64"), format: "der", type: "pkcs8" });
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1") throw Error("The signing key is not a P-256 key");
  return key;
}

/** -> base64 DER ECDSA P-256 / SHA-256 signature over the canonical payload. */
export function authorizationSignature(key, request) {
  return nodeSign("sha256", Buffer.from(canonicalize(signaturePayload(request))), key).toString("base64");
}

/** The public key of a signing key, for checks (base64 SPKI DER). */
export const publicKeyOf = (key) => createPublicKey(key).export({ format: "der", type: "spki" }).toString("base64");
