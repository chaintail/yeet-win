#!/usr/bin/env node
// A small YEET agent over MCP (https://yeet.win/agents.md). No dependencies: Node 24 only.
//
//   node examples/agent-mcp/agent.mjs                       dry mode: key, sign-in, budget link, a quote; signs nothing
//   node examples/agent-mcp/agent.mjs --live --buy WIF --usdc 3
//   node examples/agent-mcp/agent.mjs --account owner          the person's own YEET wallet signs (examples/agent-access)
//
// --account agent (the default): the agent keeps its own ed25519 key in --home (default ~/.yeet-agent, file mode 0600)
// and trades from the budget the person sent it. YEET never sees that key.
// --account owner: the agent trades in the person's own account; the signature comes from their YEET wallet through
// examples/agent-access (run its login once). This script keeps no key of its own then.
// Sign-in is the standard MCP OAuth flow with a loopback redirect: the script prints the sign-in link, the person
// signs in in the browser, and the code comes back to 127.0.0.1 on this machine.
import {createServer} from 'node:http';
import {createHash, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes, sign} from 'node:crypto';
import {mkdirSync, readFileSync, writeFileSync, existsSync} from 'node:fs';
import {homedir} from 'node:os';
import {join} from 'node:path';

export const DEFAULT_ENDPOINT = 'https://mcp.yeet.win';
const b64url = b => Buffer.from(b).toString('base64url');

// ---------- the key ----------

/** Loads the agent key from `file`, or makes one and saves it with mode 0600. */
export function loadKey(file) {
  let jwk;
  if (existsSync(file)) jwk = JSON.parse(readFileSync(file, 'utf8'));
  else {
    jwk = generateKeyPairSync('ed25519').privateKey.export({format: 'jwk'});
    writeFileSync(file, JSON.stringify(jwk) + '\n', {mode: 0o600});
  }
  const privateKey = createPrivateKey({key: jwk, format: 'jwk'});
  const hex = Buffer.from(createPublicKey(privateKey).export({format: 'jwk'}).x, 'base64url').toString('hex');
  return {privateKey, publicKeyHex: hex, ledgerAccount: hex};
}

/** The base64 ed25519 signature over the exact UTF-8 bytes of `message`. */
export const signMessage = (key, message) => sign(null, Buffer.from(message, 'utf8'), key.privateKey).toString('base64');

// ---------- the person's own wallet (--account owner) ----------

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
/** A Solana address (base58 of the 32-byte ed25519 public key) as 64 hex characters: its NEAR Intents ledger account. */
export function solanaLedgerAccount(address) {
  let n = 0n;
  for (const ch of String(address)) {
    const d = B58.indexOf(ch);
    if (d < 0) throw new Error(`${address} is not a base58 address`);
    n = n * 58n + BigInt(d);
  }
  const hex = n.toString(16).padStart(64, '0');
  if (hex.length !== 64) throw new Error(`${address} is not a 32-byte key`);
  return hex;
}

/**
 * The person's own Solana wallet through examples/agent-access: {account, address, sign(message)}. `session` is an
 * agent-access session (openSession); without one it opens a session from the stored login (YEET_PRIVY_APP_ID).
 */
export async function ownerSigner({session, walletId, env = process.env} = {}) {
  if (!session) {
    if (!env.YEET_PRIVY_APP_ID) throw new Error('--account owner needs YEET_PRIVY_APP_ID and a login: node examples/agent-access/src/cli.mjs login');
    const {openSession} = await import('../agent-access/src/agent.mjs');
    session = await openSession({appId: env.YEET_PRIVY_APP_ID, ...(env.YEET_PRIVY_AUTH_URL ? {base: env.YEET_PRIVY_AUTH_URL} : {})});
  }
  const solana = (await session.wallets()).filter(w => w.chain_type === 'solana');
  const w = walletId ? solana.find(x => x.id === walletId) : solana.length === 1 ? solana[0] : null;
  if (!w) throw new Error(walletId ? `No Solana wallet ${walletId}.` : solana.length ? 'More than one Solana wallet: pass --wallet <id>.' : 'No Solana wallet on this login.');
  return {
    address: w.address, account: solanaLedgerAccount(w.address),
    // Solana signMessage over the exact UTF-8 bytes of `message`; the signature comes back as base64.
    async sign(message) { return (await session.signMessage(Buffer.from(message, 'utf8').toString('base64'), w.id)).signature; },
  };
}

