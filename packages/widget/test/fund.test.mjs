// The Add funds card. Two ways: "Send USDC" shows the person's own YEET deposit address in full (from card-only
// _meta["yeet/deposit"]), Copy, a QR code and the one network to send on; "Pay by card" has the presets and the action
// that opens the YEET funding page through the host. Either way the card reads the balance again and tells the model
// when USDC arrived.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fixture, flush, mount} from './fake-host.mjs';
import {cardHtml, contract, qrSource} from '../index.mjs';
import {validate} from '../../../contracts/validate.mjs';

const SOL = '7Xq3vLmZp9RtYbW2cH5kNfJ8sD4gA6eU1oQzKxVnBr3T', BASE = '0x7a3f9c21b84e5d06c1a2f3e4d5b6a7980c1d2e3f';
const fund = (usdc, method) => { const r = fixture(method ? `fund-${method}` : 'fund').result; r.structuredContent.usdc = usdc; return r; };
const go = (card) => card.$('a[data-role=fund]');
const opened = (card) => card.outbound.filter((o) => o.via === 'openExternal' || o.msg?.method === 'ui/open-link').map((o) => o.msg.href ?? o.msg.params.url);
const address = (card) => card.$('[data-role=address]')?.textContent ?? null;
const line = (card) => card.$('[data-role=network-line]')?.textContent ?? null;
const clipboard = (card, writeText) => Object.defineProperty(card.win.navigator, 'clipboard', {configurable: true, value: writeText ? {writeText} : undefined});
// Words the funding journey never uses: the approval of a trade, devices, codes, and "wallet".
const NEVER = /\bsign|wallet|trusted|device|email|\bcode\b/i;

