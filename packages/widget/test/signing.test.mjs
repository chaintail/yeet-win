// The user-signed trade (src/trade-signing.js over the vendored src/vendor/wallet-request.mjs): the machine against a
// fake server and a fake Privy wallet on a virtual clock, then the card against a fake window.openai and window.YeetSigner.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {tradeSigningSource, walletRequestSource} from '../index.mjs';
import {fixture, flush, mount, withExpiry} from './fake-host.mjs';
import {validate, contract} from '../../../contracts/validate.mjs';

const wr = new Function(`return ${walletRequestSource()}`)();
const SIGNING = new Function('wr', `return (${tradeSigningSource()})(wr)`)(wr);

const T0 = Date.parse('2026-11-13T12:00:00Z');
const TRADE = 't_q8w2e6r4t1y9u3i7o5p0', PROPOSAL = 'p_k3m9x2q7v4b8n1c5z6wa';
const SOL_WALLET = '7x3qiZtcsqC2paa7p7XnfUffedPDNP7GvZVuMD7VXvDe', EVM_WALLET = '0x8dC686928241E69D693A7a7A7a7270429e3c6c50';
const attempt = (n) => createHash('sha256').update(`attempt ${n}`).digest('hex');
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
const SOL_TX = Buffer.from('unsigned solana transaction bytes').toString('base64');

function solRequest(leg, n, expiresAt) {
  return {trade_id: TRADE, leg, attempt_id: attempt(n), kind: 'solana_tx', chain: 'sol', wallet: SOL_WALLET,
    payload: {transaction_base64: SOL_TX, last_valid_block_height: '312000000'}, payload_sha256: attempt(`p${n}`), expires_at: iso(expiresAt),
    summary: {side: 'buy', asset: 'USDC', amount_raw: '8000000', decimals: 6, to: 'Dep1ClickAddr1111111111111111111111111111111'}};
}
/** One Solana transaction paying several legs: `leg` is legs[0], `summary` is that leg's, one leg_summaries item per leg. */
function solBasket(legs, n, expiresAt, side = 'buy') {
  const sums = legs.map((leg) => ({leg, side, asset: 'USDC', amount_raw: '3000000', decimals: 6, to: `Dep${leg}1ClickAddr111111111111111111111111111111`}));
  const {leg: _l, ...summary} = sums[0];
  return {...solRequest(legs[0], n, expiresAt), summary, legs, leg_summaries: sums};
}
function evmRequest(leg, n, expiresAt) {
  return {trade_id: TRADE, leg, attempt_id: attempt(n), kind: 'evm_tx', chain: 'base', wallet: EVM_WALLET,
    payload: {type: 'eip1559', chainId: 8453, to: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', value: '0', data: '0xa9059cbb' + '0'.repeat(128), nonce: 7,
      gas: '65000', maxFeePerGas: '2000000000', maxPriorityFeePerGas: '1000000'},
    payload_sha256: attempt(`p${n}`), expires_at: iso(expiresAt), summary: {side: 'buy', asset: 'USDC', amount_raw: '8000000', decimals: 6, to: '0x4c1e8a92d6b3f5071e2c9d8a7b6f5e4d3c2b1a09'}};
}
const executeAnswer = (symbols, requests) => ({trade_id: TRADE, proposal_id: PROPOSAL, direction: 'yeet', status: 'awaiting_signature',
  legs: symbols.map((symbol) => ({symbol, deposit_address: 'Dep1ClickAddr1111111111111111111111111111111', tx_hash: null, explorer_url: null, status: 'awaiting_signature'})), sign_requests: requests});
const submitAnswer = (status, legs, extra = {}) => ({trade_id: TRADE, status, legs: legs.map(([symbol, send_status], leg) => ({leg, symbol, send_status, tx_hash: null})), ...extra});
const statusAnswer = (status, legs) => ({trade_id: TRADE, direction: 'yeet', status, updated_at: '2026-11-13T12:03:00Z', xp_award: null,
  received: legs.filter(([, s]) => s === 'SUCCESS').map(([symbol]) => ({symbol, amount: '4.4'})),
  legs: legs.map(([symbol, s]) => ({symbol, status: s, amount_in: '8', amount_out: s === 'SUCCESS' ? '4.4' : null, origin_tx: null, destination_tx: null, refund_reason: null}))});

/** A fake Privy wallet: records every RPC body, answers like Privy's wallet RPC (data.signed_transaction). */
function fakeWallet({session = true, wallets, fail = null} = {}) {
  const calls = [];
  return {
    calls, signedIn: session,
    async session() { return this.signedIn ? {id: 'did:privy:abc'} : null; },
    async sendCode(email) { calls.push({sendCode: email}); },
    async login(email, code) { calls.push({login: [email, code]}); this.signedIn = true; return {id: 'did:privy:abc'}; },
    async wallets() { return wallets ?? [{address: 'SoMeOtHeRwAlLeT1111111111111111111111111111', id: 'w-other', chain_type: 'solana'}, {address: SOL_WALLET, id: 'w-sol', chain_type: 'solana'}, {address: EVM_WALLET.toLowerCase(), id: 'w-evm', chain_type: 'ethereum'}]; },
    async rpc(walletId, body) {
      calls.push({walletId, body});
      if (fail) throw fail;
      if (body.method === 'signTransaction') return {method: 'signTransaction', data: {signed_transaction: Buffer.from(`signed by ${walletId} #${calls.length}`).toString('base64'), encoding: 'base64'}};
      return {method: 'eth_signTransaction', data: {signed_transaction: `0x02f8${String(calls.length).padStart(4, '0')}ab`}};
    },
  };
}

