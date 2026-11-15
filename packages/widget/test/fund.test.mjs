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
      assert.deepEqual(card.$$('.fund-pick .btn').map((b) => b.textContent), ['Deposit USDC', 'Pay by card']);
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

// ---- A deposit the server follows (result `watch`): the stages under the address, the ways this account can use. ----
const TRACK_SOL = '9hT4mQ2xYbV7cK5nJ8sD3gA6eU1oZzKxWnBr4LpRf2Ne', ALL = ['waiting', 'found', 'preparing', 'ready'], THREE = ['waiting', 'detected', 'ready'];
const tracked = (usdc, watch, more = {}) => { const r = fixture('fund-track').result; delete r.structuredContent.min_deposit_usdc; Object.assign(r.structuredContent, {usdc, watch}, more); return r; };
const steps = (card) => card.$$('[data-k=steps] .row').map((r) => [r.querySelector('.tk').textContent, r.dataset.state]);
// What a card with a followed deposit never says: the approval of a trade, "wallet", an end date, other networks.
const NEVER_TRACKED = /\bsign|wallet|expire|Base|Ethereum|NEAR|lost/i;

test('the followed-deposit fixtures match the contract: stages and ways on the answer, the address only in card-only _meta', () => {
  const out = contract.tools.yeet_fund.outputSchema, watch = contract.$defs.deposit_watch;
  for (const name of ['fund-track', 'fund-track-ready']) {
    const r = fixture(name).result;
    assert.deepEqual(validate(out, r.structuredContent), [], name);
    assert.doesNotMatch(JSON.stringify(r.structuredContent), /0x[0-9a-fA-F]{40}|[1-9A-HJ-NP-Za-km-z]{32,44}/, `${name}: no address where the model reads`);
    assert.deepEqual(r._meta['yeet/deposit'].networks, [{network: 'solana', address: TRACK_SOL}]);
    assert.deepEqual(r.structuredContent.methods, ['crypto']); assert.equal(r.structuredContent.fund_url, undefined);
  }
  for (const ok of [{steps: ['waiting', 'ready'], stage: 'waiting'}, {steps: ALL, stage: 'other_coin', coin: 'SOL'}, {steps: ALL, stage: 'ready', arrived_usdc: '1.5'}, {steps: THREE, stage: 'detected'},
    {steps: THREE, stage: 'detected', detected_usdc: '5', detected_tx: '5VERv8NMvzbJMEkV8xnrLkEaWRtSz9CosKDYjCJjBRnbJLgp8uirBgmQpjKhoR4tjF3ZpRzrFmBV6UjKdiSZkQUW'}, {steps: THREE, stage: 'detected', detected_tx: '0x' + 'ab'.repeat(32)}]) assert.deepEqual(validate(watch, ok), [], JSON.stringify(ok));
  for (const bad of [{steps: ['waiting'], stage: 'waiting'}, {steps: ALL}, {steps: ALL, stage: 'swapping'}, {steps: ALL, stage: 'waiting', address: TRACK_SOL},
    {steps: ALL, stage: 'other_coin', coin: TRACK_SOL}, {steps: ['waiting', 'waiting'], stage: 'waiting'},
    {steps: THREE, stage: 'detected', detected_tx: TRACK_SOL}, {steps: THREE, stage: 'detected', detected_tx: '0x' + 'ab'.repeat(20)}]) assert.notDeepEqual(validate(watch, bad), [], JSON.stringify(bad));
  for (const m of [[], ['crypto'], ['card'], ['crypto', 'card']]) assert.deepEqual(validate(out, {usdc: '1', presets: ['10'], methods: m}), []);
  assert.deepEqual(validate(out, {usdc: '1', presets: ['10'], min_deposit_usdc: '5'}), []); assert.notDeepEqual(validate(out, {usdc: '1', presets: ['10'], min_deposit_usdc: 5}), []);
  for (const m of [['bank'], ['crypto', 'crypto']]) assert.notDeepEqual(validate(out, {usdc: '1', presets: ['10'], methods: m}), []);
});

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: a followed deposit shows its stages under the address and moves through them as the server reports`, async () => {
    let next = tracked('3.2', {steps: ALL, stage: 'waiting'});
    const card = await mount('fund', {bridge, initial: tracked('3.2', {steps: ALL, stage: 'waiting'}), tools: {yeet_fund: () => next}});
    try {
      assert.equal(address(card), TRACK_SOL); assert.ok(card.$('svg.dep-qr')); assert.ok(card.$('[data-role=copy]'));
      assert.equal(card.$('.tabs'), null, 'one network: no switch');
      assert.equal(line(card), 'Send USDC on Solana only. YEET trades from USDC.');
      assert.equal(card.$('[data-role=to-card]'), null, 'paying by card is not offered to this account'); assert.equal(go(card), null);
      assert.doesNotMatch(card.text(), /Pay by card/); assert.doesNotMatch(card.text(), NEVER_TRACKED);
      assert.deepEqual(steps(card), [['Waiting for your deposit', 'now'], ['Deposit found', 'todo'], ['Getting it ready to trade', 'todo'], ['Ready', 'todo']]);
      assert.ok(card.pendingDelays().includes(10000));
      next = tracked('3.2', {steps: ALL, stage: 'found'}); await card.fire(10000);
      assert.deepEqual(steps(card).map((s) => s[1]), ['done', 'now', 'todo', 'todo']);
      next = tracked('3.2', {steps: ALL, stage: 'preparing'}); await card.fire(10000);
      assert.deepEqual(steps(card).map((s) => s[1]), ['done', 'done', 'now', 'todo']);
      assert.deepEqual(card.reports().said, [], 'nothing is reported before the USDC is there');
      next = tracked('4.2', {steps: ALL, stage: 'ready', arrived_usdc: '1'}); await card.fire(10000);
      assert.deepEqual(steps(card).map((s) => s[1]), ['done', 'done', 'done', 'done']);
      assert.equal(card.$('[data-k=steps] .row[data-step=ready] .stat').textContent, '$4.20 USDC');
      assert.equal(card.$('[data-k=usdc]').textContent, '$4.20');
      assert.equal(card.$('[data-role=arrived]').textContent, '$1.00 arrived. You’re ready to YEET.');
      assert.deepEqual(card.reports().said, ['YEET card: $1.00 of USDC arrived in their YEET account. They now have $4.20 to YEET with.']);
      assert.ok(!card.pendingDelays().includes(10000), 'the reading stops once it is ready');
      card.win.dispatchEvent(new card.win.Event('focus')); await flush();
      assert.equal(card.reports().said.length, 1, 'told once');
    } finally { await card.close(); }
  });
}

// Live bug: the header stayed "$0.00 USDC" beside "$100.00 arrived." The answer that reported the arrival
// (watch.stage ready, arrived_usdc) still carried the old balance; the header must show the arrival in the same update.
test('the balance header shows the arrival in the same update as the arrival line, even when the answer\'s balance lags', async () => {
  let next = tracked('0', {steps: ALL, stage: 'waiting'});
  const card = await mount('fund', {bridge: 'apps', initial: tracked('0', {steps: ALL, stage: 'waiting'}), tools: {yeet_fund: () => next}});
  try {
    assert.equal(card.$('[data-k=usdc]').textContent, '$0.00');
    next = tracked('0', {steps: ALL, stage: 'ready', arrived_usdc: '100'}); await card.fire(10000);
    assert.equal(card.$('[data-role=arrived]').textContent, '$100.00 arrived. You’re ready to YEET.');
    assert.equal(card.$('[data-k=usdc]').textContent, '$100.00', 'the header has the new amount');
    assert.equal(card.$('[data-k=steps] .row[data-step=ready] .stat').textContent, '$100.00 USDC');
    assert.deepEqual(card.reports().said, ['YEET card: $100.00 of USDC arrived in their YEET account. They now have $100.00 to YEET with.']);
    // A later read that has caught up keeps the same number; one that is still behind never takes it back down.
    next = tracked('0', {steps: ALL, stage: 'ready', arrived_usdc: '100'}); card.win.dispatchEvent(new card.win.Event('focus')); await flush();
    assert.equal(card.$('[data-k=usdc]').textContent, '$100.00');
  } finally { await card.close(); }
});

test('only the stages the server lists are drawn: two when it can see no more than the balance', async () => {
  let next = tracked('3.2', {steps: ['waiting', 'ready'], stage: 'waiting'});
  const card = await mount('fund', {bridge: 'openai', initial: tracked('3.2', {steps: ['waiting', 'ready'], stage: 'waiting'}), tools: {yeet_fund: () => next}});
  try {
    assert.deepEqual(steps(card), [['Waiting for your deposit', 'now'], ['Ready', 'todo']]);
    // The balance alone rose (the server said nothing yet): the card's own reading is enough to call it ready.
    next = tracked('5.2', {steps: ['waiting', 'ready'], stage: 'waiting'}); await card.fire(10000);
    assert.deepEqual(steps(card), [['Waiting for your deposit', 'done'], ['Ready', 'done']]);
    assert.equal(card.$('[data-role=arrived]').textContent, '$2.00 arrived. You’re ready to YEET.');
  } finally { await card.close(); }
  // An unsound block is not drawn at all; the address and the reading stay.
  const odd = await mount('fund', {bridge: 'openai', initial: tracked('3.2', {steps: ['found', 'ready'], stage: 'found'})});
  try { assert.equal(odd.$('[data-k=steps]'), null); assert.equal(address(odd), TRACK_SOL); } finally { await odd.close(); }
});

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: three steps when the server sees the deposit on its network: waiting, detected (with the amount), ready`, async () => {
    let next = tracked('3.2', {steps: THREE, stage: 'waiting'}, {min_deposit_usdc: '5'});
    const card = await mount('fund', {bridge, initial: fixture('fund-track').result, tools: {yeet_fund: () => next}});
    try {
      assert.equal(line(card), 'Send at least 5 USDC on Solana to this address. YEET trades from USDC.');
      assert.doesNotMatch(card.text(), NEVER_TRACKED);
      assert.deepEqual(steps(card), [['Waiting for your deposit', 'now'], ['Detected', 'todo'], ['Ready', 'todo']]);
      next = tracked('3.2', {steps: THREE, stage: 'detected', detected_usdc: '5', detected_tx: '0x' + 'ab'.repeat(32)}, {min_deposit_usdc: '5'}); await card.fire(10000);
      assert.deepEqual(steps(card).map((s) => s[1]), ['done', 'now', 'todo']);
      assert.equal(card.$('[data-k=steps] .row[data-step=detected] .stat').textContent, '$5.00 USDC');
      assert.match(card.text(), /Deposit detected\. It will be ready to trade shortly\./);
      assert.deepEqual(card.reports().said, [], 'nothing is reported before the USDC is in the account');
      assert.ok(card.pendingDelays().includes(10000), 'it keeps reading');
      // the amount is not always known: the row then says Now
      next = tracked('3.2', {steps: THREE, stage: 'detected'}); await card.fire(10000);
      assert.equal(card.$('[data-k=steps] .row[data-step=detected] .stat').textContent, 'Now');
      next = tracked('8.2', {steps: THREE, stage: 'ready', arrived_usdc: '5'}); await card.fire(10000);
      assert.deepEqual(steps(card).map((s) => s[1]), ['done', 'done', 'done']);
      assert.equal(card.$('[data-role=arrived]').textContent, '$5.00 arrived. You’re ready to YEET.');
      assert.doesNotMatch(card.text(), /Deposit detected/);
      assert.deepEqual(card.reports().said, ['YEET card: $5.00 of USDC arrived in their YEET account. They now have $8.20 to YEET with.']);
    } finally { await card.close(); }
  });
}

