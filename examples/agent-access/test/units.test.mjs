// The pieces on their own: RFC 8785 canonical JSON, the signature payload and signature, the HPKE round trip,
// base64 checks, Privy's two time formats, the config directory per system, the auth origin setting.
import test from "node:test";
import assert from "node:assert/strict";
import { createPublicKey, generateKeyPairSync, verify } from "node:crypto";
import { CipherSuite, DhkemP256HkdfSha256, HkdfSha256 } from "@hpke/core";
import { Chacha20Poly1305 } from "@hpke/chacha20poly1305";
import { authorizationSignature, canonicalize, signaturePayload, signingKey } from "../src/signature.mjs";
import { openAuthorizationKey, recipientKeyPair } from "../src/hpke.mjs";
import { validBase64 } from "../src/agent.mjs";
import { epochMs, solanaSignMessageBody } from "../src/privy.mjs";
import { configDir } from "../src/store.mjs";
import { authBase } from "../src/cli.mjs";

test("canonical JSON: RFC 8785 key order, numbers and strings", () => {
  // RFC 8785 section 3.2.3 sorting example (keys by UTF-16 code units).
  assert.equal(
    canonicalize({ "\u20ac": "Euro Sign", "\r": "Carriage Return", "\ufb33": "Hebrew Letter Dalet With Dagesh", "1": "One", "\ud83d\ude00": "Emoji: Grinning Face", "\u0080": "Control", "\u00f6": "Latin Small Letter O With Diaeresis" }),
    '{"\\r":"Carriage Return","1":"One","\u0080":"Control","\u00f6":"Latin Small Letter O With Diaeresis","\u20ac":"Euro Sign","\ud83d\ude00":"Emoji: Grinning Face","\ufb33":"Hebrew Letter Dalet With Dagesh"}',
  );
  // RFC 8785 section 3.2.2 number serialization examples.
  assert.equal(canonicalize([333333333.33333329, 1e30, 4.5, 2e-3, 0.000000000000000000000000001, -0]), "[333333333.3333333,1e+30,4.5,0.002,1e-27,0]");
  assert.equal(canonicalize({ b: [1, { d: true, c: null }], a: "x\u2028" }), '{"a":"x\u2028","b":[1,{"c":null,"d":true}]}');
  assert.equal(canonicalize({ a: undefined, b: 1 }), '{"b":1}');
  assert.throws(() => canonicalize({ a: Infinity }));
  assert.throws(() => canonicalize({ a: 1n }));
});

test("signature payload: version 1, url without a trailing slash, only Privy's signed headers", () => {
  const p = signaturePayload({
    url: "https://auth.privy.io/api/oauth/v2/wallets/w1/rpc/",
    body: { method: "signMessage" },
    headers: { "privy-app-id": "app", authorization: "Bearer x", "content-type": "application/json", "privy-grant-type": "device_code", "privy-idempotency-key": "k1" },
  });
  assert.deepEqual(p, { version: 1, method: "POST", url: "https://auth.privy.io/api/oauth/v2/wallets/w1/rpc", body: { method: "signMessage" }, headers: { "privy-app-id": "app", "privy-idempotency-key": "k1" } });
  assert.throws(() => signaturePayload({ url: "https://x", body: {}, headers: {} }), /privy-app-id/);
});