/** The machine on a virtual clock. `server` maps a tool name to (args, clock ms since T0) => structuredContent or {error}. */
function harness(server, {signer = fakeWallet(), page = 'https://chatgpt.yeet.win/sign', signIn} = {}) {
  let t = 0; const calls = [], updates = [], opened = [], slept = [];
  const run = SIGNING.createTradeRun({
    async call(name, args) { calls.push({name, args, at: t}); const data = await server[name](args, t); return {data, meta: null}; },
    signer: typeof signer === 'function' ? signer : async () => signer,
    signIn: signIn ?? (async (s) => { await s.sendCode('me@yeet.win'); await s.login('me@yeet.win', '123456'); }),
    openPage: async (url) => { opened.push(url); },
    pageUrl: (id) => (page ? `${page}?trade_id=${id}` : null),
    now: () => T0 + t, sleep: async (ms) => { slept.push(ms); t += ms; },
    update: (s) => updates.push(s),
  });
  return {run, calls, updates, opened, slept, clock: () => t, phases: () => [...new Set(updates.map((u) => u.phase))], names: () => calls.map((c) => c.name)};
}
const ARGS = {proposal_id: PROPOSAL, revision: 1, confirm: 'C'.repeat(43)};

test('the vendored contract module is the connector file, byte for byte', () => {
  const rec = JSON.parse(readFileSync(new URL('../src/vendor/VENDORED.json', import.meta.url), 'utf8'))['wallet-request.mjs'];
  const file = readFileSync(new URL('../src/vendor/wallet-request.mjs', import.meta.url));
  assert.equal(createHash('sha256').update(file).digest('hex'), rec.sha256);
});

test('every sign request and signature answer in these tests matches the contract', () => {
  const now = T0 + 60_000;
  assert.deepEqual(validate(contract.tools.execute_trade.outputSchema, executeAnswer(['WIF'], [solRequest(0, 1, now), evmRequest(1, 2, now)])), []);
  assert.deepEqual(validate(contract.tools.submit_trade_signature.outputSchema, submitAnswer('signing', [['WIF', 'awaiting_gas']], {sign_requests: [evmRequest(0, 3, now)]})), []);
});

test('solana_tx: signs each leg with the wallet named in the request, submits it, settles to done', async () => {
  const wallet = fakeWallet();
  const submits = [];
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [solRequest(0, 1, T0 + t + 60_000), solRequest(1, 2, T0 + t + 60_000)]),
    submit_trade_signature: (a) => { submits.push(a); return submitAnswer('signing', [['WIF', a.leg >= 0 ? 'signing' : 'awaiting_signature'], ['BOME', a.leg >= 1 ? 'signing' : 'awaiting_signature']]); },
    trade_status: (() => { const seq = ['submitted', 'settling', 'success']; return () => statusAnswer(seq.length > 1 ? seq.shift() : seq[0], [['WIF', 'SUCCESS'], ['BOME', 'SUCCESS']]); })(),
  }, {signer: wallet});
  const out = await h.run.run(ARGS);
  assert.equal(out.kind, 'done');
  assert.deepEqual(h.phases(), ['preparing', 'signing', 'sending', 'done']);
  const rpcs = wallet.calls.filter((c) => c.body);
  assert.deepEqual(rpcs.map((c) => c.walletId), ['w-sol', 'w-sol'], 'the wallet whose address equals `wallet`, never the other one');
  for (const c of rpcs) assert.deepEqual(c.body, {method: 'signTransaction', chain_type: 'solana', params: {transaction: SOL_TX, encoding: 'base64'}});
  assert.deepEqual(submits.map((s) => [s.leg, s.attempt_id]), [[0, attempt(1)], [1, attempt(2)]]);
  assert.match(Buffer.from(submits[0].signed, 'base64').toString(), /^signed by w-sol/);
  assert.deepEqual(Object.keys(submits[0]).sort(), ['attempt_id', 'leg', 'signed', 'trade_id']);
  assert.deepEqual(h.names().filter((n) => n !== 'trade_status'), ['execute_trade', 'submit_trade_signature', 'submit_trade_signature']);
  assert.ok(!wallet.calls.some((c) => c.body && /send/i.test(c.body.method)), 'sign only, never send');
});

