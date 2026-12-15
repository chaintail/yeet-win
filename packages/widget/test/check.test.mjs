// CoinGecko's check on the basket card, and the check card. The trade button must be the same with, without and
// with a broken check.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount, withExpiry} from './fake-host.mjs';
const coin = (over = {}) => ({symbol: 'WIF', level: 'caution', flags: [{level: 'caution', code: 'NEW_POOL', text: 'New: its oldest pool we found is 3 days old.'}], missing: ['top holders'], as_of: '2026-12-15T09:55:00Z',
  page: 'https://www.coingecko.com/en/coins/dogwifcoin', impact_pct: 0.0013, quote_gap_pct: 2.9, price_usd: '0.104113', liquidity_usd: 3050974, volume_24h_usd: 536586, pool_age_days: 3, trades_1h: {buys: 63, sells: 18, traders: 5}, trades_24h: {buys: 1060, sells: 1287, traders: 151}, top10_pct: null, holders: null, ...over});
const check = (over) => ({status: 'ready', source: 'CoinGecko', as_of: '2026-12-15T09:55:00Z', level: 'caution', coins: [coin(over)]});
async function preview(v) {
  const r = withExpiry(fixture('basket').result, 90_000);
  if (v !== undefined) r._meta['yeet/check'] = v;
  const c = await mount('basket', {initial: r, bridge: 'openai'});
  c.$('[data-role=preview]').click(); await flush(); return c;
}
const trade = (c) => { const b = c.$('[data-role=trade]') ?? c.$('.btn.yeet'); return [b.textContent, b.disabled]; };
test('the check sits above the trade button with its source, time, flags and gaps; the button does not change', async () => {
  const plain = await preview(), c = await preview(check()), s = c.$('[data-role=check]');
  assert.equal(plain.$('[data-role=check]'), null);
  assert.match(s.textContent, /Look closer/); assert.match(s.textContent, /3 days old/); assert.match(s.textContent, /Not available: top holders/);
  assert.match(s.textContent, /2\.9% worse, costs included/); assert.match(s.textContent, /Top 10 wallets hold—/);
  assert.match(c.$('[data-role=ck-source]').textContent, /Data powered by CoinGecko.*Read /);
  assert.deepEqual(trade(c), trade(plain)); assert.equal(c.calls.length, plain.calls.length);
});
test('a late, empty or broken check leaves the trade as it was', async () => {
  const plain = trade(await preview());
  for (const v of [{status: 'pending', as_of: null, coins: []}, {}, {as_of: 'x', coins: [null, 5, {symbol: 'WIF'}]}, 'no']) assert.deepEqual(trade(await preview(v)), plain);
  assert.match((await preview({status: 'pending', as_of: null, coins: []})).$('[data-role=check]').textContent, /You can still trade/);
});
test('a check that comes after the quote is asked for once and drawn; a failed ask changes nothing', async () => {
  const late = {status: 'pending', as_of: null, coins: []};
  for (const [tool, want] of [[(a) => ({structuredContent: {mode: 'quote'}, _meta: {'yeet/check': {...check(), revision: 1}}}), /Look closer/], [() => ({structuredContent: {mode: 'quote'}, _meta: {'yeet/check': {...check(), revision: 2}}}), /You can still trade/], [() => { throw Error('unknown tool'); }, /You can still trade/]]) {
    const r = withExpiry(fixture('basket').result, 90_000); r._meta['yeet/check'] = late;
    const c = await mount('basket', {initial: r, bridge: 'openai', tools: {yeet_check: tool}});
    await flush(); c.$('[data-role=preview]').click(); await flush();
    assert.deepEqual(c.calls, [{name: 'yeet_check', args: {proposal_id: r.structuredContent.proposal_id}}]);
    assert.match(c.$('[data-role=check]').textContent, want); assert.ok(!c.text().includes('YEET was updated'));
    assert.deepEqual(trade(c), trade(await preview()));
  }
});
test('names and links: text only, and only CoinGecko is linked', async () => {
  const c = await preview(check({page: 'https://evil.example/x', flags: [{level: 'high', text: '<img src=x>'}]}));
  assert.equal(c.$('[data-role=check] img'), null);
  for (const a of c.$$('[data-role=check] a')) assert.match(a.href, /^https:\/\/www\.coingecko\.com\//);
});
test('the check card: a list, a pick by the card-only address, and back', async () => {
  const mint = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
  const row = {symbol: 'Bonk', name: 'Bonk', address_hint: 'DezX…B263', price_usd: '0.0000018', change_24h_pct: -4.7, liquidity_usd: 173628, volume_24h_usd: 1e5, pool_age_days: 228, trades_24h: {buys: 1, sells: 1, traders: 1}, on_yeet: false};
  const token = {mode: 'token', source: 'CoinGecko', as_of: '2026-12-15T09:55:00Z', ...coin(), symbol: 'Bonk', name: 'Bonk', address_hint: 'DezX…B263', on_yeet: false, amount_usd: null, impacts: [{usd: 25, pct: 0.02}]};
  const c = await mount('check', {bridge: 'openai', initial: {structuredContent: {mode: 'matches', source: 'CoinGecko', as_of: '2026-12-15T09:55:00Z', query: 'bonk', exact: true, rows: [row]}, _meta: {'yeet/check': {mints: [mint]}}}, tools: {yeet_check: () => ({structuredContent: token})}});
  assert.match(c.text(), /Copies are common/); assert.match(c.text(), /1 trader in 24 h/); assert.ok(!c.text().includes(mint));
  c.$('ol button').click(); await flush();
  assert.deepEqual(c.calls, [{name: 'yeet_check', args: {query: mint}}]); assert.match(c.text(), /Not on YEET/);
  c.$('.ckc-b').click(); assert.match(c.text(), /Which one/);
});