// ---------- sign-in (MCP OAuth, loopback redirect) ----------

async function json(res, what) {
  const text = await res.text();
  if (!res.ok) throw new Error(`${what}: HTTP ${res.status} ${text.slice(0, 300)}`);
  return JSON.parse(text);
}

/** Runs the OAuth authorization code flow with PKCE against the endpoint's authorization server. Returns the token. */
export async function signIn(endpoint, {openUrl = url => console.log(`\nSign in to YEET in your browser:\n  ${url}\n`), log = console.log} = {}) {
  const resource = new URL(endpoint);
  const prm = await json(await fetch(new URL('/.well-known/oauth-protected-resource', resource)), 'protected resource metadata');
  const issuer = prm.authorization_servers?.[0];
  if (!issuer) throw new Error('the endpoint names no authorization server');
  const as = await json(await fetch(new URL('/.well-known/oauth-authorization-server', issuer)), 'authorization server metadata');

  const verifier = b64url(randomBytes(32)), challenge = b64url(createHash('sha256').update(verifier).digest()), state = b64url(randomBytes(16));
  let finish;
  const got = new Promise((resolve, reject) => { finish = {resolve, reject}; });
  const server = createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    if (u.pathname !== '/callback') { res.writeHead(404).end(); return; }
    const ok = u.searchParams.get('state') === state && u.searchParams.get('code');
    res.writeHead(ok ? 200 : 400, {'content-type': 'text/plain; charset=utf-8'}).end(ok ? 'Signed in. You can close this tab.' : 'Sign-in failed. Run the agent again.');
    ok ? finish.resolve(u.searchParams.get('code')) : finish.reject(new Error(`sign-in refused: ${u.searchParams.get('error_description') ?? u.searchParams.get('error') ?? 'state mismatch'}`));
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const redirect = `http://127.0.0.1:${server.address().port}/callback`;
  try {
    const client = await json(await fetch(as.registration_endpoint, {method: 'POST', headers: {'content-type': 'application/json'},
      body: JSON.stringify({client_name: 'YEET agent (examples/agent-mcp)', redirect_uris: [redirect], grant_types: ['authorization_code', 'refresh_token'],
        response_types: ['code'], token_endpoint_auth_method: 'none'})}), 'client registration');
    const auth = new URL(as.authorization_endpoint);
    for (const [k, v] of Object.entries({response_type: 'code', client_id: client.client_id, redirect_uri: redirect, code_challenge: challenge,
      code_challenge_method: 'S256', state, resource: prm.resource ?? endpoint, ...(prm.scopes_supported ? {scope: prm.scopes_supported.join(' ')} : {})})) auth.searchParams.set(k, v);
    await openUrl(auth.toString());
    const code = await got;
    const token = await json(await fetch(as.token_endpoint, {method: 'POST', headers: {'content-type': 'application/x-www-form-urlencoded'},
      body: new URLSearchParams({grant_type: 'authorization_code', code, redirect_uri: redirect, client_id: client.client_id, code_verifier: verifier, resource: prm.resource ?? endpoint})}), 'token');
    log('Signed in.');
    return token.access_token;
  } finally { server.close(); }
}

// ---------- MCP over Streamable HTTP ----------