test("authorization signature: ECDSA P-256 SHA-256, DER, base64, over the canonical payload", () => {
  const { privateKey, publicKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const text = privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
  const key = signingKey(text);
  const request = { url: "https://auth.privy.io/api/oauth/v2/wallets/w1/rpc", body: solanaSignMessageBody("aGk="), headers: { "privy-app-id": "app" } };
  const sig = Buffer.from(authorizationSignature(key, request), "base64");
  assert.equal(sig[0], 0x30, "DER sequence");
  const expected = '{"body":{"chain_type":"solana","method":"signMessage","params":{"encoding":"base64","message":"aGk="}},"headers":{"privy-app-id":"app"},"method":"POST","url":"https://auth.privy.io/api/oauth/v2/wallets/w1/rpc","version":1}';
  assert.equal(canonicalize(signaturePayload(request)), expected);
  assert.ok(verify("sha256", Buffer.from(expected), publicKey, sig));
  assert.ok(!verify("sha256", Buffer.from(expected.replace("aGk=", "aGl=")), publicKey, sig));
  // Not a P-256 key, or nothing: refused.
  const ed = generateKeyPairSync("ed25519").privateKey.export({ format: "der", type: "pkcs8" }).toString("base64");
  assert.throws(() => signingKey(ed), /not a P-256 key/);
  assert.throws(() => signingKey(""), /Empty/);
  assert.equal(createPublicKey(signingKey(`wallet-auth:${text}`)).export({ format: "der", type: "spki" }).toString("base64"), publicKey.export({ format: "der", type: "spki" }).toString("base64"));
});

test("HPKE: what a sender seals to our public key opens with our private key", async () => {
  const { privateKey, recipientPublicKey } = await recipientKeyPair();
  assert.equal(privateKey.type, "private");
  const suite = new CipherSuite({ kem: new DhkemP256HkdfSha256(), kdf: new HkdfSha256(), aead: new Chacha20Poly1305() });
  const spki = Buffer.from(recipientPublicKey, "base64");
  const pub = await crypto.subtle.importKey("spki", spki.buffer.slice(spki.byteOffset, spki.byteOffset + spki.byteLength), { name: "ECDH", namedCurve: "P-256" }, true, []);
  const sender = await suite.createSenderContext({ recipientPublicKey: pub });
  const ct = await sender.seal(new TextEncoder().encode("the key").buffer);
  const sealed = { encryption_type: "HPKE", encapsulated_key: Buffer.from(sender.enc).toString("base64"), ciphertext: Buffer.from(ct).toString("base64") };
  assert.equal(await openAuthorizationKey(privateKey, sealed), "the key");
  // Another recipient cannot open it; damaged or missing fields are refused.
  const other = await recipientKeyPair();
  await assert.rejects(openAuthorizationKey(other.privateKey, sealed), /could not be decrypted/);
  await assert.rejects(openAuthorizationKey(privateKey, { ...sealed, ciphertext: "" }), /no valid ciphertext/);
  await assert.rejects(openAuthorizationKey(privateKey, { ...sealed, encryption_type: "RSA" }), /Unknown encryption type/);
  await assert.rejects(openAuthorizationKey(privateKey, null), /no encrypted signing key/);
});

test("base64 messages: standard alphabet, padded, canonical", () => {
  for (const ok of ["aGk=", "aGVsbG8=", "AAAA", Buffer.from([0, 255, 1]).toString("base64")]) assert.ok(validBase64(ok), ok);
  for (const bad of ["", "aGk", "aGk==", "a-k=", "a_k=", "aG k=", "aGl=", null, 12, "A".repeat(300004)]) assert.ok(!validBase64(bad), String(bad).slice(0, 20));
});

test("Privy times: ISO text or epoch seconds", () => {
  assert.equal(epochMs("2024-01-01T00:15:00.000Z"), Date.UTC(2024, 0, 1, 0, 15));
  assert.equal(epochMs(1715270400), 1715270400000);
  assert.equal(epochMs("1715270400"), 1715270400000);
  assert.equal(epochMs(1715270400000), 1715270400000);
  assert.equal(epochMs("soon"), null);
  assert.equal(epochMs(undefined), null);
});

test("config directory per system; YEET_AGENT_CONFIG_DIR wins", () => {
  assert.equal(configDir({}, "linux", "/home/u"), "/home/u/.config/yeet");
  assert.equal(configDir({ XDG_CONFIG_HOME: "/x" }, "linux", "/home/u"), "/x/yeet");
  assert.equal(configDir({}, "darwin", "/Users/u"), "/Users/u/Library/Application Support/yeet");
  assert.match(configDir({ APPDATA: "C:\\Users\\u\\AppData\\Roaming" }, "win32", "C:\\Users\\u"), /Roaming[\\/]yeet$/);
  assert.equal(configDir({ YEET_AGENT_CONFIG_DIR: "/somewhere" }, "darwin", "/Users/u"), "/somewhere");
});

test("auth origin: Privy by default; another only over https, or http on loopback", () => {
  assert.equal(authBase(undefined), "https://auth.privy.io");
  assert.equal(authBase("https://auth.privy.io/"), "https://auth.privy.io");
  assert.equal(authBase("http://127.0.0.1:4000"), "http://127.0.0.1:4000");
  for (const bad of ["http://auth.privy.io", "ftp://x", "not a url"]) assert.throws(() => authBase(bad));
});
