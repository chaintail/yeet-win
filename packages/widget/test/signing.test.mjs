// The user-signed trade (src/trade-signing.js over the vendored src/vendor/wallet-request.mjs): the machine against a
// fake server and a fake Privy wallet on a virtual clock, then the card against a fake window.openai and window.YeetSigner.
import assert from 'node:assert/strict';
import {createHash, generateKeyPairSync, sign as edSign, verify as edVerify} from 'node:crypto';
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
// evm_7702: eth_sign7702Authorization answers data.authorization (the request echoed, r, s, y_parity; `echo` overrides
// fields), eth_signTypedData_v4 answers data.signature; `refuse7702` is thrown by the authorization call only.
const BATCH_SIG = '0x' + 'ab'.repeat(64) + '1b', AUTH_R = '0x' + '11'.repeat(32), AUTH_S = '0x' + '22'.repeat(32);
function fakeWallet({session = true, wallets, fail = null, refuse7702 = null, echo = {}, keys = null} = {}) {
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
      if (body.method === 'eth_sign7702Authorization') {
        if (refuse7702) throw refuse7702;
        return {method: body.method, data: {authorization: {...body.params, r: AUTH_R, s: AUTH_S, y_parity: 1, ...echo}}};
      }
      if (body.method === 'eth_signTypedData_v4') return {method: body.method, data: {signature: BATCH_SIG}};
      // The wallet's message approval: an ed25519 signature over exactly the bytes it was handed, no prefix.
      if (body.method === 'signMessage') { const k = keys?.[walletId]; if (!k) throw Error('no key for this wallet'); return {method: 'signMessage', data: {signature: edSign(null, Buffer.from(body.params.message, 'base64'), k).toString('base64'), encoding: 'base64'}}; }
      if (body.method === 'signTransaction') return {method: 'signTransaction', data: {signed_transaction: Buffer.from(`signed by ${walletId} #${calls.length}`).toString('base64'), encoding: 'base64'}};
      return {method: 'eth_signTransaction', data: {signed_transaction: `0x02f8${String(calls.length).padStart(4, '0')}ab`}};
    },
  };
}

/** The machine on a virtual clock. `server` maps a tool name to (args, clock ms since T0) => structuredContent or {error}. */
function harness(server, {signer = fakeWallet(), page = 'https://chatgpt.yeet.win/sign', signIn, onSleep} = {}) {
  let t = 0; const calls = [], updates = [], opened = [], slept = [];
  const run = SIGNING.createTradeRun({
    async call(name, args) { calls.push({name, args, at: t}); const data = await server[name](args, t); return {data, meta: null}; },
    signer: typeof signer === 'function' ? signer : async () => signer,
    signIn: signIn ?? (async (s) => { await s.sendCode('me@yeet.win'); await s.login('me@yeet.win', '123456'); }),
    openPage: async (url) => { opened.push(url); },
    pageUrl: (id) => (page ? `${page}?trade_id=${id}` : null),
    now: () => T0 + t, sleep: async (ms) => { slept.push(ms); t += ms; onSleep?.(slept.length, run); },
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

test('inline signing fails (Frame ancestor is not allowed): the hand-off to the YEET page (opened by the person\'s tap) and the card follows the trade', async () => {
  const blocked = Object.assign(Error('Frame ancestor is not allowed'), {code: 'FRAME_ANCESTOR'});
  const wallet = fakeWallet({fail: blocked});
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF'], [solRequest(0, 1, T0 + t + 60_000)]),
    submit_trade_signature: () => { throw Error('the page submits, not the card'); },
    trade_status: (_a, t) => statusAnswer(t < 30_000 ? 'signing' : t < 60_000 ? 'submitted' : 'success', [['WIF', t < 60_000 ? 'PENDING_DEPOSIT' : 'SUCCESS']]),
  }, {signer: wallet});
  const out = await h.run.run(ARGS);
  assert.equal(out.kind, 'done');
  assert.deepEqual(h.opened, [], 'the machine opens nothing; the card\'s button does, on a tap');
  assert.ok(h.updates.some((u) => u.step === 'page' && u.page === `https://chatgpt.yeet.win/sign?trade_id=${TRADE}` && /Frame ancestor/.test(u.error)));
  assert.ok(!h.names().includes('submit_trade_signature'));

  // The signer script blocked by the frame's CSP: straight to the page as well.
  const noScript = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF'], [solRequest(0, 1, T0 + t + 60_000)]),
    trade_status: (_a, t) => statusAnswer(t < 9_000 ? 'signing' : 'success', [['WIF', 'SUCCESS']]),
  }, {signer: async () => { throw Error('signer blocked'); }});
  assert.equal((await noScript.run.run(ARGS)).kind, 'done');
  assert.ok(noScript.updates.some((u) => u.step === 'page'));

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
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: start, tools: {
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
    await card.hold(card.$('button[data-role=trade]'));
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
    assert.match(card.text(), /Usually 2 to 3 minutes/);
    await card.fire(5000);
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Landed', 'Landed', 'Refunded']);
    assert.match(card.$('.yc-h .tt').textContent, /^2 of 3 landed$/);
    assert.match(card.text(), /Funds refunded to your wallet/);
    assert.ok(!card.pendingDelays().includes(5000), 'polling stops once every coin is final');
  } finally { await card.close(); }
});

