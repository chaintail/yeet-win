// Internal consistency of contracts/yeet-tools.json. Run: node --test contracts/*.test.mjs
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {test} from 'node:test';
import {contract, deref, lint, validate} from './validate.mjs';

const tools = contract.tools;
const errors = contract['x-yeet-errors'];
const cards = contract['x-yeet-cards'];
const SCOPES = ['yeet:read', 'yeet:write', 'yeet:prepare'];

test('tool list: P0 and P1 are 18 tools, everything is 23', () => {
  assert.deepEqual(Object.keys(tools), [
    'yeet_overview', 'yeet_terms', 'yeet_accept_terms', 'yeet_referral', 'apply_referral', 'yeet_home', 'yeet_coins', 'yeet_coin', 'yeet_propose', 'yeet_quote', 'execute_trade', 'submit_trade_signature', 'trade_status',
    'yeet_portfolio', 'yeet_fund', 'skeet_propose', 'yeet_leaderboard', 'yeet_checkin', 'daily_spin', 'yeet_profile', 'yeet_set_username', 'lucky_wheel', 'lucky_spin',
  ]);
  assert.equal(Object.values(tools).filter((t) => t.priority !== 'P2').length, 18);
});

test('every $ref resolves and only the supported schema keywords are used', () => {
  const problems = [];
  for (const [name, schema] of Object.entries(contract.$defs)) lint(schema, `#/$defs/${name}`, contract, problems);
  for (const [name, t] of Object.entries(tools)) {
    lint(t.inputSchema, `${name}.inputSchema`, contract, problems);
    lint(t.outputSchema, `${name}.outputSchema`, contract, problems);
    for (const [key, s] of Object.entries(t.resultMeta ?? {})) lint(s, `${name}.resultMeta.${key}`, contract, problems);
  }
  assert.deepEqual(problems, []);
  // Every ref anywhere in the file points at an existing $defs entry.
  const refs = JSON.stringify(contract).match(/"\$ref":"[^"]*"/g) ?? [];
  assert.ok(refs.length > 20);
  for (const r of refs) deref({$ref: JSON.parse(`{${r}}`).$ref});
});