test('the minimum line names the chosen network and never warns; without a minimum the line is as before', async () => {
  const two = fixture('fund-track').result; two._meta['yeet/deposit'].networks.push({network: 'base', address: '0x' + '1a'.repeat(20)});
  const card = await mount('fund', {bridge: 'openai', initial: two, tools: {yeet_fund: () => two}});
  try {
    assert.equal(line(card), 'Send at least 5 USDC on Solana to this address. YEET trades from USDC.');
    await card.click(card.$('.tabs button[data-network=base]'));
    assert.equal(line(card), 'Send at least 5 USDC on Base to this address. YEET trades from USDC.');
    assert.doesNotMatch(card.text(), /lost|refus|too small|won’t|will not/i);
  } finally { await card.close(); }
  const none = await mount('fund', {bridge: 'openai', initial: tracked('3.2', {steps: THREE, stage: 'waiting'}, {min_deposit_usdc: '0'})});
  try { assert.equal(line(none), 'Send USDC on Solana only. YEET trades from USDC.'); } finally { await none.close(); }
});

test('a card opened on a deposit that is already ready says so, reads no more and reports nothing by itself', async () => {
  const card = await mount('fund', {bridge: 'openai', initial: fixture('fund-track-ready').result, tools: {yeet_fund: () => fixture('fund-track-ready').result}});
  try {
    assert.deepEqual(steps(card).map((s) => s[1]), ['done', 'done', 'done']);
    assert.equal(card.$('[data-role=arrived]').textContent, 'Your USDC is here. You’re ready to YEET.');
    assert.deepEqual(card.pendingDelays().filter((ms) => ms === 10000), []); assert.deepEqual(card.reports().said, []);
  } finally { await card.close(); }
});

