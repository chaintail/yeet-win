#!/usr/bin/env node
// npm run verify [-- --offline]
// One PASS/WARN/FAIL/SKIP line per check, then a summary. Exit 1 if any check fails.
// Read only: no keys, no wallet, nothing that moves funds. Quotes are dry (no deposit address is created).
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readdirSync, readFileSync, statSync} from 'node:fs';

const root = new URL('../', import.meta.url);
const offline = process.argv.includes('--offline');
const results = {PASS: 0, WARN: 0, FAIL: 0, SKIP: 0};
const MAX_TEMPLATE_BYTES = 320 * 1024;
const SERVER = 'https://chatgpt.yeet.win';
const LANDING = 'https://yeet.win';
const SOLANA_RPC = 'https://api.mainnet-beta.solana.com';
const BASE_RPC = 'https://mainnet.base.org';
// Archival nodes: the regular NEAR RPC forgets a transaction after a few epochs (about 2.5 days).
const NEAR_RPCS = ['https://archival-rpc.mainnet.fastnear.com', 'https://archival-rpc.mainnet.near.org'];
const BASE_USDC = '0x833589fcd6edb6e08f4c7c32d4f71b54bda02913';
const SOLANA_USDC = 'EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v';
const ERC20_TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const ONECLICK = 'https://1click.chaindefuser.com/v0';
const RECEIPT_PATH = 'docs/receipts/first-settled-trade-20261113.json';
const TIERS = ['Noob', 'Winner', 'VIP'];
// [name, min XP, per trade USDC, per day USDC], as in the Limits table of README.md
const README_TIERS = [['Noob', 0, 25, 100], ['Winner', 69, 100, 420], ['VIP', 1001, 500, 6767]];
const README_PLAN_ID = 'yeet_6d597398985d0c7e72d0a06c';
const README_CARDS = 12;
const README_PREVIEWS = 76;
// The test suites `npm test` runs, in its order, with the counts README.md and docs/judging.md give for them.
// [README name, verify label, npm args, passed, live tests skipped, README check-table row]
const SUITES = [
  ['contract', 'contract tests: tool contract schema, hidden trade tools, spin table, agent tool contract and the agent docs', ['run', 'test:contract'], 18, 0, 'contract tests'],
  ['agent example', 'agent example tests: examples/agent-mcp against a local endpoint, both accounts, dry mode', ['run', 'test:agent-mcp'], 9, 0, 'agent example tests'],
  ['fair wheel', 'fair wheel tests: commit-reveal vectors, rejection sampling, weights against the contract', ['test', '-w', '@yeet/fair'], 6, 0, 'fair wheel tests'],
  ['ledger', 'ledger tests: token_diff and withdraw payloads against chain fixtures, quote, status, CLI dry mode', ['test', '-w', 'yeet-ledger'], 95, 0, 'ledger tests'],
  ['router', 'router tests: plans, 1Click client, receipts, CLI (offline fixtures)', ['test', '-w', '@yeet/router'], 95, 3, 'router tests'],
  ['server SDK', 'SDK tests: generated schemas for both contracts, error model, both clients, every card fixture, the ported agent example (offline)', ['test', '-w', 'yeet-sdk'], 121, 2, 'SDK tests'],
  ['tx-guard', 'tx-guard tests: Solana leg and basket guard, signatures, Base batch, deposit request, slippage', ['test', '-w', 'folio-tx-guard'], 32, 0, 'tx-guard tests'],
  ['cards', 'widget tests: cards, signing state machine, wheel', ['test', '-w', '@yeet/widget'], 308, 0, 'widget tests'],
  ['agent access', 'agent access tests: examples/agent-access against a local Privy stand-in', ['test', '-w', '@yeet/agent-access'], 20, 0, 'agent access tests'],
];
let serverPin;

function report(status, name, detail = '') {
  results[status]++;
  console.log(`${status.padEnd(4)}  ${name}${detail ? `  (${detail})` : ''}`);
}

function readJson(path) {
  return JSON.parse(readFileSync(new URL(path, root), 'utf8'));
}

function readJsonl(path) {
  return readFileSync(new URL(path, root), 'utf8').split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

// A public endpoint that did not answer (network error, timeout, 429, 5xx, or a node-side RPC error).
// For a third-party endpoint that is a WARN with the reason: the claim was not checked, so it is never a PASS,
// and it is not evidence against the receipt either. A transaction the node answers "not found" for is a FAIL.
class Unreachable extends Error {}

// Colour codes would split "Tests  273 passed" and break the count, so children run without colour and the output is stripped too.
const stripAnsi = (s) => s.replace(/\u001b\[[0-9;?]*[ -\/]*[@-~]/g, '');

// Runs an npm script quietly; on failure prints the last lines of its output under the FAIL line.
// With `passed`, the number of passing tests the README gives for that suite is checked too.
function npmCheck(name, args, passed) {
  const env = {...process.env, NO_COLOR: '1', FORCE_COLOR: '0'};
  const r = spawnSync('npm', args, {cwd: root, env, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024});
  const out = stripAnsi(`${r.stdout ?? ''}${r.stderr ?? ''}`);
  if (r.status === 0 && passed !== undefined) {
    const n = Number(out.match(/Tests +(\d+) passed/)?.[1] ?? out.match(/ℹ pass (\d+)/)?.[1]);
    if (n !== passed) return report('FAIL', name, `${n} tests passed, README says ${passed}`), false;
    return report('PASS', name, `npm ${args.join(' ')}, ${n} passed`), true;
  }
  if (r.status === 0) return report('PASS', name, `npm ${args.join(' ')}`), true;
  report('FAIL', name, `npm ${args.join(' ')} exited ${r.status ?? r.error?.message}`);
  console.log(out.trim().split('\n').slice(-25).map((l) => `      | ${l}`).join('\n'));
  return false;
}

async function fetchRetry(url, init = {}) {
  let last;
  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const res = await fetch(url, {...init, signal: AbortSignal.timeout(15_000)});
      if (res.status !== 429 && res.status < 500) return res;
      last = new Error(`HTTP ${res.status}`);
    } catch (err) {
      last = err;
    }
    if (attempt === 0) await new Promise((r) => setTimeout(r, 1500));
  }
  const own = url.startsWith(SERVER) || url.startsWith(LANDING);
  if (own) throw last;
  throw new Unreachable(`${new URL(url).host} did not answer: ${last?.cause?.code ?? last?.message ?? last}`);
}

