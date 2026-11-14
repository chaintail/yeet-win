// The whole flow against the stand-in Privy host (fake-privy.mjs) through the command line entry: login (pending,
// slow_down, approve, deny, expiry, not enabled, the grant_type fallback), the token file, wallets (refresh rotation,
// HPKE decrypt), sign-message (authorization signature checked by the host, Ed25519 signature checked here),
// retries on 401, revoked access, logout.
import test, { after, before } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { verify } from "node:crypto";
import { main } from "../src/cli.mjs";
import { fakePrivy } from "./fake-privy.mjs";

let root;
before(async () => {
  root = await mkdtemp(join(tmpdir(), "yeet-agent-access-"));
});
after(() => rm(root, { recursive: true, force: true }));

let n = 0;
/** A fresh host and config dir; run(argv) -> {code, out, err}. */
async function setup(options) {
  const privy = await fakePrivy(options);
  const dir = join(root, `c${++n}`, "yeet");
  const env = { YEET_PRIVY_APP_ID: privy.options.appId, YEET_PRIVY_AUTH_URL: privy.url, YEET_AGENT_CONFIG_DIR: dir };
  const waits = [];
  const run = async (argv, { env: more = {}, ...deps } = {}) => {
    const out = [], err = [];
    const code = await main(argv, { env: { ...env, ...more }, out: (l) => out.push(l), err: (l) => err.push(l), sleep: async (ms) => waits.push(ms), ...deps });
    return { code, out: out.join("\n"), err: err.join("\n") };
  };
  return { privy, dir, file: join(dir, "agent-access.json"), env, run, waits };
}
const saved = async (file) => JSON.parse(await readFile(file, "utf8"));

test("login: link and code shown, polls at Privy's interval, slow_down adds 5 s, the refresh token lands in a 0600 file", async (t) => {
  const s = await setup({ pending: 2, slowDownAt: [2] });
  t.after(s.privy.close);
  const r = await s.run(["login"]);
  assert.equal(r.code, 0, r.err);
  assert.match(r.out, /Open this link to approve this agent: https:\/\/chatgpt\.yeet\.win\/agent\/approve\?user_code=BCDF-GHJK/);
  assert.match(r.out, /Code: BCDF-GHJK \(approve only if the page shows this same code\)/);
  assert.match(r.out, /valid 10 minutes/);
  // 5 s, then slow_down (host says interval 10 > 5 + 5), then 10 s for the rest.
  assert.deepEqual(s.waits, [5000, 5000, 10000, 10000]);
  const polls = s.privy.state.requests.filter((q) => q.path === "/api/oauth/v2/token");
  assert.equal(polls.length, 4);
  for (const p of polls) assert.deepEqual(Object.keys(p.body).sort(), ["device_code", "grant_type"]);
  assert.equal(polls[0].body.grant_type, "urn:ietf:params:oauth:grant-type:device_code");
  // Every call carried the app id and no secret of any kind.
  for (const q of s.privy.state.requests) {
    assert.equal(q.headers["privy-app-id"], s.env.YEET_PRIVY_APP_ID);
    assert.equal(q.headers.authorization, undefined);
  }
  const file = await saved(s.file);
  assert.deepEqual(Object.keys(file).sort(), ["app_id", "refresh_token", "saved_at"]);
  assert.ok(s.privy.state.refresh.has(file.refresh_token));
  if (process.platform !== "win32") {
    assert.equal((await stat(s.file)).mode & 0o777, 0o600);
    assert.equal((await stat(s.dir)).mode & 0o777, 0o700);
  }
});

test("login: denied, expired, not enabled; nothing is stored", async (t) => {
  for (const [options, line] of [
    [{ outcome: "deny" }, /denied on the approval page/],
    [{ outcome: "expire" }, /code expired before it was approved\. Run login again/],
    [{ enabled: false }, /CLI and agent access is not enabled/],
  ]) {
    const s = await setup(options);
    t.after(s.privy.close);
    const r = await s.run(["login"]);
    assert.equal(r.code, 1);
    assert.match(r.err, line);
    await assert.rejects(stat(s.file), { code: "ENOENT" });
  }
});

test("login: the code runs out while waiting (past expires_in by the clock): stops without another poll", async (t) => {
  const s = await setup({ pending: 1000 });
  t.after(s.privy.close);
  let clock = 1_800_000_000_000;
  const r = await s.run(["login"], { now: () => clock, sleep: async (ms) => { clock += ms; } });
  assert.equal(r.code, 1);
  assert.match(r.err, /code expired/);
  const polls = s.privy.state.requests.filter((q) => q.path === "/api/oauth/v2/token").length;
  // Polls at 5, 10, ... 600 s; the next wait passes expires_in (600 s) and ends it.
  assert.equal(polls, 120);
});

