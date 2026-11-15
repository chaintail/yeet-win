// Terms not accepted (an older conversation, or a new version of the terms): any card shows one line and tells the
// model once; the terms themselves are never drawn in a card. And the win code card: one input that starts with WIN,
// Apply and Skip through the card-only tool, reported to the model.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount} from './fake-host.mjs';
import {contract, validate} from '../../../contracts/validate.mjs';

const TERMS = (mode = 'chat') => ({
  accepted: false, version: '2026-11-13', mode, terms_url: 'https://yeet.win/terms', privacy_url: 'https://yeet.win/privacy',
  page_url: 'https://chatgpt.yeet.win/account/terms',
  statements: [{id: 'terms', text: 'You agree to the YEET Terms and Conditions.', url: 'https://yeet.win/terms', required: true}],
});
const body = (mode) => ({error: 'TERMS_REQUIRED', message: 'Accept the YEET terms in the chat to continue.', retryable: false, terms: TERMS(mode)});
// The server sends the refusal as an error result with no structuredContent (the tools' output schemas describe
// successes only; an MCP client checks any structuredContent against them). The text carries the whole refusal; the
// card-only _meta["yeet/failure"] repeats what a card draws, for the bridge that hands it only toolOutput and _meta.
const refused = (mode) => ({isError: true, content: [{type: 'text', text: JSON.stringify(body(mode))}],
  _meta: {[contract['x-yeet-meta'].failure]: {error: 'TERMS_REQUIRED', message: body(mode).message, terms: {mode, page_url: TERMS(mode).page_url}}}});
const line = (card) => card.$('[data-role=terms-required]');
const opened = (card) => card.outbound.filter((o) => o.via === 'openExternal' || o.msg?.method === 'ui/open-link').map((o) => o.msg.href ?? o.msg.params.url);

