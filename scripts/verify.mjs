#!/usr/bin/env node
// npm run verify [-- --offline]
// One PASS/WARN/FAIL/SKIP line per check, then a summary. Exit 1 if any check fails.
// Read only: no keys, no wallet, nothing that moves funds. Quotes are dry (no deposit address is created).
import {spawnSync} from 'node:child_process';
import {randomBytes} from 'node:crypto';
import {readFileSync, statSync} from 'node:fs';

const root = new URL('../', import.meta.url);
const offline = process.argv.includes('--offline');
const results = {PASS: 0, WARN: 0, FAIL: 0, SKIP: 0};
const MAX_TEMPLATE_BYTES = 300 * 1024;
const SERVER = 'https://chatgpt.yeet.win';
const LANDING = 'https://yeet.win';
const SOLANA_RPC = 'https://api.mainnet-beta.solana.com';
const ONECLICK = 'https://1click.chaindefuser.com/v0';
const RECEIPT_PATH = 'docs/receipts/first-settled-trade-20261113.json';
const TIERS = ['Noob', 'Winner', 'VIP'];
// [name, min XP, per trade USDC, per day USDC], as in the Limits table of README.md
const README_TIERS = [['Noob', 0, 25, 100], ['Winner', 69, 100, 420], ['VIP', 1001, 500, 6767]];
const README_PLAN_ID = 'yeet_6d597398985d0c7e72d0a06c';
let serverPin;

function report(status, name, detail = '') {
  results[status]++;
  console.log(`${status.padEnd(4)}  ${name}${detail ? `  (${detail})` : ''}`);
}

function readJson(path) {
  return JSON.parse(readFileSync(new URL(path, root), 'utf8'));
}

// Runs an npm script quietly; on failure prints the last lines of its output under the FAIL line.
function npmCheck(name, args) {
  const r = spawnSync('npm', args, {cwd: root, encoding: 'utf8', shell: process.platform === 'win32', maxBuffer: 64 * 1024 * 1024});
  const out = `${r.stdout ?? ''}${r.stderr ?? ''}`;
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
  throw last;
}

async function check(name, fn) {
  try {
    const r = await fn();
    report(r.status ?? 'PASS', name, r.detail);
  } catch (err) {
    report('FAIL', name, err?.message ?? String(err));
  }
}

function must(cond, msg) {
  if (!cond) throw new Error(msg);
}

async function solanaTx(signature) {
  const res = await fetchRetry(SOLANA_RPC, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify({
      jsonrpc: '2.0', id: 1, method: 'getTransaction',
      params: [signature, {encoding: 'json', commitment: 'finalized', maxSupportedTransactionVersion: 0}],
    }),
  });
  must(res.ok, `Solana RPC HTTP ${res.status}`);
  const body = await res.json();
  must(!body.error, `Solana RPC error ${JSON.stringify(body.error)}`);
  must(body.result, `transaction ${signature.slice(0, 8)}... not found`);
  must(body.result.meta && body.result.meta.err === null, `transaction failed on chain: ${JSON.stringify(body.result.meta?.err)}`);
  return body.result;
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
npmCheck('contract tests: tool contract schema, hidden trade tools, spin table', ['run', 'test:contract']);
npmCheck('router tests: plans, 1Click client, receipts, CLI (offline fixtures)', ['test', '-w', '@yeet/router']);
npmCheck('widget tests: cards, signing state machine, wheel', ['test', '-w', '@yeet/widget']);
npmCheck('ledger tests: token_diff and withdraw payloads against chain fixtures, quote, status, CLI dry mode', ['test', '-w', '@yeet/ledger']);
npmCheck('typecheck: router, ledger (tsc) and widget sources', ['run', 'typecheck']);

// (b) build, then every card template under 300 KB
if (npmCheck('build: router, ledger and cards', ['run', 'build'])) {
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
      report(bytes < MAX_TEMPLATE_BYTES ? 'PASS' : 'FAIL', `card ${file} under 300 KB`, `${(bytes / 1024).toFixed(1)} KB, ${uri}`);
    }
  }
} else {
  report('SKIP', 'card template sizes', 'build failed');
}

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
  ['server pin: yeet_win_commit is a commit of this repo', async () => {
    if (!serverPin) return {status: 'WARN', detail: 'no yeet_win_commit from /version'};
    const r = spawnSync('git', ['cat-file', '-e', `${serverPin}^{commit}`], {cwd: root});
    if (r.status === 0) return {detail: `${serverPin.slice(0, 7)} found in this clone`};
    return {status: 'WARN', detail: `${serverPin.slice(0, 7)} not in this clone (shallow clone, or a newer commit than this checkout)`};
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

const ok = results.FAIL === 0;
console.log(`\nverify: ${ok ? 'PASS' : 'FAIL'}  ${results.PASS} passed, ${results.WARN} warned, ${results.FAIL} failed, ${results.SKIP} skipped`);
process.exit(ok ? 0 : 1);