/** A minimal MCP client: initialize once, then tools/call. Results come back as the tool's JSON; refusals throw. */
export function mcpClient(endpoint, token) {
  let session = null, id = 0, ready = null;
  async function rpc(method, params, notify = false) {
    const headers = {'content-type': 'application/json', accept: 'application/json, text/event-stream', authorization: `Bearer ${token}`,
      ...(session ? {'mcp-session-id': session} : {}), ...(ready ? {'mcp-protocol-version': '2025-06-18'} : {})};
    const body = notify ? {jsonrpc: '2.0', method, params} : {jsonrpc: '2.0', id: ++id, method, params};
    const res = await fetch(endpoint, {method: 'POST', headers, body: JSON.stringify(body)});
    session = res.headers.get('mcp-session-id') ?? session;
    if (notify) return null;
    const text = await res.text();
    let msg;
    if ((res.headers.get('content-type') ?? '').includes('text/event-stream')) {
      for (const line of text.split('\n')) if (line.startsWith('data:')) { const m = JSON.parse(line.slice(5)); if (m.id === body.id) msg = m; }
    } else if (text) msg = JSON.parse(text);
    if (msg?.error) {
      const e = new Error(msg.error.message); e.data = msg.error.data; e.code = msg.error.data?.error ?? `RPC_${msg.error.code}`; throw e;
    }
    if (!res.ok || !msg) { const e = new Error(`HTTP ${res.status} from ${endpoint}`); e.code = res.status === 401 ? 'UNAUTHORIZED' : `HTTP_${res.status}`; throw e; }
    return msg.result;
  }
  async function init() {
    await rpc('initialize', {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'yeet-agent-example', version: '1.0.0'}});
    ready = true;
    await rpc('notifications/initialized', {}, true);
  }
  return {
    async call(name, args = {}) {
      if (!ready) await init();
      const r = await rpc('tools/call', {name, arguments: args});
      const data = r.structuredContent ?? JSON.parse(r.content?.[0]?.text ?? '{}');
      if (r.isError) { const e = new Error(data.message ?? 'refused'); e.code = data.error; e.data = data; throw e; }
      return data;
    },
  };
}

// ---------- the agent ----------

const raw = s => { const [w, f = ''] = String(s).split('.'); return BigInt(w) * 1_000_000n + BigInt((f + '000000').slice(0, 6)); };
const text = r => { const w = r / 1_000_000n, f = (r % 1_000_000n).toString().padStart(6, '0').replace(/0+$/, ''); return f ? `${w}.${f}` : `${w}`; };
const min = (...xs) => xs.reduce((a, b) => (b < a ? b : a));

/**
 * One run: overview, register when needed (prints the budget link), then one buy within every limit.
 * Dry mode quotes and prints what it would sign; --live prepares, signs, submits and waits for the result.
 */
