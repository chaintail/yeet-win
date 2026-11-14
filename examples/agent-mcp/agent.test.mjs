// The example agent against a local stand-in for the agent endpoint: protected resource and authorization server
// metadata, client registration, the authorize redirect, the token, and the MCP tools. Run: node --test examples/agent-mcp
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {createHash, createPublicKey, verify} from 'node:crypto';
import {existsSync, mkdtempSync, statSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {run, loadKey, signMessage, solanaLedgerAccount, ownerSigner, parseArgs} from './agent.mjs';
import {login, openSession} from '../agent-access/src/agent.mjs';
import {fakePrivy} from '../agent-access/test/fake-privy.mjs';

function endpoint() {
  const s = {clients: new Map(), codes: new Map(), token: 'tok_' + Math.random().toString(36).slice(2), key: null, state: 'not_registered',
    usdc: '0', calls: [], resourceSeen: [], message: null};
  const server = createServer(async (req, res) => {
    const u = new URL(req.url, 'http://x'), base = `http://127.0.0.1:${server.address().port}`;
    const body = await new Promise(r => { let b = ''; req.on('data', c => b += c); req.on('end', () => r(b)); });
    const send = (code, obj, h = {}) => { res.writeHead(code, {'content-type': 'application/json', ...h}); res.end(JSON.stringify(obj)); };
    if (u.pathname === '/.well-known/oauth-protected-resource') return send(200, {resource: base, authorization_servers: [base], scopes_supported: ['yeet:read', 'yeet:write', 'yeet:prepare']});
    if (u.pathname === '/.well-known/oauth-authorization-server') return send(200, {issuer: base, authorization_endpoint: `${base}/authorize`, token_endpoint: `${base}/token`, registration_endpoint: `${base}/reg`});
    if (u.pathname === '/reg') {
      const c = JSON.parse(body);
      if (!c.redirect_uris.every(r => /^http:\/\/127\.0\.0\.1:\d+\//.test(r))) return send(400, {error: 'invalid_redirect_uri'});
      const id = 'c_' + s.clients.size; s.clients.set(id, c); return send(201, {client_id: id, ...c});
    }
    if (u.pathname === '/authorize') {
      const p = u.searchParams, c = s.clients.get(p.get('client_id'));
      s.resourceSeen.push(p.get('resource'));
      if (!c || !c.redirect_uris.includes(p.get('redirect_uri')) || p.get('code_challenge_method') !== 'S256') return send(400, {error: 'invalid_request'});
      const code = 'code_' + s.codes.size; s.codes.set(code, p.get('code_challenge'));
      res.writeHead(302, {location: `${p.get('redirect_uri')}?code=${code}&state=${p.get('state')}`}); return res.end();
    }
    if (u.pathname === '/token') {
      const p = new URLSearchParams(body), ch = s.codes.get(p.get('code'));
      if (!ch || createHash('sha256').update(p.get('code_verifier')).digest('base64url') !== ch) return send(400, {error: 'invalid_grant'});
      s.resourceSeen.push(p.get('resource'));
      return send(200, {access_token: s.token, token_type: 'Bearer', expires_in: 3600});
    }
    if (u.pathname !== '/' || req.method !== 'POST') return send(404, {});
    if (req.headers.authorization !== `Bearer ${s.token}`) return send(401, {}, {'www-authenticate': `Bearer resource_metadata="${base}/.well-known/oauth-protected-resource"`});
    const m = JSON.parse(body);
    if (!m.id) { res.writeHead(202).end(); return; }
    const ok = result => send(200, {jsonrpc: '2.0', id: m.id, result}, {'mcp-session-id': 'sess1'});
    if (m.method === 'initialize') return ok({protocolVersion: '2025-06-18', capabilities: {tools: {}}, serverInfo: {name: 'yeet-agent', version: '0.1.0'}});
    if (req.headers['mcp-session-id'] !== 'sess1') return send(400, {jsonrpc: '2.0', id: m.id, error: {code: -32000, message: 'no session'}});
    const {name, arguments: a} = m.params;
    s.calls.push([name, a]);
    const out = data => ok({structuredContent: data, content: [{type: 'text', text: JSON.stringify(data)}]});
    const refuse = (error, message) => ok({isError: true, content: [{type: 'text', text: JSON.stringify({error, message, retryable: false})}]});
    const limits = {max_trade_usdc: '10', max_day_usdc: '50', spent_today_usdc: '48', left_today_usdc: '2', max_budget_usdc: '100', coins: ['WIF', 'BOME']};
    switch (name) {
      case 'agent_overview': return out(s.state === 'not_registered' ? {state: 'not_registered', limits}
        : {state: s.state, agent_account: s.key, balance: {usdc: s.usdc, coins: []}, limits, ...(s.state === 'awaiting_budget' ? {budget_url: 'https://as.test/sign?trade_id=a_' + 'a'.repeat(20)} : {})});
      case 'agent_register_key': s.key = a.public_key; s.state = 'awaiting_budget';
        return out({state: 'awaiting_budget', agent_account: a.public_key, budget_usdc: a.budget_usdc, budget_url: 'https://as.test/sign?trade_id=a_' + 'a'.repeat(20)});
      case 'agent_quote': if (Number(a.amount_usdc) > 10) return refuse('LIMIT_EXCEEDED', 'An agent trade is at most 10 USDC.');
        return out({quote_id: 'p_' + 'q'.repeat(20), revision: 1, side: 'buy', amount_usdc: a.amount_usdc, legs: [{symbol: a.coins[0], min_out: '12.5'}]});
      case 'agent_prepare_trade': s.signer = a.account === 'owner' ? s.ownerAccount : s.key;
        s.message = JSON.stringify({signer_id: s.signer, intents: [{intent: 'token_diff'}], nonce: 'n1'});
        return out({trade_id: 't_' + 't'.repeat(20), status: 'awaiting_signature', request: {request_id: 't_' + 't'.repeat(20) + '.' + 'f'.repeat(64), standard: 'raw_ed25519', message: s.message, signer_id: s.signer}});
      case 'agent_submit_signature': {
        const pub = createPublicKey({key: {kty: 'OKP', crv: 'Ed25519', x: Buffer.from(s.signer, 'hex').toString('base64url')}, format: 'jwk'});
        if (!verify(null, Buffer.from(s.message, 'utf8'), pub, Buffer.from(a.signature, 'base64'))) return refuse('SIGNATURE_INVALID', 'Bad signature.');
        return out({request_id: a.request_id, kind: 'trade', trade_id: 't_' + 't'.repeat(20), status: 'pending'});
      }
      case 'agent_trade_status': return out({trade_id: a.trade_id, status: 'success', received: [{symbol: 'WIF', amount: '12.6'}]});
    }
    return refuse('INVALID_ARGUMENT', 'unknown tool');
  });
  return new Promise(r => server.listen(0, '127.0.0.1', () => r({s, server, url: `http://127.0.0.1:${server.address().port}`})));
}

// The browser: follow the authorize redirect to the agent's loopback callback.
const browser = async url => { const r = await fetch(url, {redirect: 'manual'}); assert.equal(r.status, 302); await (await fetch(r.headers.get('location'))).text(); };
const quiet = () => {};

test('key: made once, kept with mode 0600, signature verifies over the UTF-8 bytes', () => {
  const home = mkdtempSync(join(tmpdir(), 'yeet-agent-')), file = join(home, 'key.json');
  const k1 = loadKey(file), k2 = loadKey(file);
  assert.equal(k1.publicKeyHex, k2.publicKeyHex);
  assert.match(k1.ledgerAccount, /^[0-9a-f]{64}$/);
  assert.equal(statSync(file).mode & 0o777, 0o600);
  const sig = Buffer.from(signMessage(k1, '{"ü":1}'), 'base64');
  assert.equal(sig.length, 64);
  const pub = createPublicKey({key: {kty: 'OKP', crv: 'Ed25519', x: Buffer.from(k1.publicKeyHex, 'hex').toString('base64url')}, format: 'jwk'});
  assert.ok(verify(null, Buffer.from('{"ü":1}', 'utf8'), pub, sig));
});

test('first run: loopback sign-in with PKCE and resource, registers the key, prints the budget link', async () => {
  const {s, server, url} = await endpoint();
  try {
    const home = mkdtempSync(join(tmpdir(), 'yeet-agent-')), lines = [];
    const r = await run({endpoint: url, home, budget: '20', coin: 'WIF', usdc: '3', openUrl: browser, log: l => lines.push(l)});
    assert.equal(r.state, 'awaiting_budget');
    assert.match(r.budget_url, /trade_id=a_/);
    assert.deepEqual(s.resourceSeen, [url, url]);
    assert.deepEqual(s.calls.map(c => c[0]), ['agent_overview', 'agent_register_key']);
    assert.equal(s.calls[1][1].public_key, loadKey(join(home, 'key.json')).publicKeyHex);
    assert.equal(s.calls[1][1].budget_usdc, '20');
    assert.ok(lines.some(l => l.includes(r.budget_url)));
    assert.equal(statSync(join(home, 'token')).mode & 0o777, 0o600);
  } finally { server.close(); }
});

test('dry mode (the default): quotes within the limits and stops before prepare', async () => {
  const {s, server, url} = await endpoint();
  try {
    const home = mkdtempSync(join(tmpdir(), 'yeet-agent-'));
    await run({endpoint: url, home, budget: '20', coin: 'WIF', usdc: '5', openUrl: browser, log: quiet});
    s.state = 'active'; s.usdc = '20'; s.calls.length = 0;
    const r = await run({endpoint: url, home, budget: '20', coin: 'WIF', usdc: '5', openUrl: assert.fail, log: quiet});
    assert.equal(r.traded, false);
    assert.deepEqual(s.calls.map(c => c[0]), ['agent_overview', 'agent_quote']);
    assert.equal(s.calls[1][1].amount_usdc, '2', 'capped by what is left today');
  } finally { server.close(); }
});

test('--live: prepares, signs with the local key, submits and reads the status', async () => {
  const {s, server, url} = await endpoint();
  try {
    const home = mkdtempSync(join(tmpdir(), 'yeet-agent-'));
    await run({endpoint: url, home, budget: '20', coin: 'WIF', usdc: '3', openUrl: browser, log: quiet});
    s.state = 'active'; s.usdc = '1.5'; s.calls.length = 0;
    const r = await run({endpoint: url, home, budget: '20', coin: 'WIF', usdc: '3', live: true, openUrl: assert.fail, log: quiet, wait: async () => {}});
    assert.equal(r.status, 'success');
    assert.deepEqual(s.calls.map(c => c[0]), ['agent_overview', 'agent_quote', 'agent_prepare_trade', 'agent_submit_signature', 'agent_trade_status']);
    assert.equal(s.calls[1][1].amount_usdc, '1.5', 'capped by the USDC held');
  } finally { server.close(); }
});

test('a coin off the agent list is refused before any quote', async () => {
  const {s, server, url} = await endpoint();
  try {
    const home = mkdtempSync(join(tmpdir(), 'yeet-agent-'));
    await run({endpoint: url, home, budget: '20', coin: 'WIF', usdc: '3', openUrl: browser, log: quiet});
    s.state = 'active'; s.usdc = '20'; s.calls.length = 0;
    await assert.rejects(run({endpoint: url, home, budget: '20', coin: 'PEPE', usdc: '3', live: true, openUrl: assert.fail, log: quiet}), /not on the agent list/);
    assert.deepEqual(s.calls.map(c => c[0]), ['agent_overview']);
  } finally { server.close(); }
});

// ---------- --account owner: the person's own wallet signs through examples/agent-access ----------

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function base58(bytes) {
  let n = BigInt('0x' + (Buffer.from(bytes).toString('hex') || '0')), out = '';
  while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b) break; out = '1' + out; }
  return out;
}

test('owner account: a Solana address maps to the 64 hex of its key; --account takes agent or owner only', () => {
  const key = Buffer.from('00' + 'ab'.repeat(31), 'hex');
  assert.equal(solanaLedgerAccount(base58(key)), key.toString('hex'));
  assert.equal(solanaLedgerAccount('11111111111111111111111111111111'), '0'.repeat(64));
  assert.throws(() => solanaLedgerAccount('0OIl'), /not a base58/);
  assert.equal(parseArgs([]).account, 'agent');
  assert.equal(parseArgs(['--account', 'owner']).account, 'owner');
  assert.throws(() => parseArgs(['--account', 'both']), /agent \(the default\) or owner/);
});

test('--account owner, dry (the default): quotes for the own account, makes no agent key and opens no wallet', async () => {
  const {s, server, url} = await endpoint();
  try {
    const home = mkdtempSync(join(tmpdir(), 'yeet-agent-'));
    const r = await run({endpoint: url, home, budget: '20', coin: 'WIF', usdc: '5', account: 'owner', openUrl: browser, log: quiet,
      ownerSigner: {get account() { throw new Error('the wallet was opened'); }}});
    assert.equal(r.traded, false);
    assert.deepEqual(s.calls.map(c => c[0]), ['agent_overview', 'agent_quote']);
    assert.equal(s.calls[1][1].account, 'owner');
    assert.equal(s.calls[1][1].amount_usdc, '2', 'capped by what is left today on this route');
    assert.equal(existsSync(join(home, 'key.json')), false);
  } finally { server.close(); }
});

test('--account owner --live: the person\'s wallet signs through agent-access (login, wallets, sign-message) and YEET verifies it', async () => {
  const {s, server, url} = await endpoint();
  const privy = await fakePrivy();
  try {
    const sol = privy.state.wallets.find(w => w.chain_type === 'solana');
    const pubHex = Buffer.from(privy.state.solPublicKey.export({format: 'jwk'}).x, 'base64url').toString('hex');
    sol.address = base58(Buffer.from(pubHex, 'hex'));
    s.ownerAccount = pubHex;
    const path = join(mkdtempSync(join(tmpdir(), 'yeet-agent-access-')), 'agent-access.json');
    const appId = privy.options.appId;
    await login({appId, base: privy.url, path, say: quiet, sleep: async () => {}});
    const signer = await ownerSigner({session: await openSession({appId, base: privy.url, path})});
    assert.equal(signer.account, pubHex);
    const home = mkdtempSync(join(tmpdir(), 'yeet-agent-'));
    const r = await run({endpoint: url, home, budget: '20', coin: 'WIF', usdc: '1', account: 'owner', live: true, openUrl: browser, log: quiet, wait: async () => {}, ownerSigner: signer});
    assert.equal(r.status, 'success');
    assert.deepEqual(s.calls.map(c => c[0]), ['agent_overview', 'agent_quote', 'agent_prepare_trade', 'agent_submit_signature', 'agent_trade_status']);
    assert.equal(s.calls[2][1].account, 'owner');
    assert.equal(existsSync(join(home, 'key.json')), false);
  } finally { server.close(); await privy.close(); }
});

test('--account owner --live: a message for any other account is not signed', async () => {
  const {s, server, url} = await endpoint();
  try {
    s.ownerAccount = 'c'.repeat(64);
    let signed = 0;
    const home = mkdtempSync(join(tmpdir(), 'yeet-agent-'));
    await assert.rejects(run({endpoint: url, home, budget: '20', coin: 'WIF', usdc: '1', account: 'owner', live: true, openUrl: browser, log: quiet,
      ownerSigner: {address: 'x', account: 'd'.repeat(64), sign: async () => { signed++; return ''; }}}), /not for your own ledger account/);
    assert.equal(signed, 0);
    assert.deepEqual(s.calls.map(c => c[0]), ['agent_overview', 'agent_quote', 'agent_prepare_trade']);
  } finally { server.close(); }
});