test('card: a coin waiting for its signature, one sending, one swapping, read as such', async () => {
  const card = await mount('receipt', {bridge: 'openai', initial: {structuredContent: {...statusAnswer('signing', [['WIF', 'SUCCESS'], ['BOME', 'PROCESSING'], ['PENGU', 'PENDING_DEPOSIT']]),
    legs: [{symbol: 'WIF', status: 'SUCCESS', amount_in: '8', amount_out: '4.4', origin_tx: null, destination_tx: null, refund_reason: null},
      {symbol: 'BOME', status: 'PROCESSING', amount_in: '6', amount_out: null, origin_tx: '0x' + 'b'.repeat(64), destination_tx: null, refund_reason: null},
      {symbol: 'PENGU', status: 'PENDING_DEPOSIT', amount_in: '6', amount_out: null, origin_tx: null, destination_tx: null, refund_reason: null}]}}});
  try {
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Landed', 'Swapping', 'Waiting to send']);
    assert.deepEqual(card.$$('.legs .row').map((r) => r.dataset.state), ['done', 'swap', 'sign']);
    assert.match(card.$$('.legs .row')[2].textContent, /Funds still in your wallet/);
  } finally { await card.close(); }
});

test('card: when nothing was sent, each coin says so and its funds are still in the wallet', async () => {
  const start = basketWithSigner();
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: start, tools: {
    execute_trade: () => ({structuredContent: executeAnswer(['WIF', 'BOME'], [solRequest(0, 1, Date.now() + 60_000), solRequest(1, 2, Date.now() + 60_000)])}),
    submit_trade_signature: (a) => ({structuredContent: submitAnswer('signing', [['WIF', 'not_sent'], ['BOME', a.leg ? 'not_sent' : 'awaiting_signature']])}),
  }});
  card.win.YeetSigner = {create: () => fakeWallet()};
  try {
    await card.hold(card.$('button[data-role=trade]'));
    await flush(12);
    assert.equal(card.$('.yc-h .tt').textContent, 'Didn’t go through');
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Not sent', 'Not sent']);
    assert.deepEqual(card.$$('.legs .where').map((s) => s.textContent), ['Funds still in your wallet', 'Funds still in your wallet']);
    assert.match(card.text(), /Nothing was sent\. Your funds are still in your wallet\./);
    assert.ok(!card.calls.some((c) => c.name === 'trade_status'));
  } finally { await card.close(); }
});

test('card: a buy basket says the tier and what is left today; a sell never does', async () => {
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: withExpiry(fixture('basket').result, 110_000)});
  try { assert.equal(card.$('.caps').textContent, 'Noob · $75.00 left today'); } finally { await card.close(); }
  const sell = await mount('basket', {step: 'preview', bridge: 'openai', initial: withExpiry(fixture('basket-skeet').result, 110_000)});
  try { assert.equal(sell.$('.caps'), null); } finally { await sell.close(); }
});

test('card: LIMIT_EXCEEDED shows the server sentence with the tier and the numbers', async () => {
  const card = await mount('basket', {step: 'preview', bridge: 'apps', initial: fixture('error-LIMIT_EXCEEDED').result});
  try {
    assert.equal(card.$('.msg').textContent, JSON.parse(fixture('error-LIMIT_EXCEEDED').result.content[0].text).message);
    assert.match(card.text(), /Over your limit/);
  } finally { await card.close(); }
});

