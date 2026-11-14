// Privy's OAuth device authorization for agents, the calls this tool makes
// (https://docs.privy.io/recipes/agent-integrations/agent-authorization.md). Every call goes to
// https://auth.privy.io with the privy-app-id header and no app secret.
//
//   POST /api/oauth/v2/device_authorization {}                         -> device_code, user_code, verification_uri(_complete), expires_in, interval
//   POST /api/oauth/v2/token {grant_type: device code, device_code}    -> access_token (15 min), refresh_token (30 days, rotated)
//        400 authorization_pending | slow_down | expired_token | access_denied while the person has not approved
//   POST /api/oauth/v2/token {grant_type: refresh_token, refresh_token} -> a new pair; the old refresh token is dead
//   POST /api/oauth/v2/wallets/authenticate (Bearer, privy-grant-type: device_code) {encryption_type: HPKE, recipient_public_key}
//        -> encrypted_authorization_key, expires_at, wallets[]
//   POST /api/oauth/v2/wallets/{wallet_id}/rpc (Bearer, privy-grant-type, privy-authorization-signature)
import { openAuthorizationKey, recipientKeyPair } from "./hpke.mjs";
import { authorizationSignature, signingKey } from "./signature.mjs";

export const PRIVY_AUTH = "https://auth.privy.io";
/** The device grant as RFC 8628 and Privy's OpenAPI schema name it; the guide's short form is the fallback. */
export const DEVICE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
export const DEVICE_GRANT_SHORT = "device_code";

export class PrivyError extends Error {
  constructor(code, message, status = 0) {
    super(message);
    this.code = code;
    this.status = status;
  }
}
/** The refresh token no longer works (revoked on the approval page, or past 30 days): log in again. */
export const isReauth = (e) => e instanceof PrivyError && e.code === "reauth";

const MESSAGES = {
  expired_token: "The code expired before it was approved. Run login again.",
  access_denied: "The request was denied on the approval page.",
  device_auth_not_enabled: "CLI and agent access is not enabled for this Privy app.",
};

const sleepMs = (ms) => new Promise((r) => setTimeout(r, ms));

/** The time Privy gives: ISO text or epoch seconds (both appear in Privy's docs). -> epoch ms or null. */
export function epochMs(value) {
  if (typeof value === "number" && Number.isFinite(value)) return value < 1e12 ? value * 1000 : value;
  if (typeof value === "string" && value) {
    if (/^\d+$/.test(value)) return epochMs(Number(value));
    const t = Date.parse(value);
    return Number.isNaN(t) ? null : t;
  }
  return null;
}

