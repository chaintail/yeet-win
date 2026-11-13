// Internal consistency of contracts/yeet-tools.json. Run: node --test contracts/*.test.mjs
import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {test} from 'node:test';
import {contract, deref, lint, validate} from './validate.mjs';

const tools = contract.tools;
const errors = contract['x-yeet-errors'];
const cards = contract['x-yeet-cards'];
const SCOPES = ['yeet:read', 'yeet:write', 'yeet:trade'];

test('tool list: P0 and P1 are 9 tools, everything is 14', () => {
  assert.deepEqual(Object.keys(tools), [
    'yeet_home', 'yeet_coins', 'yeet_propose', 'yeet_quote', 'execute_trade', 'submit_trade_signature', 'trade_status',
    'yeet_portfolio', 'skeet_propose', 'yeet_leaderboard', 'daily_spin', 'yeet_set_username', 'lucky_wheel', 'lucky_spin',
  ]);
  assert.equal(Object.values(tools).filter((t) => t.priority !== 'P2').length, 9);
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
    for (const key of Object.keys(t.resultMeta ?? {})) assert.equal(key, contract['x-yeet-meta'].confirm);
  }
  // Only the person's tap runs money: the trade tool is hidden from the model and needs the trade scope.
  assert.equal(tools.execute_trade.visible, false);
  assert.equal(tools.execute_trade.scope, 'yeet:trade');
  assert.equal(tools.execute_trade.annotations.destructiveHint, true);
  // The person's own wallet signs every transfer: execute_trade answers sign requests, submit_trade_signature takes the
  // signed bytes. Both are card-only trade tools.
  assert.deepEqual(Object.values(tools).filter((t) => t.scope === 'yeet:trade').map((t) => t.title), [tools.execute_trade.title, tools.submit_trade_signature.title]);
  assert.equal(tools.submit_trade_signature.visible, false);
  assert.equal(tools.submit_trade_signature.widgetAccessible, true);
  assert.deepEqual(deref(tools.submit_trade_signature.inputSchema).required, ['trade_id', 'leg', 'attempt_id', 'signed']);
  assert.deepEqual(deref(tools.execute_trade.inputSchema).required, ['proposal_id', 'revision', 'confirm']);
  // The confirm code is never part of what the model reads.
  for (const [name, t] of Object.entries(tools)) assert.ok(!JSON.stringify(t.outputSchema).includes('confirm'), `${name}: output carries no code`);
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
  assert.ok(!contract.$defs.sign_request.required.includes('legs') && !contract.$defs.sign_request.required.includes('leg_summaries'), 'optional: Base requests never carry them');
  assert.match(deref(tools.submit_trade_signature.inputSchema).properties.leg.description, /legs\[0\]/);
});

test('text gate: no internal or staging words anywhere in the contract', () => {
  const text = JSON.stringify(contract);
  assert.ok(!/\b(mcp|folio|demo|mock|sample|placeholder)\b/i.test(text), text.match(/\b(mcp|folio|demo|mock|sample|placeholder)\b/i)?.[0]);
});