test('card: a sale that is too small shows the server sentence, never the buy wording; a buy keeps the catalogue sentence', async () => {
  const sell = 'That much WIF is too small to sell right now: a sale has to bring in at least 0.5 USDC per coin. Sell 100% of it, or add to the position first.';
  const refused = (message) => ({isError: true, content: [{type: 'text', text: JSON.stringify({error: 'AMOUNT_TOO_SMALL', message, retryable: false})}], _meta: {'yeet/failure': {error: 'AMOUNT_TOO_SMALL', message}}});
  for (const bridge of ['apps', 'openai']) {
    const card = await mount('basket', {step: 'preview', bridge, initial: refused(sell)});
    try { assert.equal(card.$('.msg').textContent, sell, bridge); assert.doesNotMatch(card.text(), /3 USDC|more parts/); } finally { await card.close(); }
  }
  const buy = await mount('basket', {step: 'preview', bridge: 'apps', initial: fixture('error-AMOUNT_TOO_SMALL').result});
  try { assert.equal(buy.$('.msg').textContent, contract['x-yeet-errors'].AMOUNT_TOO_SMALL.message); } finally { await buy.close(); }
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

test('5-leg basket, inline signing fails: one hand-off to the YEET page for the whole trade', async () => {
  const wallet = fakeWallet({fail: Object.assign(Error('Frame ancestor is not allowed'), {code: 'FRAME_ANCESTOR'})});
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(FIVE, [solBasket(ALL, 1, T0 + t + 60_000)]),
    submit_trade_signature: () => { throw Error('the page submits, not the card'); },
    trade_status: (_a, t) => statusAnswer(t < 9_000 ? 'signing' : 'success', FIVE.map((s) => [s, 'SUCCESS'])),
  }, {signer: wallet});
  assert.equal((await h.run.run(ARGS)).kind, 'done');
  assert.deepEqual(h.opened, [], 'the card opens it on a tap');
  assert.deepEqual([...new Set(h.updates.filter((u) => u.step === 'page').map((u) => u.page))], [`https://chatgpt.yeet.win/sign?trade_id=${TRADE}`]);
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
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: start, tools: {
    execute_trade: () => ({structuredContent: executeAnswer(FIVE, [solBasket(ALL, 1, Date.now() + 60_000)])}),
    submit_trade_signature: () => ({structuredContent: submitAnswer('signing', FIVE.map((s) => [s, 'sent']))}),
    trade_status: () => ({structuredContent: statusAnswer('partial', [['WIF', 'SUCCESS'], ['MELANIA', 'SUCCESS'], ['TRUMP', 'REFUNDED'], ['SPX', 'SUCCESS'], ['NEARKAT', 'REFUNDED']])}),
  }});
  card.win.YeetSigner = {create: () => wallet};
  try {
    await card.hold(card.$('button[data-role=trade]'));
    await flush(12);
    assert.equal(card.$$('.legs .row').length, 5);
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Sending…', 'Sending…', 'Sending…', 'Sending…', 'Sending…']);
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

// ---- One Base transaction for the whole basket (kind evm_7702: Calibur batch + EIP-7702 authorization) ----------
const USDC = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', CALIBUR = '0x000000005c84F8Fd50b21CAC312528A64437030e';
const GAS_WALLET = '0x9f3e1b6d2c4a5e7f8091a2b3c4d5e6f708192a3b';
const AUTH0 = {contract: CALIBUR, chain_id: 8453, nonce: 0};
const word = (v) => BigInt(v).toString(16).padStart(64, '0');
const dep = (leg) => `0x4c1e8a92d6b3f5071e2c9d8a7b6f5e4d3c2b1a0${leg}`;
const fields = (list) => list.map(([name, type]) => ({name, type}));
/** A Base basket in one transaction, shaped like the spike's privyTypedData; `authorization` null once delegated. */
function baseBasket(legs, n, expiresAt, {authorization = AUTH0} = {}) {
  const sums = legs.map((leg) => ({leg, side: 'buy', asset: 'USDC', amount_raw: String(3000000 + leg), decimals: 6, to: dep(leg)}));
  const typed_data = {
    domain: {name: 'Calibur', version: '1.0.0', chainId: 8453, verifyingContract: EVM_WALLET, salt: `0x${'0'.repeat(24)}${CALIBUR.slice(2).toLowerCase()}`},
    types: {EIP712Domain: fields([['name', 'string'], ['version', 'string'], ['chainId', 'uint256'], ['verifyingContract', 'address'], ['salt', 'bytes32']]),
      SignedBatchedCall: fields([['batchedCall', 'BatchedCall'], ['nonce', 'uint256'], ['keyHash', 'bytes32'], ['executor', 'address'], ['deadline', 'uint256']]),
      BatchedCall: fields([['calls', 'Call[]'], ['revertOnFailure', 'bool']]), Call: fields([['to', 'address'], ['value', 'uint256'], ['data', 'bytes']])},
    primary_type: 'SignedBatchedCall',
    message: {batchedCall: {calls: sums.map((s) => ({to: USDC, value: '0', data: `0xa9059cbb${word(s.to)}${word(s.amount_raw)}`})), revertOnFailure: true},
      nonce: ((2n ** 130n) + 7n).toString(), keyHash: `0x${'0'.repeat(64)}`, executor: GAS_WALLET, deadline: String(Math.floor(expiresAt / 1000) + 120)},
  };
  const {leg: _l, ...summary} = sums[0];
  return {trade_id: TRADE, leg: legs[0], attempt_id: attempt(n), kind: 'evm_7702', chain: 'base', wallet: EVM_WALLET,
    payload: {type: 'calibur_batch', typed_data, authorization}, payload_sha256: attempt(`p${n}`), expires_at: iso(expiresAt), summary, legs, leg_summaries: sums};
}
const FIRST_SIGNED = (BATCH_SIG + AUTH_R.slice(2) + AUTH_S.slice(2) + '01').toLowerCase();
const rpcsOf = (w) => w.calls.filter((c) => c.body);
const THREE_B = ['WIF', 'BOME', 'PENGU'];

test('evm_7702: requests match the contract; checkBatch accepts the batch and refuses every misstatement before any call', () => {
  const at = T0 + 60_000, ok = baseBasket([0, 1], 1, at);
  assert.deepEqual(validate(contract.tools.execute_trade.outputSchema, executeAnswer(['WIF', 'BOME'], [ok])), []);
  assert.deepEqual(validate({$ref: '#/$defs/sign_request'}, baseBasket([0, 1, 2, 3, 4], 2, at, {authorization: null})), []);
  for (const signed of [FIRST_SIGNED, BATCH_SIG, 'unsupported']) assert.deepEqual(validate(contract.tools.submit_trade_signature.inputSchema, {trade_id: TRADE, leg: 0, attempt_id: attempt(1), signed}), []);
  assert.equal(FIRST_SIGNED.length, 262);
  assert.equal(wr.checkBatch(ok), true);
  assert.deepEqual(SIGNING.requestsOf([ok], TRADE), [ok]);
  const call = (r, i = 0) => r.payload.typed_data.message.batchedCall.calls[i];
  const refusals = {
    'a call that is not to USDC': (r) => { call(r).to = '0x4200000000000000000000000000000000000006'; },
    'a changed amount': (r) => { call(r, 1).data = `0xa9059cbb${word(dep(1))}${word(9000000)}`; },
    'a changed recipient': (r) => { call(r).data = `0xa9059cbb${word(GAS_WALLET)}${word(3000000)}`; },
    'a call with ETH value': (r) => { call(r).value = '1'; },
    'an extra call': (r) => { r.payload.typed_data.message.batchedCall.calls.push(call(r)); },
    'a zero executor': (r) => { r.payload.typed_data.message.executor = '0x' + '0'.repeat(40); },
    'no executor': (r) => { delete r.payload.typed_data.message.executor; },
    'no deadline': (r) => { delete r.payload.typed_data.message.deadline; },
    'a deadline before expires_at': (r) => { r.payload.typed_data.message.deadline = String(Math.floor(at / 1000) - 60); },
    'a wrong verifyingContract': (r) => { r.payload.typed_data.domain.verifyingContract = GAS_WALLET; },
    'another chain': (r) => { r.payload.typed_data.domain.chainId = 1; },
    'a non-root keyHash': (r) => { r.payload.typed_data.message.keyHash = '0x' + '1'.repeat(64); },
    'revertOnFailure false': (r) => { r.payload.typed_data.message.batchedCall.revertOnFailure = false; },
    'changed types': (r) => { r.payload.typed_data.types.Call[2].type = 'bytes32'; },
    'a non-Calibur authorization': (r) => { r.payload.authorization.contract = GAS_WALLET; },
    'an authorization on another chain': (r) => { r.payload.authorization.chain_id = 1; },
    'a summary in another asset': (r) => { r.leg_summaries[0].asset = 'WETH'; },
  };
  for (const [why, mut] of Object.entries(refusals)) {
    const r = structuredClone(ok); mut(r);
    assert.throws(() => wr.privyRpcBodies(r), (e) => e.code === 'BATCH_REFUSED', why);
  }
  // privyRpcBody stays for solana_tx / evm_tx, byte for byte, and refuses evm_7702.
  assert.throws(() => wr.privyRpcBody(ok), /privyRpcBodies/);
  const sol = solRequest(0, 1, at), evm = evmRequest(0, 2, at);
  assert.deepEqual(wr.privyRpcBodies(sol), [wr.privyRpcBody(sol)]);
  assert.equal(JSON.stringify(wr.privyRpcBodies(evm)), JSON.stringify([{method: 'eth_signTransaction', chain_type: 'ethereum', params: {transaction: {to: USDC, data: '0xa9059cbb' + '0'.repeat(128), value: '0x0', chain_id: 8453, nonce: 7, type: 2, gas_limit: '0xfde8', max_fee_per_gas: '0x77359400', max_priority_fee_per_gas: '0xf4240'}}}]));
  assert.equal(JSON.stringify(wr.privyRpcBodies(sol)), JSON.stringify([{method: 'signTransaction', chain_type: 'solana', params: {transaction: SOL_TX, encoding: 'base64'}}]));
});

test('evm_7702 not yet delegated: authorization then batch, one 262-character submit, every leg moves together', async () => {
  const wallet = fakeWallet();
  const submits = [];
  let req;
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [req = baseBasket([0, 1], 1, T0 + t + 120_000)]),
    submit_trade_signature: (a) => { submits.push(a); return submitAnswer('signing', [['WIF', 'signing'], ['BOME', 'signing']]); },
    trade_status: (() => { const seq = ['submitted', 'success']; return () => statusAnswer(seq.length > 1 ? seq.shift() : seq[0], [['WIF', 'SUCCESS'], ['BOME', 'SUCCESS']]); })(),
  }, {signer: wallet});
  assert.equal((await h.run.run(ARGS)).kind, 'done');
  const rpcs = rpcsOf(wallet);
  assert.deepEqual(rpcs.map((c) => c.walletId), ['w-evm', 'w-evm']);
  assert.deepEqual(rpcs.map((c) => c.body), [
    {method: 'eth_sign7702Authorization', chain_type: 'ethereum', params: {contract: CALIBUR, chain_id: 8453, nonce: 0}},
    {method: 'eth_signTypedData_v4', chain_type: 'ethereum', params: {typed_data: req.payload.typed_data}},
  ]);
  assert.equal(rpcs[1].body.params.typed_data, req.payload.typed_data, 'the typed data goes to the wallet unchanged');
  assert.deepEqual(submits, [{trade_id: TRADE, leg: 0, attempt_id: attempt(1), signed: FIRST_SIGNED}]);
  assert.equal(submits[0].signed.length, 262);
  assert.deepEqual(h.updates.filter((u) => u.step === 'wallet').map((u) => u.part), [null, 'authorize', 'batch']);
  assert.ok(h.updates.filter((u) => u.step === 'wallet').every((u) => u.leg === 0 && u.legs.join() === '0,1'));
  const moved = h.updates.find((u) => Object.values(u.send).includes('signing'));
  assert.deepEqual(Object.values(moved.send), ['signing', 'signing'], 'both legs in one step');
  assert.ok(!rpcs.some((c) => /send/i.test(c.body.method)), 'sign only, never send');
});