test("login: a host that takes only grant_type device_code (the guide's form) still works", async (t) => {
  const s = await setup({ grantForms: ["device_code"] });
  t.after(s.privy.close);
  const r = await s.run(["login"]);
  assert.equal(r.code, 0, r.err);
  const forms = s.privy.state.requests.filter((q) => q.path === "/api/oauth/v2/token").map((q) => q.body.grant_type);
  assert.deepEqual(forms, ["urn:ietf:params:oauth:grant-type:device_code", "device_code", "device_code"]);
});

test("wallets: refresh (rotated and written first), HPKE-encrypted key opened, wallets listed", async (t) => {
  const s = await setup();
  t.after(s.privy.close);
  assert.equal((await s.run(["login"])).code, 0);
  const first = (await saved(s.file)).refresh_token;
  const r = await s.run(["wallets"]);
  assert.equal(r.code, 0, r.err);
  assert.deepEqual(JSON.parse(r.out), s.privy.state.wallets);
  const now = (await saved(s.file)).refresh_token;
  assert.notEqual(now, first);
  assert.ok(!s.privy.state.refresh.has(first), "the old refresh token is spent");
  const authn = s.privy.state.requests.find((q) => q.path === "/api/oauth/v2/wallets/authenticate");
  assert.equal(authn.headers["privy-grant-type"], "device_code");
  assert.match(authn.headers.authorization, /^Bearer at_/);
  assert.equal(authn.body.encryption_type, "HPKE");
  // The recipient key is a P-256 SPKI public key, a new one per run.
  const spki = Buffer.from(authn.body.recipient_public_key, "base64");
  assert.equal(spki.length, 91);
  assert.equal((await s.run(["wallets"])).code, 0);
  const keys = s.privy.state.requests.filter((q) => q.path === "/api/oauth/v2/wallets/authenticate").map((q) => q.body.recipient_public_key);
  assert.notEqual(keys[0], keys[1]);
});

test("sign-message: Solana signMessage through the OAuth RPC, signed request accepted, Ed25519 signature over the bytes", async (t) => {
  for (const expiresAt of ["iso", "seconds"]) {
    const s = await setup({ expiresAt });
    t.after(s.privy.close);
    assert.equal((await s.run(["login"])).code, 0);
    const message = Buffer.from("YEET agent access check 1");
    const r = await s.run(["sign-message", message.toString("base64")]);
    assert.equal(r.code, 0, r.err);
    const sig = Buffer.from(r.out, "base64");
    assert.equal(sig.length, 64);
    assert.ok(verify(null, message, s.privy.state.solPublicKey, sig), "Ed25519 signature over the message");
    const call = s.privy.state.requests.find((q) => /\/rpc$/.test(q.path));
    assert.equal(call.path, "/api/oauth/v2/wallets/wallet_sol0001/rpc");
    assert.deepEqual(call.body, { method: "signMessage", chain_type: "solana", params: { message: message.toString("base64"), encoding: "base64" } });
    assert.equal(call.headers["privy-grant-type"], "device_code");
    assert.ok(call.headers["privy-authorization-signature"]);
    // The signing key is never written: the file holds only the login.
    assert.deepEqual(Object.keys(await saved(s.file)).sort(), ["app_id", "refresh_token", "saved_at"]);
    assert.doesNotMatch(await readFile(s.file, "utf8"), /PRIVATE|MIG/);
  }
});

test("sign-message: --wallet picks a wallet; another chain's wallet, an unknown one and bad base64 are refused", async (t) => {
  const s = await setup();
  t.after(s.privy.close);
  assert.equal((await s.run(["login"])).code, 0);
  const msg = Buffer.from("hi").toString("base64");
  assert.equal((await s.run(["sign-message", msg, "--wallet", "wallet_sol0001"])).code, 0);
  const base = await s.run(["sign-message", msg, "--wallet", "wallet_base0001"]);
  assert.equal(base.code, 2);
  assert.match(base.err, /not a Solana wallet/);
  const unknown = await s.run(["sign-message", msg, "--wallet", "wallet_nope"]);
  assert.equal(unknown.code, 2);
  assert.match(unknown.err, /no wallet wallet_nope/);
  const calls = s.privy.state.requests.length;
  for (const bad of ["not base64!", "aGk", "aGk=x", ""]) {
    const r = await s.run(["sign-message", bad]);
    assert.equal(r.code, 2, bad);
  }
  assert.equal((await s.run(["sign-message"])).code, 2);
  assert.equal((await s.run(["sign-message", msg, "--wallet"])).code, 2);
  // Usage errors before the network for the message shape: only refresh and authenticate happen, never an RPC.
  assert.ok(!s.privy.state.requests.slice(calls).some((q) => /\/rpc$/.test(q.path)));
});