test('evm_tx with awaiting_gas: hex quantities, any address case, the leg shows the fee on its way, then settles', async () => {
  const wallet = fakeWallet();
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF'], [evmRequest(0, 1, T0 + t + 300_000)]),
    submit_trade_signature: () => submitAnswer('signing', [['WIF', 'awaiting_gas']]),
    trade_status: (_a, t) => statusAnswer(t < 10_000 ? 'signing' : t < 20_000 ? 'submitted' : 'success', [['WIF', t < 20_000 ? 'PENDING_DEPOSIT' : 'SUCCESS']]),
  }, {signer: wallet});
  const out = await h.run.run(ARGS);
  assert.equal(out.kind, 'done');
  const rpc = wallet.calls.find((c) => c.body);
  assert.equal(rpc.walletId, 'w-evm');
  assert.deepEqual(rpc.body, {method: 'eth_signTransaction', chain_type: 'ethereum', params: {transaction: {to: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', data: '0xa9059cbb' + '0'.repeat(128), value: '0x0', chain_id: 8453, nonce: 7, type: 2, gas_limit: '0xfde8', max_fee_per_gas: '0x77359400', max_priority_fee_per_gas: '0xf4240'}}});
  assert.match(h.calls.find((c) => c.name === 'submit_trade_signature').args.signed, /^0x02[0-9a-f]+$/);
  assert.ok(h.updates.some((u) => u.phase === 'sending' && u.send[0] === 'awaiting_gas'), 'awaiting_gas reaches the card');
  assert.ok(!h.updates.some((u) => u.phase === 'failed'));
});

test('SIGN_EXPIRED: the answer carries a new request, the card signs it once more; a second expiry ends with nothing sent', async () => {
  const wallet = fakeWallet();
  let n = 0;
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF'], [solRequest(0, 1, T0 + t + 60_000)]),
    submit_trade_signature: (a, t) => (++n === 1
      ? submitAnswer('signing', [['WIF', 'awaiting_signature']], {sign_requests: [solRequest(0, 2, T0 + t + 60_000)]})
      : submitAnswer('signing', [['WIF', 'signing']])),
    trade_status: () => statusAnswer('success', [['WIF', 'SUCCESS']]),
  }, {signer: wallet});
  assert.equal((await h.run.run(ARGS)).kind, 'done');
  assert.deepEqual(h.calls.filter((c) => c.name === 'submit_trade_signature').map((c) => c.args.attempt_id), [attempt(1), attempt(2)]);
  assert.equal(wallet.calls.filter((c) => c.body).length, 2);

  const twice = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF'], [solRequest(0, 1, T0 + t + 60_000)]),
    submit_trade_signature: (a, t) => submitAnswer('signing', [['WIF', 'awaiting_signature']], {sign_requests: [solRequest(0, 9, T0 + t + 60_000)]}),
    trade_status: () => { throw Error('not polled'); },
  });
  const out = await twice.run.run(ARGS);
  assert.deepEqual([out.kind, out.reason], ['failed', 'expired']);
  assert.equal(twice.calls.filter((c) => c.name === 'submit_trade_signature').length, 2, 'one re-sign, not a loop');

  // A refusal coded SIGN_EXPIRED (no new request in it): execute_trade with the same code answers the trade again.
  let m = 0;
  const refused = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF'], [solRequest(0, ++m, T0 + t + 60_000)]),
    submit_trade_signature: (a) => (a.attempt_id === attempt(1) ? {error: 'SIGN_EXPIRED'} : submitAnswer('signing', [['WIF', 'signing']])),
    trade_status: () => statusAnswer('success', [['WIF', 'SUCCESS']]),
  });
  assert.equal((await refused.run.run(ARGS)).kind, 'done');
  assert.deepEqual(refused.names().slice(0, 4), ['execute_trade', 'submit_trade_signature', 'execute_trade', 'submit_trade_signature']);
});

test('inline signing fails (Frame ancestor is not allowed): the signing page opens and the card follows the trade', async () => {
  const blocked = Object.assign(Error('Frame ancestor is not allowed'), {code: 'FRAME_ANCESTOR'});
  const wallet = fakeWallet({fail: blocked});
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF'], [solRequest(0, 1, T0 + t + 60_000)]),
    submit_trade_signature: () => { throw Error('the page submits, not the card'); },
    trade_status: (_a, t) => statusAnswer(t < 30_000 ? 'signing' : t < 60_000 ? 'submitted' : 'success', [['WIF', t < 60_000 ? 'PENDING_DEPOSIT' : 'SUCCESS']]),
  }, {signer: wallet});
  const out = await h.run.run(ARGS);
  assert.equal(out.kind, 'done');
  assert.deepEqual(h.opened, [`https://chatgpt.yeet.win/sign?trade_id=${TRADE}`]);
  assert.ok(h.updates.some((u) => u.step === 'page' && u.page === h.opened[0] && /Frame ancestor/.test(u.error)));
  assert.ok(!h.names().includes('submit_trade_signature'));

  // The signer script blocked by the frame's CSP: straight to the page as well.
  const noScript = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF'], [solRequest(0, 1, T0 + t + 60_000)]),
    trade_status: (_a, t) => statusAnswer(t < 9_000 ? 'signing' : 'success', [['WIF', 'SUCCESS']]),
  }, {signer: async () => { throw Error('signer blocked'); }});
  assert.equal((await noScript.run.run(ARGS)).kind, 'done');
  assert.equal(noScript.opened.length, 1);

  // No page configured: it ends, and says nothing moved.
  const nowhere = harness({execute_trade: (_a, t) => executeAnswer(['WIF'], [solRequest(0, 1, T0 + t + 60_000)])}, {signer: fakeWallet({fail: blocked}), page: null});
  assert.deepEqual(await nowhere.run.run(ARGS).then((o) => [o.kind, o.reason]), ['failed', 'inline']);
});

test('settling for 170 s: the card keeps polling, shows the time, and never reports a failure before it lands', async () => {
  let polls = 0;
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [solRequest(0, 1, T0 + t + 60_000), solRequest(1, 2, T0 + t + 60_000)]),
    submit_trade_signature: (a) => submitAnswer('signing', [['WIF', 'sent'], ['BOME', a.leg === 1 ? 'sent' : 'awaiting_signature']]),
    trade_status: (_a, t) => {
      polls += 1;
      if (polls === 3) throw Error('host hiccup');
      return statusAnswer(t < 170_000 ? (t < 40_000 ? 'submitted' : 'settling') : 'success', [['WIF', t < 90_000 ? 'PROCESSING' : 'SUCCESS'], ['BOME', t < 170_000 ? 'PROCESSING' : 'SUCCESS']]);
    },
  });
  const out = await h.run.run(ARGS);
  assert.equal(out.kind, 'done');
  assert.ok(h.clock() >= 170_000, `settled at ${h.clock()} ms`);
  assert.ok(polls >= 34, `${polls} polls`);
  const settling = h.updates.filter((u) => u.step === 'settle');
  assert.ok(settling.slice(0, -1).every((u) => u.phase === 'sending' && !u.reason && !u.error), 'no error while submitted or settling');
  assert.equal(settling.at(-1).phase, 'done');
  assert.ok(!h.updates.some((u) => u.phase === 'failed'));
  assert.ok(settling.at(-1).ended - settling.at(-1).t0 >= 170_000, 'the elapsed time the card shows');
  const seen = [...new Set(settling.map((u) => u.status).filter(Boolean))];
  assert.deepEqual(seen, ['submitted', 'settling', 'success']);
  assert.ok(h.slept.every((ms) => ms === 5000));
});