test('evm_7702 already delegated: one batch signature, a 132-character submit', async () => {
  const wallet = fakeWallet();
  const submits = [];
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(THREE_B, [baseBasket([0, 1, 2], 1, T0 + t + 120_000, {authorization: null})]),
    submit_trade_signature: (a) => { submits.push(a); return submitAnswer('signing', THREE_B.map((s) => [s, 'signing'])); },
    trade_status: () => statusAnswer('success', THREE_B.map((s) => [s, 'SUCCESS'])),
  }, {signer: wallet});
  assert.equal((await h.run.run(ARGS)).kind, 'done');
  assert.deepEqual(rpcsOf(wallet).map((c) => c.body.method), ['eth_signTypedData_v4']);
  assert.equal(submits.length, 1);
  assert.equal(submits[0].signed, BATCH_SIG.toLowerCase());
  assert.equal(submits[0].signed.length, 132);
});

test('evm_7702 refused in the card: altered typed data is never signed, a wallet answer for another authorization is never submitted', async () => {
  const altered = (_a, t) => { const r = baseBasket([0, 1], 1, T0 + t + 120_000); r.payload.typed_data.message.batchedCall.calls[1].data = `0xa9059cbb${word(GAS_WALLET)}${word(3000001)}`; return executeAnswer(['WIF', 'BOME'], [r]); };
  const wallet = fakeWallet();
  const h = harness({execute_trade: altered, submit_trade_signature: () => { throw Error('never submitted'); }, trade_status: () => { throw Error('not polled'); }}, {signer: wallet});
  assert.deepEqual(await h.run.run(ARGS).then((o) => [o.kind, o.reason]), ['failed', 'not_sent']);
  assert.equal(rpcsOf(wallet).length, 0, 'no wallet call at all');
  assert.deepEqual(Object.values(h.updates.at(-1).send), ['not_sent', 'not_sent']);
  assert.equal(h.updates.at(-1).error, 'BATCH_REFUSED');
  assert.deepEqual(h.opened, []);

  for (const echo of [{nonce: 5}, {contract: GAS_WALLET}, {chain_id: 1}, {y_parity: 2}, {r: 'nope'}]) {
    const w = fakeWallet({echo});
    const b = harness({
      execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [baseBasket([0, 1], 1, T0 + t + 120_000)]),
      submit_trade_signature: () => { throw Error('never submitted'); },
    }, {signer: w});
    assert.deepEqual(await b.run.run(ARGS).then((o) => [o.kind, o.reason]), ['failed', 'not_sent'], JSON.stringify(echo));
    assert.equal(b.updates.at(-1).error, 'ANSWER_REFUSED');
  }
});