test('contract: TERMS_REQUIRED is a failure that carries the terms; every tool but the overview and the terms tools can answer it', () => {
  assert.deepEqual(validate(contract.$defs.failure, JSON.parse(refused('chat').content[0].text)), []);
  assert.deepEqual(validate(contract.$defs.failure, JSON.parse(refused('page').content[0].text)), []);
  for (const [name, t] of Object.entries(contract.tools)) assert.equal(t.errors.includes('TERMS_REQUIRED'), !['yeet_overview', 'yeet_terms', 'yeet_how_it_works'].includes(name), name);
  const accept = contract.tools.yeet_accept_terms;
  // The terms card records what the person ticked themselves (test/terms-card.test.mjs); the model may still call it.
  assert.equal(accept.visible, true); assert.equal(accept.widgetAccessible, true); assert.equal(accept.card, null);
  // It only adds a record, and a first acceptance stands: a write, not a destructive one.
  assert.deepEqual(accept.annotations, {readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false});
  assert.equal(contract['x-yeet-meta'].failure, 'yeet/failure');
  for (const mode of ['chat', 'page']) assert.equal(Object.hasOwn(refused(mode), 'structuredContent'), false, 'an error result has no structuredContent');
  assert.equal(contract.tools.yeet_terms.annotations.readOnlyHint, true); assert.equal(contract.tools.yeet_terms.card, 'terms');
  for (const s of TERMS().statements) assert.deepEqual(validate(contract.$defs.terms_statement, s), []);
});

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: a card handed TERMS_REQUIRED shows the one line, no error card, and tells the model once`, async () => {
    for (const view of ['basket', 'fund', 'portfolio', 'wheel', 'referral']) {
      const card = await mount(view, {bridge, initial: refused('chat')});
      try {
        assert.equal(line(card).textContent, 'Accept the YEET terms in the chat to continue', view);
        assert.equal(card.$('[role=alert]'), null, `${view}: not an error card`);
        assert.equal(card.$('[data-role=terms-link]'), null, `${view}: nothing to open in chat mode`);
        const {context, said} = card.reports();
        assert.equal(context.filter((t) => t.includes('has not accepted the current YEET terms')).length, 1, view);
        assert.match(context.at(-1), /The statements are in yeet_terms; yeet_accept_terms records the acceptance\./);
        assert.deepEqual(said, [], 'context only');
      } finally { await card.close(); }
    }
  });

  test(`${bridge}: a card whose own call is refused for the terms switches to the line; an answer after the acceptance brings the card back`, async () => {
    let accepted = false;
    const card = await mount('fund', {bridge, initial: fixture('fund-card').result, tools: {yeet_fund: () => (accepted ? fixture('fund-card').result : refused('chat'))}});
    try {
      assert.equal(line(card), null);
      await card.click(card.$('a[data-role=fund]')); await card.fire(10000);
      assert.ok(line(card), 'the balance read was refused');
      accepted = true;
      card.win.dispatchEvent(new card.win.Event('focus')); await flush();
      assert.equal(line(card), null, 'back to the card');
      assert.ok(card.$('[data-k=usdc]'));
    } finally { await card.close(); }
  });

  test(`${bridge}: page mode shows the link to the YEET terms page and opens it through the host`, async () => {
    const card = await mount('basket', {bridge, initial: refused('page')});
    try {
      assert.equal(line(card).querySelector('.msg').textContent, 'Accept the YEET terms to continue.');
      await card.click(card.$('[data-role=terms-link]'));
      assert.deepEqual(opened(card), ['https://chatgpt.yeet.win/account/terms']);
      assert.match(card.reports().context.at(-1), /links to the YEET terms page, where they accept/);
    } finally { await card.close(); }
  });

  test(`${bridge}: the win code card starts with WIN; Apply sends it through apply_referral, shows the result and reports it`, async () => {
    const open = fixture('referral').result;
    const card = await mount('referral', {bridge, initial: open, tools: {apply_referral: ({code}) => ({structuredContent: {status: 'applied', code, default_code: 'WIN'}})}});
    try {
      assert.equal(card.$('[data-role=ref-code]').value, 'WIN');
      assert.deepEqual(card.$$('button').map((b) => b.textContent), ['Apply', 'Skip']);
      await card.click(card.$('[data-role=ref-apply]')); await flush();
      assert.deepEqual(card.calls.at(-1), {name: 'apply_referral', args: {code: 'WIN'}});
      assert.equal(card.$('[data-k=ref-done]').textContent, 'Win code WIN is on your account.');
      assert.equal(card.$('[data-role=ref-code]'), null, 'applied once: no input any more');
      assert.match(card.reports().said.at(-1), /^YEET card: The person applied the win code WIN\./);
    } finally { await card.close(); }
  });

  test(`${bridge}: Skip records the skip and tells the model not to ask again`, async () => {
    const card = await mount('referral', {bridge, initial: fixture('referral').result, tools: {apply_referral: () => ({structuredContent: {status: 'skipped', code: null, default_code: 'WIN'}})}});
    try {
      await card.click(card.$('[data-role=ref-skip]')); await flush();
      assert.deepEqual(card.calls.at(-1), {name: 'apply_referral', args: {skip: true}});
      assert.equal(card.$('[data-role=ref-skip]'), null, 'skipped: only the input stays');
      assert.ok(card.$('[data-role=ref-code]'));
      assert.match(card.reports().said.at(-1), /skipped the win code\./);
    } finally { await card.close(); }
  });
}

test('contract: the win code tools; the scope that prepares a trade is yeet:prepare, with yeet:trade as its old name', () => {
  assert.equal(contract.tools.yeet_referral.card, 'referral'); assert.equal(contract.tools.yeet_referral.visible, true);
  assert.equal(contract.tools.apply_referral.visible, false); assert.equal(contract.tools.apply_referral.widgetAccessible, true);
  assert.deepEqual(validate(contract.tools.apply_referral.inputSchema, {code: 'WIN'}), []);
  assert.deepEqual(validate(contract.tools.apply_referral.inputSchema, {skip: true}), []);
  assert.notDeepEqual(validate(contract.tools.apply_referral.inputSchema, {code: 'not a code!'}), []);
  assert.deepEqual(Object.keys(contract['x-yeet-scopes']), ['yeet:read', 'yeet:write', 'yeet:prepare']);
  assert.deepEqual(contract['x-yeet-scope-aliases'], {'yeet:trade': 'yeet:prepare'});
  assert.equal(contract['x-yeet-scopes']['yeet:prepare'], 'Prepare trades for you to confirm yourself.');
  assert.ok(!JSON.stringify(contract.tools).includes('yeet:trade'));
});
