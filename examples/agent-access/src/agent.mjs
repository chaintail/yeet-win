// The four commands as functions (cli.mjs is the command line around them). An agent can import these directly.
//
// What the agent holds: the refresh token (on disk, 0600, rotated on every use), and while it runs an access token
// (15 minutes) and the decrypted wallet signing key (until Privy's expires_at, about 15 minutes), both in memory only.
import {
  PrivyError, authenticateWallets, deviceAuthorization, isReauth, pollForToken, privyClient, refreshAccess, solanaSignMessageBody, walletRpc,
} from "./privy.mjs";
import { deleteToken, readToken, tokenPath, writeToken } from "./store.mjs";

/** At most what Privy's signMessage accepts (300002 base64 characters). */
export const MAX_MESSAGE_CHARS = 300002;

export function validBase64(text) {
  if (typeof text !== "string" || !text || text.length > MAX_MESSAGE_CHARS || text.length % 4 !== 0) return false;
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(text)) return false;
  return Buffer.from(text, "base64").toString("base64") === text;
}

/** `login`: device flow; prints the link and code through `say`; stores the refresh token. -> {path} */
export async function login({ appId, base, fetch, path = tokenPath(), say = console.log, sleep, now }) {
  const client = privyClient({ appId, base, fetch });
  const device = await deviceAuthorization(client);
  const link = device.verification_uri_complete || `${device.verification_uri}?user_code=${encodeURIComponent(device.user_code)}`;
  say(`Open this link to approve this agent: ${link}`);
  say(`Code: ${device.user_code} (approve only if the page shows this same code)`);
  say(`Waiting for approval (the code is valid ${Math.round((Number(device.expires_in) || 600) / 60)} minutes)…`);
  const tokens = await pollForToken(client, device, { sleep, now });
  await writeToken(path, { appId, refreshToken: tokens.refresh_token });
  return { path };
}

/**
 * A running session from the stored refresh token. Refreshes once at start (Privy rotates: the new refresh token is
 * written before anything else), again when the access token is near its end or a wallet call answers 401.
 */
export async function openSession({ appId, base, fetch, path = tokenPath(), now = Date.now }) {
  const client = privyClient({ appId, base, fetch });
  const saved = await readToken(path);
  if (!saved) throw new PrivyError("reauth", "Not logged in. Run login first.");
  if (saved.app_id && saved.app_id !== appId) throw new PrivyError("reauth", `The stored login is for app ${saved.app_id}, not ${appId}. Run login again.`);
  let refreshToken = saved.refresh_token, access = null, wallet = null;
  async function renew() {
    const t = await refreshAccess(client, refreshToken);
    refreshToken = t.refresh_token;
    await writeToken(path, { appId, refreshToken });
    access = { token: t.access_token, until: now() + Math.max(60, Number(t.expires_in) || 900) * 1000 - 60_000 };
    wallet = null;
  }
  async function accessToken() {
    if (!access || now() >= access.until) await renew();
    return access.token;
  }
  async function signer() {
    if (!wallet || now() >= wallet.expiresAt - 30_000) {
      try {
        wallet = await authenticateWallets(client, await accessToken());
      } catch (e) {
        if (e.code !== "unauthorized") throw e;
        await renew();
        wallet = await authenticateWallets(client, access.token);
      }
    }
    return wallet;
  }
  async function rpc(walletId, body) {
    const w = await signer();
    try {
      return await walletRpc(client, await accessToken(), w.key, walletId, body);
    } catch (e) {
      if (e.code !== "unauthorized") throw e;
      await renew();
      const again = await signer();
      return walletRpc(client, access.token, again.key, walletId, body);
    }
  }
  return {
    wallets: async () => (await signer()).wallets,
    rpc,
    /** Solana signMessage over base64 bytes. -> base64 signature (64 bytes, Ed25519). */
    async signMessage(messageBase64, walletId) {
      if (!validBase64(messageBase64)) throw new PrivyError("usage", "The message must be standard base64 (A-Z a-z 0-9 + /, padded with =).");
      const { wallets } = await signer();
      const solana = wallets.filter((w) => w.chain_type === "solana");
      const chosen = walletId ? wallets.find((w) => w.id === walletId) : solana.length === 1 ? solana[0] : null;
      if (!chosen) {
        if (walletId) throw new PrivyError("usage", `This agent has no wallet ${walletId}. Run wallets to list them.`);
        throw new PrivyError("usage", solana.length ? "More than one Solana wallet: pass --wallet <id>." : "This agent has no Solana wallet.");
      }
      if (chosen.chain_type !== "solana") throw new PrivyError("usage", `Wallet ${chosen.id} is not a Solana wallet.`);
      const out = await rpc(chosen.id, solanaSignMessageBody(messageBase64));
      const signature = out?.data?.signature;
      if (typeof signature !== "string" || !signature) throw new PrivyError("http", "Privy answered without a signature.");
      return { walletId: chosen.id, address: chosen.address, signature, encoding: out.data.encoding ?? "base64" };
    },
  };
}

/** `logout`: deletes the token file. -> true when there was one. Access is revoked on the approval page. */
export const logout = ({ path = tokenPath() } = {}) => deleteToken(path);

export { isReauth };
