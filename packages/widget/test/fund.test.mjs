// The funding card: the USDC total as one number, amount presets, one action that opens the YEET funding page through
// the host; back from the page it reads the balance again and tells the model when USDC arrived.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount} from './fake-host.mjs';
import {cardHtml} from '../index.mjs';

const fund = (usdc) => { const r = fixture('fund').result; r.structuredContent.usdc = usdc; return r; };
const go = (card) => card.$('a[data-role=fund]');
const opened = (card) => card.outbound.filter((o) => o.via === 'openExternal' || o.msg?.method === 'ui/open-link').map((o) => o.msg.href ?? o.msg.params.url);

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: one number, the presets, one action; it opens the funding page with the picked amount through the host`, async () => {
    const card = await mount('fund', {bridge, initial: fund('3.2'), tools: {yeet_fund: () => fund('3.2')}});
    try {
      assert.equal(card.$('[data-k=usdc]').textContent, '$3.20');
      assert.deepEqual(card.$$('.amts button').map((b) => [b.textContent, b.getAttribute('aria-pressed')]), [['$10', 'false'], ['$25', 'true'], ['$50', 'false'], ['$100', 'false']]);
      assert.equal(card.$$('a.btn, button.btn').length, 1, 'one primary action'); assert.equal(go(card).textContent, 'Add $25');
      assert.doesNotMatch(card.text(), /wallet|Base|Solana|0x[0-9a-f]{4}|network/i);
      await card.click(card.$('.amts button[data-preset="50"]'));
      assert.equal(go(card).textContent, 'Add $50'); assert.equal(go(card).getAttribute('href'), 'https://chatgpt.yeet.win/fund?amount=50');
      await card.click(go(card));
      assert.deepEqual(opened(card), ['https://chatgpt.yeet.win/fund?amount=50']);
      assert.match(card.text(), /Finish on the YEET page, then come back\. This card updates when your USDC arrives\./);
      assert.ok(card.pendingDelays().includes(10000), 'watching the balance');
    } finally { await card.close(); }
  });

  test(`${bridge}: back from the page the balance is read again; when USDC arrived the card says so and tells the model once`, async () => {
    let usdc = '3.2';
    const card = await mount('fund', {bridge, initial: fund('3.2'), tools: {yeet_fund: () => fund(usdc)}});
    try {
      await card.click(go(card));
      await card.fire(10000);
      assert.equal(card.calls.filter((c) => c.name === 'yeet_fund').length, 1); assert.equal(card.$('[data-k=usdc]').textContent, '$3.20');
      assert.deepEqual(card.reports().said, [], 'nothing arrived yet');
      usdc = '28.2';
      card.win.dispatchEvent(new card.win.Event('focus')); await flush();
      assert.equal(card.$('[data-k=usdc]').textContent, '$28.20');
      assert.equal(card.$('[data-role=arrived]').textContent, '$25.00 arrived. You’re ready to YEET.');
      const {said, context} = card.reports();
      assert.deepEqual(said, ['YEET card: $25.00 of USDC arrived in their YEET account. They now have $28.20 to YEET with.']);
      assert.equal(context.at(-1), said[0]);
      assert.ok(!card.pendingDelays().includes(10000), 'the watch stops once it arrived');
      card.win.dispatchEvent(new card.win.Event('focus')); await flush();
      assert.equal(card.reports().said.length, 1);
    } finally { await card.close(); }
  });
}

test('before the page was opened the card does not poll; a balance that could not be read shows a dash; no page, no button', async () => {
  const card = await mount('fund', {bridge: 'openai', initial: fund(null), tools: {yeet_fund: () => fund('9')}});
  try {
    assert.equal(card.$('[data-k=usdc]').textContent, '—'); assert.deepEqual(card.pendingDelays().filter((ms) => ms === 10000), []);
    card.win.dispatchEvent(new card.win.Event('focus')); await flush(); assert.deepEqual(card.calls, []);
  } finally { await card.close(); }
  const r = fund('0'); delete r.structuredContent.fund_url;
  const none = await mount('fund', {bridge: 'openai', initial: r});
  try { assert.equal(go(none), null); assert.match(none.text(), /Ask in the chat for the funding page\./); } finally { await none.close(); }
});

test('the funding template is small: no wheel, no trade run', () => {
  const html = cardHtml('fund');
  assert.ok(Buffer.byteLength(html) < 230 * 1024, `${Buffer.byteLength(html)} bytes`);
  assert.doesNotMatch(html, /yeetWheelCardFactory|yeetTradeSigning|function renderOverview/); assert.match(html, /function renderFund/);
});
