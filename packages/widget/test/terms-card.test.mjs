// The terms card (yeet_terms, and the welcome card while the current terms wait in the chat): one row per statement in
// the server's order and words, each ticked by the person, a Read link per row, the optional ones apart, Accept and
// start only once every required row is ticked, then yeet_accept_terms with exactly what was ticked, reported once.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount} from './fake-host.mjs';
import {contract, validate} from '../../../contracts/validate.mjs';
import {cardHtml, toolMeta} from '../index.mjs';

const pending = () => fixture('terms').result;
const T = () => pending().structuredContent.terms;
const REQUIRED = () => T().statements.filter((s) => s.required);
const accepted = (t = T()) => ({structuredContent: {terms: {...t, accepted: true, accepted_at: '2026-11-15T14:02:11Z'}, overview: {...fixture('overview-new').result.structuredContent, terms: {...t, accepted: true, accepted_at: '2026-11-15T14:02:11Z'}}}});
const refusal = (body) => ({isError: true, content: [{type: 'text', text: JSON.stringify({message: 'x', retryable: false, ...body})}]});
const rows = (card) => card.$$('.ct-row');
const tickBox = (card, id) => card.$(`.ct-row[data-id=${id}] .ct-tick`);
const go = (card) => card.$('[data-role=terms-accept],[data-role=terms-retry]');
const progress = (card) => card.$('.ct-prog').textContent;
async function tickAll(card, ids = REQUIRED().map((s) => s.id)) { for (const id of ids) await card.click(tickBox(card, id)); }