test('not signed in inside the card: the email-code sign-in runs first, then execute_trade', async () => {
  const wallet = fakeWallet({session: false});
  const order = [];
  const h = harness({
    execute_trade: (_a, t) => { order.push('execute'); return executeAnswer(['WIF'], [solRequest(0, 1, T0 + t + 60_000)]); },
    submit_trade_signature: () => submitAnswer('submitted', [['WIF', 'sent']]),
    trade_status: () => statusAnswer('success', [['WIF', 'SUCCESS']]),
  }, {signer: wallet, signIn: async (s) => { order.push('signin'); await s.sendCode('me@yeet.win'); await s.login('me@yeet.win', '123456'); }});
  assert.equal((await h.run.run(ARGS)).kind, 'done');
  assert.deepEqual(order, ['signin', 'execute']);
  assert.ok(h.updates.some((u) => u.phase === 'preparing' && u.step === 'signin'));
  // Cancelling the sign-in ends quietly, before any trade exists.
  const c = harness({execute_trade: () => { throw Error('never'); }}, {signer: fakeWallet({session: false}), signIn: async () => { throw Error('cancelled'); }});
  assert.equal((await c.run.run(ARGS)).kind, 'idle');
  assert.equal(c.calls.length, 0);
});

test('a sign-in whose wallets do not include the trade wallet signs nothing', async () => {
  const wallet = fakeWallet({wallets: [{address: 'SoMeOtHeRwAlLeT1111111111111111111111111111', id: 'w-other', chain_type: 'solana'}]});
  const h = harness({execute_trade: (_a, t) => executeAnswer(['WIF'], [solRequest(0, 1, T0 + t + 60_000)])}, {signer: wallet});
  assert.deepEqual(await h.run.run(ARGS).then((o) => [o.kind, o.reason]), ['failed', 'wallet']);
  assert.equal(wallet.calls.filter((c) => c.body).length, 0);
});

test('an answer without sign requests (a replay, a requote, a refusal) goes back to the card unchanged', async () => {
  for (const data of [fixture('receipt-submitted').result.structuredContent, {error: 'BALANCE_LOW'}]) {
    const h = harness({execute_trade: () => data});
    const out = await h.run.run(ARGS);
    assert.equal(out.kind, 'answer');
    assert.equal(out.result.data, data);
  }
});

// ---- The card: fake window.openai host, fake window.YeetSigner ---------------------------------------------------
const SIGNER_META = {privy_app_id: 'cm0yeetapp00000000000000', script_url: 'https://chatgpt.yeet.win/cards/yeet-signer.js', sign_page_url: 'https://chatgpt.yeet.win/sign'};
function basketWithSigner() {
  const r = withExpiry(fixture('basket').result, 110_000);
  r._meta['yeet/signer'] = SIGNER_META;
  return r;
}
const input = async (card, role, value) => { const f = card.$(`[data-role=${role}]`); f.value = value; f.dispatchEvent(new card.win.Event('input')); await flush(); };

test('card: signs in inline, signs each coin, shows one row per coin and "n of N landed" until every coin is final', async () => {
  const start = basketWithSigner();
  const wallet = fakeWallet({session: false});
  const legs3 = ['WIF', 'BOME', 'PENGU'];
  let statusN = 0;
  const card = await mount('basket', {bridge: 'openai', initial: start, tools: {
    execute_trade: () => ({structuredContent: executeAnswer(legs3, legs3.map((_, i) => solRequest(i, i + 1, Date.now() + 60_000)))}),
    submit_trade_signature: (a) => ({structuredContent: submitAnswer('signing', legs3.map((s, i) => [s, i <= a.leg ? 'sent' : 'awaiting_signature']))}),
    trade_status: () => {
      statusN += 1;
      const st = statusN === 1 ? [['WIF', 'SUCCESS'], ['BOME', 'PROCESSING'], ['PENGU', 'KNOWN_DEPOSIT_TX']] : [['WIF', 'SUCCESS'], ['BOME', 'SUCCESS'], ['PENGU', 'REFUNDED']];
      return {structuredContent: statusAnswer(statusN === 1 ? 'settling' : 'partial', st)};
    },
  }});
  card.win.YeetSigner = {create: ({appId}) => { assert.equal(appId, SIGNER_META.privy_app_id); return wallet; }};
  try {
    await card.click(card.$('button[data-role=trade]'));
    assert.ok(card.$('[data-role=signin]'), 'the inline sign-in shows');
    assert.equal(card.$('button[data-role=trade]'), null, 'the form stands in for the trade button');
    assert.ok(!card.calls.some((c) => c.name === 'execute_trade'), 'nothing is traded before the sign-in');
    await input(card, 'signin-email', 'me@yeet.win');
    await card.click(card.$('button[data-role=signin-send]'));
    assert.deepEqual(wallet.calls.at(-1), {sendCode: 'me@yeet.win'});
    await input(card, 'signin-code', '123456');
    await card.click(card.$('button[data-role=signin-go]'));
    await flush(12);
    assert.deepEqual(card.calls.map((c) => c.name), ['execute_trade', 'submit_trade_signature', 'submit_trade_signature', 'submit_trade_signature']);
    assert.ok(card.$('.receipt'), 'the trade shows as a receipt, one row per coin');
    assert.equal(card.$$('.legs .row').length, 3);
    assert.match(card.$('.yc-h .meta').textContent, /^0 of 3 landed · \d+:\d\d$/);
    await card.fire(5000);
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Landed', 'Swapping', 'Swapping']);
    assert.match(card.$('.yc-h .meta').textContent, /^1 of 3 landed/);
    assert.match(card.text(), /Usually 1 to 4 minutes/);
    await card.fire(5000);
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Landed', 'Landed', 'Refunded']);
    assert.match(card.$('.yc-h .tt').textContent, /^2 of 3 landed$/);
    assert.match(card.text(), /Funds refunded to your Base wallet/);
    assert.ok(!card.pendingDelays().includes(5000), 'polling stops once every coin is final');
  } finally { await card.close(); }
});