test('evm_7702 the wallet refuses the 7702 method: one `unsupported` submit, then the per-leg requests in the answer', async () => {
  const wallet = fakeWallet({refuse7702: Object.assign(Error('Unsupported method: eth_sign7702Authorization'), {code: 'unsupported_method'})});
  const submits = [];
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [baseBasket([0, 1], 1, T0 + t + 120_000)]),
    submit_trade_signature: (a, t) => {
      submits.push(a);
      if (a.signed === 'unsupported') return submitAnswer('signing', [['WIF', 'awaiting_signature'], ['BOME', 'awaiting_signature']], {sign_requests: [evmRequest(0, 2, T0 + t + 300_000), evmRequest(1, 3, T0 + t + 300_000)]});
      return submitAnswer('signing', [['WIF', 'awaiting_gas'], ['BOME', a.leg === 1 ? 'awaiting_gas' : 'awaiting_signature']]);
    },
    trade_status: () => statusAnswer('success', [['WIF', 'SUCCESS'], ['BOME', 'SUCCESS']]),
  }, {signer: wallet});
  assert.equal((await h.run.run(ARGS)).kind, 'done');
  assert.deepEqual(submits.map((s) => [s.leg, s.attempt_id, s.signed === 'unsupported' ? 'unsupported' : s.signed.slice(0, 4)]),
    [[0, attempt(1), 'unsupported'], [0, attempt(2), '0x02'], [1, attempt(3), '0x02']]);
  assert.deepEqual(rpcsOf(wallet).map((c) => c.body.method), ['eth_sign7702Authorization', 'eth_signTransaction', 'eth_signTransaction'], 'no batch signature after the refusal');
  assert.ok(h.updates.some((u) => u.send[0] === 'awaiting_gas'));
  assert.deepEqual(h.opened, []);

  // Not a refusal of the method (a timeout, the frame): the signing page, never `unsupported`.
  for (const code of ['TIMEOUT', 'FRAME_ANCESTOR']) {
    const w = fakeWallet({refuse7702: Object.assign(Error('no answer'), {code})});
    const p = harness({
      execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [baseBasket([0, 1], 1, T0 + t + 120_000)]),
      submit_trade_signature: () => { throw Error('the page submits, not the card'); },
      trade_status: (_a, t) => statusAnswer(t < 9_000 ? 'signing' : 'success', [['WIF', 'SUCCESS'], ['BOME', 'SUCCESS']]),
    }, {signer: w});
    assert.equal((await p.run.run(ARGS)).kind, 'done', code);
    assert.ok(p.updates.some((u) => u.step === 'page'), code);
    assert.ok(!p.names().includes('submit_trade_signature'), code);
  }

  // The answer to `unsupported` carries no per-leg request: the legs read not sent, and nothing is signed.
  const w2 = fakeWallet({refuse7702: Object.assign(Error('Unsupported method'), {code: 'unsupported_method'})});
  const none = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [baseBasket([0, 1], 1, T0 + t + 120_000)]),
    submit_trade_signature: () => submitAnswer('signing', [['WIF', 'not_sent'], ['BOME', 'not_sent']]),
  }, {signer: w2});
  assert.deepEqual(await none.run.run(ARGS).then((o) => [o.kind, o.reason]), ['failed', 'not_sent']);
  assert.equal(none.calls.filter((c) => c.name === 'submit_trade_signature').length, 1);
});