async function check(name, fn) {
  try {
    const r = await fn();
    report(r.status ?? 'PASS', name, r.detail);
  } catch (err) {
    if (err instanceof Unreachable) report('WARN', name, `not checked: ${err.message}`);
    else report('FAIL', name, err?.message ?? String(err));
  }
}

function must(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function rpc(url, method, params) {
  const res = await fetchRetry(url, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify({jsonrpc: '2.0', id: 1, method, params}),
  });
  const host = new URL(url).host;
  if (!res.ok) throw new Unreachable(`${host} answered HTTP ${res.status}`);
  let body;
  try {
    body = await res.json();
  } catch {
    throw new Unreachable(`${host} did not answer JSON`);
  }
  return body;
}

async function solanaTx(signature) {
  const body = await rpc(SOLANA_RPC, 'getTransaction', [signature, {encoding: 'json', commitment: 'finalized', maxSupportedTransactionVersion: 0}]);
  if (body.error) throw new Unreachable(`Solana RPC error ${JSON.stringify(body.error).slice(0, 120)}`);
  must(body.result, `transaction ${signature.slice(0, 8)}... not found`);
  must(body.result.meta && body.result.meta.err === null, `transaction failed on chain: ${JSON.stringify(body.result.meta?.err)}`);
  return body.result;
}

// What a Solana transaction did to token balances: one row per token account, raw amounts as BigInt.
function tokenChanges(tx) {
  const before = new Map((tx.meta.preTokenBalances ?? []).map((b) => [b.accountIndex, BigInt(b.uiTokenAmount.amount)]));
  return (tx.meta.postTokenBalances ?? []).map((b) => ({
    owner: b.owner, mint: b.mint, delta: BigInt(b.uiTokenAmount.amount) - (before.get(b.accountIndex) ?? 0n),
  }));
}

// The shape every YEET Solana transfer has: YEET's fee payer first, the wallet second signer, wallet SOL untouched.
function mustBeSponsored(tx, feePayer, wallet) {
  const keys = tx.transaction.message.accountKeys;
  must(keys[0] === feePayer, `fee payer is ${keys[0]}, receipt says ${feePayer}`);
  must(tx.transaction.message.header.numRequiredSignatures >= 2 && keys[1] === wallet, `second signer is ${keys[1]}, receipt says the wallet ${wallet}`);
  must(tx.meta.preBalances[1] === tx.meta.postBalances[1], `wallet SOL balance changed by ${tx.meta.postBalances[1] - tx.meta.preBalances[1]} lamports`);
}

async function baseRpc(method, params) {
  const body = await rpc(BASE_RPC, method, params);
  if (body.error) throw new Unreachable(`Base RPC error ${JSON.stringify(body.error).slice(0, 120)}`);
  return body.result;
}

async function baseTx(hash) {
  const tx = await baseRpc('eth_getTransactionByHash', [hash]);
  must(tx, `transaction ${hash.slice(0, 10)}... not found on Base`);
  const rc = await baseRpc('eth_getTransactionReceipt', [hash]);
  must(rc, `no receipt for ${hash.slice(0, 10)}... on Base`);
  must(rc.status === '0x1', `transaction reverted on Base (status ${rc.status})`);
  const transfers = rc.logs
    .filter((l) => l.address.toLowerCase() === BASE_USDC && l.topics[0] === ERC20_TRANSFER)
    .map((l) => ({from: `0x${l.topics[1].slice(26)}`, to: `0x${l.topics[2].slice(26)}`, raw: BigInt(l.data)}));
  return {tx, rc, transfers};
}

async function oneClickStatus(depositAddress) {
  const res = await fetchRetry(`${ONECLICK}/status?depositAddress=${encodeURIComponent(depositAddress)}`);
  must(res.status === 200, `1Click /status for ${depositAddress.slice(0, 8)}... answered HTTP ${res.status}`);
  return res.json();
}

function mustBeSettled(s, originTx, what) {
  must(s.status === 'SUCCESS', `${what}: 1Click status ${s.status}`);
  must((s.swapDetails?.originChainTxHashes ?? []).some((h) => h.hash === originTx), `${what}: 1Click does not list ${originTx.slice(0, 10)}... as the deposit`);
}

// NEAR RPC `tx` status. UNKNOWN_TRANSACTION from an archival node is a FAIL; a node that does not answer is tried
// on the next endpoint, and only if none answers is the check a WARN.
async function nearTx(hash, signer) {
  let unreachable;
  for (const url of NEAR_RPCS) {
    let body;
    try {
      body = await rpc(url, 'tx', {tx_hash: hash, sender_account_id: signer, wait_until: 'FINAL'});
    } catch (err) {
      if (!(err instanceof Unreachable)) throw err;
      unreachable = err;
      continue;
    }
    if (body.error) {
      must(body.error.cause?.name !== 'UNKNOWN_TRANSACTION', `NEAR transaction ${hash.slice(0, 8)}... not found (${new URL(url).host})`);
      unreachable = new Unreachable(`${new URL(url).host} RPC error ${JSON.stringify(body.error).slice(0, 120)}`);
      continue;
    }
    return body.result;
  }
  throw unreachable;
}

