// The coin card (yeet_coin): one coin. Logo, ticker and name, the price, a chart of the last 24 hours from card-only
// _meta, the change over 1 hour, 6 hours and 24 hours, what the person holds, and one button that asks the chat for a
// basket. Nothing on it moves money, and what the coin's project says about itself is the chat's to tell, never drawn.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount} from './fake-host.mjs';
import {cardHtml, hasPart, SIGNING_VIEWS, resourceMeta, toolMeta} from '../index.mjs';

const chip = (card, w) => card.$(`.coin-chg [data-window=${w}]`);

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: the coin card shows the logo, ticker, name, price, the chart and the three changes; no description, website or market numbers`, async () => {
    const f = fixture('coin').result;
    const card = await mount('coin', {bridge, initial: f});
    try {
      assert.equal(card.$('.yc.coin .coin-sym').textContent, 'WIF'); assert.equal(card.$('.coin-name').textContent, 'dogwifhat');
      assert.ok(card.$('.coin-logo .cv img').getAttribute('src').startsWith('data:image/'), 'the coin’s own logo, inline');
      assert.equal(card.$('[data-k=price]').textContent, '$0.143951');
      assert.equal(chip(card, 'h1').textContent, '1H−0.16%'); assert.ok(chip(card, 'h1').classList.contains('dn'));
      assert.equal(chip(card, 'h6').textContent, '6H−2.22%'); assert.equal(chip(card, 'h24').textContent, '24H−4.73%');
      assert.equal(chip(card, 'h24').getAttribute('aria-label'), '24 hours: −4.73%');
      const chart = card.$('.coin-chart');
      assert.ok(chart.classList.contains('dn'), 'red when the coin is down over 24 hours'); assert.equal(chart.dataset.points, '24');
      assert.match(chart.querySelector('path.line').getAttribute('d'), /^M0 [0-9.]+ L/);
      assert.equal(card.$('[data-k=held]'), null, 'nothing held: no holding line');
      assert.equal(card.$('[data-k=risk]').textContent, 'Memecoins can go to zero.');
      assert.equal(card.$$('button').length, 1, 'one action');
      const text = card.text(), html = card.$('.yc.coin').outerHTML;
      // What the project says about itself goes to the model, never onto the card.
      assert.ok(f.structuredContent.description && f.structuredContent.website);
      assert.ok(!text.includes('Shiba') && !html.includes('dogwifcoin.org') && !html.includes('x.com'));
      assert.equal(card.$$('.yc.coin a').length, 0, 'no link');
      assert.doesNotMatch(text, /Market cap|volume|Liquidity|\$143|143\.8M/i);
      assert.doesNotMatch(text, /wallet|Base\b|Solana|network|chain|\bsign(ing|ature)?\b/i);
    } finally { await card.close(); }
  });

  test(`${bridge}: YEET {symbol} asks the chat for a basket in the person’s own words, once; no tool is called`, async () => {
    const card = await mount('coin', {bridge, initial: fixture('coin').result});
    try {
      const b = card.$('button[data-role=coin-yeet]');
      assert.equal(b.textContent, 'YEET WIF'); assert.ok(!b.classList.contains('hold'), 'a tap: it only asks, nothing is traded');
      await card.click(b);
      assert.deepEqual(card.reports().said, ['YEET WIF'], 'the same words the suggestion carries, never a “YEET card:” report');
      assert.equal(card.calls.length, 0);
      assert.equal(card.$('button[data-role=coin-yeet]'), null); assert.match(card.text(), /Asked in the chat/);
      // A new answer for the coin brings the button back.
      await card.deliver(fixture('coin-held').result);
      assert.equal(card.$('button[data-role=coin-yeet]').textContent, 'YEET NEARKAT');
    } finally { await card.close(); }
  });
}

test('a coin the person holds shows the holding line; a coin that is up is green', async () => {
  const card = await mount('coin', {bridge: 'openai', initial: fixture('coin-held').result});
  try {
    assert.equal(card.$('[data-k=held]').textContent, 'You hold 16,245 NEARKAT · $12.29');
    assert.equal(card.$('[data-k=price]').textContent, '$0.000756661');
    assert.ok(chip(card, 'h24').classList.contains('up')); assert.equal(chip(card, 'h24').textContent, '24H+5.04%');
    assert.ok(chip(card, 'h1').classList.contains('dn'));
    assert.ok(card.$('.coin-chart').classList.contains('up'), 'the chart follows the 24 hour change');
  } finally { await card.close(); }
});

test('no price: a dash and “No price right now”, no chips, no chart, nothing made up; the button still asks', async () => {
  const card = await mount('coin', {bridge: 'openai', initial: fixture('coin-no-price').result});
  try {
    assert.equal(card.$('.coin-sym').textContent, 'LOUD');
    assert.ok(card.$('.coin-logo .cv').classList.contains('nologo'), 'a coin without a logo gets its letter');
    assert.equal(card.$('[data-k=price]').textContent, '—'); assert.match(card.text(), /No price right now/);
    assert.equal(card.$('.coin-chg'), null); assert.equal(card.$('.coin-chart'), null);
    assert.doesNotMatch(card.text(), /%|\$/);
    assert.equal(card.$('button[data-role=coin-yeet]').textContent, 'YEET LOUD');
  } finally { await card.close(); }
});

test('each window stands alone: a null one is hidden, zero is neither up nor down; a major coin carries no meme line', async () => {
  const r = fixture('coin').result;
  r.structuredContent = {...r.structuredContent, symbol: 'SOL', name: 'Solana', kind: 'major', price_usd: '75.8288', change_pct: {h1: 0.001, h6: null, h24: 12.345}};
  const card = await mount('coin', {bridge: 'openai', initial: r});
  try {
    assert.equal(card.$('[data-k=price]').textContent, '$75.83');
    assert.equal(card.$$('.coin-chg .chip').length, 2); assert.equal(chip(card, 'h6'), null);
    assert.equal(chip(card, 'h1').textContent, '1H0%'); assert.ok(!chip(card, 'h1').classList.contains('up') && !chip(card, 'h1').classList.contains('dn'));
    assert.equal(chip(card, 'h24').textContent, '24H+12.3%');
    assert.equal(card.$('[data-k=risk]'), null);
  } finally { await card.close(); }
});

test('the chart is drawn only from sound card-only points: none, too few, or a bad value means no chart', async () => {
  for (const [name, meta] of [['no _meta', undefined], ['one point', {'yeet/chart': {points: [1]}}], ['a string', {'yeet/chart': {points: [1, '2', 3]}}], ['a zero', {'yeet/chart': {points: [1, 0, 3]}}],
    ['too many', {'yeet/chart': {points: Array(49).fill(1)}}], ['not a list', {'yeet/chart': {points: 'M0 0'}}]]) {
    const r = fixture('coin').result; if (meta) r._meta = meta; else delete r._meta;
    const card = await mount('coin', {bridge: 'openai', initial: r});
    try { assert.equal(card.$('.coin-chart'), null, name); assert.equal(card.$('.coin-sym').textContent, 'WIF', name); } finally { await card.close(); }
  }
  // Without a 24 hour number the line's own ends decide the colour; a flat line still draws.
  const r = fixture('coin').result; r.structuredContent.change_pct.h24 = null; r._meta = {'yeet/chart': {points: [1, 1.2, 1.5]}};
  const up = await mount('coin', {bridge: 'openai', initial: r});
  try { assert.ok(up.$('.coin-chart').classList.contains('up')); } finally { await up.close(); }
  r._meta = {'yeet/chart': {points: [2, 2, 2]}};
  const flat = await mount('coin', {bridge: 'openai', initial: r});
  try { assert.doesNotMatch(flat.$('.coin-chart path.line').getAttribute('d'), /NaN|Infinity/); } finally { await flat.close(); }
});

test('an unknown coin is the plain refusal card; a host that takes no message shows no button and never says to type', async () => {
  const card = await mount('coin', {bridge: 'apps'});
  try {
    await card.deliver(fixture('coin-error').result);
    assert.equal(card.$('.yc.problem').dataset.code, 'COIN_NOT_SUPPORTED'); assert.match(card.text(), /Coin not available/);
    assert.equal(card.$$('button').length, 0);
  } finally { await card.close(); }
  const r = fixture('coin').result;
  const bare = await mount('coin', {bridge: 'openai', initial: r});
  try {
    delete bare.win.openai.sendFollowUpMessage;
    await bare.deliver({...r, structuredContent: {...r.structuredContent, as_of: '2026-11-14T12:29:30Z'}});
    assert.equal(bare.$('button[data-role=coin-yeet]'), null); assert.doesNotMatch(bare.text(), /\bType\b|in the chat/);
  } finally { await bare.close(); }
});

// An error result has no structuredContent: the text carries the refusal, and card-only _meta["yeet/failure"] repeats
// what a card draws for the bridge that hands it only toolOutput and _meta. The coin card reads both like every card.
for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: the coin card reads a refusal from an error result with no structuredContent (text and _meta["yeet/failure"])`, async () => {
    const f = fixture('coin-error').result, body = JSON.parse(f.content[0].text);
    assert.equal(Object.hasOwn(f, 'structuredContent'), false);
    const card = await mount('coin', {bridge, initial: {...f, _meta: {'yeet/failure': {error: body.error, message: body.message}}}});
    try {
      assert.equal(card.$('.yc.problem').dataset.code, 'COIN_NOT_SUPPORTED'); assert.match(card.text(), /Coin not available/);
      assert.equal(card.$('button[data-role=coin-yeet]'), null); assert.equal(card.$('.yc.coin'), null);
    } finally { await card.close(); }
    const terms = {isError: true, content: [{type: 'text', text: JSON.stringify({error: 'TERMS_REQUIRED', message: 'Accept the YEET terms in the chat to continue.', retryable: false})}],
      _meta: {'yeet/failure': {error: 'TERMS_REQUIRED', message: 'Accept the YEET terms in the chat to continue.', terms: {mode: 'chat', page_url: 'https://chatgpt.yeet.win/terms'}}}};
    const gated = await mount('coin', {bridge, initial: terms});
    try {
      assert.equal(gated.$('[data-role=terms-required]').textContent, 'Accept the YEET terms in the chat to continue');
      assert.equal(gated.$('[role=alert]'), null, 'not an error card');
    } finally { await gated.close(); }
  });
}