test('evm_7702 SIGN_EXPIRED / AUTH_NONCE_STALE: one re-sign of the whole batch; a second expiry ends with every leg not sent', async () => {
  const wallet = fakeWallet();
  let n = 0;
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [baseBasket([0, 1], 1, T0 + t + 120_000)]),
    submit_trade_signature: (a, t) => (++n === 1
      ? submitAnswer('signing', [['WIF', 'awaiting_signature'], ['BOME', 'awaiting_signature']], {sign_requests: [baseBasket([0, 1], 2, T0 + t + 120_000)]})
      : submitAnswer('signing', [['WIF', 'signing'], ['BOME', 'signing']])),
    trade_status: () => statusAnswer('success', [['WIF', 'SUCCESS'], ['BOME', 'SUCCESS']]),
  }, {signer: wallet});
  assert.equal((await h.run.run(ARGS)).kind, 'done');
  assert.deepEqual(h.calls.filter((c) => c.name === 'submit_trade_signature').map((c) => [c.args.leg, c.args.attempt_id, c.args.signed.length]), [[0, attempt(1), 262], [0, attempt(2), 262]]);
  assert.equal(rpcsOf(wallet).length, 4);

  const twice = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [baseBasket([0, 1], 1, T0 + t + 120_000)]),
    submit_trade_signature: (a, t) => submitAnswer('signing', [['WIF', 'awaiting_signature'], ['BOME', 'awaiting_signature']], {sign_requests: [baseBasket([0, 1], 9, T0 + t + 120_000)]}),
    trade_status: () => { throw Error('not polled'); },
  });
  assert.deepEqual(await twice.run.run(ARGS).then((o) => [o.kind, o.reason]), ['failed', 'expired']);
  assert.equal(twice.calls.filter((c) => c.name === 'submit_trade_signature').length, 2, 'one re-sign, not a loop');
  assert.deepEqual(Object.values(twice.updates.at(-1).send), ['expired', 'expired']);

  // The refusal forms: execute_trade with the same code answers the trade again with a fresh batch.
  for (const error of ['SIGN_EXPIRED', 'AUTH_NONCE_STALE']) {
    let k = 0;
    const refused = harness({
      execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [baseBasket([0, 1], ++k, T0 + t + 120_000, {authorization: {...AUTH0, nonce: k - 1}})]),
      submit_trade_signature: (a) => (a.attempt_id === attempt(1) ? {error} : submitAnswer('signing', [['WIF', 'signing'], ['BOME', 'signing']])),
      trade_status: () => statusAnswer('success', [['WIF', 'SUCCESS'], ['BOME', 'SUCCESS']]),
    });
    assert.equal((await refused.run.run(ARGS)).kind, 'done', error);
    assert.deepEqual(refused.names().slice(0, 4), ['execute_trade', 'submit_trade_signature', 'execute_trade', 'submit_trade_signature'], error);
    const twiceRefused = harness({
      execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [baseBasket([0, 1], ++k, T0 + t + 120_000)]),
      submit_trade_signature: () => ({error}),
    });
    assert.deepEqual(await twiceRefused.run.run(ARGS).then((o) => [o.kind, o.reason]), ['failed', 'expired'], error);
    assert.equal(twiceRefused.calls.filter((c) => c.name === 'submit_trade_signature').length, 2, error);
  }
});

test('card: a Base basket in one transaction shows every row "Signing…" through both wallet calls, one submit, then "n of N landed"', async () => {
  const start = basketWithSigner();
  let release;
  const gate = new Promise((r) => { release = r; });
  const wallet = fakeWallet();
  const rpc = wallet.rpc.bind(wallet);
  wallet.rpc = async (id, body) => { await gate; return rpc(id, body); };
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: start, tools: {
    execute_trade: () => ({structuredContent: executeAnswer(THREE_B, [baseBasket([0, 1, 2], 1, Date.now() + 120_000)])}),
    submit_trade_signature: () => ({structuredContent: submitAnswer('signing', THREE_B.map((s) => [s, 'signing']))}),
    trade_status: () => ({structuredContent: statusAnswer('partial', [['WIF', 'SUCCESS'], ['BOME', 'SUCCESS'], ['PENGU', 'REFUNDED']])}),
  }});
  card.win.YeetSigner = {create: () => wallet};
  try {
    await card.hold(card.$('button[data-role=trade]'));
    await flush(12);
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Sending…', 'Sending…', 'Sending…']);
    release();
    await flush(16);
    assert.deepEqual(rpcsOf(wallet).map((c) => c.body.method), ['eth_sign7702Authorization', 'eth_signTypedData_v4']);
    assert.deepEqual(card.calls.map((c) => c.name), ['execute_trade', 'submit_trade_signature']);
    assert.equal(card.calls[1].args.signed, FIRST_SIGNED);
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Sending', 'Sending', 'Sending']);
    assert.match(card.$('.yc-h .meta').textContent, /^0 of 3 landed · \d+:\d\d$/);
    await card.fire(5000);
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Landed', 'Landed', 'Refunded']);
    assert.match(card.$('.yc-h .tt').textContent, /^2 of 3 landed$/);
  } finally { await card.close(); }
});

test('card: the wallet refuses 7702, the card answers `unsupported` and signs each coin; rows read "Network fee on its way"', async () => {
  const start = basketWithSigner();
  const wallet = fakeWallet({refuse7702: Object.assign(Error('Unsupported method'), {code: 'unsupported_method'})});
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: start, tools: {
    execute_trade: () => ({structuredContent: executeAnswer(THREE_B, [baseBasket([0, 1, 2], 1, Date.now() + 120_000)])}),
    submit_trade_signature: (a) => ({structuredContent: a.signed === 'unsupported'
      ? submitAnswer('signing', THREE_B.map((s) => [s, 'awaiting_signature']), {sign_requests: [0, 1, 2].map((l) => evmRequest(l, l + 2, Date.now() + 300_000))})
      : submitAnswer('signing', THREE_B.map((s, i) => [s, i <= a.leg ? 'awaiting_gas' : 'awaiting_signature']))}),
    trade_status: () => ({structuredContent: statusAnswer('signing', THREE_B.map((s) => [s, 'PENDING_DEPOSIT']))}),
  }});
  card.win.YeetSigner = {create: () => wallet};
  try {
    await card.hold(card.$('button[data-role=trade]'));
    await flush(16);
    assert.deepEqual(card.calls.map((c) => [c.name, c.args.signed === 'unsupported' ? 'unsupported' : c.args.leg ?? null]),
      [['execute_trade', null], ['submit_trade_signature', 'unsupported'], ['submit_trade_signature', 0], ['submit_trade_signature', 1], ['submit_trade_signature', 2]]);
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), ['Network fee on its way', 'Network fee on its way', 'Network fee on its way']);
  } finally { await card.close(); }
});