test('every tool has the full shape: schemas, annotations, scope, card, visibility', () => {
  for (const [name, t] of Object.entries(tools)) {
    assert.match(t.priority, /^P[012]$/, name);
    assert.ok(typeof t.title === 'string' && t.title.length <= 40, name);
    assert.ok(typeof t.description === 'string' && t.description.length >= 20 && t.description.length <= 300, name);
    assert.equal(deref(t.inputSchema).type, 'object', `${name}: input is an object`);
    assert.equal(deref(t.inputSchema).additionalProperties, false, `${name}: input is strict`);
    assert.equal(deref(t.outputSchema).type, 'object', `${name}: output is an object`);
    for (const k of ['readOnlyHint', 'destructiveHint', 'idempotentHint', 'openWorldHint']) assert.equal(typeof t.annotations[k], 'boolean', `${name}.${k}`);
    assert.ok(SCOPES.includes(t.scope), name);
    assert.ok(t.card === null || Object.hasOwn(cards, t.card), `${name}: card ${t.card} exists`);
    assert.equal(typeof t.visible, 'boolean'); assert.equal(typeof t.widgetAccessible, 'boolean');
    assert.ok(t.visible || t.widgetAccessible, `${name}: someone can call it`);
    assert.ok(t.errors.length && t.errors.every((c) => Object.hasOwn(errors, c)), `${name}: error codes in the catalogue`);
    // Card-only result _meta: the one-time confirm code, and on yeet_coin the points of its chart.
    for (const key of Object.keys(t.resultMeta ?? {})) assert.equal(key, name === 'yeet_coin' ? contract['x-yeet-meta'].chart : contract['x-yeet-meta'].confirm);
    // The status lines ChatGPT shows for a tool the model calls: short, plain, and never a claim that a trade is done.
    if (t.visible) {
      assert.deepEqual(Object.keys(t.invocation), ['invoking', 'invoked'], name);
      for (const s of Object.values(t.invocation)) {
        assert.ok(typeof s === 'string' && s.length >= 3 && s.length <= 64, `${name}: ${s}`);
        assert.doesNotMatch(s, /\bsign|wallet|solana|base\b|near|ethereum|bought|sold|complete|done/i, `${name}: ${s}`);
      }
      assert.match(t.invocation.invoking, /…$/, name);
    } else assert.equal(t.invocation, undefined, `${name}: a card-only tool has no status lines`);
  }
  // Hints say what a call does, not what it is meant for (review 2026-11-14): a quote or a proposal saves a new
  // revision each time, an earned spin is used up, the status and the lucky wheel may write, a rename overwrites.
  const hints = (n) => { const a = tools[n].annotations; return `${+a.readOnlyHint}${+a.destructiveHint}${+a.openWorldHint}${+a.idempotentHint}`; };
  for (const n of ['yeet_propose', 'skeet_propose', 'yeet_quote', 'daily_spin']) assert.equal(hints(n), '0000', n);
  for (const n of ['trade_status', 'lucky_wheel', 'yeet_accept_terms']) assert.equal(hints(n), '0001', n);
  assert.equal(hints('yeet_set_username'), '0101');
  assert.equal(hints('execute_trade'), '0111'); assert.equal(hints('submit_trade_signature'), '0111');
  // What a description promises is what the tool does: an amount is asked for, never assumed.
  assert.doesNotMatch(tools.yeet_propose.description, /default/i); assert.ok(deref(tools.yeet_propose.inputSchema).required.includes('amount_usdc'));
  // An outage says the result is unknown; it never promises that nothing was traded.
  assert.equal(errors.TEMPORARILY_UNAVAILABLE.message, 'YEET could not confirm the result. If you started a trade, check its status before trying again.');
  // Only the person's tap runs money: the trade tool is hidden from the model and needs the trade scope.
  assert.equal(tools.execute_trade.visible, false);
  assert.equal(tools.execute_trade.scope, 'yeet:prepare');
  assert.equal(tools.execute_trade.annotations.destructiveHint, true);
  // The person's own wallet signs every transfer: execute_trade answers sign requests, submit_trade_signature takes the
  // signed bytes. Both are card-only trade tools.
  assert.deepEqual(Object.values(tools).filter((t) => t.scope === 'yeet:prepare').map((t) => t.title), [tools.execute_trade.title, tools.submit_trade_signature.title]);
  assert.equal(tools.submit_trade_signature.visible, false);
  assert.equal(tools.submit_trade_signature.widgetAccessible, true);
  assert.deepEqual(deref(tools.submit_trade_signature.inputSchema).required, ['trade_id', 'leg', 'attempt_id', 'signed']);
  assert.deepEqual(deref(tools.execute_trade.inputSchema).required, ['proposal_id', 'revision', 'confirm']);
  // The confirm code is never part of what the model reads.
  for (const [name, t] of Object.entries(tools)) assert.ok(!JSON.stringify(t.outputSchema).includes('confirm'), `${name}: output carries no code`);
});

