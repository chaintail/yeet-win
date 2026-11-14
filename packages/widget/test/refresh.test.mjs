// A card from before the last deploy: every template carries its build, sends it with its own tool calls and compares
// it with the server's card build on every result. A stale card shows "Refresh YEET in ChatGPT" with the link to the
// page where apps are managed, and tells the model once.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount, withExpiry} from './fake-host.mjs';
import {contract, validate} from '../../../contracts/validate.mjs';
import {APP, VIEWS, cardBuild, cardHtml} from '../index.mjs';

const OLD = 'a'.repeat(40), NEW = 'b'.repeat(40);
const built = (view, build = OLD) => cardHtml(view, {build});
const withBuild = (r, build) => ({...r, _meta: {...(r._meta ?? {}), 'yeet/build': build}});
const line = (card) => card.$('[data-role=refresh-app]');
const opened = (card) => card.outbound.filter((o) => o.via === 'openExternal' || o.msg?.method === 'ui/open-link').map((o) => o.msg.href ?? o.msg.params.url);

test('the app page is one constant; the build id comes from YEET_CARD_BUILD and is stamped into every template', () => {
  assert.deepEqual(APP, {manage_url: 'https://chatgpt.com/plugins?directoryTab=personal', refresh_label: 'Refresh YEET in ChatGPT', refresh_steps: 'open YEET there, select Refresh, then start a new chat'});
  assert.equal(cardBuild({YEET_CARD_BUILD: OLD}), OLD); assert.equal(cardBuild({}), null); assert.equal(cardBuild({YEET_CARD_BUILD: 'not a sha'}), null);
  for (const v of VIEWS) {
    assert.ok(built(v).includes(`const BUILD="${OLD}";`), v);
    assert.ok(cardHtml(v, {build: null}).includes('const BUILD=null;'), `${v}: a local build has none`);
    assert.equal((built(v).match(/chatgpt\.com\/plugins/g) ?? []).length, 1, `${v}: the link is stamped once, from the contract`);
  }
});