export async function run(o) {
  const log = o.log ?? console.log, wait = o.wait ?? (ms => new Promise(r => setTimeout(r, ms)));
  const owner = o.account === 'owner';
  mkdirSync(o.home, {recursive: true, mode: 0o700});
  const key = owner ? null : loadKey(join(o.home, 'key.json'));
  if (key) log(`Agent key: ed25519 ${key.publicKeyHex}\nLedger account: ${key.ledgerAccount}`);
  else log('Account: owner (the person\'s own YEET wallet signs through examples/agent-access)');

  const tokenFile = join(o.home, 'token');
  let token = o.token ?? (existsSync(tokenFile) ? readFileSync(tokenFile, 'utf8').trim() : null);
  if (!token) { token = await signIn(o.endpoint, {openUrl: o.openUrl, log}); writeFileSync(tokenFile, token + '\n', {mode: 0o600}); }
  let mcp = mcpClient(o.endpoint, token);
  let ov;
  try { ov = await mcp.call('agent_overview'); }
  catch (e) {
    if (e.code !== 'UNAUTHORIZED' || o.token) throw e;
    token = await signIn(o.endpoint, {openUrl: o.openUrl, log}); writeFileSync(tokenFile, token + '\n', {mode: 0o600});
    mcp = mcpClient(o.endpoint, token); ov = await mcp.call('agent_overview');
  }

  if (owner) return runOwner(o, mcp, ov, {log, wait});
  if (ov.state === 'not_registered' || (ov.state === 'awaiting_budget' && !ov.budget_url)) {
    const r = await mcp.call('agent_register_key', {public_key: key.publicKeyHex, budget_usdc: o.budget});
    log(`\nBudget link for the person (open for 24 h):\n  ${r.budget_url}\nThey sign in to YEET there and approve ${r.budget_usdc} USDC to this agent. Run the agent again after that.`);
    return {state: 'awaiting_budget', budget_url: r.budget_url};
  }
  if (ov.state === 'awaiting_budget') {
    log(`\nWaiting for the person to approve the budget:\n  ${ov.budget_url}`);
    return {state: 'awaiting_budget', budget_url: ov.budget_url};
  }
  if (ov.public_key && ov.public_key.replace(/^ed25519:/, '') !== key.publicKeyHex && ov.agent_account !== key.ledgerAccount)
    throw new Error('This connection trades with another key. Use the --home that holds it, or return its budget first.');

  // The amount: what was asked, capped by the per-trade limit, what is left today and the USDC held.
  const l = ov.limits ?? {}, held = raw(ov.balance?.usdc ?? '0');
  const amount = min(raw(o.usdc), raw(l.max_trade_usdc ?? o.usdc), raw(l.left_today_usdc ?? o.usdc), held);
  if (l.coins && !l.coins.includes(o.coin)) throw new Error(`${o.coin} is not on the agent list: ${l.coins.join(', ')}`);
  if (amount <= 0n) { log('\nNothing to spend within the limits: no USDC held, or today\'s limit is used up.'); return {state: 'active', traded: false}; }

  const q = await mcp.call('agent_quote', {side: 'buy', coins: [o.coin], amount_usdc: text(amount)});
  if (raw(q.amount_usdc ?? text(amount)) > amount) throw new Error('The quote spends more than the agent asked for.');
  log(`\nQuote ${q.quote_id}: ${q.amount_usdc ?? text(amount)} USDC into ${o.coin}` + (q.legs?.[0] ? `, at least ${q.legs[0].min_out} ${q.legs[0].symbol}` : ''));
  if (!o.live) { log('Dry mode: nothing prepared, nothing signed. Add --live to trade.'); return {state: 'active', traded: false, quote_id: q.quote_id}; }

  const x = await mcp.call('agent_prepare_trade', {quote_id: q.quote_id});
  if (!x.request?.message) throw new Error(`Nothing to sign: ${x.status}`);
  if (x.request.signer_id && x.request.signer_id !== key.ledgerAccount) throw new Error('The message is for another account. Not signing it.');
  const s = await mcp.call('agent_submit_signature', {request_id: x.request.request_id, signature: signMessage(key, x.request.message)});
  let st = s.trade ?? s;
  for (let i = 0; i < (o.polls ?? 40) && !['success', 'failed'].includes(st.status); i++) { await wait(3000); st = await mcp.call('agent_trade_status', {trade_id: x.trade_id}); }
  log(`Trade ${x.trade_id}: ${st.status}` + (st.received?.length ? `, received ${st.received.map(r => `${r.amount ?? r.amount_out ?? ''} ${r.symbol}`.trim()).join(', ')}` : ''));
  return {state: 'active', traded: true, trade_id: x.trade_id, status: st.status};
}

/**
 * --account owner: one buy in the person's own account. Dry mode quotes only and never opens the wallet; --live
 * prepares with account owner, checks the message names the person's own ledger account, has their wallet sign it
 * and submits the signature. The agent route's limits cap the amount; the person's balance is checked by YEET.
 */