async function mustBeExecuteIntents(hash, signer) {
  const r = await nearTx(hash, signer);
  const t = r.transaction;
  must(r.final_execution_status === 'FINAL', `${hash.slice(0, 8)}... is ${r.final_execution_status}, not final`);
  must(t.receiver_id === 'intents.near', `${hash.slice(0, 8)}... was sent to ${t.receiver_id}`);
  must(t.signer_id === signer, `${hash.slice(0, 8)}... was signed by ${t.signer_id}, receipt says ${signer}`);
  const methods = t.actions.map((a) => a.FunctionCall?.method_name);
  must(methods.length === 1 && methods[0] === 'execute_intents', `${hash.slice(0, 8)}... calls ${JSON.stringify(methods)}`);
  must(r.status && 'SuccessValue' in r.status, `${hash.slice(0, 8)}... status ${JSON.stringify(r.status).slice(0, 120)}`);
  const failed = (r.receipts_outcome ?? []).filter((o) => o.outcome?.status && 'Failure' in o.outcome.status);
  must(failed.length === 0, `${hash.slice(0, 8)}... has ${failed.length} failed receipt(s)`);
  return r.receipts_outcome.length;
}

const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function randomSolanaAddress() {
  let n = BigInt(`0x${randomBytes(32).toString('hex')}`);
  let s = '';
  while (n > 0n) {
    s = B58[Number(n % 58n)] + s;
    n /= 58n;
  }
  return s;
}

console.log(`YEET verify${offline ? ' (offline: live checks skipped)' : ''}, node ${process.version}`);

// (a) tests and typecheck
for (const [, label, args, passed] of SUITES) npmCheck(label, args, passed);
npmCheck('typecheck: router, SDK, ledger (tsc), widget, fair and agent-access sources', ['run', 'typecheck']);