test('the fixtures match the contract: method on the answer, the addresses only in card-only _meta', () => {
  assert.equal(contract['x-yeet-meta'].deposit, 'yeet/deposit');
  assert.deepEqual(contract.tools.yeet_fund.inputSchema.properties.method.enum, ['crypto', 'card']);
  for (const name of ['fund', 'fund-crypto', 'fund-card']) {
    const r = fixture(name).result;
    assert.deepEqual(validate(contract.tools.yeet_fund.outputSchema, r.structuredContent), [], name);
    assert.doesNotMatch(JSON.stringify(r.structuredContent), /0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44}/, `${name}: no address where the model reads`);
    assert.deepEqual(r._meta['yeet/deposit'].networks.map((n) => n.network), ['solana', 'base']);
  }
});

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: without a method the card shows the two choices as two buttons, no address, and does not poll`, async () => {
    const card = await mount('fund', {bridge, initial: fund('3.2'), tools: {yeet_fund: () => fund('3.2')}});
    try {
      assert.equal(card.$('[data-k=usdc]').textContent, '$3.20');
      assert.deepEqual(card.$$('.fund-pick .btn').map((b) => b.textContent), ['Send USDC', 'Pay by card']);
      assert.ok(!card.$('#root').innerHTML.includes(SOL.slice(0, 8)), 'no part of an address before the person asks for it');
      assert.doesNotMatch(card.text(), /Base|Solana|0x[0-9a-f]{4}|network/i); assert.doesNotMatch(card.text(), NEVER);
      assert.deepEqual(card.pendingDelays().filter((ms) => ms === 10000), []);
      await card.click(card.$('[data-role=pick-crypto]'));
      assert.equal(address(card), SOL);
      await card.click(card.$('[data-role=to-card]'));
      assert.equal(address(card), null); assert.equal(go(card).textContent, 'Pay $25 by card');
    } finally { await card.close(); }
  });

  test(`${bridge}: Send USDC shows the whole deposit address, Copy with feedback, a QR code and the one network line; the first network is the server's`, async () => {
    const card = await mount('fund', {bridge, initial: fund('3.2', 'crypto'), tools: {yeet_fund: () => fund('3.2', 'crypto')}});
    try {
      const copied = []; clipboard(card, async (t) => { copied.push(t); });
      assert.equal(address(card), SOL, 'in full, not shortened');
      assert.equal(line(card), 'Send USDC on Solana only. Other networks or coins sent here are lost.');
      assert.deepEqual(card.$$('.tabs button').map((b) => [b.textContent, b.getAttribute('aria-pressed')]), [['Solana', 'true'], ['Base', 'false']]);
      assert.match(card.text(), /Your YEET deposit address/); assert.doesNotMatch(card.text(), NEVER);
      const qr = card.$('svg.dep-qr'); assert.ok(qr, 'a QR code'); assert.match(qr.querySelector('path').getAttribute('d'), /^M\d+ \d+h\d+v1h-\d+z/);
      assert.equal(card.$$('.amts button').length, 0, 'no card amounts here'); assert.equal(go(card), null);
      assert.ok(card.pendingDelays().includes(10000), 'watching the balance while the address is up');
      await card.click(card.$('[data-role=copy]'));
      assert.deepEqual(copied, [SOL]); assert.equal(card.$('[data-role=copy]').textContent, 'Copied'); assert.equal(card.$('.sr[role=status]').textContent, 'Address copied');
      await card.fire(2000);
      assert.equal(card.$('[data-role=copy]').textContent, 'Copy address');
      // The other network: its own address and its own line.
      await card.click(card.$('.tabs button[data-network=base]'));
      assert.equal(address(card), BASE);
      assert.equal(line(card), 'Send USDC on Base only. Other networks or coins sent here are lost.');
      await card.click(card.$('[data-role=copy]'));
      assert.deepEqual(copied, [SOL, BASE]);
    } finally { await card.close(); }
  });

  test(`${bridge}: while the address is up the balance is read again; when USDC arrived the card says so and tells the model once`, async () => {
    let usdc = '3.2';
    const card = await mount('fund', {bridge, initial: fund('3.2', 'crypto'), tools: {yeet_fund: () => fund(usdc)}});
    try {
      await card.fire(10000);
      assert.equal(card.calls.filter((c) => c.name === 'yeet_fund').length, 1); assert.deepEqual(card.calls[0].args, {});
      assert.deepEqual(card.reports().said, [], 'nothing arrived yet'); assert.equal(address(card), SOL, 'the view stays');
      usdc = '28.2';
      await card.fire(10000);
      assert.equal(card.$('[data-k=usdc]').textContent, '$28.20');
      assert.equal(card.$('[data-role=arrived]').textContent, '$25.00 arrived. You’re ready to YEET.');
      const {said, context} = card.reports();
      assert.deepEqual(said, ['YEET card: $25.00 of USDC arrived in their YEET account. They now have $28.20 to YEET with.']);
      assert.equal(context.at(-1), said[0]);
      assert.doesNotMatch(said[0], /0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44}/, 'the report names no address');
      assert.ok(!card.pendingDelays().includes(10000), 'the watch stops once it arrived');
      card.win.dispatchEvent(new card.win.Event('focus')); await flush();
      assert.equal(card.reports().said.length, 1);
    } finally { await card.close(); }
  });

  test(`${bridge}: Pay by card has the presets and one action; it opens the funding page with the picked amount through the host`, async () => {
    const card = await mount('fund', {bridge, initial: fund('3.2', 'card'), tools: {yeet_fund: () => fund('3.2', 'card')}});
    try {
      assert.equal(card.$('[data-k=usdc]').textContent, '$3.20');
      assert.deepEqual(card.$$('.amts button').map((b) => [b.textContent, b.getAttribute('aria-pressed')]), [['$10', 'false'], ['$25', 'true'], ['$50', 'false'], ['$100', 'false']]);
      assert.equal(card.$$('a.btn, button.btn').length, 1, 'one primary action'); assert.equal(go(card).textContent, 'Pay $25 by card');
      assert.doesNotMatch(card.text(), /Base|Solana|0x[0-9a-f]{4}|network/i); assert.doesNotMatch(card.text(), NEVER);
      assert.equal(address(card), null); assert.ok(!card.$('#root').innerHTML.includes(SOL.slice(0, 8)));
      await card.click(card.$('.amts button[data-preset="50"]'));
      assert.equal(go(card).textContent, 'Pay $50 by card'); assert.equal(go(card).getAttribute('href'), 'https://chatgpt.yeet.win/fund?amount=50');
      await card.click(go(card));
      assert.deepEqual(opened(card), ['https://chatgpt.yeet.win/fund?amount=50']);
      assert.match(card.text(), /Finish on the YEET page, then come back\. This card updates when your USDC arrives\./);
      assert.ok(card.pendingDelays().includes(10000), 'watching the balance');
    } finally { await card.close(); }
  });

  test(`${bridge}: back from the page the balance is read again; when USDC arrived the card says so and tells the model once`, async () => {
    let usdc = '3.2';
    const card = await mount('fund', {bridge, initial: fund('3.2', 'card'), tools: {yeet_fund: () => fund(usdc, 'card')}});
    try {
      await card.click(go(card));
      await card.fire(10000);
      assert.equal(card.calls.filter((c) => c.name === 'yeet_fund').length, 1); assert.equal(card.$('[data-k=usdc]').textContent, '$3.20');
      assert.deepEqual(card.reports().said, [], 'nothing arrived yet');
      usdc = '28.2';
      card.win.dispatchEvent(new card.win.Event('focus')); await flush();
      assert.equal(card.$('[data-k=usdc]').textContent, '$28.20');
      assert.equal(card.$('[data-role=arrived]').textContent, '$25.00 arrived. You’re ready to YEET.');
      assert.deepEqual(card.reports().said, ['YEET card: $25.00 of USDC arrived in their YEET account. They now have $28.20 to YEET with.']);
      assert.ok(!card.pendingDelays().includes(10000), 'the watch stops once it arrived');
    } finally { await card.close(); }
  });
}