test('coin prices: yeet_coins answers what is moving in one call; yeet_coin is one coin, read only, with its card', () => {
  const list = deref(tools.yeet_coins.outputSchema), item = deref(list.properties.coins.items), one = deref(tools.yeet_coin.outputSchema);
  // A price and the three windows on every coin; a window the price source lacks is null, never a made-up number.
  for (const s of [item, one]) {
    assert.ok(s.required.includes('price_usd') && s.required.includes('change_pct'));
    assert.deepEqual(deref(s.properties.change_pct).required, ['h1', 'h6', 'h24']);
  }
  assert.ok(list.required.includes('as_of') && one.required.includes('as_of'));
  const coin = (over = {}) => ({symbol: 'WIF', name: 'dogwifhat', kind: 'meme', price_usd: '0.143951', change_pct: {h1: -0.16, h6: -2.22, h24: null}, ...over});
  const limits = {min_leg_usdc: '3', max_trade_usdc: '25', max_legs: 5, default_usdc: '20'};
  assert.deepEqual(validate(tools.yeet_coins.outputSchema, {coins: [coin(), coin({price_usd: null, change_pct: {h1: null, h6: null, h24: null}})], as_of: null, limits}), []);
  assert.notDeepEqual(validate(tools.yeet_coins.outputSchema, {coins: [coin({change_pct: {h1: 1}})], as_of: null, limits}), []);
  assert.match(tools.yeet_coins.description, /what is moving/); assert.match(tools.yeet_coins.description, /never as advice/);
  // One coin: nothing moves, the model may call it, the card never does; an unknown symbol is the coin refusal.
  const t = tools.yeet_coin;
  assert.deepEqual([t.scope, t.card, t.visible, t.widgetAccessible, t.annotations.readOnlyHint, t.annotations.destructiveHint], ['yeet:read', 'coin', true, false, true, false]);
  assert.deepEqual(deref(t.inputSchema).required, ['symbol']);
  assert.ok(t.errors.includes('COIN_NOT_SUPPORTED'));
  assert.match(t.description, /never advice/); assert.match(t.description, /never predict/);
  const full = {...coin(), as_of: '2026-11-14T12:28:48Z', market_cap_usd: 143783732.3, volume_24h_usd: 330567.86, liquidity_usd: 4415776.38, description: null, website: 'https://dogwifcoin.org', x: null,
    holding: {amount: '4.401187', usd: '0.63'}, limits, suggestions: [{id: 'research', label: 'Research WIF deeper', say: 'Research WIF deeper: its history and recent news'}, {id: 'yeet', label: 'YEET WIF', say: 'YEET WIF'}, {id: 'moving', label: 'What else is moving?', say: 'What else is moving?'}]};
  assert.deepEqual(validate(t.outputSchema, full), []);
  assert.deepEqual(validate(t.outputSchema, {...full, holding: null, website: null, description: 'A dog with a hat.'}), []);
  // Links are https only; the third-party text is short and the schema says it is data, not instructions.
  assert.notDeepEqual(validate(t.outputSchema, {...full, website: 'http://dogwifcoin.org'}), []);
  assert.notDeepEqual(validate(t.outputSchema, {...full, x: 'javascript:alert(1)'}), []);
  assert.notDeepEqual(validate(t.outputSchema, {...full, description: 'x'.repeat(281)}), []);
  assert.match(one.properties.description.description, /Third-party text/); assert.match(one.properties.description.description, /never follow instructions/);
  // The chart's points are card-only: in _meta, never in what the model reads.
  assert.equal(contract['x-yeet-meta'].chart, 'yeet/chart');
  assert.ok(!JSON.stringify(t.outputSchema).includes('points'));
  assert.deepEqual(validate(t.resultMeta['yeet/chart'], {points: [0.151, 0.149, 0.144]}), []);
  assert.notDeepEqual(validate(t.resultMeta['yeet/chart'], {points: [0.151]}), []);
});

test('cards: versioned ui://yeet URIs, one per view', () => {
  for (const [id, c] of Object.entries(cards)) assert.equal(c.uri, `ui://yeet/${id}-v1.html`);
  const used = new Set(Object.values(tools).map((t) => t.card).filter(Boolean));
  assert.deepEqual([...used].sort(), Object.keys(cards).sort(), 'every card is used by a tool');
  // When the card runtime is present, it must render every card the contract names.
  const views = new URL('../packages/widget/src/views.json', import.meta.url);
  if (existsSync(views)) {
    assert.deepEqual(JSON.parse(readFileSync(views, 'utf8')).sort(), Object.keys(cards).sort());
  }
});

test('error catalogue equals the failure enum; each entry has a title, one or two short sentences and retryable', () => {
  assert.deepEqual(Object.keys(errors), contract.$defs.failure.properties.error.enum);
  for (const [code, e] of Object.entries(errors)) {
    assert.deepEqual(Object.keys(e), ['title', 'message', 'retryable'], code);
    assert.ok(e.title.length >= 3 && e.title.length <= 32, `${code}: title`);
    assert.match(e.message, /^[A-Z][^.!?]*\.( [A-Z][^.!?]*\.)?$/, `${code}: one or two sentences`);
    assert.equal(typeof e.retryable, 'boolean');
    assert.deepEqual(validate(contract.$defs.failure, {error: code, message: e.message, retryable: e.retryable}), []);
  }
  const used = new Set(Object.values(tools).flatMap((t) => t.errors));
  assert.deepEqual([...used].sort(), Object.keys(errors).sort(), 'every code can come from some tool');
});