// ---- The ledger route: kind near_intent, one message for the whole basket, approved with the Solana key ----
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
const base58 = (bytes) => { let n = BigInt('0x' + Buffer.from(bytes).toString('hex')), out = ''; while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; } for (const b of bytes) { if (b !== 0) break; out = '1' + out; } return out; };
const LEDGER_KEY = generateKeyPairSync('ed25519');
const LEDGER_PUB = LEDGER_KEY.publicKey.export({format: 'der', type: 'spki'}).subarray(-32);
const LEDGER_WALLET = base58(LEDGER_PUB), LEDGER_ACCOUNT = LEDGER_PUB.toString('hex');
const L_USDC = 'nep141:usdc.example.near', L_WIF = 'nep141:wif.example.near', L_BOME = 'nep141:bome.example.near';
/** A ledger buy of two coins for 6 USDC, as the server states it: the message is exactly gives and receives. */
function intentRequest(n, expiresAt, change = (x) => x) {
  const deadline = iso(expiresAt + 60_000);
  const gives = [{token_id: L_USDC, amount_raw: '6000000'}], receives = [{token_id: L_WIF, min_raw: '6607065'}, {token_id: L_BOME, min_raw: '1721210595'}];
  const said = change({signer_id: LEDGER_ACCOUNT, verifying_contract: 'intents.near', deadline, nonce: 'bm9uY2U=',
    intents: [{intent: 'token_diff', diff: {[L_BOME]: '1721210595', [L_USDC]: '-6000000', [L_WIF]: '6607065'}}]});
  const message = JSON.stringify(said);
  const sums = [0, 1].map((leg) => ({leg, side: 'buy', asset: 'USDC', amount_raw: '3000000', decimals: 6, to: LEDGER_ACCOUNT}));
  const {leg: _l, ...summary} = sums[0];
  return {trade_id: TRADE, leg: 0, attempt_id: attempt(n), kind: 'near_intent', chain: 'sol', wallet: LEDGER_WALLET,
    payload: {standard: 'raw_ed25519', message, message_base64: Buffer.from(message).toString('base64'), signer_id: LEDGER_ACCOUNT, verifying_contract: 'intents.near', deadline, gives, receives},
    payload_sha256: attempt(`p${n}`), expires_at: iso(expiresAt), summary, legs: [0, 1], leg_summaries: sums};
}
const ledgerWallet = (o = {}) => fakeWallet({wallets: [{address: SOL_WALLET, id: 'w-sol', chain_type: 'solana'}, {address: LEDGER_WALLET, id: 'w-ledger', chain_type: 'solana'}], keys: {'w-ledger': LEDGER_KEY.privateKey}, ...o});

test('near_intent: the request matches the contract, the card accepts the kind, and the message check refuses every misstatement', () => {
  const now = T0 + 60_000, req = intentRequest(1, now);
  assert.deepEqual(validate({$ref: '#/$defs/sign_request'}, req), []);
  assert.deepEqual(validate(contract.tools.execute_trade.outputSchema, executeAnswer(['WIF', 'BOME'], [req])), []);
  assert.deepEqual(contract.$defs.sign_request.properties.kind.enum, ['solana_tx', 'evm_tx', 'evm_7702', 'near_intent']);
  assert.match(contract.tools.submit_trade_signature.inputSchema.properties.signed.description, /base64 of the 64-byte signature \(near_intent\)/);
  for (const [name, bad] of [['extra field', {...req.payload, more: 1}], ['another contract', {...req.payload, verifying_contract: 'other.near'}], ['no gives', {...req.payload, gives: []}],
    ['six receives', {...req.payload, receives: Array(6).fill(req.payload.receives[0])}], ['short account', {...req.payload, signer_id: 'ab'}], ['another standard', {...req.payload, standard: 'nep413'}]])
    assert.notDeepEqual(validate({$ref: '#/$defs/near_intent_payload'}, bad), [], name);
  assert.deepEqual(SIGNING.requestsOf([req], TRADE).map((r) => r.kind), ['near_intent']);
  assert.deepEqual(SIGNING.requestsOf([{...req, kind: 'near_other'}], TRADE), [], 'an unknown kind is still dropped');
  assert.equal(wr.checkIntent(req), true);
  // One wallet call: the message approval over the request's own bytes, on the Solana wallet. Never a transaction.
  assert.deepEqual(wr.privyRpcBodies(req), [{method: 'signMessage', chain_type: 'solana', params: {message: req.payload.message_base64, encoding: 'base64'}}]);
  const refused = (r, name) => assert.throws(() => wr.privyRpcBodies(r), (e) => e.code === 'BATCH_REFUSED', name);
  refused(intentRequest(1, now, (m) => ({...m, intents: [{intent: 'token_diff', diff: {...m.intents[0].diff, [L_USDC]: '-7000000'}}]})), 'gives more than stated');
  refused(intentRequest(1, now, (m) => ({...m, intents: [{intent: 'token_diff', diff: {...m.intents[0].diff, [L_WIF]: '1'}}]})), 'receives less than stated');
  refused(intentRequest(1, now, (m) => ({...m, intents: [...m.intents, {intent: 'transfer', receiver_id: 'thief.near', tokens: {[L_USDC]: '1'}}]})), 'a second intent');
  refused(intentRequest(1, now, (m) => ({...m, signer_id: 'ab'.repeat(32)})), 'another account');
  refused(intentRequest(1, now, (m) => ({...m, verifying_contract: 'other.near'})), 'another contract');
  refused({...req, payload: {...req.payload, message_base64: Buffer.from(req.payload.message + ' ').toString('base64')}}, 'bytes that are not the message');
  refused({...req, wallet: SOL_WALLET}, 'a wallet that does not own the account');
  refused({...req, leg_summaries: req.leg_summaries.map((s) => ({...s, amount_raw: '1'}))}, 'leg amounts that do not add up');
});