test('contract: yeet_terms carries the terms card; the card may call yeet_accept_terms (with its build); tools-9', () => {
  assert.equal(contract.tools.yeet_terms.card, 'terms');
  assert.equal(contract['x-yeet-cards'].terms.uri, 'ui://yeet/terms-v1.html');
  assert.equal(toolMeta('yeet_terms')['openai/outputTemplate'], 'ui://yeet/terms-v1.html');
  const accept = contract.tools.yeet_accept_terms;
  assert.equal(accept.widgetAccessible, true); assert.equal(accept.visible, true, 'the old list path: the model can still call it');
  assert.deepEqual(validate(accept.inputSchema, {version: '2026-11-15', confirmed: ['risk'], card_build: 'abcdef0'}), []);
  assert.equal(contract['x-yeet-app'].tools_version, 'tools-9');
  assert.equal(contract['x-yeet-app'].tools_versions_past.at(-1), 'tools-8');
  for (const name of ['terms', 'terms-accepted', 'overview-terms']) {
    const {tool, result} = fixture(name);
    assert.deepEqual(validate(contract.tools[tool].outputSchema, result.structuredContent), [], name);
  }
});

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: one row per statement, in the server's order and words, each with its Read link; optional apart; nothing ticked`, async () => {
    const card = await mount('terms', {bridge, initial: pending()});
    try {
      const c = card.$('.yc.consent');
      assert.equal(c.querySelector('.yc-h .tt').textContent, 'The yeet rules');
      assert.equal(c.querySelector('.yc-h .meta').textContent, 'Version Nov 15, 2026');
      assert.deepEqual(rows(card).map((r) => r.dataset.id), T().statements.map((s) => s.id));
      assert.deepEqual(rows(card).map((r) => r.querySelector('.ct-tx').textContent), T().statements.map((s) => s.text), 'exactly the server text');
      assert.deepEqual(rows(card).map((r) => r.querySelector('a.ct-read').getAttribute('href')), T().statements.map((s) => s.url));
      assert.deepEqual(rows(card).map((r) => r.querySelector('a.ct-read').textContent), T().statements.map(() => 'Read'));
      for (const r of rows(card)) { const b = r.querySelector('.ct-tick'); assert.equal(b.getAttribute('role'), 'checkbox'); assert.equal(b.getAttribute('aria-checked'), 'false'); }
      const groups = card.$$('.ct-rows[role=group]');
      assert.deepEqual(groups.map((g) => g.getAttribute('aria-label')), ['Required', 'Optional']);
      assert.deepEqual([...groups[1].querySelectorAll('.ct-row')].map((r) => r.dataset.id), ['product_email']);
      assert.equal(card.$('.ct-l').textContent, 'Optional');
      assert.equal(progress(card), `0 of ${REQUIRED().length} ticked`);
      assert.equal(go(card).textContent, 'Accept and start'); assert.equal(go(card).disabled, true);
      // No tick-all of any kind: the only buttons are the rows and the one accept button.
      assert.equal(card.$$('button').length, T().statements.length + 1);
      assert.doesNotMatch(card.text(), /select all|accept all|tick all|all of the above/i);
      const fine = card.$('[data-role=no-guarantee]');
      assert.equal(fine.textContent, '*winning is not guaranteed.'); assert.equal(c.lastElementChild, fine, 'at the bottom');
      assert.deepEqual(card.calls, []); assert.deepEqual(card.reports().said, []);
    } finally { await card.close(); }
  });

  test(`${bridge}: the whole row toggles; the count follows; only every required row enables the button; optional never gates`, async () => {
    const card = await mount('terms', {bridge, initial: pending()});
    try {
      const n = REQUIRED().length;
      await card.click(card.$('.ct-row[data-id=risk] .ct-tx'));
      assert.equal(tickBox(card, 'risk').getAttribute('aria-checked'), 'true'); assert.equal(card.$('.ct-row[data-id=risk]').dataset.on, 'true');
      assert.equal(progress(card), `1 of ${n} ticked`);
      await card.click(tickBox(card, 'risk'));
      assert.equal(tickBox(card, 'risk').getAttribute('aria-checked'), 'false', 'a second tap unticks');
      await card.click(tickBox(card, 'product_email'));
      assert.equal(progress(card), `0 of ${n} ticked`, 'the optional row is not counted'); assert.equal(go(card).disabled, true);
      await tickAll(card, REQUIRED().slice(0, -1).map((s) => s.id));
      assert.equal(progress(card), `${n - 1} of ${n} ticked`); assert.equal(go(card).disabled, true);
      await card.click(tickBox(card, REQUIRED().at(-1).id));
      assert.equal(progress(card), `${n} of ${n} ticked`); assert.equal(go(card).disabled, false);
      await card.click(tickBox(card, 'product_email'));
      assert.equal(go(card).disabled, false, 'unticking the optional row changes nothing');
    } finally { await card.close(); }
  });

  test(`${bridge}: Accept and start sends the version and exactly the ticked ids, shows the busy state, then You're in, reported once`, async () => {
    let release; const gate = new Promise((r) => { release = r; });
    const card = await mount('terms', {bridge, initial: pending(), tools: {yeet_accept_terms: async () => { await gate; return accepted(); }}});
    try {
      await tickAll(card); await card.click(tickBox(card, 'product_email'));
      await card.click(go(card));
      assert.deepEqual(card.calls, [{name: 'yeet_accept_terms', args: {version: '2026-11-15', confirmed: T().statements.map((s) => s.id)}}]);
      assert.equal(card.$('.yc.consent').dataset.state, 'accepting');
      assert.equal(go(card).textContent, 'Accepting…'); assert.equal(go(card).disabled, true); assert.equal(go(card).getAttribute('aria-busy'), 'true');
      assert.ok(card.$$('.ct-tick').every((b) => b.disabled), 'rows hold still while it saves');
      release(); await flush();
      assert.equal(card.$('.yc.consent').dataset.state, 'done');
      assert.equal(card.$('.ct-done').textContent, 'You’re in.');
      assert.equal(go(card), null, 'nothing left to press');
      const {context, said} = card.reports();
      assert.equal(said.length, 1, 'one chat message, so the conversation goes on');
      assert.match(said[0], /^YEET card: The person ticked every required statement and accepted the YEET terms, version 2026-11-15, in the card\. Optional statements ticked: "Send me YEET product emails\."\. The acceptance is recorded\.$/);
      assert.ok(context.at(-1).includes('accepted the YEET terms, version 2026-11-15'));
      await card.deliver(pending()); await flush();
      assert.equal(card.reports().said.length, 1, 'never reported twice');
    } finally { await card.close(); }
  });

  test(`${bridge}: a failed save shows the error with Try again, keeps the ticks, and the retry records it`, async () => {
    let fail = true;
    const card = await mount('terms', {bridge, initial: pending(), tools: {yeet_accept_terms: () => (fail ? refusal({error: 'TEMPORARILY_UNAVAILABLE', retryable: true}) : accepted())}});
    try {
      await tickAll(card); await card.click(go(card));
      assert.equal(card.$('.yc.consent').dataset.state, 'error');
      assert.match(card.$('[role=alert]').textContent, /Nothing was recorded/);
      assert.equal(go(card).dataset.role, 'terms-retry'); assert.equal(go(card).textContent, 'Try again'); assert.equal(go(card).disabled, false);
      assert.equal(progress(card), `${REQUIRED().length} of ${REQUIRED().length} ticked`, 'ticks kept');
      assert.deepEqual(card.reports().said, [], 'nothing reported for a failure');
      fail = false; await card.click(go(card));
      assert.equal(card.calls.length, 2); assert.deepEqual(card.calls[1].args, card.calls[0].args);
      assert.equal(card.$('.yc.consent').dataset.state, 'done');
    } finally { await card.close(); }
  });

  test(`${bridge}: terms that changed meanwhile come back as the new rows, unticked; already accepted shows the accepted state`, async () => {
    const next = {...T(), version: '2026-11-20', statements: [...T().statements.slice(0, 2), {id: 'new_one', text: 'A new line.', url: 'https://yeet.win/terms#section-9', required: true}]};
    const card = await mount('terms', {bridge, initial: pending(), tools: {yeet_accept_terms: () => refusal({error: 'TERMS_REQUIRED', terms: next, reason: 'version', missing: ['risk']})}});
    try {
      await tickAll(card); await card.click(go(card));
      assert.deepEqual(rows(card).map((r) => r.dataset.id), ['risk', 'eligibility', 'new_one']);
      assert.equal(card.$('.yc-h .meta').textContent, 'Version Nov 20, 2026');
      assert.equal(progress(card), '0 of 3 ticked'); assert.equal(go(card).disabled, true);
      assert.match(card.text(), /The rules changed\. Tick them again\./);
      assert.equal(card.$('[data-role=terms-required]'), null, 'not the one-line waiting state');
    } finally { await card.close(); }
    const done = await mount('terms', {bridge, initial: fixture('terms-accepted').result});
    try {
      assert.equal(done.$('.yc.consent').dataset.state, 'accepted');
      assert.match(done.text(), /You accepted these rules on Nov 15, 2026\./);
      assert.equal(done.$('[data-role=terms-accept]'), null);
      assert.ok(done.$$('.ct-tick').every((b) => b.disabled && b.getAttribute('aria-checked') === 'true'));
      assert.equal(done.$$('.ct-row').length, REQUIRED().length);
    } finally { await done.close(); }
  });

  test(`${bridge}: the welcome card with the terms waiting is the terms card, no welcome; after Accept it is the welcome card`, async () => {
    const card = await mount('overview', {bridge, initial: fixture('overview-terms').result, tools: {yeet_accept_terms: () => accepted()}});
    try {
      assert.ok(card.$('.yc.consent'), 'the terms card');
      assert.equal(card.$('.ov'), null, 'no numbers grid'); assert.equal(card.$('.chips'), null, 'no chips');
      assert.deepEqual(rows(card).map((r) => r.dataset.id), T().statements.map((s) => s.id));
      await tickAll(card); await card.click(go(card));
      assert.deepEqual(card.calls.map((c) => c.name), ['yeet_accept_terms']);
      assert.equal(card.$('.yc.consent'), null);
      assert.ok(card.$('.yc.overview'), 'the welcome card');
      assert.equal(card.$('.ov-wel').textContent, 'Welcome back,');
      assert.match(card.text(), /You’re in\./);
      assert.equal(card.reports().said.length, 1);
    } finally { await card.close(); }
  });

  test(`${bridge}: the welcome card with the terms accepted is unchanged`, async () => {
    for (const name of ['overview', 'overview-new']) {
      const card = await mount('overview', {bridge, initial: fixture(name).result});
      try {
        assert.equal(card.$('.yc.consent'), null, name); assert.ok(card.$('.yc.overview .ov'), name);
        assert.equal(card.$$('button').length, 0, `${name}: no action of its own`);
      } finally { await card.close(); }
    }
  });
}

test('page mode: the welcome card stays the welcome card (the YEET page has the checkboxes)', async () => {
  const r = fixture('overview-terms').result; r.structuredContent.terms.mode = 'page';
  const card = await mount('overview', {initial: r});
  try { assert.equal(card.$('.yc.consent'), null); assert.ok(card.$('.yc.overview')); } finally { await card.close(); }
});

test('the owner rules hold in every state: no arrow, no lock, never "type in the chat", 44 px targets in the stylesheet', () => {
  for (const view of ['terms', 'overview']) {
    const html = cardHtml(view);
    const script = html.slice(html.indexOf('<script>'));
    const block = script.slice(script.indexOf('function renderConsent'), script.indexOf('function consentRow'));
    assert.ok(block.length > 500, view);
    assert.doesNotMatch(block, /i-arrow|i-send|i-lock|[→›➜»]/, `${view}: no arrow, no lock`);
    assert.doesNotMatch(block, /type|in the chat/i, `${view}: never tells them to type`);
    assert.match(html, /\.ct-tick\{[^}]*min-height:48px/); assert.match(html, /\.ct-read\{[^}]*min-height:44px/);
  }
  assert.doesNotMatch(cardHtml('basket'), /renderConsent/, 'only the terms and welcome cards carry it');
});