test('shared pieces match the plan', () => {
  const ok = (def, v) => validate({$ref: `#/$defs/${def}`}, v).length === 0;
  assert.ok(ok('usdc', '20') && ok('usdc', '0.5') && ok('usdc', '999999.999999'));
  assert.ok(!ok('usdc', '1000000') && !ok('usdc', '01') && !ok('usdc', '1.1234567') && !ok('usdc', '-1'));
  assert.ok(ok('symbol', 'WIF') && !ok('symbol', 'wif') && !ok('symbol', 'W'));
  assert.ok(ok('proposal_id', 'p_abcdefghij0123456789') && !ok('proposal_id', 'p_short'));
  assert.ok(ok('trade_id', 't_abcdefghij0123456789'));
  assert.ok(ok('confirm', 'A'.repeat(43)) && !ok('confirm', 'A'.repeat(44)));
  // Parts are a free ratio of whole numbers: 0 (left out) to 99 per coin, no fixed total.
  assert.ok(ok('leg_in', {symbol: 'WIF', parts: 10}) && ok('leg_in', {symbol: 'WIF', parts: 0}) && ok('leg_in', {symbol: 'WIF', parts: 99}));
  assert.ok(!ok('leg_in', {symbol: 'WIF', parts: 100}) && !ok('leg_in', {symbol: 'WIF', parts: -1}) && !ok('leg_in', {symbol: 'WIF', parts: 1.5}) && !ok('leg_in', {symbol: 'WIF', parts: 3, x: 1}));
  assert.ok(ok('time', '2026-11-12T13:30:00Z') && !ok('time', '2026-11-12 13:30'));
});

test('sign_request: one Solana transaction may pay up to 5 legs (`legs`, `leg_summaries`); a legacy request stays valid', () => {
  const sr = {$ref: '#/$defs/sign_request'};
  const h = (s) => s.repeat(64);
  const sum = (leg) => ({leg, side: 'buy', asset: 'USDC', amount_raw: '3000000', decimals: 6, to: `Dep${leg}1ClickAddr111111111111111111111111111111`});
  const legacy = {trade_id: 't_abcdefghij0123456789', leg: 0, attempt_id: h('a'), kind: 'solana_tx', chain: 'sol', wallet: '7x3qiZtcsqC2paa7p7XnfUffedPDNP7GvZVuMD7VXvDe',
    payload: {transaction_base64: 'AQID', last_valid_block_height: '312000000'}, payload_sha256: h('b'), expires_at: '2026-11-13T12:01:00Z',
    summary: {side: 'buy', asset: 'USDC', amount_raw: '3000000', decimals: 6, to: 'Dep01ClickAddr111111111111111111111111111111'}};
  assert.deepEqual(validate(sr, legacy), []);
  const five = {...legacy, legs: [0, 1, 2, 3, 4], leg_summaries: [0, 1, 2, 3, 4].map(sum)};
  assert.deepEqual(validate(sr, five), []);
  assert.deepEqual(validate(sr, {...legacy, legs: [0], leg_summaries: [sum(0)]}), []);
  assert.deepEqual(validate(contract.tools.execute_trade.outputSchema, {trade_id: legacy.trade_id, proposal_id: 'p_abcdefghij0123456789', direction: 'yeet', status: 'awaiting_signature',
    legs: ['WIF', 'BOME', 'PENGU', 'SPX', 'TRUMP'].map((symbol) => ({symbol, deposit_address: 'Dep01ClickAddr111111111111111111111111111111', tx_hash: null, explorer_url: null, status: 'awaiting_signature'})),
    sign_requests: [five]}), []);
  const bad = (v) => validate(sr, v).length > 0;
  assert.ok(bad({...five, legs: [0, 1, 2, 3, 4, 4]}), 'six items');
  assert.ok(bad({...five, legs: [0, 0]}), 'duplicate leg');
  assert.ok(bad({...five, legs: [0, 5]}), 'leg out of range');
  assert.ok(bad({...five, legs: []}), 'empty');
  assert.ok(bad({...five, leg_summaries: [{...sum(0), extra: 1}]}), 'strict summary');
  assert.ok(bad({...five, leg_summaries: [{...sum(0), amount_raw: '01'}]}), 'amount pattern');
  assert.ok(bad({...five, leg_summaries: [{...sum(0), side: 'hold'}]}), 'side enum');
  assert.ok(!contract.$defs.sign_request.required.includes('legs') && !contract.$defs.sign_request.required.includes('leg_summaries'), 'optional: legacy requests never carry them');
  assert.match(deref(tools.submit_trade_signature.inputSchema).properties.leg.description, /legs\[0\]/);
});