// Offline commands whose output the README quotes
function npmOutput(args) {
  const r = spawnSync('npm', args, {cwd: root, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024, timeout: 120_000});
  return {status: r.status, out: `${r.stdout ?? ''}${r.stderr ?? ''}`};
}
{
  const want = 'plan yeet_ef4769e7357bd32449f82d88: receipt matches the statuses in examples/receipt/statuses.json';
  const r = npmOutput(['run', '-s', 'replay:example']);
  report(r.status === 0 && r.out.includes(want) ? 'PASS' : 'FAIL', 'npm run replay:example: the stored receipt matches its stored 1Click statuses', r.status === 0 ? want.split(':')[0] : `exit ${r.status}`);
}
{
  const r = spawnSync(process.execPath, ['scripts/agents-page.mjs', '--check'], {cwd: root, encoding: 'utf8'});
  report(r.status === 0 ? 'PASS' : 'FAIL', 'agents page: apps/landing/agents/index.html is the render of apps/landing/agents.md', r.status === 0 ? 'node scripts/agents-page.mjs --check' : `${r.stderr}`.trim().slice(0, 160));
}
{
  // docs/FAIR-WHEEL.md: the one command that checks the stored spin
  const r = spawnSync(process.execPath, ['packages/fair/verify.mjs', 'packages/fair/examples/spin.json'], {cwd: root, encoding: 'utf8'});
  const last = `${r.stdout}`.trim().split('\n').at(-1);
  report(r.status === 0 && last === 'MATCH' ? 'PASS' : 'FAIL', 'fair wheel: node packages/fair/verify.mjs packages/fair/examples/spin.json prints MATCH', `exit ${r.status}, ${last}`);
}
{
  // The agent tool contract: ten tools, and the account choice on quote and prepare
  const a = readJson('contracts/yeet-agent-tools.json');
  const names = Object.keys(a.tools);
  const acct = ['agent_quote', 'agent_prepare_trade'].every((t) => a.tools[t].inputSchema.properties.account?.$ref === '#/$defs/account' && !a.tools[t].inputSchema.required.includes('account'));
  const ok = names.length === 10 && acct && JSON.stringify(a.$defs.account?.enum) === '["owner","agent"]';
  report(ok ? 'PASS' : 'FAIL', 'agent contract: 10 agent tools; account owner|agent (agent when left out) on agent_quote and agent_prepare_trade', `${names.length} tools, version ${a.version}`);
}
{
  // The counts the README gives for the contract, the fixtures and the catalogue
  const c = readJson('contracts/yeet-tools.json');
  const tools = Array.isArray(c.tools) ? c.tools.length : Object.keys(c.tools).length;
  const cards = Object.keys(c['x-yeet-cards']).length;
  const errors = Object.keys(c['x-yeet-errors']).length;
  const fixtures = readdirSync(new URL('packages/widget/fixtures/', root)).filter((f) => f.endsWith('.json')).length;
  const memes = readJson('packages/router/src/catalog.json').filter((x) => !['USDC', 'SOL'].includes(x.symbol)).length;
  const got = {tools, cards, errors, fixtures, memes};
  const want = {tools: 24, cards: 12, errors: 17, fixtures: 60, memes: 9};
  const ok = Object.keys(want).every((k) => got[k] === want[k]);
  report(ok ? 'PASS' : 'FAIL', 'README counts: 24 tools, 12 cards, 17 failure codes, 60 card fixtures, 9 meme coins', JSON.stringify(got));
}
{
  const pkg = readJson('packages/sdk/package.json');
  let licence = '';
  try { licence = readFileSync(new URL('packages/sdk/LICENSE', root), 'utf8'); } catch {}
  const rootLicence = readFileSync(new URL('LICENSE', root), 'utf8');
  const ok = pkg.name === 'yeet-sdk' && pkg.license === 'MIT' && licence.startsWith('MIT License') && licence.includes('Chaintail Labs Inc.') && rootLicence.includes('All rights reserved');
  report(ok ? 'PASS' : 'FAIL', 'licences: packages/sdk is yeet-sdk under MIT, the rest of the repo all rights reserved', `${pkg.name}, ${pkg.license}`);
}
{
  const ledger = readJson('packages/ledger/package.json');
  const guard = readJson('packages/tx-guard/package.json');
  let guardLicence = '';
  try { guardLicence = readFileSync(new URL('packages/tx-guard/LICENSE', root), 'utf8'); } catch {}
  const ok = ledger.name === 'yeet-ledger' && ledger.bin?.['yeet-ledger'] && ledger.license === 'SEE LICENSE IN LICENSE' && !ledger.license.includes('MIT')
    && guard.name === 'folio-tx-guard' && guardLicence.includes('All rights reserved') && !/^MIT License/.test(guardLicence);
  report(ok ? 'PASS' : 'FAIL', 'licences: packages/ledger is yeet-ledger under the repo licence, packages/tx-guard is folio-tx-guard under its own all-rights-reserved LICENSE', `${ledger.name}, ${guard.name}`);
}
{
  const fair = readJson('packages/fair/package.json');
  const access = readJson('examples/agent-access/package.json');
  const ok = fair.name === '@yeet/fair' && fair.license === 'SEE LICENSE IN LICENSE' && access.name === '@yeet/agent-access' && access.license === 'SEE LICENSE IN ../../LICENSE';
  report(ok ? 'PASS' : 'FAIL', 'licences: packages/fair and examples/agent-access are under the repo licence', `${fair.name}, ${access.name}`);
}
{
  // Every relative link in a tracked .md file points at a file or folder that exists (code and HTML comments skipped).
  const files = spawnSync('git', ['ls-files', '*.md'], {cwd: root, encoding: 'utf8'}).stdout.split('\n').filter(Boolean);
  const broken = [];
  let links = 0;
  for (const f of files) {
    const text = readFileSync(new URL(f, root), 'utf8').replace(/<!--[\s\S]*?-->/g, '').replace(/```[\s\S]*?```/g, '').replace(/`[^`\n]*`/g, '');
    const targets = [...text.matchAll(/\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g), ...text.matchAll(/(?:href|src)="([^"]+)"/g)].map((m) => m[1]);
    for (const t of targets) {
      if (/^(?:[a-z][a-z0-9+.-]*:|#|\/\/)/i.test(t)) continue;
      const path = decodeURIComponent(t.split('#')[0].split('?')[0]);
      if (!path) continue;
      links++;
      try { statSync(new URL(path, new URL(f, root))); } catch { broken.push(`${f}: ${t}`); }
    }
  }
  report(broken.length ? 'FAIL' : 'PASS', 'docs: every relative link in the tracked .md files resolves', broken.length ? broken.slice(0, 5).join(', ') : `${links} links in ${files.length} files`);
}

// (b) build, then every card template under 320 KB
if (npmCheck('build: router, SDK, ledger, cards, fair and agent-access', ['run', 'build'])) {
  let templates;
  try {
    templates = readJson('packages/widget/dist/templates.json');
  } catch (err) {
    report('FAIL', 'card templates listed in packages/widget/dist/templates.json', err.message);
  }
  if (templates) {
    const files = Object.entries(templates);
    if (!files.length) report('FAIL', 'card templates', 'templates.json is empty');
    for (const [uri, file] of files) {
      const bytes = statSync(new URL(`packages/widget/dist/${file}`, root)).size;
      report(bytes < MAX_TEMPLATE_BYTES ? 'PASS' : 'FAIL', `card ${file} under 320 KB`, `${(bytes / 1024).toFixed(1)} KB, ${uri}`);
    }
    if (files.length !== README_CARDS) report('FAIL', 'card templates', `${files.length} templates, README says ${README_CARDS}`);
  }
  const r = npmOutput(['run', '-s', 'cards']);
  const n = Number(r.out.match(/(\d+) previews in /)?.[1]);
  report(r.status === 0 && n === README_PREVIEWS ? 'PASS' : 'FAIL', `npm run cards: ${README_PREVIEWS} card previews, one per state`, r.status === 0 ? `${n} previews` : `exit ${r.status}`);
} else {
  report('SKIP', 'card template sizes', 'build failed');
}

const offlineChecks = Object.values(results).reduce((a, b) => a + b, 0) + 1; // + the README totals check below

// (c) live, read only
const live = [
  ['server: GET chatgpt.yeet.win/version reports trading state and tiers Noob/Winner/VIP', async () => {
    const res = await fetchRetry(`${SERVER}/version`);
    must(res.status === 200, `HTTP ${res.status}`);
    const v = await res.json();
    must(typeof v.trading === 'string', 'no trading state');
    const tiers = v.limits?.tiers ?? [];
    const names = tiers.map((t) => t.name);
    must(TIERS.every((t) => names.includes(t)), `tiers are ${JSON.stringify(names)}`);
    // The Limits table in README.md
    for (const [name, minXp, perTrade, perDay] of README_TIERS) {
      const t = tiers.find((x) => x.name === name);
      must(t.min_xp === minXp && Number(t.max_trade_usdc) === perTrade && Number(t.daily_cap_usdc) === perDay,
        `${name} is ${JSON.stringify(t)}, README says min_xp ${minXp}, ${perTrade} per trade, ${perDay} per day`);
    }
    must(Number(v.limits.min_leg_usdc) === 3, `min_leg_usdc ${v.limits.min_leg_usdc}, README says 3`);
    serverPin = v.yeet_win_commit;
    return {detail: `trading ${v.trading}, tiers ${names.join('/')} match README limits, yeet_win_commit ${String(v.yeet_win_commit).slice(0, 7)}`};
  }],
  ['server pin: yeet_win_commit is a commit in this clone', async () => {
    if (!serverPin) return {status: 'WARN', detail: 'no yeet_win_commit from /version'};
    const r = spawnSync('git', ['cat-file', '-e', `${serverPin}^{commit}`], {cwd: root});
    if (r.status === 0) {
      // How far the deployed pin is behind this checkout: commits, and whether the tool contract differs.
      const behind = spawnSync('git', ['rev-list', '--count', `${serverPin}..HEAD`], {cwd: root, encoding: 'utf8'});
      const contract = spawnSync('git', ['diff', '--quiet', serverPin, 'HEAD', '--', 'contracts/yeet-tools.json'], {cwd: root});
      const n = behind.status === 0 ? Number(behind.stdout.trim()) : NaN;
      const lag = Number.isFinite(n) ? `${n} commits behind HEAD, tool contract ${contract.status === 0 ? 'unchanged' : 'changed'} since` : 'not an ancestor of HEAD';
      return {detail: `${serverPin.slice(0, 7)} found in this clone, ${lag}`};
    }
    return {status: 'WARN', detail: `${serverPin.slice(0, 7)} not in this clone (the public history is a filtered copy with different commit ids, a shallow clone, or a newer commit than this checkout)`};
  }],
  ['server: MCP endpoint asks for sign-in (OAuth, the scope that prepares trades)', async () => {
    const res = await fetchRetry(`${SERVER}/`, {
      method: 'POST',
      headers: {'content-type': 'application/json', accept: 'application/json, text/event-stream'},
      body: JSON.stringify({jsonrpc: '2.0', id: 1, method: 'initialize', params: {protocolVersion: '2025-06-18', capabilities: {}, clientInfo: {name: 'yeet-verify', version: '1'}}}),
    });
    must(res.status === 401, `unauthenticated initialize got HTTP ${res.status}, expected 401`);
    const meta = await (await fetchRetry(`${SERVER}/.well-known/oauth-protected-resource`)).json();
    must((meta.scopes_supported ?? []).some((s) => s === 'yeet:prepare' || s === 'yeet:trade'), `scopes ${JSON.stringify(meta.scopes_supported)}`);
    return {detail: `401 without sign-in, scopes ${meta.scopes_supported.join(' ')}`};
  }],
  ['landing: GET yeet.win is 200', async () => {
    const res = await fetchRetry(LANDING);
    must(res.status === 200, `HTTP ${res.status}`);
    return {detail: 'HTTP 200'};
  }],
];

const receipt = readJson(RECEIPT_PATH);
live.push(
  ['receipt origin tx on Solana: succeeded, fee paid by YEET fee payer, wallet signed and paid 0 SOL', async () => {
    const tx = await solanaTx(receipt.origin_tx);
    const keys = tx.transaction.message.accountKeys;
    const signers = tx.transaction.message.header.numRequiredSignatures;
    must(keys[0] === receipt.fee_payer, `fee payer is ${keys[0]}, receipt says ${receipt.fee_payer}`);
    must(signers >= 2, 'the wallet did not sign');
    const wallet = keys[1];
    must(tx.meta.preBalances[1] === tx.meta.postBalances[1], `wallet SOL balance changed by ${tx.meta.postBalances[1] - tx.meta.preBalances[1]} lamports`);
    must(keys.includes(receipt.deposit_address), 'transfer does not touch the 1Click deposit address');
    return {detail: `err null, fee payer ${keys[0].slice(0, 6)}..., wallet ${wallet.slice(0, 6)}... signed, SOL change 0, ${new Date(tx.blockTime * 1000).toISOString()}`};
  }],
  ['receipt payout tx on Solana: succeeded', async () => {
    const tx = await solanaTx(receipt.payout_tx);
    return {detail: `err null, ${new Date(tx.blockTime * 1000).toISOString()}`};
  }],
  ['receipt 1Click status: SUCCESS, 5 USDC in, 31.358427 WIF out, same tx hashes', async () => {
    const res = await fetchRetry(`${ONECLICK}/status?depositAddress=${encodeURIComponent(receipt.deposit_address)}`);
    must(res.status === 200, `HTTP ${res.status}`);
    const s = await res.json();
    const d = s.swapDetails ?? {};
    must(s.status === 'SUCCESS', `status ${s.status}`);
    must(d.amountOutFormatted === '31.358427', `amountOut ${d.amountOutFormatted}`);
    must(Number(d.amountInFormatted) === 5, `amountIn ${d.amountInFormatted}`);
    must((d.originChainTxHashes ?? []).some((h) => h.hash === receipt.origin_tx), 'origin tx not in 1Click status');
    must((d.destinationChainTxHashes ?? []).some((h) => h.hash === receipt.payout_tx), 'payout tx not in 1Click status');
    return {detail: `SUCCESS, amountOut ${d.amountOutFormatted}`};
  }],
);

// (c2) every other receipt the README cites under "Measured results", read from docs/receipts and checked on chain
live.push(['yeet-router status: the CLI reads the first trade from live 1Click /status (the repo client, not raw fetch)', async () => {
  const r = spawnSync('npm', ['run', '-s', 'yeet-router', '--', 'status', receipt.deposit_address], {cwd: root, encoding: 'utf8', shell: process.platform === 'win32', timeout: 60_000});
  const out = `${r.stdout ?? ''}`.trim();
  const errText = `${r.stderr ?? ''}`.trim();
  if (r.status !== 0 && /network error|timed out|error 5\d\d|error 429/.test(errText)) throw new Unreachable(errText.split('\n')[0].slice(0, 140));
  must(r.status === 0, `exit ${r.status}: ${errText.split('\n').slice(0, 2).join(' ').slice(0, 200)}`);
  must(out.startsWith('SUCCESS'), `first line is "${out.split('\n')[0]}"`);
  must(out.includes(`origin tx ${receipt.origin_tx}`) && out.includes(`destination tx ${receipt.payout_tx}`), 'the CLI output does not list the receipt tx hashes');
  return {detail: `exit 0, SUCCESS, ${out.split('\n').filter((l) => l.startsWith('near tx ')).length} NEAR tx hashes listed`};
}]);

const basket = readJson('docs/receipts/sol-basket5-20261113.json');
const baseBuyLog = readJsonl('docs/receipts/base-buy-20261113-live.jsonl');
const solSellLog = readJsonl('docs/receipts/sol-sell-20261113-live.jsonl');
const spike = readJson('docs/receipts/base-7702-spike-live.json');
const step = (log, name) => log.find((l) => l.step === name);

live.push(
  ['Base buy tx on Base: succeeded, the wallet sent exactly 5 USDC to the 1Click deposit address', async () => {
    const req = step(baseBuyLog, 'executed').sign_requests[0];
    const hash = basket.same_evening.base_buy.origin_tx;
    must(baseBuyLog.some((l) => l.legs?.some?.((g) => g.origin_tx === hash)), 'the step log does not carry the tx hash the README cites');
    const {tx, transfers} = await baseTx(hash);
    must(tx.from.toLowerCase() === req.wallet.toLowerCase(), `sent by ${tx.from}, receipt says ${req.wallet}`);
    must(transfers.length === 1, `${transfers.length} USDC transfers, expected 1`);
    const t = transfers[0];
    must(t.from === req.wallet.toLowerCase() && t.to === req.to.toLowerCase() && t.raw === BigInt(req.amount_raw),
      `transfer is ${t.raw} from ${t.from} to ${t.to}, receipt says ${req.amount_raw} from ${req.wallet} to ${req.to}`);
    return {detail: `status 1, block ${Number(tx.blockNumber)}, ${Number(t.raw) / 1e6} USDC to ${req.to.slice(0, 8)}...`};
  }],
  ['Base buy 1Click status: SUCCESS, deposit is that Base tx, 32.710195 WIF out', async () => {
    const req = step(baseBuyLog, 'executed').sign_requests[0];
    const want = basket.same_evening.base_buy.out.split(' ')[0];
    const s = await oneClickStatus(req.to);
    mustBeSettled(s, basket.same_evening.base_buy.origin_tx, 'Base buy');
    must(s.swapDetails.amountOutFormatted === want, `amountOut ${s.swapDetails.amountOutFormatted}, receipt says ${want}`);
    must((s.swapDetails.destinationChainTxHashes ?? []).length >= 1, 'no payout tx listed');
    return {detail: `SUCCESS, amountOut ${s.swapDetails.amountOutFormatted}, payout ${s.swapDetails.destinationChainTxHashes[0].hash.slice(0, 8)}... on Solana`};
  }],
  ['Solana sell tx: succeeded, 32.034311 WIF from the wallet to the 1Click deposit address, fee paid by YEET, wallet paid 0 SOL', async () => {
    const start = step(solSellLog, 'start');
    const req = step(solSellLog, 'executed').sign_requests[0];
    const sig = step(solSellLog, 'submitted').tx_hash;
    must(sig === basket.same_evening.sol_sell.origin_tx, 'the step log and the basket receipt name different sell transactions');
    const tx = await solanaTx(sig);
    mustBeSponsored(tx, basket.fee_payer, start.solana_wallet);
    const wif = readJson('packages/router/src/catalog.json').find((c) => c.symbol === 'WIF');
    const changes = tokenChanges(tx).filter((c) => c.mint === wif.address);
    const out = changes.find((c) => c.owner === start.solana_wallet);
    const dep = changes.find((c) => c.owner === req.to);
    must(changes.length === 2 && out && dep, `WIF moved between ${JSON.stringify(changes.map((c) => c.owner))}, expected the wallet and ${req.to}`);
    must(dep.delta === BigInt(req.amount_raw) && out.delta === -BigInt(req.amount_raw), `WIF moved ${dep.delta}, receipt says ${req.amount_raw}`);
    return {detail: `err null, ${Number(dep.delta) / 10 ** wif.decimals} WIF to ${req.to.slice(0, 6)}..., SOL change 0, ${new Date(tx.blockTime * 1000).toISOString()}`};
  }],
  ['Solana sell 1Click status: SUCCESS, deposit is that tx, USDC paid out', async () => {
    const req = step(solSellLog, 'executed').sign_requests[0];
    const s = await oneClickStatus(req.to);
    mustBeSettled(s, step(solSellLog, 'submitted').tx_hash, 'Solana sell');
    const usdc = readJson('packages/router/src/catalog.json').find((c) => c.symbol === 'USDC' && c.chain === 'solana');
    must(s.quoteResponse?.quoteRequest?.destinationAsset === usdc.assetId, `paid out in ${s.quoteResponse?.quoteRequest?.destinationAsset}, expected Solana USDC`);
    must(s.swapDetails.amountInFormatted === '32.034311', `amountIn ${s.swapDetails.amountInFormatted}`);
    must(Number(s.swapDetails.amountOutFormatted) > 0, `amountOut ${s.swapDetails.amountOutFormatted}`);
    return {detail: `SUCCESS, 32.034311 WIF in, ${s.swapDetails.amountOutFormatted} USDC out`};
  }],
);

// The basket receipt does not list its five deposit addresses. They are read from the transaction itself (the
// owners of the token accounts that received USDC) and each one is then looked up at 1Click.
let basketDeposits;
live.push(
  ['basket tx on Solana: ONE transaction, 5 transfers of 3 USDC each, fee paid by YEET, wallet paid 0 SOL', async () => {
    const tx = await solanaTx(basket.origin_tx);
    mustBeSponsored(tx, basket.fee_payer, basket.wallet);
    must(tx.transaction.message.header.numRequiredSignatures === basket.tx.required_signatures, `${tx.transaction.message.header.numRequiredSignatures} signatures`);
    const usdc = tokenChanges(tx).filter((c) => c.mint === SOLANA_USDC);
    const paid = usdc.find((c) => c.owner === basket.wallet);
    const got = usdc.filter((c) => c.owner !== basket.wallet);
    must(got.length === 5, `${got.length} accounts received USDC, expected 5`);
    must(new Set(got.map((c) => c.owner)).size === 5, 'the 5 transfers do not go to 5 different addresses');
    must(got.every((c) => c.delta === 3_000_000n), `amounts are ${got.map((c) => c.delta).join(', ')}, expected 3000000 each`);
    must(paid && paid.delta === -15_000_000n, `the wallet's USDC changed by ${paid?.delta}, expected -15000000`);
    basketDeposits = got.map((c) => c.owner);
    return {detail: `err null, 1 tx, 2 signatures, 5 x 3 USDC to 5 addresses, wallet -15 USDC, SOL change 0, ${new Date(tx.blockTime * 1000).toISOString()}`};
  }],
  ['basket 1Click status: all 5 recipients are 1Click deposit addresses, each SUCCESS from that one tx, amounts as in the receipt', async () => {
    if (!basketDeposits) throw new Unreachable('the basket transaction was not read, so its recipients are unknown');
    const catalog = readJson('packages/router/src/catalog.json');
    const seen = {};
    for (const addr of basketDeposits) {
      const s = await oneClickStatus(addr);
      mustBeSettled(s, basket.origin_tx, `deposit ${addr.slice(0, 6)}...`);
      const coin = catalog.find((c) => c.assetId === s.quoteResponse?.quoteRequest?.destinationAsset);
      must(coin, `deposit ${addr.slice(0, 6)}... pays out ${s.quoteResponse?.quoteRequest?.destinationAsset}, not a catalogue coin`);
      must(s.swapDetails.amountInFormatted === '3.0', `${coin.symbol}: amountIn ${s.swapDetails.amountInFormatted}`);
      seen[coin.symbol] = s.swapDetails.amountOutFormatted;
    }
    for (const [symbol, amount] of Object.entries(basket.received)) {
      must(seen[symbol] === amount, `${symbol}: 1Click says ${seen[symbol]}, receipt says ${amount}`);
    }
    must(Object.keys(seen).length === 5, `coins are ${Object.keys(seen).join(', ')}`);
    return {detail: `5 of 5 SUCCESS: ${Object.entries(seen).map(([k, v]) => `${v} ${k}`).join(', ')}`};
  }],
  ['EIP-7702 tx on Base: type 4, authorization to Calibur, sent by the gas wallet, 2 USDC transfers from the wallet', async () => {
    const {tx, rc, transfers} = await baseTx(spike.tx_hash);
    must(tx.type === '0x4', `transaction type ${tx.type}, expected 0x4`);
    must(tx.from.toLowerCase() === spike.gas_wallet, `sent by ${tx.from}, receipt says the gas wallet ${spike.gas_wallet}`);
    must(tx.to.toLowerCase() === spike.user, `sent to ${tx.to}, receipt says the wallet ${spike.user}`);
    const auth = tx.authorizationList ?? [];
    must(auth.length === 1 && auth[0].address.toLowerCase() === spike.delegate.toLowerCase(), `authorization list is ${JSON.stringify(auth.map((a) => a.address))}, receipt says ${spike.delegate}`);
    must(Number(rc.blockNumber) === Number(spike.block) && Number(rc.gasUsed) === Number(spike.gas_used), `block ${Number(rc.blockNumber)} gas ${Number(rc.gasUsed)}, receipt says ${spike.block} / ${spike.gas_used}`);
    must(transfers.length === spike.legs.length, `${transfers.length} USDC transfers, receipt says ${spike.legs.length}`);
    for (const [i, leg] of spike.legs.entries()) {
      const t = transfers[i];
      must(t.from === leg.from && t.to === leg.to && t.raw === BigInt(leg.amount_raw), `leg ${i} is ${t.raw} from ${t.from} to ${t.to}`);
    }
    return {detail: `type 0x4, status 1, block ${spike.block}, delegate ${spike.delegate.slice(0, 12)}..., ${transfers.length} transfers of 0.01 USDC`};
  }],
);