test('the coin template is small and loads nothing: no wheel, no trade run, no signer, no network access', async () => {
  const html = cardHtml('coin');
  assert.ok(Buffer.byteLength(html) < 240 * 1024, `${Buffer.byteLength(html)} bytes`);
  assert.doesNotMatch(html, /yeetWheelCardFactory|yeetTradeSigning|function renderOverview|function renderPortfolio/);
  assert.match(html, /function renderCoin/); assert.match(html, /prefers-reduced-motion/);
  assert.doesNotMatch(cardHtml('basket'), /function renderCoin|coin-chart/, 'other views do not carry the coin card');
  assert.ok(!hasPart('coin', 'wheel') && !hasPart('coin', 'trade') && !SIGNING_VIEWS.includes('coin'));
  const meta = resourceMeta('coin', {signOrigin: 'https://chatgpt.yeet.win'});
  assert.deepEqual(meta.ui.csp, {connectDomains: [], resourceDomains: []}); assert.deepEqual(meta['openai/widgetCSP'], {connect_domains: [], resource_domains: []});
  assert.equal(toolMeta('yeet_coin')['openai/outputTemplate'], 'ui://yeet/coin-v1.html'); assert.equal(toolMeta('yeet_coin')['openai/widgetAccessible'], false);
  await flush(1);
});