test('card: a coin waiting for its signature, one sending, one swapping, read as such', async () => {
  const card = await mount('receipt', {bridge: 'openai', initial: {structuredContent: {...statusAnswer('signing', [['WIF', 'SUCCESS'], ['BOME', 'PROCESSING'], ['PENGU', 'PENDING_DEPOSIT']]),
    legs: [{symbol: 'WIF', status: 'SUCCESS', amount_in: '8', amount_out: '4.4', origin_tx: null, destination_tx: null, refund_reason: null},
      {symbol: 'BOME', status: 'PROCESSING', amount_in: '6', amount_out: null, origin_tx: '0x' + 'b'.repeat(64), destination_tx: null, refund_reason: null},
      {symbol: 'PENGU', status: 'PENDING_DEPOSIT', amount_in: '6', amount_out: null, origin_tx: null, destination_tx: null, refund_reason: null}]}}});
  try {
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Landed', 'Swapping', 'Waiting for signature']);
    assert.deepEqual(card.$$('.legs .row').map((r) => r.dataset.state), ['done', 'swap', 'sign']);
    assert.match(card.$$('.legs .row')[2].textContent, /Funds still in your Base wallet/);
  } finally { await card.close(); }
});

test('card: when nothing was sent, each coin says so and its funds are still in the wallet', async () => {
  const start = basketWithSigner();
  const card = await mount('basket', {bridge: 'openai', initial: start, tools: {
    execute_trade: () => ({structuredContent: executeAnswer(['WIF', 'BOME'], [solRequest(0, 1, Date.now() + 60_000), solRequest(1, 2, Date.now() + 60_000)])}),
    submit_trade_signature: (a) => ({structuredContent: submitAnswer('signing', [['WIF', 'not_sent'], ['BOME', a.leg ? 'not_sent' : 'awaiting_signature']])}),
  }});
  card.win.YeetSigner = {create: () => fakeWallet()};
  try {
    await card.click(card.$('button[data-role=trade]'));
    await flush(12);
    assert.equal(card.$('.yc-h .tt').textContent, 'Didn’t go through');
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Not sent', 'Not sent']);
    assert.deepEqual(card.$$('.legs .where').map((s) => s.textContent), ['Funds still in your Base wallet', 'Funds still in your Base wallet']);
    assert.match(card.text(), /Nothing was sent\. Your funds are still in your wallet\./);
    assert.ok(!card.calls.some((c) => c.name === 'trade_status'));
  } finally { await card.close(); }
});

test('card: a buy basket says the tier and what is left today; a sell never does', async () => {
  const card = await mount('basket', {bridge: 'openai', initial: withExpiry(fixture('basket').result, 110_000)});
  try { assert.equal(card.$('.caps').textContent, 'Noob · $75.00 left today'); } finally { await card.close(); }
  const sell = await mount('basket', {bridge: 'openai', initial: withExpiry(fixture('basket-skeet').result, 110_000)});
  try { assert.equal(sell.$('.caps'), null); } finally { await sell.close(); }
});

test('card: LIMIT_EXCEEDED shows the server sentence with the tier and the numbers', async () => {
  const card = await mount('basket', {bridge: 'apps', initial: fixture('error-LIMIT_EXCEEDED').result});
  try {
    assert.equal(card.$('.msg').textContent, JSON.parse(fixture('error-LIMIT_EXCEEDED').result.content[0].text).message);
    assert.match(card.text(), /Over your limit/);
  } finally { await card.close(); }
});

// ---- One Solana transaction for the whole basket (sign_request.legs) -------------------------------------------
const FIVE = ['WIF', 'MELANIA', 'TRUMP', 'SPX', 'NEARKAT'];
const ALL = [0, 1, 2, 3, 4];