// NEAR: every execute_intents settlement the README and docs/receipts/README.md cite.
const nearSigner = readJsonl('docs/receipts/intents-live/01-setup.jsonl').find((l) => l.near_account).near_account;
const nearSent = (file, stepName) => readJsonl(file).find((l) => l.step === stepName && l.stage === 'near_tx_sent').tx_hash;
const ledgerTx = (file) => readJsonl(file).find((l) => l.step === 'ledger' && l.result?.tx_hash).result.tx_hash;
for (const [what, file, stepName] of [
  ['3-coin buy', 'docs/receipts/intents-live/06-jit-buy-inside.jsonl', 'jit_buy'],
  ['sell', 'docs/receipts/intents-live/07-jit-sell.jsonl', 'jit_sell'],
  ['withdrawal', 'docs/receipts/intents-live/09-withdraw-user-bome.jsonl', 'withdraw_user'],
]) {
  live.push([`NEAR tx of the intents.near ${what}: final, a successful execute_intents call on intents.near`, async () => {
    const hash = nearSent(file, stepName);
    const receipts = await mustBeExecuteIntents(hash, nearSigner);
    return {detail: `${hash.slice(0, 8)}..., FINAL, SuccessValue, ${receipts} receipts, none failed`};
  }]);
}
live.push(['NEAR txs of the ledger route (buy, timed buy, timed sell): each final, a successful execute_intents call', async () => {
  const hashes = ['05-buy', '24-buy', '25-sell'].map((f) => ledgerTx(`docs/receipts/ledger-route/${f}.jsonl`));
  for (const hash of hashes) await mustBeExecuteIntents(hash, nearSigner);
  return {detail: `${hashes.map((h) => `${h.slice(0, 8)}...`).join(', ')}: FINAL, SuccessValue, no failed receipt`};
}]);