test('contract: every tool a card may call takes card_build (optional); the others do not', () => {
  for (const [name, t] of Object.entries(contract.tools)) {
    assert.equal(Object.hasOwn(t.inputSchema.properties ?? {}, 'card_build'), t.widgetAccessible, name);
    if (t.widgetAccessible) assert.ok(!(t.inputSchema.required ?? []).includes('card_build'), `${name}: optional`);
  }
  assert.deepEqual(validate(contract.tools.trade_status.inputSchema, {trade_id: 't_abcdefghij0123456789', card_build: OLD}), []);
  assert.notDeepEqual(validate(contract.tools.trade_status.inputSchema, {trade_id: 't_abcdefghij0123456789', card_build: 'zz'}), []);
  assert.equal(contract['x-yeet-meta'].build, 'yeet/build');
});

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: a card sends its build with its own calls; an answer from a newer server makes it show the refresh line and tell the model once`, async () => {
    const card = await mount('leaderboard', {bridge, html: built('leaderboard'), initial: withBuild(fixture('leaderboard').result, OLD),
      tools: {yeet_leaderboard: () => withBuild(fixture('leaderboard-winners').result, NEW)}});
    try {
      assert.equal(line(card), null, 'same build: nothing to refresh');
      await card.click(card.$('.tabs button[data-tab="winners"]'));
      assert.deepEqual(card.calls.at(-1).args, {board: 'winners', window: 'today', card_build: OLD});
      assert.equal(line(card).textContent, 'YEET was updated. Refresh YEET in ChatGPT');
      assert.equal(card.$$('[data-role=refresh-app]').length, 1);
      await card.click(card.$('[data-role=refresh-link]'));
      assert.deepEqual(opened(card), ['https://chatgpt.com/plugins?directoryTab=personal'], 'opened through the host');
      const {context, said} = card.reports();
      assert.equal(context.at(-1), 'YEET card: This card comes from an older version of YEET than the server runs. Refresh: https://chatgpt.com/plugins?directoryTab=personal (open YEET there, select Refresh, then start a new chat).');
      assert.deepEqual(said, [], 'context only: the model says it, the card does not post for the person');
      await card.click(card.$('.tabs button[data-tab="best_trade"]')); await flush();
      assert.equal(card.reports().context.filter((t) => t.includes('needs a refresh')).length <= 2, true);
      assert.equal(card.$$('[data-role=refresh-app]').length, 1, 'one line however many answers');
    } finally { await card.close(); }
  });

  test(`${bridge}: a stale template is seen on the first result it is handed, on any card`, async () => {
    for (const [view, name] of [['overview', 'overview'], ['basket', 'basket'], ['fund', 'fund'], ['wheel', 'wheel'], ['receipt', 'receipt-success']]) {
      const card = await mount(view, {bridge, html: built(view), initial: withBuild(withExpiry(fixture(name).result, 110_000), NEW)});
      try { assert.ok(line(card), view); assert.ok(line(card).closest('.yc'), `${view}: inside the card`); } finally { await card.close(); }
    }
  });
}

test('a local build, or a server that names no build, never reads as stale; the card then sends no build either', async () => {
  let card = await mount('leaderboard', {bridge: 'openai', initial: withBuild(fixture('leaderboard').result, NEW), tools: {yeet_leaderboard: () => fixture('leaderboard-winners').result}});
  try {
    assert.equal(line(card), null);
    await card.click(card.$('.tabs button[data-tab="winners"]'));
    assert.deepEqual(card.calls.at(-1).args, {board: 'winners', window: 'today'});
  } finally { await card.close(); }
  card = await mount('leaderboard', {bridge: 'openai', html: built('leaderboard'), initial: fixture('leaderboard').result});
  try { assert.equal(line(card), null, 'an older server sends no build'); } finally { await card.close(); }
});

test('the host no longer knows a tool the card calls (a stale tool list): the card shows the refresh line', async () => {
  const card = await mount('leaderboard', {bridge: 'openai', html: built('leaderboard'), initial: fixture('leaderboard').result,
    tools: {yeet_leaderboard: () => { throw new Error('Tool yeet_leaderboard not found'); }}});
  try {
    await card.click(card.$('.tabs button[data-tab="winners"]')); await flush();
    assert.ok(line(card)); assert.match(card.text(), /That board couldn’t load/);
  } finally { await card.close(); }
});

// ---- An older tool list (docs/CARDS.md "Tools version"): the overview answers APP_OUTDATED and nothing was loaded ----
for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: the welcome card handed APP_OUTDATED shows "Update YEET", one sentence and the button to the app page; never an empty card`, async () => {
    const outdated = fixture('error-APP_OUTDATED').result;
    assert.equal(Object.hasOwn(outdated, 'structuredContent'), false, 'an error result has no structuredContent');
    assert.deepEqual(validate(contract.$defs.failure, JSON.parse(outdated.content[0].text)), []);
    // The current card, and a card from an older build that is told the server's newer build with the same answer.
    for (const html of [undefined, built('overview')]) {
      const card = await mount('overview', {bridge, ...(html ? {html} : {}), initial: html ? withBuild(outdated, NEW) : outdated});
      try {
        const box = card.$('[data-role=app-update]');
        assert.ok(box, 'the update state'); assert.equal(box.dataset.code, 'APP_OUTDATED');
        assert.equal(card.$('.waiting'), null, 'not left waiting'); assert.equal(card.$('[role=alert]'), null, 'not an error alert');
        assert.match(card.text(), /Update YEET/);
        assert.match(card.text(), /Your YEET in ChatGPT is out of date\. Refresh it, then start a new chat\./);
        const a = card.$('[data-role=refresh-link]');
        assert.equal(a.textContent, 'Refresh YEET in ChatGPT'); assert.equal(a.getAttribute('href'), 'https://chatgpt.com/plugins?directoryTab=personal');
        assert.equal(card.$$('[data-role=refresh-link]').length, 1, 'one way to refresh, also when the card itself is from an older build');
        assert.equal(card.$$('button').length, 0, 'nothing else to press: no retry, no trade');
        assert.doesNotMatch(card.text(), /wallet|sign(ing|ature)?\b|Solana|Base\b|NEAR/i);
        await card.click(a);
        assert.deepEqual(opened(card), ['https://chatgpt.com/plugins?directoryTab=personal'], 'opened through the host');
      } finally { await card.close(); }
    }
  });
}

test('the tools version stays with the server and the entry tool’s schema: no card carries it', () => {
  assert.deepEqual(Object.keys(APP), ['manage_url', 'refresh_label', 'refresh_steps']);
  for (const v of VIEWS) assert.equal(built(v).includes(contract['x-yeet-app'].tools_version), false, v);
});
