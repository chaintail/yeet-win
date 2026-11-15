/**
 * Node-only helpers for agents (`yeet-sdk/node`): the standard MCP OAuth sign-in with a loopback redirect, which is
 * how the agent endpoint signs a person in, and an ed25519 key kept in a file, as the agent's own `Signer`.
 */
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign, type KeyObject } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import type { Signer } from "./agent.js";
import { DEFAULT_AGENT_URL } from "./agent.js";
import { YeetError } from "./errors.js";

const b64url = (b: Buffer): string => b.toString("base64url");

async function json(res: Response, what: string): Promise<Record<string, any>> {
  const text = await res.text();
  if (!res.ok) throw new YeetError(`${what}: HTTP ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text) as Record<string, any>;
}

export interface SignInOptions {
  /** Shows the person the sign-in link. Default: prints it. */
  openUrl?: (url: string) => unknown;
  /** How the client registers itself. */
  clientName?: string;
  fetch?: typeof globalThis.fetch;
}

/**
 * The OAuth authorization code flow with PKCE against the endpoint's authorization server: protected-resource
 * metadata, client registration with a `http://127.0.0.1:<port>/callback` redirect, the sign-in link for the person,
 * the code back on this machine, the token. Resolves to the access token.
 */
export async function signIn(endpoint: string = DEFAULT_AGENT_URL, options: SignInOptions = {}): Promise<string> {
  const doFetch = options.fetch ?? globalThis.fetch;
  const openUrl = options.openUrl ?? ((url: string) => console.log(`\nSign in to YEET in your browser:\n  ${url}\n`));
  const prm = await json(await doFetch(new URL("/.well-known/oauth-protected-resource", endpoint)), "protected resource metadata");
  const issuer = prm.authorization_servers?.[0] as string | undefined;
  if (!issuer) throw new YeetError("the endpoint names no authorization server");
  const as = await json(await doFetch(new URL("/.well-known/oauth-authorization-server", issuer)), "authorization server metadata");
  const resource = (prm.resource as string | undefined) ?? endpoint;

  const verifier = b64url(randomBytes(32));
  const challenge = b64url(createHash("sha256").update(verifier).digest());
  const state = b64url(randomBytes(16));
  let finish!: { resolve: (code: string) => void; reject: (e: Error) => void };
  const got = new Promise<string>((resolve, reject) => { finish = { resolve, reject }; });
  const server = createServer((req, res) => {
    const u = new URL(req.url ?? "/", "http://127.0.0.1");
    if (u.pathname !== "/callback") { res.writeHead(404).end(); return; }
    const code = u.searchParams.get("state") === state ? u.searchParams.get("code") : null;
    res.writeHead(code ? 200 : 400, { "content-type": "text/plain; charset=utf-8" }).end(code ? "Signed in. You can close this tab." : "Sign-in failed. Run the agent again.");
    if (code) finish.resolve(code);
    else finish.reject(new YeetError(`sign-in refused: ${u.searchParams.get("error_description") ?? u.searchParams.get("error") ?? "state mismatch"}`));
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  const redirect = `http://127.0.0.1:${(server.address() as AddressInfo).port}/callback`;
  try {
    const client = await json(await doFetch(as.registration_endpoint, { method: "POST", headers: { "content-type": "application/json" },
      body: JSON.stringify({ client_name: options.clientName ?? "YEET agent (yeet-sdk)", redirect_uris: [redirect], grant_types: ["authorization_code", "refresh_token"], response_types: ["code"], token_endpoint_auth_method: "none" }) }), "client registration");
    const auth = new URL(as.authorization_endpoint);
    const params: Record<string, string> = { response_type: "code", client_id: client.client_id, redirect_uri: redirect, code_challenge: challenge, code_challenge_method: "S256", state, resource };
    if (Array.isArray(prm.scopes_supported)) params.scope = prm.scopes_supported.join(" ");
    for (const [k, v] of Object.entries(params)) auth.searchParams.set(k, v);
    await openUrl(auth.toString());
    const code = await got;
    const token = await json(await doFetch(as.token_endpoint, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirect, client_id: client.client_id, code_verifier: verifier, resource }) }), "token");
    return token.access_token as string;
  } finally {
    server.close();
  }
}

/** The agent's own ed25519 key as a `Signer`: `account` is its ledger account, `publicKeyHex` what `agent_register_key` takes. */
export interface KeySigner extends Signer {
  publicKeyHex: string;
  privateKey: KeyObject;
}

export function keySigner(privateKey: KeyObject): KeySigner {
  const x = createPublicKey(privateKey).export({ format: "jwk" }).x;
  if (!x) throw new YeetError("not an ed25519 key");
  const hex = Buffer.from(x, "base64url").toString("hex");
  return { privateKey, publicKeyHex: hex, account: hex, sign: (message) => sign(null, Buffer.from(message, "utf8"), privateKey).toString("base64") };
}

/** Loads the key kept in `file` (a JWK), or makes one and writes it with mode 0600. The key never leaves this machine. */
export function loadOrCreateKey(file: string): KeySigner {
  let jwk: Record<string, unknown>;
  if (existsSync(file)) jwk = JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>;
  else {
    jwk = generateKeyPairSync("ed25519").privateKey.export({ format: "jwk" }) as Record<string, unknown>;
    writeFileSync(file, JSON.stringify(jwk) + "\n", { mode: 0o600 });
  }
  return keySigner(createPrivateKey({ key: jwk as never, format: "jwk" }));
}
