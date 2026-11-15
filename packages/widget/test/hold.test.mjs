// Press and hold: no button that leads to a trade runs on a single tap (owner, voice 39611). And the person never reads
// the word for what their wallet does: no "sign", "signing" or "signature" on any card ("sign in" and "sign out" stay).
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {test} from 'node:test';
import {fixture, fixtureDir, flush, mount, withExpiry} from './fake-host.mjs';

const VALID_MS = 110_000;
const trade = (card) => card.$('button[data-role=trade]');
const pending = () => new Promise(() => {});
const down = (card, el, at = {}) => { const e = new card.win.Event('pointerdown', {bubbles: true}); Object.assign(e, at); el.dispatchEvent(e); };
const send = (card, el, type, at = {}) => { const e = new card.win.Event(type, {bubbles: true}); Object.assign(e, at); el.dispatchEvent(e); };
const key = (card, el, type, k, extra = {}) => { const e = new card.win.Event(type, {bubbles: true, cancelable: true}); Object.assign(e, {key: k, ...extra}); el.dispatchEvent(e); return e; };
const click = (card, el, detail) => { const e = new card.win.Event('click', {bubbles: true, cancelable: true}); Object.defineProperty(e, 'detail', {value: detail}); el.dispatchEvent(e); };
const basket = (bridge = 'apps', name = 'basket') => mount('basket', {step: 'preview', bridge, initial: withExpiry(fixture(name).result, VALID_MS), tools: {execute_trade: pending}});
const traded = (card) => card.calls.filter((c) => c.name === 'execute_trade').length;

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: YEET runs only after a full hold; the fill shows while it is held; the hint says how`, async () => {
    const card = await basket(bridge);
    try {
      const b = trade(card);
      assert.ok(b.classList.contains('hold')); assert.ok(b.querySelector('.hold-fill'), 'the fill');
      assert.equal(b.getAttribute('aria-label'), 'Press and hold to YEET');
      assert.equal(card.$('[data-role=hold-hint]').textContent, 'Press and hold to YEET');
      down(card, b); assert.ok(b.classList.contains('holding'), 'filling');
      assert.ok(card.pendingDelays().includes(800), 'one hold timer of 800 ms');
      assert.equal(traded(card), 0, 'nothing yet');
      await card.fire(800);
      assert.equal(traded(card), 1); assert.equal(trade(card).dataset.phase, 'preparing');
    } finally { await card.close(); }
  });
}

test('letting go early, leaving the button, a scroll or a moved finger cancels the hold; nothing is traded', async () => {
  for (const [name, cancel] of [
    ['pointerup', (card, b) => send(card, b, 'pointerup')],
    ['pointerleave', (card, b) => send(card, b, 'pointerleave')],
    ['pointercancel (the browser took the touch for a scroll)', (card, b) => send(card, b, 'pointercancel')],
    ['a move of more than 12 px', (card, b) => send(card, b, 'pointermove', {clientX: 0, clientY: 30})],
    ['blur', (card, b) => send(card, b, 'blur')],
  ]) {
    const card = await basket();
    try {
      const b = trade(card);
      down(card, b, {clientX: 0, clientY: 0}); assert.ok(b.classList.contains('holding'), name);
      cancel(card, b);
      assert.ok(!b.classList.contains('holding'), `${name}: the fill is gone`);
      assert.ok(!card.pendingDelays().includes(800), `${name}: the timer is cleared`);
      await card.fire(800); assert.equal(traded(card), 0, name);
      // A small tremble does not cancel.
      down(card, b, {clientX: 0, clientY: 0}); send(card, b, 'pointermove', {clientX: 4, clientY: 5}); assert.ok(b.classList.contains('holding'), 'within 12 px');
      await card.fire(800); assert.equal(traded(card), 1, 'held to the end');
    } finally { await card.close(); }
  }
});

test('a tap or a click never trades: the hint answers instead; a secondary mouse button does not start a hold', async () => {
  const card = await basket();
  try {
    const b = trade(card);
    click(card, b, 1); await flush();
    assert.equal(traded(card), 0); assert.ok(card.$('[data-role=hold-hint]').classList.contains('nudge'), 'the hint is pointed out');
    await card.hold(b, 300); assert.equal(traded(card), 0, 'a short press');
    down(card, b, {button: 2}); assert.ok(!b.classList.contains('holding'));
  } finally { await card.close(); }
});

test('keyboard: Space or Enter held for the same time trades; released early it does not; key repeat starts nothing new', async () => {
  for (const k of [' ', 'Enter']) {
    const card = await basket();
    try {
      const b = trade(card);
      assert.equal(key(card, b, 'keydown', k).defaultPrevented, true, 'no click from the key itself');
      assert.ok(b.classList.contains('holding'));
      key(card, b, 'keyup', k); assert.ok(!b.classList.contains('holding'));
      await card.fire(800); assert.equal(traded(card), 0, 'released early');
      key(card, b, 'keydown', k); key(card, b, 'keydown', k, {repeat: true});
      assert.equal(card.pendingDelays().filter((ms) => ms === 800).length, 1, 'one timer');
      await card.fire(800); assert.equal(traded(card), 1);
    } finally { await card.close(); }
  }
});

test('screen reader: an activation with no pointer and no key arms the button and says so; the second one trades', async () => {
  const card = await basket();
  try {
    const b = trade(card);
    click(card, b, 0); await flush();
    assert.equal(traded(card), 0);
    assert.equal(b.getAttribute('aria-label'), 'Activate again to YEET');
    assert.equal(card.$('[data-role=hold-hint]').textContent, 'Activate again to YEET');
    assert.equal(card.$('[data-role=hold-hint]').getAttribute('role'), 'status');
    click(card, b, 0); await flush();
    assert.equal(traded(card), 1);
  } finally { await card.close(); }
});

test('SKEET is press and hold too; a button that cannot trade has no hold hint', async () => {
  const card = await basket('openai', 'basket-skeet');
  try {
    assert.equal(trade(card).getAttribute('aria-label'), 'Press and hold to SKEET');
    await card.hold(trade(card)); assert.equal(traded(card), 1);
  } finally { await card.close(); }
  const stale = await mount('basket', {step: 'preview', serverTools: false, initial: withExpiry(fixture('basket').result, -5000)});
  try { assert.equal(trade(stale).disabled, true); assert.equal(stale.$('[data-role=hold-hint]'), null); down(stale, trade(stale)); assert.ok(!trade(stale).classList.contains('holding')); } finally { await stale.close(); }
});

// "sign in", "signed in", "signing in", "sign-in", "sign out" are fine; the wallet's act is never named.
const SIGN = /\bsign(s|ed|ing)?\b(?![ -]?(in|out|up)\b)|\bsignatures?\b/i;
const VIEW_OF = {coin: 'coin', terms: 'terms', overview: 'overview', basket: 'basket', receipt: 'receipt', home: 'home', spin: 'wheel', lucky: 'lucky', portfolio: 'portfolio', leaderboard: 'leaderboard', error: 'basket', fund: 'fund', wheel: 'wheel', referral: 'referral'};

test('no card says sign, signing or signature: every fixture, as text and as labels', async () => {
  for (const f of readdirSync(fixtureDir).filter((x) => x.endsWith('.json'))) {
    const name = f.slice(0, -5), view = VIEW_OF[name.split('-')[0]];
    assert.ok(view, `${name}: a view`);
    const card = await mount(view, {bridge: 'openai', initial: withExpiry(fixture(name).result, VALID_MS)});
    try {
      const labels = card.$$('[aria-label],[title]').map((n) => `${n.getAttribute('aria-label') ?? ''} ${n.getAttribute('title') ?? ''}`).join(' | ');
      assert.doesNotMatch(card.text(), SIGN, name); assert.doesNotMatch(labels, SIGN, name);
    } finally { await card.close(); }
  }
});

test('no sentence in the card sources or in the contract texts a person can read names the wallet’s act', () => {
  for (const file of ['../src/yeet-card.js', '../src/wheel-card.js']) {
    const code = readFileSync(new URL(file, import.meta.url), 'utf8').replace(/^[ \t]*\/\/.*$/gm, '').replace(/\/\*[^]*?\*\//g, '');
    // String literals that read as words for a person: they hold a space or end a sentence.
    const said = [...code.matchAll(/'((?:[^'\\\n]|\\.)*)'|`((?:[^`\\]|\\.)*)`/g)].map((m) => m[1] ?? m[2]).filter((s) => /[A-Za-z] [A-Za-z]|[.…!?]$/.test(s) && !/[;=(){}]/.test(s));
    assert.ok(said.length > 10, `${file}: ${said.length} sentences found`);
    for (const s of said) assert.doesNotMatch(s, SIGN, `${file}: ${s}`);
  }
  const c = JSON.parse(readFileSync(new URL('../../../contracts/yeet-tools.json', import.meta.url), 'utf8'));
  const texts = [...Object.values(c.tools).flatMap((t) => [t.title, ...(t.visible ? [t.description, ...Object.values(t.invocation)] : [])]), ...Object.values(c['x-yeet-cards']).flatMap((k) => [k.title, k.description]),
    ...Object.values(c['x-yeet-scopes']), ...Object.values(c['x-yeet-errors']).flatMap((e) => [e.title, e.message]), ...c.$defs.proposal.properties.next.enum];
  for (const s of texts) assert.doesNotMatch(s, SIGN, s);
});
