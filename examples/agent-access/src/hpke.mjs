// The one-time key pair the agent sends with POST /api/oauth/v2/wallets/authenticate, and the decryption of the
// signing key Privy returns under it.
//
// Privy encrypts the wallet signing key with HPKE (RFC 9180), base mode, suite DHKEM(P-256, HKDF-SHA256) /
// HKDF-SHA256 / ChaCha20-Poly1305, empty info and aad: the suite of Privy's decrypt example in
// https://docs.privy.io/controls/authorization-keys/keys/create/user/request.md . The public key goes out as base64
// SPKI DER. The private key is made for one request and never leaves this process (it is extractable only because
// the HPKE library derives the recipient's public key from it, as in Privy's example).
import { CipherSuite, DhkemP256HkdfSha256, HkdfSha256 } from "@hpke/core";
import { Chacha20Poly1305 } from "@hpke/chacha20poly1305";

export const suite = () => new CipherSuite({ kem: new DhkemP256HkdfSha256(), kdf: new HkdfSha256(), aead: new Chacha20Poly1305() });

const b64 = (buf) => Buffer.from(buf instanceof ArrayBuffer ? new Uint8Array(buf) : buf).toString("base64");
const unb64 = (text, what) => {
  if (typeof text !== "string" || !/^[A-Za-z0-9+/_-]+={0,2}$/.test(text)) throw Error(`Privy sent no valid ${what}`);
  const bytes = Buffer.from(text, /[-_]/.test(text) ? "base64url" : "base64");
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
};

/** -> {privateKey (CryptoKey, in memory only), recipientPublicKey (base64 SPKI DER)} */
export async function recipientKeyPair() {
  const { privateKey, publicKey } = await crypto.subtle.generateKey({ name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  return { privateKey, recipientPublicKey: b64(await crypto.subtle.exportKey("spki", publicKey)) };
}

/** encrypted_authorization_key {encapsulated_key, ciphertext} -> the plaintext as text. */
export async function openAuthorizationKey(privateKey, encrypted) {
  if (!encrypted || typeof encrypted !== "object") throw Error("Privy sent no encrypted signing key");
  if (encrypted.encryption_type !== undefined && encrypted.encryption_type !== "HPKE") throw Error(`Unknown encryption type ${encrypted.encryption_type}`);
  const recipient = await suite().createRecipientContext({ recipientKey: privateKey, enc: unb64(encrypted.encapsulated_key, "encapsulated key") });
  const ciphertext = unb64(encrypted.ciphertext, "ciphertext");
  let plain;
  try {
    plain = await recipient.open(ciphertext);
  } catch {
    throw Error("The signing key from Privy could not be decrypted");
  }
  return new TextDecoder().decode(plain);
}
