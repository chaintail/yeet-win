// The basket is one card that changes in place (founder, 2026-11-14): the coins at the top with a stepper each when
// there are several (none for one coin), and "Preview YEET". Preview YEET locks the shares, each stepper gives way to
// that coin's estimated output, and the button becomes the press-and-hold YEET button. "Change" unlocks.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount, withExpiry} from './fake-host.mjs';

const VALID_MS = 110_000;
const parts = (card) => card.$$('.row [data-role=parts]').map((o) => Number(o.textContent));
const pcs = (card) => card.$$('.row [data-role=share]').map((o) => Number(o.textContent.replace('%', '')));
const usds = (card) => card.$$('.row [data-role=share]').map((o) => o.nextElementSibling.textContent);
const trade = (card) => card.$('button[data-role=trade]');
const preview = (card) => card.$('button[data-role=preview]');

/** A host that re-quotes the parts the card asks for, at the next revision, with a fresh code. */
function quoteHost(base) {
  let revision = base.structuredContent.revision;
  return (args) => {
    const p = structuredClone(base); revision += 1; p.structuredContent.revision = revision;
    if (args.legs) p.structuredContent.legs = p.structuredContent.legs.map((l, i) => ({...l, parts: args.legs[i].parts})).filter((l) => l.parts > 0);
    p._meta['yeet/confirm'] = {code: `Q${String(revision).padStart(42, 'x')}`, expires_at: new Date(Date.now() + VALID_MS).toISOString().replace(/\.\d+Z$/, 'Z')};
    return p;
  };
}
const single = () => {
  const r = withExpiry(fixture('basket').result, VALID_MS);
  r.structuredContent.legs = [{...r.structuredContent.legs[0], parts: 1}];
  return r;
};

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: edit: a multi-coin basket has one stepper per coin; a step keeps the shares at 100% and repaints the dollars`, async () => {
    const start = withExpiry(fixture('basket').result, VALID_MS);
    const card = await mount('basket', {bridge, initial: start, tools: {yeet_quote: quoteHost(start)}});
    try {
      assert.equal(card.$('.yc.basket').dataset.step, 'edit');
      assert.equal(card.$$('.row .stp').length, 3, 'one stepper per coin');
      assert.equal(card.$('[data-role=spend] .lbl').textContent, 'You spend');
      assert.equal(preview(card).textContent, 'Preview YEET');
      assert.equal(trade(card), null); assert.equal(card.$('.kv'), null); assert.equal(card.$('.route'), null);
      for (const b of card.$$('.stp button')) assert.doesNotMatch(b.textContent, /[←→↑↓]/, 'no arrow glyphs');
      assert.equal(pcs(card).reduce((a, b) => a + b, 0), 100);
      await card.click(card.$$('.row')[1].querySelector('button[aria-label^=More]'));
      assert.deepEqual(parts(card), [4, 4, 3]);
      assert.equal(pcs(card).reduce((a, b) => a + b, 0), 100, 'still 100%');
      assert.deepEqual(usds(card), ['$7.27', '$7.27', '$5.45']);
    } finally { await card.close(); }
  });

  test(`${bridge}: a single coin has no stepper, in edit or locked`, async () => {
    const card = await mount('basket', {bridge, initial: single()});
    try {
      assert.equal(card.$$('.row').length, 1); assert.equal(card.$('.row .stp'), null);
      assert.deepEqual(pcs(card), [100]);
      await card.preview();
      assert.equal(card.$('.row .stp'), null);
      assert.ok(card.$('.row [data-role=get]'));
    } finally { await card.close(); }
  });

  test(`${bridge}: Preview YEET locks the shares: estimates replace the steppers, the button is press and hold, Change returns to edit`, async () => {
    const start = withExpiry(fixture('basket').result, VALID_MS);
    const card = await mount('basket', {bridge, initial: start, tools: {yeet_quote: quoteHost(start), execute_trade: () => new Promise(() => {})}});
    try {
      await card.preview();
      assert.equal(card.$('.yc.basket').dataset.step, 'preview');
      assert.equal(card.$$('.row .stp').length, 0, 'the steppers are gone');
      assert.deepEqual(card.$$('.row [data-role=get] b').map((e) => e.textContent), ['≈ 4.4 WIF', '≈ 2,681 BOME', '≈ 187.2 PENGU']);
      assert.deepEqual(pcs(card), [40, 30, 30], 'the shares stay visible');
      assert.equal(card.$('.amts'), null, 'the amount is locked too');
      assert.equal(card.$$('.row button').length, 0, 'nothing in a row can change the proportions');
      assert.equal(preview(card), null);
      assert.equal(trade(card).getAttribute('aria-label'), 'Press and hold to YEET'); assert.ok(trade(card).classList.contains('hold'));
      assert.equal(card.$('[data-role=change]').textContent, 'Change'); assert.ok(card.$('[data-role=change]').classList.contains('tx'), 'a small text action');
      assert.equal(card.$('.route'), null); assert.equal(card.$('.kv'), null);
      // Change: the steppers come back and the quote is dropped; Preview YEET then asks for a fresh one.
      await card.change();
      assert.equal(card.$('.yc.basket').dataset.step, 'edit');
      assert.equal(card.$$('.row .stp').length, 3); assert.equal(trade(card), null);
      const before = card.calls.length;
      await card.preview();
      assert.deepEqual(card.calls.slice(before), [{name: 'yeet_quote', args: {proposal_id: 'p_k3m9x2q7v4b8n1c5z6wa'}}]);
      assert.equal(card.$('.yc.basket').dataset.step, 'preview');
      assert.equal(trade(card).disabled, false);
    } finally { await card.close(); }
  });

  test(`${bridge}: the quote behind Preview YEET is the one for the edited proportions, and the trade sends that revision`, async () => {
    const start = withExpiry(fixture('basket').result, VALID_MS);
    const card = await mount('basket', {bridge, initial: start, tools: {yeet_quote: quoteHost(start), execute_trade: () => new Promise(() => {})}});
    try {
      await card.click(card.$$('.row')[2].querySelector('button[aria-label^=Less]'));
      assert.deepEqual(card.calls.at(-1), {name: 'yeet_quote', args: {proposal_id: 'p_k3m9x2q7v4b8n1c5z6wa', legs: [{symbol: 'WIF', parts: 4}, {symbol: 'BOME', parts: 3}, {symbol: 'PENGU', parts: 2}]}});
      await card.preview();
      assert.deepEqual(pcs(card), [45, 33, 22], 'locked at 4:3:2');
      await card.hold(trade(card)); await flush();
      const exec = card.calls.find((c) => c.name === 'execute_trade');
      assert.equal(exec.args.revision, 2, 'the requoted revision');
    } finally { await card.close(); }
  });

  test(`${bridge}: while the quote for Preview YEET loads the button says so; a failure keeps the card in edit with its error line`, async () => {
    const start = withExpiry(fixture('basket').result, -1000);
    let answer; const pending = new Promise((r) => { answer = r; });
    const card = await mount('basket', {bridge, initial: start, tools: {yeet_quote: () => pending}});
    try {
      await card.click(preview(card));
      assert.equal(preview(card).textContent, 'Getting your quote…'); assert.equal(preview(card).disabled, true);
      answer({isError: true, content: [{type: 'text', text: JSON.stringify({error: 'TEMPORARILY_UNAVAILABLE', message: 'x', retryable: true})}]}); await flush(12);
      assert.equal(card.$('.yc.basket').dataset.step, 'edit');
      assert.ok(card.$('[data-k=problem][role=alert]'));
      assert.equal(preview(card).textContent, 'Preview YEET'); assert.equal(card.$$('.row .stp').length, 3);
    } finally { await card.close(); }
  });
}