test('basket requests: legs validated, a request overlapping an earlier one dropped, legacy and evm_tx unchanged', () => {
  const at = T0 + 60_000;
  const ok = solBasket(ALL, 1, at);
  assert.deepEqual(validate({$ref: '#/$defs/sign_request'}, ok), []);
  assert.deepEqual(SIGNING.requestsOf([ok], TRADE), [ok]);
  assert.deepEqual(SIGNING.legsOf(ok), ALL);
  assert.deepEqual(SIGNING.legsOf(solRequest(3, 2, at)), [3]);
  assert.deepEqual(SIGNING.legsOf(evmRequest(1, 2, at)), [1]);
  // Overlap: the later request paying leg 2 again is dropped; a disjoint one stays.
  const later = solBasket([2, 3], 2, at), apart = solRequest(4, 3, at), first = solBasket([0, 1, 2], 1, at);
  assert.deepEqual(SIGNING.requestsOf([first, later, apart], TRADE).map((r) => r.attempt_id), [attempt(1), attempt(3)]);
  assert.deepEqual(SIGNING.requestsOf([solRequest(0, 1, at), solBasket([0, 1], 2, at)], TRADE).map((r) => r.attempt_id), [attempt(1)]);
  // Malformed `legs`: anchor not legs[0], not ascending, a duplicate, out of range, summaries of another length, 6 legs.
  const broken = [
    {...ok, leg: 1}, {...ok, legs: [0, 2, 1, 3, 4]}, {...ok, legs: [0, 0, 1, 2, 3]}, {...ok, legs: [0, 1, 2, 3, 5]},
    {...ok, leg_summaries: ok.leg_summaries.slice(1)}, {...ok, leg_summaries: undefined}, {...ok, legs: [0, 1, 2, 3, 4, 4]}, {...ok, legs: []}, {...ok, legs: '0,1'},
  ];
  for (const r of broken) assert.deepEqual(SIGNING.requestsOf([r], TRADE), [], JSON.stringify(r.legs));
  // Legacy single-leg and Base requests pass exactly as before.
  const legacy = [solRequest(0, 1, at), evmRequest(1, 2, at)];
  assert.deepEqual(SIGNING.requestsOf(legacy, TRADE), legacy);
});

test('5-leg Solana basket: one wallet call, one submit, every leg moves together, per-leg outcomes settle to partial', async () => {
  const wallet = fakeWallet();
  const submits = [];
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(FIVE, [solBasket(ALL, 1, T0 + t + 60_000)]),
    submit_trade_signature: (a) => { submits.push(a); return submitAnswer('signing', FIVE.map((s) => [s, 'signing'])); },
    trade_status: (() => { const seq = ['submitted', 'partial']; return () => statusAnswer(seq.length > 1 ? seq.shift() : seq[0], [['WIF', 'SUCCESS'], ['MELANIA', 'SUCCESS'], ['TRUMP', 'REFUNDED'], ['SPX', 'SUCCESS'], ['NEARKAT', 'REFUNDED']]); })(),
  }, {signer: wallet});
  const out = await h.run.run(ARGS);
  assert.equal(out.kind, 'done');
  assert.equal(out.data.status, 'partial');
  const rpcs = wallet.calls.filter((c) => c.body);
  assert.equal(rpcs.length, 1, 'the person signs once');
  assert.deepEqual(rpcs[0].body, {method: 'signTransaction', chain_type: 'solana', params: {transaction: SOL_TX, encoding: 'base64'}});
  assert.deepEqual(submits.map((s) => [s.leg, s.attempt_id]), [[0, attempt(1)]], 'one submit, with the anchor leg');
  assert.deepEqual(Object.keys(submits[0]).sort(), ['attempt_id', 'leg', 'signed', 'trade_id']);
  const first = h.updates.find((u) => u.trade_id === TRADE);
  assert.equal(first.total_legs, 5);
  assert.deepEqual(first.send, {0: 'awaiting_signature', 1: 'awaiting_signature', 2: 'awaiting_signature', 3: 'awaiting_signature', 4: 'awaiting_signature'});
  const wal = h.updates.filter((u) => u.step === 'wallet');
  assert.equal(wal.length, 1);
  assert.deepEqual([wal[0].leg, wal[0].legs], [0, ALL]);
  const moved = h.updates.find((u) => Object.values(u.send).includes('signing'));
  assert.deepEqual(Object.values(moved.send), ['signing', 'signing', 'signing', 'signing', 'signing'], 'all legs in one step');
  assert.equal(moved.done_legs, 5);
});