// (d) dry quote: a missing quote is a WARN (liquidity moves), not a FAIL
live.push(['1Click dry quote: 5 USDC (Solana) to WIF', async () => {
  const catalog = readJson('packages/router/src/catalog.json');
  const usdc = catalog.find((c) => c.symbol === 'USDC' && c.chain === 'solana');
  const wif = catalog.find((c) => c.symbol === 'WIF');
  const wallet = randomSolanaAddress(); // random, well formed, not a wallet anyone holds
  try {
    const res = await fetchRetry(`${ONECLICK}/quote`, {
      method: 'POST',
      headers: {'content-type': 'application/json'},
      body: JSON.stringify({
        dry: true, swapType: 'EXACT_INPUT', slippageTolerance: 100,
        originAsset: usdc.assetId, depositType: 'ORIGIN_CHAIN',
        destinationAsset: wif.assetId, amount: String(5 * 10 ** usdc.decimals),
        refundTo: wallet, refundType: 'ORIGIN_CHAIN', recipient: wallet, recipientType: 'DESTINATION_CHAIN',
        deadline: new Date(Date.now() + 10 * 60_000).toISOString(),
      }),
    });
    const body = await res.json().catch(() => ({}));
    const out = body?.quote?.amountOutFormatted;
    if (res.ok && out) {
      must(!body.quote.depositAddress, 'dry quote returned a deposit address');
      return {detail: `5 USDC -> ${out} WIF, dry, no deposit address`};
    }
    return {status: 'WARN', detail: `no quote right now: HTTP ${res.status} ${String(body?.message ?? '').slice(0, 80)}`};
  } catch (err) {
    return {status: 'WARN', detail: `no quote right now: ${err.message}`};
  }
}]);