/** Plain HTTP to Privy. -> {status, body (parsed JSON or null)}; throws PrivyError("network") when unreachable. */
export function privyClient({ appId, base = PRIVY_AUTH, fetch: f = globalThis.fetch }) {
  if (!appId) throw new PrivyError("config", "Set YEET_PRIVY_APP_ID to the YEET Privy app id.");
  const root = String(base).replace(/\/+$/, "");
  async function call(path, { method = "POST", body, headers = {} } = {}) {
    let r;
    try {
      r = await f(root + path, {
        method,
        headers: { "content-type": "application/json", "privy-app-id": appId, ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (e) {
      throw new PrivyError("network", `Privy could not be reached (${e.cause?.code || e.message}).`);
    }
    let parsed = null;
    try {
      parsed = await r.json();
    } catch {
      /* no JSON body */
    }
    return { status: r.status, body: parsed };
  }
  const fail = (what, { status, body }) =>
    new PrivyError(body?.error || "http", `${what} failed: HTTP ${status}${body?.error ? ` ${body.error}` : ""}${body?.error_description || body?.message ? `: ${body.error_description || body.message}` : ""}`, status);
  return { appId, root, call, fail };
}

/** Step 1. -> {device_code, user_code, verification_uri, verification_uri_complete, expires_in, interval} */
export async function deviceAuthorization(client) {
  const out = await client.call("/api/oauth/v2/device_authorization", { body: {} });
  if (out.status === 403 && out.body?.error === "device_auth_not_enabled") throw new PrivyError("device_auth_not_enabled", MESSAGES.device_auth_not_enabled, 403);
  if (out.status !== 200 || typeof out.body?.device_code !== "string" || typeof out.body?.user_code !== "string") throw client.fail("Device authorization", out);
  return out.body;
}

/**
 * Step 3: polls the token endpoint until the person approves or denies, or the code expires.
 * -> {access_token, expires_in, refresh_token}. `sleep` and `now` only for tests.
 */
export async function pollForToken(client, device, { sleep = sleepMs, now = Date.now, onPending } = {}) {
  let interval = Math.max(0, Number(device.interval) || 5);
  const deadline = now() + Math.max(1, Number(device.expires_in) || 600) * 1000;
  let grant = DEVICE_GRANT;
  for (;;) {
    await sleep(interval * 1000);
    if (now() > deadline) throw new PrivyError("expired_token", MESSAGES.expired_token);
    const out = await client.call("/api/oauth/v2/token", { body: { grant_type: grant, device_code: device.device_code } });
    if (out.status === 200 && typeof out.body?.access_token === "string") {
      if (typeof out.body.refresh_token !== "string" || !out.body.refresh_token) throw new PrivyError("http", "Privy issued no refresh token.");
      return out.body;
    }
    const error = out.body?.error;
    if (error === "authorization_pending") {
      onPending?.();
      continue;
    }
    if (error === "slow_down") {
      interval = Math.max(interval + 5, Number(out.body?.interval) || 0);
      continue;
    }
    if (error === "expired_token" || error === "access_denied") throw new PrivyError(error, MESSAGES[error], out.status);
    // The guide's examples send grant_type "device_code"; the OpenAPI schema and RFC 8628 the URN. One retry with
    // the other form when the endpoint refuses the form itself.
    if (grant === DEVICE_GRANT && (error === "unsupported_grant_type" || error === "invalid_request")) {
      grant = DEVICE_GRANT_SHORT;
      interval = 0;
      continue;
    }
    throw client.fail("Waiting for approval", out);
  }
}

/** A new access token from the refresh token. Privy rotates it: the caller must keep the new refresh_token. */
export async function refreshAccess(client, refreshToken) {
  const out = await client.call("/api/oauth/v2/token", { body: { grant_type: "refresh_token", refresh_token: refreshToken } });
  if (out.status === 200 && typeof out.body?.access_token === "string" && typeof out.body?.refresh_token === "string") return out.body;
  if (out.body?.error === "access_denied" || out.body?.error === "invalid_grant" || out.status === 401)
    throw new PrivyError("reauth", "This agent's access ended (revoked on the approval page, or older than 30 days). Run login again.", out.status);
  throw client.fail("Refreshing access", out);
}

const bearer = (accessToken) => ({ authorization: `Bearer ${accessToken}`, "privy-grant-type": "device_code" });

/**
 * Exchanges the access token for the wallet signing key, encrypted to a key pair made for this call.
 * -> {key (node KeyObject, in memory only), expiresAt (epoch ms), wallets: [{id, address, chain_type}]}
 */
export async function authenticateWallets(client, accessToken, { keyPair = recipientKeyPair } = {}) {
  const { privateKey, recipientPublicKey } = await keyPair();
  const out = await client.call("/api/oauth/v2/wallets/authenticate", {
    headers: bearer(accessToken),
    body: { encryption_type: "HPKE", recipient_public_key: recipientPublicKey },
  });
  if (out.status === 401) throw new PrivyError("unauthorized", "Access token expired.", 401);
  if (out.status !== 200 || !out.body?.encrypted_authorization_key) throw client.fail("Getting the wallet signing key", out);
  const key = signingKey(await openAuthorizationKey(privateKey, out.body.encrypted_authorization_key));
  const wallets = (Array.isArray(out.body.wallets) ? out.body.wallets : [])
    .filter((w) => w && typeof w.id === "string")
    .map((w) => ({ id: w.id, address: w.address ?? null, chain_type: w.chain_type ?? null }));
  return { key, expiresAt: epochMs(out.body.expires_at) ?? Date.now() + 15 * 60 * 1000, wallets };
}

/** One wallet RPC, signed. -> the response body. */
export async function walletRpc(client, accessToken, key, walletId, body) {
  if (typeof walletId !== "string" || !/^[A-Za-z0-9_-]{1,128}$/.test(walletId)) throw new PrivyError("usage", `Not a Privy wallet id: ${walletId}`);
  const url = `${client.root}/api/oauth/v2/wallets/${walletId}/rpc`;
  const signature = authorizationSignature(key, { method: "POST", url, body, headers: { "privy-app-id": client.appId } });
  const out = await client.call(`/api/oauth/v2/wallets/${walletId}/rpc`, { headers: { ...bearer(accessToken), "privy-authorization-signature": signature }, body });
  if (out.status === 401) throw new PrivyError("unauthorized", "Access token expired.", 401);
  if (out.status === 403) throw new PrivyError("forbidden", `Wallet ${walletId} is not accessible to this agent.`, 403);
  if (out.status !== 200 || !out.body) throw client.fail("Wallet request", out);
  return out.body;
}

/** The Solana signMessage body (Privy's SolanaSignMessageRpcInput). */
export const solanaSignMessageBody = (messageBase64) => ({ method: "signMessage", chain_type: "solana", params: { message: messageBase64, encoding: "base64" } });