test('5-leg basket SIGN_EXPIRED: one re-sign covers all legs (or the legs still open); a second expiry ends with every leg not sent', async () => {
  const wallet = fakeWallet();
  let n = 0;
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(FIVE, [solBasket(ALL, 1, T0 + t + 60_000)]),
    submit_trade_signature: (a, t) => (++n === 1
      ? submitAnswer('signing', FIVE.map((s) => [s, 'awaiting_signature']), {sign_requests: [solBasket(ALL, 2, T0 + t + 60_000)]})
      : submitAnswer('signing', FIVE.map((s) => [s, 'signing']))),
    trade_status: () => statusAnswer('success', FIVE.map((s) => [s, 'SUCCESS'])),
  }, {signer: wallet});
  assert.equal((await h.run.run(ARGS)).kind, 'done');
  assert.deepEqual(h.calls.filter((c) => c.name === 'submit_trade_signature').map((c) => [c.args.leg, c.args.attempt_id]), [[0, attempt(1)], [0, attempt(2)]]);
  assert.equal(wallet.calls.filter((c) => c.body).length, 2, 'two signatures in all, not ten');

  // Leg 2 ran past its deadline: the fresh request covers the other four, leg 2 reads not_sent.
  let m = 0;
  const four = harness({
    execute_trade: (_a, t) => executeAnswer(FIVE, [solBasket(ALL, 1, T0 + t + 60_000)]),
    submit_trade_signature: (a, t) => (++m === 1
      ? submitAnswer('signing', FIVE.map((s, i) => [s, i === 2 ? 'not_sent' : 'awaiting_signature']), {sign_requests: [solBasket([0, 1, 3, 4], 2, T0 + t + 60_000)]})
      : submitAnswer('signing', FIVE.map((s, i) => [s, i === 2 ? 'not_sent' : 'signing']))),
    trade_status: () => statusAnswer('partial', FIVE.map((s, i) => [s, i === 2 ? 'FAILED' : 'SUCCESS'])),
  });
  assert.equal((await four.run.run(ARGS)).kind, 'done');
  assert.equal(four.calls.filter((c) => c.name === 'submit_trade_signature').length, 2);
  assert.deepEqual(four.updates.filter((u) => u.step === 'wallet').map((u) => u.legs), [ALL, [0, 1, 3, 4]]);
  assert.deepEqual(Object.values(four.updates.at(-1).send), ['signing', 'signing', 'not_sent', 'signing', 'signing']);

  const twice = harness({
    execute_trade: (_a, t) => executeAnswer(FIVE, [solBasket(ALL, 1, T0 + t + 60_000)]),
    submit_trade_signature: (a, t) => submitAnswer('signing', FIVE.map((s) => [s, 'awaiting_signature']), {sign_requests: [solBasket(ALL, 9, T0 + t + 60_000)]}),
    trade_status: () => { throw Error('not polled'); },
  });
  const out = await twice.run.run(ARGS);
  assert.deepEqual([out.kind, out.reason], ['failed', 'expired']);
  assert.equal(twice.calls.filter((c) => c.name === 'submit_trade_signature').length, 2, 'one re-sign, not a loop');
  assert.deepEqual(Object.values(twice.updates.at(-1).send), ['expired', 'expired', 'expired', 'expired', 'expired']);

  // The refusal form: execute_trade answers the trade again with one fresh basket request.
  let k = 0;
  const refused = harness({
    execute_trade: (_a, t) => executeAnswer(FIVE, [solBasket(ALL, ++k, T0 + t + 60_000)]),
    submit_trade_signature: (a) => (a.attempt_id === attempt(1) ? {error: 'SIGN_EXPIRED'} : submitAnswer('signing', FIVE.map((s) => [s, 'signing']))),
    trade_status: () => statusAnswer('success', FIVE.map((s) => [s, 'SUCCESS'])),
  });
  assert.equal((await refused.run.run(ARGS)).kind, 'done');
  assert.deepEqual(refused.names().slice(0, 4), ['execute_trade', 'submit_trade_signature', 'execute_trade', 'submit_trade_signature']);

  // Any other refusal: every leg of that request reads not sent.
  const no = harness({
    execute_trade: (_a, t) => executeAnswer(FIVE, [solBasket(ALL, 1, T0 + t + 60_000)]),
    submit_trade_signature: () => ({error: 'SIGNATURE_INVALID'}),
  });
  assert.deepEqual(await no.run.run(ARGS).then((o) => [o.kind, o.reason]), ['failed', 'not_sent']);
  assert.deepEqual(Object.values(no.updates.at(-1).send), ['not_sent', 'not_sent', 'not_sent', 'not_sent', 'not_sent']);
});

test('basket fallback: per-leg requests (one tx did not fit) are signed one by one, as before', async () => {
  const wallet = fakeWallet();
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME', 'PENGU'], [solBasket([0, 1], 1, T0 + t + 60_000), solBasket([2], 2, T0 + t + 60_000)]),
    submit_trade_signature: (a) => submitAnswer('signing', [['WIF', 'signing'], ['BOME', 'signing'], ['PENGU', a.leg === 2 ? 'signing' : 'awaiting_signature']]),
    trade_status: () => statusAnswer('success', [['WIF', 'SUCCESS'], ['BOME', 'SUCCESS'], ['PENGU', 'SUCCESS']]),
  }, {signer: wallet});
  assert.equal((await h.run.run(ARGS)).kind, 'done');
  assert.equal(wallet.calls.filter((c) => c.body).length, 2);
  assert.deepEqual(h.calls.filter((c) => c.name === 'submit_trade_signature').map((c) => c.args.leg), [0, 2]);
});

