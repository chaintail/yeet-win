// A stand-in for Privy's auth host on 127.0.0.1, for the tests only. It speaks the endpoints of the agent
// authorization guide and checks what a real host would: the app id, the bearer, privy-grant-type, the HPKE
// recipient key (it encrypts a real P-256 signing key to it), and the privy-authorization-signature over the
// RFC 8785 payload (verified with its own canonicalizer, not the tool's). Solana signMessage is signed with a real
// Ed25519 key so the tests can verify the signature over the message bytes.
import { createServer } from "node:http";
import { createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";
import { CipherSuite, DhkemP256HkdfSha256, HkdfSha256 } from "@hpke/core";
import { Chacha20Poly1305 } from "@hpke/chacha20poly1305";

const suite = new CipherSuite({ kem: new DhkemP256HkdfSha256(), kdf: new HkdfSha256(), aead: new Chacha20Poly1305() });
const id = (p) => `${p}${randomBytes(9).toString("hex")}`;
const ab = (buf) => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
// Independent canonical JSON: recursive key sort, JSON.stringify for scalars.
const canon = (v) =>
  Array.isArray(v) ? `[${v.map(canon).join(",")}]` : v && typeof v === "object" ? `{${Object.keys(v).sort().map((k) => `${JSON.stringify(k)}:${canon(v[k])}`).join(",")}}` : JSON.stringify(v);

/**
 * options:
 *   appId                the app id the host accepts
 *   enabled              false: device_authorization answers 403 device_auth_not_enabled
 *   pending              how many polls answer authorization_pending before the outcome
 *   slowDownAt           poll numbers (1-based) that answer slow_down
 *   outcome              "approve" | "deny" | "expire"
 *   grantForms           grant_type values accepted for the device grant (others: 400 unsupported_grant_type)
 *   keyText(pkcs8b64)    how the decrypted signing key is written (default: base64 PKCS#8 DER)
 *   tamper               true: the ciphertext is damaged
 *   expiresAt            "iso" | "seconds"
 */
export async function fakePrivy(options = {}) {
  const o = {
    appId: "cm0yeetapp00000000000000",
    enabled: true,
    pending: 1,
    slowDownAt: [],
    outcome: "approve",
    grantForms: ["urn:ietf:params:oauth:grant-type:device_code"],
    keyText: (b64) => b64,
    tamper: false,
    expiresAt: "iso",
    ...options,
  };
  const auth = generateKeyPairSync("ec", { namedCurve: "P-256" });
  const sol = generateKeyPairSync("ed25519");
  const solAddress = createPublicKey(sol.privateKey).export({ format: "der", type: "spki" }).subarray(-32).toString("hex");
  const state = {
    requests: [],
    device: null,
    polls: 0,
    refresh: new Set(),
    access: new Set(),
    revoked: false,
    rpc401Once: false,
    signed: [],
    wallets: [
      { id: "wallet_base0001", address: "0x00000000000000000000000000000000000000b1", chain_type: "ethereum" },
      { id: "wallet_sol0001", address: solAddress, chain_type: "solana" },
    ],
    otherWallet: "wallet_notyours",
    solPublicKey: sol.publicKey,
    authPublicKey: auth.publicKey,
  };
  const issue = () => {
    const pair = { access_token: id("at_"), token_type: "Bearer", expires_in: 900, refresh_token: id("rt_") };
    state.access.add(pair.access_token);
    state.refresh.add(pair.refresh_token);
    return pair;
  };

  const server = createServer(async (q, r) => {
    let raw = "";
    for await (const c of q) raw += c;
    let body = null;
    try {
      body = raw ? JSON.parse(raw) : null;
    } catch {
      body = "unparsable";
    }
    state.requests.push({ method: q.method, path: q.url, headers: q.headers, body });
    const send = (status, json) => {
      r.writeHead(status, { "content-type": "application/json" });
      r.end(JSON.stringify(json));
    };
    if (q.headers["privy-app-id"] !== o.appId) return send(400, { error: "invalid_request", error_description: "unknown app" });
    const base = `http://${q.headers.host}`;
    const bearer = () => {
      const m = /^Bearer (.+)$/.exec(q.headers.authorization ?? "");
      return m && state.access.has(m[1]) && q.headers["privy-grant-type"] === "device_code" ? m[1] : null;
    };

    if (q.method === "POST" && q.url === "/api/oauth/v2/device_authorization") {
      if (!o.enabled) return send(403, { error: "device_auth_not_enabled" });
      if (JSON.stringify(body) !== "{}") return send(400, { error: "invalid_request" });
      state.device = { device_code: id("dc_"), user_code: "BCDF-GHJK" };
      return send(200, {
        ...state.device,
        verification_uri: "https://chatgpt.yeet.win/agent/approve",
        verification_uri_complete: `https://chatgpt.yeet.win/agent/approve?user_code=${state.device.user_code}`,
        expires_in: 600,
        interval: 5,
      });
    }
    if (q.method === "POST" && q.url === "/api/oauth/v2/token") {
      if (body?.grant_type === "refresh_token") {
        if (state.revoked || !state.refresh.has(body.refresh_token)) return send(400, { error: "access_denied" });
        state.refresh.delete(body.refresh_token);
        return send(200, issue());
      }
      if (!o.grantForms.includes(body?.grant_type)) return send(400, { error: "unsupported_grant_type" });
      if (!state.device || body.device_code !== state.device.device_code) return send(400, { error: "invalid_grant" });
      state.polls += 1;
      if (o.slowDownAt.includes(state.polls)) return send(400, { error: "slow_down", interval: 10 });
      if (state.polls <= o.pending + o.slowDownAt.length) return send(400, { error: "authorization_pending" });
      if (o.outcome === "deny") return send(400, { error: "access_denied" });
      if (o.outcome === "expire") return send(400, { error: "expired_token" });
      state.device = null;
      return send(200, issue());
    }
    if (q.method === "POST" && q.url === "/api/oauth/v2/wallets/authenticate") {
      if (!bearer()) return send(401, { error: "access token expired" });
      if (body?.encryption_type !== "HPKE" || typeof body.recipient_public_key !== "string") return send(400, { error: "invalid_request" });
      const spki = Buffer.from(body.recipient_public_key, "base64");
      const recipientPublicKey = await crypto.subtle.importKey("spki", ab(spki), { name: "ECDH", namedCurve: "P-256" }, true, []);
      const sender = await suite.createSenderContext({ recipientPublicKey });
      const plain = o.keyText(auth.privateKey.export({ format: "der", type: "pkcs8" }).toString("base64"));
      const sealed = Buffer.from(await sender.seal(new TextEncoder().encode(plain).buffer));
      if (o.tamper) sealed[0] ^= 0xff;
      const until = Date.now() + 15 * 60 * 1000;
      return send(200, {
        encrypted_authorization_key: { encryption_type: "HPKE", encapsulated_key: Buffer.from(sender.enc).toString("base64"), ciphertext: sealed.toString("base64") },
        expires_at: o.expiresAt === "seconds" ? Math.floor(until / 1000) : new Date(until).toISOString(),
        wallets: state.wallets,
      });
    }
    const rpc = /^\/api\/oauth\/v2\/wallets\/([^/]+)\/rpc$/.exec(q.url);
    if (q.method === "POST" && rpc) {
      if (state.rpc401Once) {
        state.rpc401Once = false;
        return send(401, { error: "access token expired" });
      }
      if (!bearer()) return send(401, { error: "access token expired" });
      const payload = canon({ version: 1, method: "POST", url: `${base}${q.url}`, body, headers: { "privy-app-id": o.appId } });
      const sig = q.headers["privy-authorization-signature"];
      if (!sig || !verify("sha256", Buffer.from(payload), state.authPublicKey, Buffer.from(sig, "base64"))) return send(401, { error: "invalid authorization signature" });
      const wallet = state.wallets.find((w) => w.id === rpc[1]);
      if (!wallet) return send(403, { error: "wallet not accessible" });
      if (body?.method !== "signMessage" || body?.params?.encoding !== "base64") return send(400, { error: "invalid_request" });
      const message = Buffer.from(body.params.message, "base64");
      state.signed.push(message);
      return send(200, { method: "signMessage", data: { signature: sign(null, message, sol.privateKey).toString("base64"), encoding: "base64" } });
    }
    send(404, { error: "not_found" });
  });
  await new Promise((res) => server.listen(0, "127.0.0.1", res));
  const url = `http://127.0.0.1:${server.address().port}`;
  return { url, state, options: o, close: () => new Promise((res) => server.close(res)) };
}
