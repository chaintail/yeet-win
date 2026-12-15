// CoinGecko's check on the basket card, and the check card. The trade button must be the same with, without and
// with a broken check.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount as mountCard, withExpiry} from './fake-host.mjs';
import {CHECK_LOOKS, checkCardHtml} from '../index.mjs';
let look = CHECK_LOOKS[0];
const mount = (view, o) => mountCard(view, view === 'check' ? {...o, html: checkCardHtml({look})} : o);
const coin = (over = {}) => ({symbol: 'WIF', level: 'caution', flags: [{level: 'caution', code: 'NEW_POOL', text: 'New: its oldest pool we found is 3 days old.'}], missing: ['top holders'], as_of: '2026-12-15T09:55:00Z',
  page: 'https://www.coingecko.com/en/coins/dogwifcoin', quote_gap_pct: 2.9, price_usd: '0.104113', liquidity_usd: 3050974, volume_24h_usd: 536586, pool_age_days: 3, trades_1h: {buys: 63, sells: 18, traders: 5}, trades_24h: {buys: 1060, sells: 1287, traders: 151}, top10_pct: null, holders: null, ...over});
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
  assert.doesNotMatch(s.textContent, /est\./); assert.match(s.textContent, /2\.9% worse, costs included/); assert.match(s.textContent, /Top 10 wallets hold—/);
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
/** A test of the check card, once for each look. */
const both = (name, run) => { for (const l of CHECK_LOOKS) test(`${name} (${l})`, () => { look = l; return run(); }); };
const FAKE = '44NtssE4miUssr6vdEi4Te75X19SUrS5amAd8pPLfWoT', LISTED = 'XsueG8BtpquVJX9LVLLEGuViXUungE6WmK5YZ3p3bd1', BOME = 'ukHH6c7mMyiWCf1b9pnWe25TSpkDDt3H5pQZgZ74J82';
const row = (id, level, question, answer, details = []) => ({id, level, question, answer, details});
const verdict = (over = {}) => ({mode: 'token', source: 'CoinGecko', as_of: '2026-12-15T12:10:00Z', checked_at: '2026-12-15T12:10:01Z', symbol: 'CRCLX', name: 'Circle xStock', address_hint: '44Nt…fWoT', on_yeet: false, page: null, level: 'high',
  status: 'Copycat', headline: 'That’s not Circle xStock. Nice costume, though.', summary: 'It calls itself Circle xStock.', flags: [], missing: [], price_usd: null, change_24h_pct: 0,
  identity: {state: 'copy', real: {symbol: 'CRCLX', name: 'Circle xStock', address_hint: 'Xsue…3bd1', on_yeet: false, yeet_symbol: null}, stock: true}, exit: {kind: 'both', spent_usd: 100, back_usd: 1.44, as_of: '2026-12-15T12:10:01Z'},
  top_holders: [{pct: 96.1, label: null, address_hint: 'GpMZ…xFbL'}], copies: [], rows: [row('real', 'high', 'Is it the real one?', 'No. The real Circle xStock lives elsewhere'), row('exit', 'high', 'Can you sell it again?', 'Put in $100, get back $1.44'), row('holders', 'high', 'Who holds it?', 'One wallet holds 96%', ['6 wallets in all.'])], ...over});