test('basket fallback re-batched after expiry: the stale per-leg requests are never signed and never mark a leg in flight as expired', async () => {
  const THREE = ['WIF', 'BOME', 'PENGU'];
  // Client-side expiry: A0, A1, A2 all past their time; the replay answers ONE basket B[0,1,2].
  const wallet = fakeWallet();
  let e = 0;
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(THREE, ++e === 1
      ? [solBasket([0], 1, T0 - 1), solBasket([1], 2, T0 - 1), solBasket([2], 3, T0 - 1)]
      : [solBasket([0, 1, 2], 4, T0 + t + 60_000)]),
    submit_trade_signature: () => submitAnswer('signing', THREE.map((s) => [s, 'signing'])),
    trade_status: () => statusAnswer('success', THREE.map((s) => [s, 'SUCCESS'])),
  }, {signer: wallet});
  assert.equal((await h.run.run(ARGS)).kind, 'done');
  assert.deepEqual(h.calls.filter((c) => c.name === 'submit_trade_signature').map((c) => c.args.attempt_id), [attempt(4)]);
  assert.equal(wallet.calls.filter((c) => c.body).length, 1);
  assert.deepEqual(Object.values(h.updates.at(-1).send), ['signing', 'signing', 'signing']);
  assert.ok(!h.updates.some((u) => Object.values(u.send).includes('expired')), 'no leg ever reads expired');

  // Server-side expiry: A0 reaches YEET late, the answer carries B[0,1,2]; A1 and A2 (still queued, not yet past their
  // time) are ended by it and are skipped; B is signed once.
  const w2 = fakeWallet();
  let s = 0;
  const srv = harness({
    execute_trade: (_a, t) => executeAnswer(THREE, [solBasket([0], 1, T0 + t + 60_000), solBasket([1], 2, T0 + t + 60_000), solBasket([2], 3, T0 + t + 60_000)]),
    submit_trade_signature: (_a, t) => (++s === 1
      ? submitAnswer('signing', THREE.map((x) => [x, 'awaiting_signature']), {sign_requests: [solBasket([0, 1, 2], 4, T0 + t + 60_000)]})
      : submitAnswer('signing', THREE.map((x) => [x, 'signing']))),
    trade_status: () => statusAnswer('success', THREE.map((x) => [x, 'SUCCESS'])),
  }, {signer: w2});
  assert.equal((await srv.run.run(ARGS)).kind, 'done');
  assert.deepEqual(srv.calls.filter((c) => c.name === 'submit_trade_signature').map((c) => c.args.attempt_id), [attempt(1), attempt(4)]);
  assert.equal(w2.calls.filter((c) => c.body).length, 2);
  assert.deepEqual(Object.values(srv.updates.at(-1).send), ['signing', 'signing', 'signing']);

  // The replay answers B while B is also still queued: B is signed once, not twice.
  const w3 = fakeWallet();
  let r = 0;
  const dup = harness({
    execute_trade: (_a, t) => executeAnswer(THREE, ++r === 1
      ? [solBasket([0], 1, T0 + t + 60_000), solBasket([1], 2, T0 - 1), solBasket([2], 3, T0 - 1)]
      : [solBasket([0, 1, 2], 4, T0 + t + 60_000)]),
    submit_trade_signature: (a, t) => (a.attempt_id === attempt(1)
      ? submitAnswer('signing', THREE.map((x) => [x, 'awaiting_signature']), {sign_requests: [solBasket([0, 1, 2], 4, T0 + t + 60_000)]})
      : submitAnswer('signing', THREE.map((x) => [x, 'signing']))),
    trade_status: () => statusAnswer('success', THREE.map((x) => [x, 'SUCCESS'])),
  }, {signer: w3});
  assert.equal((await dup.run.run(ARGS)).kind, 'done');
  assert.deepEqual(dup.calls.filter((c) => c.name === 'submit_trade_signature').map((c) => c.args.attempt_id), [attempt(1), attempt(4)]);
  assert.deepEqual(Object.values(dup.updates.at(-1).send), ['signing', 'signing', 'signing']);
});

test('5-leg basket, inline signing fails: the signing page opens once for the whole trade', async () => {
  const wallet = fakeWallet({fail: Object.assign(Error('Frame ancestor is not allowed'), {code: 'FRAME_ANCESTOR'})});
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(FIVE, [solBasket(ALL, 1, T0 + t + 60_000)]),
    submit_trade_signature: () => { throw Error('the page submits, not the card'); },
    trade_status: (_a, t) => statusAnswer(t < 9_000 ? 'signing' : 'success', FIVE.map((s) => [s, 'SUCCESS'])),
  }, {signer: wallet});
  assert.equal((await h.run.run(ARGS)).kind, 'done');
  assert.deepEqual(h.opened, [`https://chatgpt.yeet.win/sign?trade_id=${TRADE}`]);
  assert.equal(wallet.calls.filter((c) => c.body).length, 1);
});

test('card: a 5-coin basket in one transaction shows every row "Signing…" at once, one submit, then "n of N landed"', async () => {
  const start = withExpiry(fixture('basket-five').result, 110_000);
  start._meta['yeet/signer'] = SIGNER_META;
  let release;
  const gate = new Promise((r) => { release = r; });
  const wallet = fakeWallet();
  const rpc = wallet.rpc.bind(wallet);
  wallet.rpc = async (id, body) => { await gate; return rpc(id, body); };
  const card = await mount('basket', {bridge: 'openai', initial: start, tools: {
    execute_trade: () => ({structuredContent: executeAnswer(FIVE, [solBasket(ALL, 1, Date.now() + 60_000)])}),
    submit_trade_signature: () => ({structuredContent: submitAnswer('signing', FIVE.map((s) => [s, 'sent']))}),
    trade_status: () => ({structuredContent: statusAnswer('partial', [['WIF', 'SUCCESS'], ['MELANIA', 'SUCCESS'], ['TRUMP', 'REFUNDED'], ['SPX', 'SUCCESS'], ['NEARKAT', 'REFUNDED']])}),
  }});
  card.win.YeetSigner = {create: () => wallet};
  try {
    await card.click(card.$('button[data-role=trade]'));
    await flush(12);
    assert.equal(card.$$('.legs .row').length, 5);
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Signing…', 'Signing…', 'Signing…', 'Signing…', 'Signing…']);
    release();
    await flush(12);
    assert.deepEqual(card.calls.map((c) => c.name), ['execute_trade', 'submit_trade_signature']);
    assert.deepEqual(card.calls[1].args.leg, 0);
    assert.match(card.$('.yc-h .meta').textContent, /^0 of 5 landed · \d+:\d\d$/);
    await card.fire(5000);
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Landed', 'Landed', 'Refunded', 'Landed', 'Refunded']);
    assert.match(card.$('.yc-h .tt').textContent, /^3 of 5 landed$/);
  } finally { await card.close(); }
});

test('card copy: no stress on tapping, the risk line stays', () => {
  const src = readFileSync(new URL('../src/yeet-card.js', import.meta.url), 'utf8') + readFileSync(new URL('../src/trade-signing.js', import.meta.url), 'utf8');
  assert.ok(!/only your tap|tap to trade|you must tap|have to tap|tap (the|a) button/i.test(src));
  assert.match(src, /Meme coins can go to zero\./);
});