test('near_intent: one message approval for the whole basket, the bytes unchanged, the 64-byte signature submitted once, settles to done', async () => {
  const wallet = ledgerWallet(), submits = []; let req = null;
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [req = intentRequest(1, T0 + t + 60_000)]),
    submit_trade_signature: (a) => { submits.push(a); return submitAnswer('signing', [['WIF', 'signing'], ['BOME', 'signing']]); },
    trade_status: (() => { const seq = ['submitted', 'settling', 'success']; return () => statusAnswer(seq.length > 1 ? seq.shift() : seq[0], [['WIF', 'SUCCESS'], ['BOME', 'SUCCESS']]); })(),
  }, {signer: wallet});
  const out = await h.run.run(ARGS);
  assert.equal(out.kind, 'done');
  assert.deepEqual(h.phases(), ['preparing', 'signing', 'sending', 'done']);
  const rpcs = wallet.calls.filter((c) => c.body);
  assert.equal(rpcs.length, 1, 'one approval for both coins');
  assert.equal(rpcs[0].walletId, 'w-ledger', 'the wallet whose address equals `wallet`');
  assert.deepEqual(rpcs[0].body, {method: 'signMessage', chain_type: 'solana', params: {message: req.payload.message_base64, encoding: 'base64'}});
  assert.equal(Buffer.from(rpcs[0].body.params.message, 'base64').toString('utf8'), req.payload.message, 'the wallet is handed the message bytes, unchanged');
  assert.ok(!wallet.calls.some((c) => c.body && /transaction|send/i.test(c.body.method)), 'a message approval only: no transaction, nothing sent by the wallet');
  // Result shape: one submit for the request's anchor leg, `signed` the base64 of 64 bytes, valid for the contract.
  assert.equal(submits.length, 1);
  assert.deepEqual(Object.keys(submits[0]).sort(), ['attempt_id', 'leg', 'signed', 'trade_id']);
  assert.deepEqual([submits[0].trade_id, submits[0].leg, submits[0].attempt_id], [TRADE, 0, attempt(1)]);
  assert.match(submits[0].signed, /^[A-Za-z0-9+/]{86}==$/);
  assert.deepEqual(validate(contract.tools.submit_trade_signature.inputSchema, submits[0]), []);
  const sig = Buffer.from(submits[0].signed, 'base64');
  assert.equal(sig.length, 64);
  assert.ok(edVerify(null, Buffer.from(req.payload.message, 'utf8'), LEDGER_KEY.publicKey, sig), 'a raw ed25519 signature of the wallet key over exactly the message bytes');
  assert.deepEqual(h.updates.find((u) => u.step === 'wallet').legs, [0, 1], 'both rows move together');
  assert.deepEqual(h.names().filter((n) => n !== 'trade_status'), ['execute_trade', 'submit_trade_signature']);
});

test('near_intent: a message that is not the stated exchange is never shown to the wallet; a wrong wallet approves nothing', async () => {
  const wallet = ledgerWallet(), submits = [];
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [intentRequest(1, T0 + t + 60_000, (m) => ({...m, intents: [{intent: 'token_diff', diff: {...m.intents[0].diff, [L_USDC]: '-60000000'}}]}))]),
    submit_trade_signature: (a) => { submits.push(a); return submitAnswer('signing', []); }, trade_status: () => null,
  }, {signer: wallet});
  const out = await h.run.run(ARGS);
  assert.deepEqual([out.kind, out.reason], ['failed', 'not_sent']);
  assert.deepEqual(wallet.calls.filter((c) => c.body), [], 'no wallet call');
  assert.deepEqual(submits, []); assert.deepEqual(h.opened, [], 'and no hand-off to the page');
  assert.deepEqual(h.run.state().send, {0: 'not_sent', 1: 'not_sent'}); assert.equal(h.run.state().error, 'BATCH_REFUSED');
  const other = fakeWallet(), h2 = harness({execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [intentRequest(1, T0 + t + 60_000)]), submit_trade_signature: () => { throw Error('never'); }, trade_status: () => null}, {signer: other});
  const out2 = await h2.run.run(ARGS);
  assert.deepEqual([out2.kind, out2.reason], ['failed', 'wallet']); assert.deepEqual(other.calls.filter((c) => c.body), []);
});

test('near_intent: an answer that is not a 64-byte signature is never submitted', async () => {
  const wallet = ledgerWallet(); const rpc = wallet.rpc.bind(wallet);
  wallet.rpc = async (id, body) => { await rpc(id, body); return {method: 'signMessage', data: {signature: Buffer.alloc(40).toString('base64')}}; };
  const submits = [];
  const h = harness({execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], [intentRequest(1, T0 + t + 60_000)]), submit_trade_signature: (a) => { submits.push(a); return submitAnswer('signing', []); },
    trade_status: () => statusAnswer('failed', [['WIF', 'FAILED'], ['BOME', 'FAILED']])}, {signer: wallet});
  await h.run.run(ARGS);
  assert.deepEqual(submits, []);
});

test('card copy: no stress on tapping, the risk line stays', () => {
  const src = readFileSync(new URL('../src/yeet-card.js', import.meta.url), 'utf8') + readFileSync(new URL('../src/trade-signing.js', import.meta.url), 'utf8');
  assert.ok(!/only your tap|tap to trade|you must tap|have to tap|tap (the|a) button/i.test(src));
  assert.match(src, /Memecoins can go to zero\./);
});