test('another coin than USDC: the card says it is in the account and that YEET trades from USDC, tells the model once, and keeps waiting', async () => {
  let next = tracked('3.2', {steps: ALL, stage: 'other_coin', coin: 'SOL'});
  const card = await mount('fund', {bridge: 'openai', initial: tracked('3.2', {steps: ALL, stage: 'waiting'}), tools: {yeet_fund: () => next}});
  try {
    await card.fire(10000);
    assert.equal(card.$('[data-role=other-coin]').textContent, 'We received SOL. It is in your account, but YEET trades from USDC.');
    assert.deepEqual(steps(card).map((s) => s[1]), ['now', 'todo', 'todo', 'todo'], 'no stage is claimed for it');
    assert.deepEqual(card.reports().said, ['YEET card: They sent SOL, not USDC. It is in their YEET account, but YEET trades from USDC, so they still need to send USDC to trade.']);
    await card.fire(10000);
    assert.equal(card.reports().said.length, 1); assert.ok(card.pendingDelays().includes(10000), 'still reading');
    assert.doesNotMatch(card.text(), NEVER_TRACKED);
    next = tracked('8.2', {steps: ALL, stage: 'ready', arrived_usdc: '5'}); await card.fire(10000);
    assert.equal(card.$('[data-role=other-coin]'), null); assert.equal(card.$('[data-role=arrived]').textContent, '$5.00 arrived. You’re ready to YEET.');
  } finally { await card.close(); }
  // A coin name that is not a plain symbol is not printed.
  const odd = await mount('fund', {bridge: 'openai', initial: tracked('3.2', {steps: ALL, stage: 'other_coin', coin: '<b>x</b>'})});
  try { assert.equal(odd.$('[data-role=other-coin]').textContent, 'We received another coin. It is in your account, but YEET trades from USDC.'); } finally { await odd.close(); }
});

