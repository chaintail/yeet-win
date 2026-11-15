// One card per job (owner, voice 39611): the basket turns into the trade's progress in place; the daily wheel (a
// check-in) and the lucky wheel (a trading offer) are separate cards and neither runs inside the other.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fixture, flush, mount, withExpiry} from './fake-host.mjs';
import {contract} from '../../../contracts/validate.mjs';
import {PARTS, SHARE_WORDS, SIGNING_VIEWS, VIEWS, cardHtml, hasPart, shareType} from '../index.mjs';

const VALID_MS = 110_000;
const lucky = (slice, more = {}) => ({structuredContent: {lucky: {lucky_id: 'l_7k2m9q4x8v1b', wheel: ['WIF', 'BOME', 'PENGU', 'TRUMP', 'NEARKAT'].map((coin) => ({coin})), slice, amount_usdc: '5', claimed: false, ...more}}});
const hub = (card) => card.$('.wx-hub');

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: basket and trade progress are one card: the basket becomes the progress in place, no second card`, async () => {
    const card = await mount('basket', {step: 'preview', bridge, initial: withExpiry(fixture('basket').result, VALID_MS), tools: {execute_trade: () => fixture('receipt-submitted').result, trade_status: () => fixture('receipt-settling').result}});
    try {
      assert.equal(card.$$('#root > .yc:not(.outgoing)').length, 1); assert.ok(card.$('.yc.basket'));
      await card.hold(card.$('button[data-role=trade]'));
      assert.equal(card.$$('#root > .yc:not(.outgoing)').length, 1, 'still one card');
      assert.ok(card.$('.yc.receipt'), 'now the trade progress'); assert.equal(card.$('#root > .yc.basket:not(.outgoing)'), null);
      // The card ran the trade itself: only card-callable tools, and nothing that would draw another card in the chat.
      for (const c of card.calls) assert.ok(contract.tools[c.name].widgetAccessible, c.name);
      assert.ok(!card.outbound.some((o) => o.via === 'sendFollowUpMessage' || o.msg?.method === 'ui/message'), 'no chat message while it is on its way');
    } finally { await card.close(); }
  });
}

test('contract: the daily wheel and the lucky wheel are separate cards and tools; neither description puts one inside the other', () => {
  const t = contract.tools, cards = contract['x-yeet-cards'];
  assert.equal(t.yeet_checkin.card, 'wheel'); assert.equal(t.daily_spin.card, 'wheel');
  assert.equal(t.lucky_wheel.card, 'lucky'); assert.equal(t.lucky_spin.card, 'lucky');
  assert.notEqual(cards.wheel.uri, cards.lucky.uri);
  assert.match(t.yeet_checkin.description, /daily check-in/); assert.doesNotMatch(t.yeet_checkin.description + t.daily_spin.description + cards.wheel.description, /lucky/i);
  assert.match(t.lucky_wheel.description, /lucky wheel card/);
  assert.doesNotMatch(cards.lucky.description + t.lucky_spin.description, /daily|check-in|streak|stamp/i);
  assert.equal(t.yeet_checkin.visible, true); assert.equal(t.daily_spin.visible, false); assert.equal(t.lucky_spin.visible, false);
});

test('the check-in card is the daily wheel alone: no wallet card above it, a spin lands in it, and it never shows a lucky wheel', async () => {
  const card = await mount('wheel', {bridge: 'openai', initial: fixture('wheel').result, tools: {daily_spin: () => fixture('spin').result}});
  try {
    assert.equal(card.$('.yc.home'), null, 'no home card'); assert.ok(hub(card), 'the wheel');
    assert.equal(card.$$('#root > *').length, 1);
    await card.click(hub(card));
    assert.deepEqual(card.calls.map((c) => c.name), ['daily_spin']);
  } finally { await card.close(); }
  for (const view of ['wheel', 'home']) {
    const wrong = await mount(view, {bridge: 'openai', initial: lucky(null)});
    try { assert.equal(wrong.$('[data-role=lucky-yeet]'), null); assert.doesNotMatch(wrong.text(), /lucky coins|hottest coins|Lucky wheel/); assert.ok(wrong.$('.yc.problem'), `${view}: a lucky wheel is not drawn in the daily wheel`); } finally { await wrong.close(); }
  }
});

test('the lucky wheel card never spins the daily wheel: once claimed it rests and points at the daily wheel', async () => {
  const card = await mount('lucky', {bridge: 'openai', initial: lucky(2, {claimed: true}), tools: {daily_spin: () => fixture('spin').result}});
  try {
    assert.match(card.text(), /Bonus spin earned\. It is waiting on your daily wheel\./);
    assert.equal(hub(card).disabled, true);
    await card.click(hub(card)); await flush();
    assert.deepEqual(card.calls, [], 'no daily_spin from the lucky wheel');
    assert.equal(card.$('.wx-streak')?.hidden ?? true, true, 'no streak row on the lucky wheel');
  } finally { await card.close(); }
});

test('templates carry only their view’s parts; the lucky card can trade in place; the share type is the letters it sets', () => {
  assert.deepEqual(PARTS.wheel, ['home', 'wheel', 'lucky']); assert.deepEqual(PARTS.trade, ['basket', 'receipt', 'portfolio', 'lucky']);
  for (const v of VIEWS) {
    const html = cardHtml(v);
    assert.equal(/yeetWheelCardFactory/.test(html), hasPart(v, 'wheel'), `${v}: wheel`);
    assert.equal(/yeetTradeSigning/.test(html), hasPart(v, 'trade'), `${v}: trade run`);
    assert.equal(/function renderHome/.test(html), v === 'home', `${v}: home card`);
  }
  assert.ok(SIGNING_VIEWS.includes('lucky') && !SIGNING_VIEWS.includes('wheel') && !SIGNING_VIEWS.includes('home'));
  const src = readFileSync(new URL('../src/yeet-card.js', import.meta.url), 'utf8');
  const lines = [...src.matchAll(/lines:(?:skeet\?)?\[([^\]]*)\](?::\[([^\]]*)\])?/g)].flatMap((m) => `${m[1]},${m[2] ?? ''}`.match(/'[^']*'/g) ?? []).map((s) => s.slice(1, -1));
  assert.ok(lines.length >= 6, String(lines));
  for (const l of [...lines, 'yeet.win']) assert.ok(SHARE_WORDS.includes(l), `share line ${l} has its outlines`);
  const t = shareType();
  for (const ch of new Set(SHARE_WORDS.join(''))) if (ch !== ' ') assert.ok(t.wide[ch], ch);
  assert.ok(JSON.stringify(t).length < 12000, `${JSON.stringify(t).length} B`);
});