test("sign-message: a 401 from the RPC refreshes once and retries", async (t) => {
  const s = await setup();
  t.after(s.privy.close);
  assert.equal((await s.run(["login"])).code, 0);
  s.privy.state.rpc401Once = true;
  const r = await s.run(["sign-message", Buffer.from("again").toString("base64")]);
  assert.equal(r.code, 0, r.err);
  assert.equal(s.privy.state.requests.filter((q) => /\/rpc$/.test(q.path)).length, 2);
  assert.equal(s.privy.state.requests.filter((q) => q.path === "/api/oauth/v2/token" && q.body.grant_type === "refresh_token").length, 2);
  assert.ok(s.privy.state.refresh.has((await saved(s.file)).refresh_token));
});

test("HPKE: a damaged ciphertext is refused; the key also reads with the wallet-auth: prefix or as PEM", async (t) => {
  const bad = await setup({ tamper: true });
  t.after(bad.privy.close);
  assert.equal((await bad.run(["login"])).code, 0);
  const r = await bad.run(["wallets"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /could not be decrypted/);
  for (const keyText of [(b64) => `wallet-auth:${b64}`, (b64) => `-----BEGIN PRIVATE KEY-----\n${b64.match(/.{1,64}/g).join("\n")}\n-----END PRIVATE KEY-----\n`]) {
    const s = await setup({ keyText });
    t.after(s.privy.close);
    assert.equal((await s.run(["login"])).code, 0);
    assert.equal((await s.run(["sign-message", Buffer.from("k").toString("base64")])).code, 0);
  }
});

test("revoked on the approval page: the next command says to log in again", async (t) => {
  const s = await setup();
  t.after(s.privy.close);
  assert.equal((await s.run(["login"])).code, 0);
  s.privy.state.revoked = true;
  for (const argv of [["wallets"], ["sign-message", "aGk="]]) {
    const r = await s.run(argv);
    assert.equal(r.code, 1);
    assert.match(r.err, /access ended .*Run login again/);
  }
});

test("not logged in, another app's login, no app id, logout", async (t) => {
  const s = await setup();
  t.after(s.privy.close);
  let r = await s.run(["wallets"]);
  assert.equal(r.code, 1);
  assert.match(r.err, /Not logged in\. Run login first/);
  assert.equal((await s.run(["login"])).code, 0);
  r = await s.run(["wallets"], { env: { YEET_PRIVY_APP_ID: "cm0otherapp0000000000000" } });
  assert.equal(r.code, 1);
  assert.match(r.err, /stored login is for app/);
  r = await s.run(["wallets"], { env: { YEET_PRIVY_APP_ID: "" } });
  assert.equal(r.code, 2);
  assert.match(r.err, /Set YEET_PRIVY_APP_ID/);
  r = await s.run(["logout"]);
  assert.equal(r.code, 0);
  assert.match(r.out, /Logged out: deleted .*agent-access\.json\. To end this agent's access everywhere, revoke it on the approval page\./);
  await assert.rejects(stat(s.file), { code: "ENOENT" });
  r = await s.run(["logout"]);
  assert.equal(r.out, "Not logged in.");
  assert.equal((await s.run(["nope"])).code, 2);
  assert.equal((await s.run([])).code, 2);
  assert.equal((await s.run(["--help"])).code, 0);
});

test("Privy unreachable: a clear error, nothing stored", async () => {
  const dir = join(root, "unreachable");
  const r = { out: [], err: [] };
  const code = await main(["login"], {
    env: { YEET_PRIVY_APP_ID: "cm0yeetapp00000000000000", YEET_PRIVY_AUTH_URL: "http://127.0.0.1:9", YEET_AGENT_CONFIG_DIR: dir },
    out: (l) => r.out.push(l),
    err: (l) => r.err.push(l),
  });
  assert.equal(code, 1);
  assert.match(r.err.join("\n"), /Privy could not be reached/);
  await assert.rejects(stat(join(dir, "agent-access.json")), { code: "ENOENT" });
});