live.push(['npm run quote: the README dry quote, 20 USDC (Base) into WIF 6 / BOME 4', async () => {
  const r = spawnSync('npm', ['run', '-s', 'quote', '--', '--json'], {cwd: root, encoding: 'utf8', shell: process.platform === 'win32', timeout: 60_000});
  let plan;
  try {
    plan = JSON.parse(r.stdout);
  } catch {
    return {status: 'WARN', detail: `no quote right now: exit ${r.status}, ${String(r.stderr).trim().split('\n').pop()?.slice(0, 100)}`};
  }
  must(plan.dry === true, 'plan is not dry');
  must(plan.id === README_PLAN_ID, `plan id ${plan.id}, README says ${README_PLAN_ID}`);
  must(plan.legs.every((l) => !l.depositAddress), 'a dry plan has a deposit address');
  return {detail: `${plan.id}, dry, ${plan.legs.length} legs, no deposit address`};
}]);

live.push(['catalogue: every coin still listed by 1Click /tokens with the same asset id and decimals', async () => {
  const r = spawnSync('npm', ['run', '-s', 'refresh-catalog', '-w', '@yeet/router'], {cwd: root, encoding: 'utf8', shell: process.platform === 'win32', timeout: 60_000});
  const lines = `${r.stdout}${r.stderr}`.trim().split('\n');
  if (r.status === 0) return {detail: lines.find((l) => l.startsWith('no drift')) ?? 'no drift'};
  // Upstream listings change on their own schedule: a WARN, not a FAIL of this repo.
  return {status: 'WARN', detail: `drift or no answer from /tokens: ${lines.slice(0, 3).join(' / ').slice(0, 160)}`};
}]);