test('after 30 minutes without a deposit the card says it is still waiting and stops reading; coming back reads again', async () => {
  let calls = 0, next = tracked('3.2', {steps: ALL, stage: 'waiting'});
  const card = await mount('fund', {bridge: 'openai', initial: tracked('3.2', {steps: ALL, stage: 'waiting'}), tools: {yeet_fund: () => { calls += 1; return next; }}});
  try {
    for (let i = 0; i < 179; i += 1) await card.fire(10000);
    assert.equal(card.$('[data-role=late]'), null, 'not before the 30 minutes are over'); assert.ok(card.pendingDelays().includes(10000));
    await card.fire(10000);
    assert.equal(calls, 180);
    assert.equal(card.$('[data-role=late]').textContent, 'Still waiting. This card will update when your USDC arrives; you can come back later.');
    assert.ok(!card.pendingDelays().includes(10000), 'no more reading on its own');
    assert.equal(address(card), TRACK_SOL, 'the address stays: it does not end');
    next = tracked('4.2', {steps: ALL, stage: 'ready', arrived_usdc: '1'});
    card.win.dispatchEvent(new card.win.Event('focus')); await flush();
    assert.equal(card.$('[data-role=late]'), null); assert.equal(card.$('[data-role=arrived]').textContent, '$1.00 arrived. You’re ready to YEET.');
  } finally { await card.close(); }
});

test('the ways the server names are the only ones shown: one way opens directly, none says adding funds is not available yet', async () => {
  // Asked for the card payment on an account that cannot use it: the address view, and no way back to a card payment.
  let card = await mount('fund', {bridge: 'openai', initial: tracked('3.2', {steps: ALL, stage: 'waiting'}, {method: 'card'})});
  try { assert.equal(address(card), TRACK_SOL); assert.equal(card.$('.fund-pick'), null); assert.equal(card.$('.amts'), null); assert.equal(card.$('[data-role=to-card]'), null); } finally { await card.close(); }
  // No method asked: still no choice screen.
  const plain = tracked('3.2', {steps: ALL, stage: 'waiting'}); delete plain.structuredContent.method;
  card = await mount('fund', {bridge: 'openai', initial: plain});
  try { assert.equal(address(card), TRACK_SOL); assert.equal(card.$('.fund-pick'), null); } finally { await card.close(); }
  const none = fixture('fund').result; none.structuredContent.methods = []; delete none.structuredContent.fund_url; delete none._meta;
  card = await mount('fund', {bridge: 'openai', initial: none, tools: {yeet_fund: () => none}});
  try {
    assert.equal(card.$('[data-k=fund-none]').textContent, 'Adding funds isn’t available here yet.');
    assert.equal(card.$('.fund-pick'), null); assert.equal(address(card), null); assert.equal(go(card), null);
    assert.deepEqual(card.pendingDelays().filter((ms) => ms === 10000), []);
  } finally { await card.close(); }
  // Both named, or none named: the two choices as before.
  const both = fixture('fund').result; both.structuredContent.methods = ['card', 'crypto'];
  card = await mount('fund', {bridge: 'openai', initial: both});
  try { assert.deepEqual(card.$$('.fund-pick .btn').map((b) => b.textContent), ['Deposit USDC', 'Pay by card']); } finally { await card.close(); }
});