const open = (over, meta) => mount('check', {bridge: 'openai', initial: {structuredContent: verdict(over), _meta: {'yeet/check': meta}}});
both('Yeet Check, a copy: one verdict, what $100 gets back, both addresses, and no buy button', async () => {
  const c = await open({}, {address: FAKE, real: LISTED, copies: []});
  assert.match(c.$('[data-role=status]').textContent, /Copycat/); assert.match(c.$('h1').textContent, /That’s not Circle xStock/);
  assert.match(c.$('[data-role=exit]').textContent, /\$100 in \$1\.44 back/); assert.ok(c.$('[data-role=exit]').classList.contains('high'));
  assert.equal(c.$('.yk-t code').textContent, FAKE); assert.match(c.$('[data-row=real]').textContent, new RegExp(LISTED));
  assert.match(c.$('[data-row=holders]').textContent, /GpMZ…xFbL.*96%/); assert.equal(c.$('[data-role=check-yeet]'), null); assert.match(c.text(), /YEET doesn’t sell this one/);
  assert.match(c.$('[data-role=ck-source]').textContent, /Data powered by CoinGecko/);
});
both('Yeet Check, on to the trade: the button asks the chat for a basket once; a bad verdict never takes it away', async () => {
  const real = {identity: {state: 'listed', real: null, stock: false}, symbol: 'WIF', on_yeet: true};
  for (const [over, label, say] of [[{...real, level: 'clear'}, 'YEET WIF', 'YEET WIF'], [{...real, level: 'high'}, 'YEET WIF anyway', 'YEET WIF'],
    [{identity: {state: 'copy', real: {symbol: 'BOME', name: 'BOOK OF MEME', on_yeet: true, yeet_symbol: 'BOME'}}}, 'YEET the real BOME', 'YEET BOME']]) {
    const c = await open(over, {address: FAKE, real: BOME}), b = c.$('[data-role=check-yeet]');
    assert.equal(b.textContent, label); assert.equal(b.disabled, false); b.click(); await flush();
    assert.deepEqual(c.outbound.filter((o) => o.via === 'sendFollowUpMessage').map((o) => o.msg), [{prompt: say}]);
    assert.equal(c.$('[data-role=check-yeet]'), null); assert.match(c.text(), /Your basket is coming up/); assert.equal(c.calls.length, 0);
  }
});
both('Yeet Check, text only: a token’s name is never markup, and a broken address is not shown', async () => {
  const c = await open({name: '<img src=x>', symbol: '<b>x</b>', on_yeet: true, identity: {state: 'listed'}, rows: [row('real', 'nope', '<i>q</i>', '<i>a</i>', ['<script>1</script>'])]}, {address: 'not an address'});
  assert.equal(c.$('.yk img, .yk i, .yk script'), c.$('.yk-x i')); assert.equal(c.$('.yk-t code'), null); assert.equal(c.$('[data-role=check-yeet]'), null);
});
both('Yeet Check, other answers: no coin yet, a wallet, another network, CoinGecko silent', async () => {
  for (const [v, want] of [[{mode: 'which'}, /Which coin/], [{mode: 'not_found', reason: 'wallet'}, /a wallet, not a coin/], [{mode: 'not_found', reason: 'other_chain'}, /Solana/], [{mode: 'not_found'}, /Never heard of it/], [{mode: 'unavailable'}, /Trading on YEET is not affected/]]) {
    const c = await mount('check', {bridge: 'openai', initial: {structuredContent: {source: 'CoinGecko', as_of: null, ...v}}}); assert.match(c.text(), want);
  }
});
both('the check card: a list, a pick by the card-only address, and back', async () => {
  const mint = 'DezXAZ8z7PnrnRJjz3wXBoRgixCa6xjnB7YaB1pPB263';
  const row = {symbol: 'Bonk', name: 'Bonk', address_hint: 'DezX…B263', price_usd: '0.0000018', change_24h_pct: -4.7, liquidity_usd: 173628, volume_24h_usd: 1e5, pool_age_days: 228, trades_24h: {buys: 1, sells: 1, traders: 1}, on_yeet: false};
  const token = verdict({symbol: 'Bonk', name: 'Bonk', identity: {state: 'unlisted', real: null}});
  const c = await mount('check', {bridge: 'openai', initial: {structuredContent: {mode: 'matches', source: 'CoinGecko', as_of: '2026-12-15T09:55:00Z', query: 'bonk', exact: true, rows: [row]}, _meta: {'yeet/check': {mints: [mint]}}}, tools: {yeet_check: () => ({structuredContent: token})}});
  assert.match(c.text(), /Copies are common/); assert.match(c.text(), /1 trader in 24 h/); assert.ok(!c.text().includes(mint));
  c.$('ol button').click(); await flush();
  assert.deepEqual(c.calls, [{name: 'yeet_check', args: {query: mint}}]); assert.match(c.text(), /Not on YEET’s menu/);
  c.$('[data-role=back]').click(); assert.match(c.text(), /Which one/);
});
both('Yeet Check, one tap: the rest is folded, and opening it once shows every check, the full address and the sources', async () => {
  const c = await open({summary: 'It calls itself Circle xStock. 5 more things to look at below.'}, {address: FAKE, real: LISTED}), d = c.$('[data-role=checks]');
  assert.equal(c.$$('details').length, 1); assert.equal(d.open, false); assert.match(d.querySelector('summary').textContent, /See all checks 5 more things to look at/);
  assert.equal(c.$('.yk-p').textContent, 'It calls itself Circle xStock.');
  for (const id of ['real', 'exit', 'holders', 'sources']) assert.ok(d.querySelector(`[data-row=${id}]`));
  assert.equal(d.querySelector('.yk-t code').textContent, FAKE);
  for (const s of ['[data-role=status]', 'h1', '[data-role=exit]', '[data-role=ck-source]']) assert.equal(c.$(s).closest('details'), null);
});
both('Yeet Check, no double number: a headline that is the exit itself is kept for screen readers only', async () => {
  const c = await open({headline: 'Put in $100, get back $1.44.'}, {address: FAKE});
  assert.equal(c.$('h1').className, 'sr'); assert.match(c.$('[data-role=exit]').textContent, /\$1\.44 back/);
});
both('Yeet Check, gaps: no test sale shows no number, and a notice is named before it is opened', async () => {
  const c = await open({exit: null, level: 'unknown', rows: [row('notice', 'caution', 'CoinGecko’s notice', 'Read this one first', ['Drained.'])]}, {address: FAKE});
  assert.equal(c.$('[data-role=exit]'), null); assert.match(c.$('summary').textContent, /CoinGecko’s note and all checks/); assert.match(c.$('[data-row=notice]').textContent, /Drained\./);
});