async function runOwner(o, mcp, ov, {log, wait}) {
  const l = ov.limits ?? {};
  const amount = min(raw(o.usdc), raw(l.max_trade_usdc ?? o.usdc), raw(l.left_today_usdc ?? o.usdc));
  if (l.coins && !l.coins.includes(o.coin)) throw new Error(`${o.coin} is not on the agent list: ${l.coins.join(', ')}`);
  if (amount <= 0n) { log('\nNothing to spend within the limits: today\'s limit is used up.'); return {account: 'owner', traded: false}; }

  const q = await mcp.call('agent_quote', {side: 'buy', coins: [o.coin], amount_usdc: text(amount), account: 'owner'});
  if (raw(q.amount_usdc ?? text(amount)) > amount) throw new Error('The quote spends more than the agent asked for.');
  log(`\nQuote ${q.quote_id} (your own account): ${q.amount_usdc ?? text(amount)} USDC into ${o.coin}` + (q.legs?.[0] ? `, at least ${q.legs[0].min_out} ${q.legs[0].symbol}` : ''));
  if (!o.live) { log('Dry mode: nothing prepared, nothing signed, the wallet not opened. Add --live to trade.'); return {account: 'owner', traded: false, quote_id: q.quote_id}; }

  const signer = o.ownerSigner ?? await ownerSigner({walletId: o.wallet});
  log(`Signing wallet: ${signer.address} (ledger account ${signer.account})`);
  const x = await mcp.call('agent_prepare_trade', {quote_id: q.quote_id, account: 'owner'});
  if (!x.request?.message) throw new Error(`Nothing to sign: ${x.status}`);
  if (x.request.signer_id !== signer.account) throw new Error('The message is not for your own ledger account. Not signing it.');
  const s = await mcp.call('agent_submit_signature', {request_id: x.request.request_id, signature: await signer.sign(x.request.message)});
  let st = s.trade ?? s;
  for (let i = 0; i < (o.polls ?? 40) && !['success', 'failed'].includes(st.status); i++) { await wait(3000); st = await mcp.call('agent_trade_status', {trade_id: x.trade_id}); }
  log(`Trade ${x.trade_id}: ${st.status}` + (st.received?.length ? `, received ${st.received.map(r => `${r.amount ?? r.amount_out ?? ''} ${r.symbol}`.trim()).join(', ')}` : ''));
  return {account: 'owner', traded: true, trade_id: x.trade_id, status: st.status};
}

function args(argv) {
  const o = {endpoint: process.env.YEET_AGENT_ENDPOINT ?? DEFAULT_ENDPOINT, home: process.env.YEET_AGENT_HOME ?? join(homedir(), '.yeet-agent'),
    token: process.env.YEET_AGENT_TOKEN || undefined, budget: '20', coin: 'WIF', usdc: '3', live: false, account: 'agent'};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i], v = () => argv[++i];
    if (a === '--live') o.live = true;
    else if (a === '--endpoint') o.endpoint = v();
    else if (a === '--home') o.home = v();
    else if (a === '--budget') o.budget = v();
    else if (a === '--buy') o.coin = v().replace(/^\$/, '').toUpperCase();
    else if (a === '--usdc') o.usdc = v();
    else if (a === '--account') o.account = v();
    else if (a === '--wallet') o.wallet = v();
    else if (a === '--help' || a === '-h') { console.log('usage: agent.mjs [--account agent|owner] [--live] [--buy WIF] [--usdc 3] [--budget 20] [--wallet ID] [--endpoint URL] [--home DIR]'); process.exit(0); }
    else throw new Error(`unknown option ${a}`);
  }
  if (!['agent', 'owner'].includes(o.account)) throw new Error('--account is agent (the default) or owner');
  for (const k of ['budget', 'usdc']) if (!/^\d{1,7}(\.\d{1,6})?$/.test(o[k])) throw new Error(`--${k} is a USDC amount like 3 or 2.5`);
  return o;
}

export {args as parseArgs};

if (import.meta.url === `file://${process.argv[1]}`) {
  run(args(process.argv.slice(2))).catch(e => { console.error(`${e.code ? `${e.code}: ` : ''}${e.message}`); process.exit(1); });
}