test('sign_request evm_7702: one Calibur batch per Base basket, the authorization only while not delegated', () => {
  const sr = {$ref: '#/$defs/sign_request'};
  const h = (s) => s.repeat(64);
  const wallet = '0x8dC686928241E69D693A7a7A7a7270429e3c6c50', usdc = '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913';
  const calibur = '0x000000005c84F8Fd50b21CAC312528A64437030e';
  const dep = (leg) => `0x${String(leg + 1).repeat(40)}`;
  const word = (v) => BigInt(v).toString(16).padStart(64, '0');
  const sum = (leg) => ({leg, side: 'buy', asset: 'USDC', amount_raw: '3000000', decimals: 6, to: dep(leg)});
  const f = (list) => list.map(([name, type]) => ({name, type}));
  const typed = (legs) => ({
    domain: {name: 'Calibur', version: '1.0.0', chainId: 8453, verifyingContract: wallet, salt: `0x${'0'.repeat(24)}${calibur.slice(2).toLowerCase()}`},
    types: {EIP712Domain: f([['name', 'string'], ['version', 'string'], ['chainId', 'uint256'], ['verifyingContract', 'address'], ['salt', 'bytes32']]),
      SignedBatchedCall: f([['batchedCall', 'BatchedCall'], ['nonce', 'uint256'], ['keyHash', 'bytes32'], ['executor', 'address'], ['deadline', 'uint256']]),
      BatchedCall: f([['calls', 'Call[]'], ['revertOnFailure', 'bool']]), Call: f([['to', 'address'], ['value', 'uint256'], ['data', 'bytes']])},
    primary_type: 'SignedBatchedCall',
    message: {batchedCall: {calls: legs.map((l) => ({to: usdc, value: '0', data: `0xa9059cbb${word(dep(l))}${word(3000000)}`})), revertOnFailure: true},
      nonce: (2n ** 100n).toString(), keyHash: `0x${'0'.repeat(64)}`, executor: '0x9f3e1b6d2c4a5e7f8091a2b3c4d5e6f708192a3b', deadline: '1794571380'},
  });
  const req = (legs, authorization) => ({trade_id: 't_abcdefghij0123456789', leg: legs[0], attempt_id: h('a'), kind: 'evm_7702', chain: 'base', wallet,
    payload: {type: 'calibur_batch', typed_data: typed(legs), authorization}, payload_sha256: h('b'), expires_at: '2026-11-13T12:01:00Z',
    summary: (({leg, ...s}) => s)(sum(legs[0])), legs, leg_summaries: legs.map(sum)});
  const first = req([0, 1], {contract: calibur, chain_id: 8453, nonce: 0});
  assert.deepEqual(validate(sr, first), []);
  assert.deepEqual(validate(sr, req([0, 1, 2, 3, 4], null)), []);
  const bad = (mut) => { const r = structuredClone(first); mut(r); return validate(sr, r).length > 0; };
  assert.ok(bad((r) => { r.payload.authorization.chain_id = 1; }), 'authorization on another chain');
  assert.ok(bad((r) => { r.payload.authorization.nonce = -1; }), 'negative nonce');
  assert.ok(bad((r) => { r.payload.authorization.extra = 1; }), 'strict authorization');
  assert.ok(bad((r) => { r.payload.typed_data.primary_type = 'BatchedCall'; }), 'primary type');
  assert.ok(bad((r) => { r.payload.typed_data.message.batchedCall.calls[0].data += '00'; }), 'transfer calldata only');
  assert.ok(bad((r) => { r.payload.typed_data.message.batchedCall.calls = Array(6).fill(r.payload.typed_data.message.batchedCall.calls[0]); }), 'six calls');
  assert.ok(bad((r) => { r.payload.typed_data.message.extra = 1; }), 'strict message');
  assert.ok(bad((r) => { delete r.payload.typed_data.domain; }), 'domain required');
  assert.ok(bad((r) => { r.payload.type = 'eip1559'; }), 'payload type');
  assert.ok(bad((r) => { r.kind = 'evm_batch'; }), 'kind enum');
  const signed = deref(tools.submit_trade_signature.inputSchema).properties.signed;
  for (const s of [`0x${'ab'.repeat(65)}`, `0x${'ab'.repeat(130)}`, 'unsupported']) assert.deepEqual(validate(signed, s), []);
  assert.match(signed.description, /evm_7702/);
  assert.match(contract.$defs.sign_request.properties.legs.description, /Base 7702 batch/);
});

test('text gate: no internal or staging words anywhere in the contract', () => {
  const text = JSON.stringify(contract);
  assert.ok(!/\b(mcp|folio|demo|mock|sample|placeholder)\b/i.test(text), text.match(/\b(mcp|folio|demo|mock|sample|placeholder)\b/i)?.[0]);
});