for (const [name, fn] of live) {
  if (offline) report('SKIP', name, '--offline');
  else await check(name, fn);
}

{
  // The totals README.md and docs/judging.md give: tests per suite, all tests, and the checks of this script.
  const readme = readFileSync(new URL('README.md', root), 'utf8');
  const judging = readFileSync(new URL('docs/judging.md', root), 'utf8');
  const total = SUITES.reduce((a, x) => a + x[3], 0);
  const checks = offlineChecks + live.length;
  const phrase = SUITES.map(([n, , , p, sk]) => `the ${n} suite (${sk ? `${p} passed, ${sk} live tests skipped` : `${p} tests`})`);
  const npmTest = `${phrase.slice(0, -1).join(', ')} and ${phrase.at(-1)}: ${total} passed`.replace(/^the/, 'The');
  const want = [
    [readme, `${total} tests passing`],
    [readme, `| \`npm test\` | ${npmTest} |`],
    [readme, `verify: PASS  ${checks} passed, 0 warned, 0 failed, 0 skipped`],
    [readme, `The ${offlineChecks} checks that need no network, the other ${live.length} skipped: \`verify: PASS  ${offlineChecks} passed, 0 warned, 0 failed, ${live.length} skipped\``],
    ...SUITES.map((x) => [readme, `| ${x[5]} (${x[3]}) |`]),
    [judging, `\`npm run verify\` (${checks} checks), \`npm test\` (${SUITES.length} suites: ${SUITES.slice(0, -1).map((x) => x[3]).join(', ')} and ${SUITES.at(-1)[3]} tests, ${total} passed)`],
  ];
  const missing = want.filter(([text, w]) => !text.includes(w)).map(([text, w]) => `${text === readme ? 'README' : 'judging'} lacks "${w.slice(0, 90)}"`);
  const twice = readme.split(`| \`npm test\` | ${npmTest} |`).length - 1;
  if (twice !== 2) missing.push(`README has the npm test row ${twice} times, expected 2`);
  report(missing.length ? 'FAIL' : 'PASS', `README and judging totals: ${total} tests in ${SUITES.length} suites, ${checks} verify checks (${offlineChecks} offline)`, missing.length ? missing.slice(0, 3).join('; ') : 'badge, npm test rows, check table, verify lines');
}

const ok = results.FAIL === 0;
console.log(`\nverify: ${ok ? 'PASS' : 'FAIL'}  ${results.PASS} passed, ${results.WARN} warned, ${results.FAIL} failed, ${results.SKIP} skipped`);
process.exit(ok ? 0 : 1);