test('the address is only ever the server’s card-only one: nothing in the answer itself is shown, a malformed one is refused', async () => {
  // An address that rides in the answer (it never does) is not read.
  const rogue = fund('1', 'crypto'); rogue.structuredContent.address = BASE; delete rogue._meta;
  let card = await mount('fund', {bridge: 'openai', initial: rogue});
  try {
    assert.equal(address(card), null); assert.equal(card.$('[data-role=copy]'), null); assert.equal(card.$('svg.dep-qr'), null);
    assert.match(card.text(), /Your YEET deposit address isn’t available right now\. Ask in the chat to try again\./);
    assert.ok(card.$('[data-role=to-card]'), 'paying by card is still offered');
    assert.deepEqual(card.pendingDelays().filter((ms) => ms === 10000), []);
  } finally { await card.close(); }
  // An address that is not one of its network's, an unknown network, a shortened one: none is shown.
  const bad = fund('1', 'crypto');
  bad._meta['yeet/deposit'] = {default: 'base', networks: [{network: 'base', address: SOL}, {network: 'tron', address: BASE}, {network: 'solana', address: `${SOL.slice(0, 6)}…${SOL.slice(-4)}`}]};
  card = await mount('fund', {bridge: 'openai', initial: bad});
  try { assert.equal(address(card), null); assert.equal(card.$('[data-role=copy]'), null); } finally { await card.close(); }
  // One network only: no switch, that network's line.
  const one = fund('1', 'crypto'); one._meta['yeet/deposit'] = {default: 'base', networks: [{network: 'base', address: BASE}]};
  card = await mount('fund', {bridge: 'openai', initial: one});
  try {
    assert.equal(address(card), BASE); assert.equal(card.$('.tabs'), null);
    assert.equal(line(card), 'Send USDC on Base only. Other networks or coins sent here are lost.');
  } finally { await card.close(); }
  // The server's first network leads, whatever the order.
  const baseFirst = fund('1', 'crypto'); baseFirst._meta['yeet/deposit'].default = 'base';
  card = await mount('fund', {bridge: 'openai', initial: baseFirst});
  try { assert.equal(address(card), BASE); } finally { await card.close(); }
});

test('a frame that may not copy says so and leaves the address selectable; nothing claims it was copied', async () => {
  const card = await mount('fund', {bridge: 'openai', initial: fund('1', 'crypto')});
  try {
    clipboard(card, async () => { throw new Error('NotAllowedError'); }); card.doc.execCommand = () => false;
    await card.click(card.$('[data-role=copy]'));
    assert.equal(card.$('[data-role=copy]').textContent, 'Copy address');
    assert.match(card.text(), /Copying isn’t allowed here\. Press and hold the address to copy it\./);
    assert.equal(address(card), SOL);
  } finally { await card.close(); }
});

test('a balance that could not be read shows a dash; no page, no button', async () => {
  const card = await mount('fund', {bridge: 'openai', initial: fund(null, 'card'), tools: {yeet_fund: () => fund('9', 'card')}});
  try {
    assert.equal(card.$('[data-k=usdc]').textContent, '—'); assert.deepEqual(card.pendingDelays().filter((ms) => ms === 10000), []);
    card.win.dispatchEvent(new card.win.Event('focus')); await flush(); assert.deepEqual(card.calls, []);
  } finally { await card.close(); }
  const r = fund('0', 'card'); delete r.structuredContent.fund_url;
  const none = await mount('fund', {bridge: 'openai', initial: r});
  try { assert.equal(go(none), null); assert.match(none.text(), /Ask in the chat for the funding page\./); } finally { await none.close(); }
});

test('the funding template is small: no wheel, no trade run, no device step; it carries the QR code and respects reduced motion', () => {
  const html = cardHtml('fund');
  assert.ok(Buffer.byteLength(html) < 250 * 1024, `${Buffer.byteLength(html)} bytes`);
  assert.doesNotMatch(html, /yeetWheelCardFactory|yeetTradeSigning|function renderOverview/); assert.match(html, /function renderFund/);
  assert.match(html, /function qrCode/); assert.doesNotMatch(cardHtml('home'), /function qrCode|__QR__/);
  assert.match(html, /@media \(prefers-reduced-motion:reduce\)\{\.fund-pick\.in \.btn,\.dep\.in,\.dep\.in \.dep-qr,\.yc\.fund \.note::before\{animation:none\}\}/);
  for (const k of ['arrive', 'popin', 'breathe', 'beat']) assert.match(html, new RegExp(`@keyframes ${k}\\{`), `${k}: an existing keyframe`);
});

test('the vendored QR module is the connector file, byte for byte, and draws the reference code', () => {
  const rec = JSON.parse(readFileSync(new URL('../src/vendor/VENDORED.json', import.meta.url), 'utf8'))['qr.mjs'];
  assert.equal(createHash('sha256').update(readFileSync(new URL('../src/vendor/qr.mjs', import.meta.url))).digest('hex'), rec.sha256);
  const qr = new Function(`return ${qrSource()}`)();
  const c = qr.qrCode('HELLO WORLD');
  assert.deepEqual([c.version, c.mask, c.size], [1, 4, 21]);
  assert.equal(c.rows[0].join(''), '111111101100101111111');
  // Both address kinds fit, and the same text always gives the same picture.
  for (const a of [SOL, BASE]) { const x = qr.qrCode(a); assert.ok(x.size >= 25 && x.size <= 37, `${x.size}`); assert.equal(qr.qrPath(x), qr.qrPath(qr.qrCode(a))); }
});
