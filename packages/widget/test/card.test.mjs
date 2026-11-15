// Card behaviour against a fake host on both bridges (plan acceptance C-1).
// Run: npm test -w @yeet/widget   (builds dist/ first)
import assert from 'node:assert/strict';
import {readdirSync, readFileSync} from 'node:fs';
import {test} from 'node:test';
import {fixture, fixtureDir, flush, mount, withExpiry} from './fake-host.mjs';
import {contract, validate} from '../../../contracts/validate.mjs';

const BRIDGES = ['apps', 'openai'];
const VALID_MS = 110_000;
const parts = (card) => card.$$('.row [data-role=parts]').map((o) => Number(o.textContent));
// Each coin's share as Marlin's row shows it: the percent, then the dollars.
const shares = (card) => card.$$('.row [data-role=share]').map((o) => `${o.textContent} · ${o.nextElementSibling.textContent}`);
const primary = (card) => card.$('button[data-role=trade]');
const previewButton = (card) => card.$('button[data-role=preview]');
const toolCalls = (card) => card.calls.map((c) => c.name);

/** A host that re-quotes whatever parts the card asks for, at the next revision, with a fresh code. */
function quoteHost(base) {
  let revision = base.structuredContent.revision;
  return (args) => {
    const p = structuredClone(base);
    revision += 1;
    p.structuredContent.revision = revision;
    // Like the server: a coin at 0 parts is left out of the quote.
    if (args.legs) p.structuredContent.legs = p.structuredContent.legs.map((l, i) => ({...l, parts: args.legs[i].parts})).filter((l) => l.parts > 0);
    p._meta['yeet/confirm'] = {code: `Q${String(revision).padStart(42, 'x')}`, expires_at: new Date(Date.now() + VALID_MS).toISOString().replace(/\.\d+Z$/, 'Z')};
    return p;
  };
}

/** Everything that left the card, minus the single execute_trade call. */
function outboundExceptExecute(card) {
  return card.outbound.filter(({via, msg}) => !(via === 'postMessage' && msg.method === 'tools/call' && msg.params?.name === 'execute_trade')
    && !(via === 'callTool' && msg.name === 'execute_trade'));
}

for (const bridge of BRIDGES) {
  test(`${bridge}: steppers set a free ratio of whole parts, show each coin's share live, and re-quote through yeet_quote`, async () => {
    const start = withExpiry(fixture('basket').result, VALID_MS);
    const card = await mount('basket', {step: 'change', bridge, initial: start, tools: {yeet_quote: quoteHost(start)}});
    try {
      assert.deepEqual(parts(card), [4, 3, 3]);
      assert.deepEqual(shares(card), ['40% · $8.00', '30% · $6.00', '30% · $6.00']);
      // "+" on BOME changes only BOME: 4, 4 and 3 is 11 parts, and that is fine.
      await card.click(card.$$('.row')[1].querySelector('button[aria-label^=More]'));
      assert.deepEqual(parts(card), [4, 4, 3]);
      assert.deepEqual(card.calls.at(-1), {name: 'yeet_quote', args: {proposal_id: 'p_k3m9x2q7v4b8n1c5z6wa', legs: [{symbol: 'WIF', parts: 4}, {symbol: 'BOME', parts: 4}, {symbol: 'PENGU', parts: 3}]}});
      // 20 USDC at 4:4:3 in micro-units: 7.272727 each for the 4s, 5.454545 for PENGU, the 1 left over to WIF.
      // The percents add up to 100: the point left over goes to the largest remainder.
      assert.deepEqual(shares(card), ['37% · $7.27', '36% · $7.27', '27% · $5.45']);
      // "−" on PENGU changes only PENGU.
      await card.click(card.$$('.row')[2].querySelector('button[aria-label^=Less]'));
      assert.deepEqual(parts(card), [4, 4, 2]);
      assert.deepEqual(shares(card), ['40% · $8.00', '40% · $8.00', '20% · $4.00']);
      assert.ok(!toolCalls(card).includes('execute_trade'), 'stepping never trades');
    } finally { await card.close(); }
  });

  test(`${bridge}: a coin under the 3 USDC minimum holds the quote and says what to change; a coin at 0 is dimmed and left out`, async () => {
    const start = withExpiry(fixture('basket').result, VALID_MS);
    const card = await mount('basket', {step: 'change', bridge, initial: start, tools: {yeet_quote: quoteHost(start)}});
    const less = (i) => card.$$('.row')[i].querySelector('button[aria-label^=Less]');
    const more = (i) => card.$$('.row')[i].querySelector('button[aria-label^=More]');
    const quotes = () => card.calls.filter((c) => c.name === 'yeet_quote');
    try {
      await card.click(less(2)); await card.click(less(2));
      assert.deepEqual(parts(card), [4, 3, 1]);
      // PENGU would get 20 × 1/8 = 2.50 USDC: no quote is asked, and the card says what to change.
      const asked = quotes().length;
      const hold = card.$('[data-role=hold]');
      assert.ok(hold, 'the hold message shows');
      assert.match(hold.textContent, /PENGU \(\$2\.50\) is under the \$3\.00 minimum per coin\. Give PENGU more parts, set it to 0, or raise the amount to at least \$24\.00\./);
      assert.equal(previewButton(card).disabled, true, 'no Preview, so no trade, while held');
      // Down to 0: PENGU is dimmed, out of the trade, and the quote sends it at 0.
      await card.click(less(2));
      assert.deepEqual(parts(card), [4, 3, 0]);
      assert.equal(card.$('[data-role=hold]'), null);
      assert.equal(quotes().length, asked + 1);
      assert.deepEqual(card.calls.at(-1).args.legs, [{symbol: 'WIF', parts: 4}, {symbol: 'BOME', parts: 3}, {symbol: 'PENGU', parts: 0}]);
      const row = card.$$('.row')[2];
      assert.ok(row.classList.contains('zero'));
      assert.equal(shares(card)[2], '0% · $0.00');
      assert.equal(less(2).disabled, true, '"−" stops at 0');
      assert.equal(more(2).disabled, false, 'a coin at 0 can come back');
      // Preview YEET locks the two coins left, each with its estimate; Change returns to the steppers.
      await card.preview();
      assert.deepEqual(card.$$('.row .tk').map((e) => e.textContent), ['WIF', 'BOME'], 'a coin at 0 is not in the locked basket');
      assert.equal(card.$$('.row [data-role=get]').length, 2);
      await card.change();
      // Every coin at 0: the card asks for at least one coin and sends nothing.
      for (const i of [0, 1]) while (!less(i).disabled) await card.click(less(i));
      assert.deepEqual(parts(card), [0, 0, 0]);
      assert.match(card.$('[data-role=hold]').textContent, /Every coin is at 0 parts\. Tap \+ on a coin to put it back in the basket\./);
      for (const c of quotes()) if (c.args.legs) assert.ok(c.args.legs.some((l) => l.parts > 0));
      // One coin back gets the whole amount.
      await card.click(more(1));
      assert.deepEqual(parts(card), [0, 1, 0]);
      assert.deepEqual(shares(card), ['0% · $0.00', '100% · $20.00', '0% · $0.00']);
      assert.deepEqual(card.calls.at(-1).args.legs, [{symbol: 'WIF', parts: 0}, {symbol: 'BOME', parts: 1}, {symbol: 'PENGU', parts: 0}]);
      assert.ok(!toolCalls(card).includes('execute_trade'));
    } finally { await card.close(); }
  });

  test(`${bridge}: "+" works up to 99 parts and "−" works down to 0, whatever the other coins hold`, async () => {
    const start = withExpiry(fixture('basket-five').result, VALID_MS);
    const card = await mount('basket', {step: 'change', bridge, initial: start, tools: {yeet_quote: quoteHost(start)}});
    try {
      assert.deepEqual(parts(card), [3, 2, 2, 2, 1]);
      assert.equal(card.$$('.row')[4].querySelector('button[aria-label^=Less]').disabled, false, '"−" works at 1');
      const plus = () => card.$$('.row')[4].querySelector('button[aria-label^=More]');
      while (!plus().disabled) await card.click(plus());
      assert.deepEqual(parts(card), [3, 2, 2, 2, 99]);
      for (const c of card.calls.filter((c) => c.name === 'yeet_quote' && c.args.legs)) assert.ok(c.args.legs.every((l) => Number.isInteger(l.parts) && l.parts >= 0 && l.parts <= 99));
    } finally { await card.close(); }
  });

  test(`${bridge}: a 3:1:1 basket shows 60%, 20% and 20% of the amount`, async () => {
    const card = await mount('basket', {bridge, initial: withExpiry(fixture('basket-ratio').result, VALID_MS)});
    try {
      // Edit: each coin's share and its parts on the stepper; the YEET button comes with Preview YEET.
      assert.deepEqual(shares(card), ['60% · $12.00', '20% · $4.00', '20% · $4.00']);
      assert.deepEqual(parts(card), [3, 1, 1]);
      assert.equal(primary(card), null, 'no YEET button before Preview YEET');
      assert.equal(card.$('button[data-role=preview]').textContent, 'Preview YEET');
      await card.preview();
      assert.deepEqual(shares(card), ['60% · $12.00', '20% · $4.00', '20% · $4.00'], 'the shares stay, locked');
      assert.equal(primary(card).disabled, false);
    } finally { await card.close(); }
  });

  test(`${bridge}: Preview YEET without a live code asks for a quote first; with none it stays in edit; a code that runs out disables the button`, async () => {
    const noCode = structuredClone(fixture('basket').result); delete noCode._meta;
    let card = await mount('basket', {step: 'preview', bridge, initial: noCode});
    try {
      assert.deepEqual(card.calls.at(-1), {name: 'yeet_quote', args: {proposal_id: 'p_k3m9x2q7v4b8n1c5z6wa'}});
      assert.equal(primary(card), null, 'no quote came back: still in edit, no YEET button');
      assert.ok(card.$('.yc.basket [data-k=problem][role=alert]'), 'the card\'s error line');
      assert.ok(card.$('button[data-role=preview]')); assert.ok(card.$('.row [data-role=parts]'), 'the steppers are back');
      assert.ok(!toolCalls(card).includes('execute_trade'));
    } finally { await card.close(); }

    const expired = withExpiry(fixture('basket').result, -1000);
    card = await mount('basket', {bridge, initial: expired, tools: {yeet_quote: quoteHost(expired)}});
    try {
      await card.preview();
      assert.deepEqual(card.calls.at(-1), {name: 'yeet_quote', args: {proposal_id: 'p_k3m9x2q7v4b8n1c5z6wa'}});
      assert.equal(primary(card).disabled, false, 'the fresh quote locks the basket and arms the button');
      assert.equal(card.$('.row [data-role=parts]'), null);
    } finally { await card.close(); }

    // A live code that runs out while the card is open: the expiry timer disables the button.
    const live = withExpiry(fixture('basket').result, VALID_MS);
    card = await mount('basket', {step: 'preview', bridge, initial: live});
    try {
      assert.equal(primary(card).disabled, false);
      const realNow = Date.now; Date.now = () => realNow() + VALID_MS + 1000;
      try {
        const delay = card.pendingDelays().find((ms) => ms > 100_000);
        assert.ok(delay, 'an expiry timer is scheduled');
        await card.fire(delay);
        assert.equal(primary(card).disabled, true);
        assert.ok(card.$('button[data-role=refresh]'));
      } finally { Date.now = realNow; }
    } finally { await card.close(); }
  });

  test(`${bridge}: tapping sends exactly execute_trade {proposal_id, revision, confirm}; the code never leaks`, async () => {
    const start = withExpiry(fixture('basket').result, VALID_MS);
    const code = start._meta['yeet/confirm'].code;
    const logs = [];
    const saved = {log: console.log, info: console.info, warn: console.warn, error: console.error, debug: console.debug};
    for (const k of Object.keys(saved)) console[k] = (...a) => logs.push(a.map(String).join(' '));
    const card = await mount('basket', {step: 'preview', bridge, initial: start, tools: {
      execute_trade: () => fixture('receipt-submitted').result,
      trade_status: (() => { const seq = ['receipt-settling', 'receipt-success']; return () => fixture(seq.shift() ?? 'receipt-success').result; })(),
    }});
    try {
      assert.ok(!card.html().includes(code), 'not in the page');
      assert.equal(primary(card).disabled, false);
      await card.hold(primary(card));

      const exec = card.outbound.filter(({via, msg}) => (via === 'postMessage' && msg.method === 'tools/call') || via === 'callTool');
      assert.equal(exec.length, 1);
      if (bridge === 'apps') assert.deepEqual(exec[0].msg.params, {name: 'execute_trade', arguments: {proposal_id: 'p_k3m9x2q7v4b8n1c5z6wa', revision: 1, confirm: code}});
      else assert.deepEqual(exec[0].msg, {name: 'execute_trade', args: {proposal_id: 'p_k3m9x2q7v4b8n1c5z6wa', revision: 1, confirm: code}});

      // The receipt replaces the basket and polls trade_status every 5 s until final.
      assert.ok(card.$('.receipt'));
      assert.match(card.text(), /Sent/);
      assert.ok(card.pendingDelays().includes(5000));
      await card.fire(5000);
      assert.deepEqual(card.calls.at(-1), {name: 'trade_status', args: {trade_id: 't_q8w2e6r4t1y9u3i7o5p0'}});
      assert.match(card.text(), /Swapping/);
      await card.fire(5000);
      assert.match(card.text(), /YEETED\./);
      assert.match(card.text(), /You got/);
      assert.ok(!card.pendingDelays().includes(5000), 'polling stops once final');

      // A second tap, or the host replaying the original result, never sends the code again.
      await card.deliver(start);
      assert.equal(card.calls.filter((c) => c.name === 'execute_trade').length, 1);
      assert.ok(!card.$('button[data-role=trade]') || primary(card).disabled);

      assert.ok(!card.html().includes(code), 'not in the page after the trade');
      for (const o of outboundExceptExecute(card)) assert.ok(!JSON.stringify(o).includes(code), `leaked via ${o.via}`);
      for (const s of card.states) assert.ok(!JSON.stringify(s).includes(code), 'not in widget state');
      assert.ok(card.states.length === 0 || card.states.at(-1).trade_id === 't_q8w2e6r4t1y9u3i7o5p0');
      assert.ok(!logs.some((l) => l.includes(code)), 'not logged');
      // The card reports the finished trade to the chat (test/reports.test.mjs); the code is in none of it (checked above).
      assert.ok(card.reports().said.every((t) => t.startsWith('YEET card: ') && !t.includes(code)));
    } finally {
      Object.assign(console, saved);
      await card.close();
    }
  });

  test(`${bridge}: a requote from execute_trade shows the new basket with its own code`, async () => {
    const start = withExpiry(fixture('basket').result, VALID_MS);
    const requote = withExpiry(fixture('receipt-requote').result, VALID_MS);
    const card = await mount('basket', {step: 'preview', bridge, initial: start, tools: {execute_trade: () => requote}});
    try {
      await card.hold(primary(card));
      assert.ok(card.$('.basket'));
      assert.match(card.text(), /price moved/i);
      assert.equal(primary(card).disabled, false);
      await card.hold(primary(card));
      assert.deepEqual(card.calls.at(-1).args, {proposal_id: 'p_k3m9x2q7v4b8n1c5z6wa', revision: 2, confirm: requote._meta['yeet/confirm'].code});
    } finally { await card.close(); }
  });
}

test('apps: an explorer link opens through ui/open-link', async () => {
  const card = await mount('receipt', {bridge: 'apps', initial: fixture('receipt-success').result});
  try {
    const a = card.$('a.tx');
    assert.match(a.getAttribute('href'), /^https:\/\/basescan\.org\/tx\/0x/);
    await card.click(a);
    const open = card.outbound.find(({msg}) => msg.method === 'ui/open-link');
    assert.equal(open.msg.params.url, a.getAttribute('href'));
  } finally { await card.close(); }
});

test('openai: an explorer link opens through openExternal', async () => {
  const card = await mount('receipt', {bridge: 'openai', initial: fixture('receipt-success').result});
  try {
    const a = card.$$('a.tx').find((x) => x.textContent === 'Swap');
    assert.match(a.getAttribute('href'), /^https:\/\/solscan\.io\/tx\//);
    await card.click(a);
    assert.deepEqual(card.outbound.at(-1), {via: 'openExternal', msg: {href: a.getAttribute('href')}});
  } finally { await card.close(); }
});

test('every receipt leg says where its funds are', async () => {
  const card = await mount('receipt', {bridge: 'apps', initial: fixture('receipt-partial').result});
  try {
    assert.deepEqual(card.$$('.row .where').map((p) => p.textContent),
      ['Funds in your wallet', 'Funds refunded to your wallet']);
  } finally { await card.close(); }
  const settling = await mount('receipt', {bridge: 'apps', initial: fixture('receipt-settling').result});
  try {
    assert.deepEqual(settling.$$('.row .where').map((p) => p.textContent),
      ['Funds in your wallet', 'Funds being swapped', 'Funds at the 1Click deposit address']);
  } finally { await settling.close(); }
});

test('an error card renders for every catalogue code', async () => {
  const codes = Object.keys(contract['x-yeet-errors']);
  const files = readdirSync(fixtureDir).filter((f) => f.startsWith('error-')).map((f) => f.slice(6, -5));
  assert.deepEqual(files.sort(), [...codes].sort(), 'one fixture per code');
  for (const bridge of BRIDGES) for (const code of codes) {
    const result = fixture(`error-${code}`).result;
    // The openai globals carry no isError flag, so that bridge sees errors as results of a card-initiated call.
    const card = bridge === 'apps'
      ? await mount('basket', {bridge, initial: result})
      : await mount('portfolio', {bridge, initial: fixture('portfolio').result, tools: {skeet_propose: () => result}});
    try {
      if (bridge === 'openai') await card.click(card.$('button[aria-label="SKEET WIF"]'));
      // Terms not accepted is a waiting line, never an error card (test/terms.test.mjs).
      if (code === 'TERMS_REQUIRED') { assert.ok(card.$('[data-role=terms-required]'), bridge); assert.equal(card.$('.problem'), null); continue; }
      const box = card.$('.problem');
      assert.ok(box, `${bridge} ${code}`);
      assert.equal(box.dataset.code, code);
      const {title, message} = contract['x-yeet-errors'][code];
      assert.equal(box.querySelector('.yc-h .tt').textContent, title);
      // LIMIT_EXCEEDED carries the server's own sentence (tier and numbers); every other code reads the catalogue.
      const said = code === 'LIMIT_EXCEEDED' ? JSON.parse(result.content[0].text).message : message;
      assert.equal(box.querySelector('p.msg').textContent, said);
    } finally { await card.close(); }
  }
});

test('execute_trade refused: CONFIRMATION_REQUIRED shows its card with Refresh quote', async () => {
  const start = withExpiry(fixture('basket').result, VALID_MS);
  const card = await mount('basket', {step: 'preview', bridge: 'apps', initial: start, tools: {execute_trade: () => fixture('error-CONFIRMATION_REQUIRED').result, yeet_quote: quoteHost(start)}});
  try {
    await card.hold(primary(card));
    assert.equal(card.$('.problem').dataset.code, 'CONFIRMATION_REQUIRED');
    const refresh = card.$$('button').find((b) => b.textContent === 'Refresh quote');
    await card.click(refresh);
    assert.deepEqual(card.calls.at(-1), {name: 'yeet_quote', args: {proposal_id: 'p_k3m9x2q7v4b8n1c5z6wa'}});
    assert.ok(card.$('.basket'));
  } finally { await card.close(); }
});

test('portfolio: each holding has YEET more and SKEET, side by side; YEET more opens a buy for that coin', async () => {
  const bought = withExpiry(fixture('basket').result, VALID_MS);
  bought.structuredContent.amount_usdc = '5'; bought.structuredContent.legs = [{...bought.structuredContent.legs[0], parts: 1}];
  const card = await mount('portfolio', {bridge: 'apps', initial: fixture('portfolio').result, tools: {yeet_propose: () => bought}});
  try {
    const pairs = card.$$('.prow .acts').filter((a) => a.childElementCount);
    assert.equal(pairs.length, 4, 'one pair per coin, none on the USDC row');
    for (const pair of pairs) assert.deepEqual([...pair.querySelectorAll('button')].map((b) => b.textContent), ['YEET more', 'SKEET']);
    await card.click(card.$('button[aria-label="YEET more WIF"]'));
    const call = card.calls.at(-1);
    assert.equal(call.name, 'yeet_propose');
    assert.deepEqual(validate(contract.tools.yeet_propose.inputSchema, call.args), [], 'the call fits the contract as it stands');
    assert.deepEqual({amount_usdc: call.args.amount_usdc, legs: call.args.legs}, {amount_usdc: '5', legs: [{symbol: 'WIF', parts: 1}]});
    assert.equal(previewButton(card).disabled, false);
    assert.ok(card.$('input[data-role=amount]'), 'the amount field is on the basket');
    assert.equal(card.$('.row .stp'), null, 'one coin: no stepper');
    await card.preview();
    assert.equal(primary(card).textContent, 'YEET');
    assert.equal(primary(card).disabled, false);
    await card.change();
    assert.ok(!toolCalls(card).includes('execute_trade'), 'YEET more never trades');
    // Back returns to the holdings.
    await card.click(card.$('button[data-role=back]'));
    assert.ok(card.$('.portfolio'));
    assert.equal(card.$$('.prow .acts').filter((a) => a.childElementCount).length, 4);
  } finally { await card.close(); }
});

for (const bridge of BRIDGES) {
  test(`${bridge}: the amount chips and the amount field run from 3 USDC per coin to 25, repaint the dollars live and re-quote on a pick or when the field is left`, async () => {
    const start = withExpiry(fixture('basket').result, VALID_MS);
    const card = await mount('basket', {step: 'change', bridge, initial: start, tools: {yeet_quote: (args) => {
      const p = quoteHost(start)(args); if (args.amount_usdc) p.structuredContent.amount_usdc = args.amount_usdc; return p;
    }}});
    const move = async (el, value, type) => { el.value = value; el.dispatchEvent(new card.win.Event(type, {bubbles: true})); await flush(); };
    const chips = () => card.$$('.amts button').map((b) => [b.textContent, b.getAttribute('aria-pressed')]);
    const field = () => card.$('input[data-role=amount]');
    try {
      // 3 coins at 3 USDC each up to 25: three of Marlin's chips, the quoted 20 pressed, and the field for any other amount.
      assert.deepEqual(chips(), [['$10', 'false'], ['$20', 'true'], ['$25', 'false']]);
      assert.deepEqual([field().min, field().max, field().value], ['9', '25', '']);
      // Typing: each coin's dollars and the total follow; nothing is asked of the server, and Preview waits.
      await move(field(), '25', 'input');
      assert.deepEqual(shares(card), ['40% · $10.00', '30% · $7.50', '30% · $7.50']);
      assert.equal(card.$('[data-k=total]').textContent, '$25.00');
      assert.equal(card.calls.length, 0, 'no quote while typing');
      assert.equal(previewButton(card).disabled, true);
      // Leaving the field asks for one quote at the new amount; the parts are untouched.
      await move(field(), '12', 'input'); await move(field(), '12', 'change');
      assert.deepEqual(card.calls, [{name: 'yeet_quote', args: {proposal_id: 'p_k3m9x2q7v4b8n1c5z6wa', amount_usdc: '12'}}]);
      assert.deepEqual(validate(contract.tools.yeet_quote.inputSchema, card.calls[0].args), []);
      assert.deepEqual(shares(card), ['40% · $4.80', '30% · $3.60', '30% · $3.60']);
      assert.equal(field().value, '12');
      assert.equal(previewButton(card).disabled, false, 'the new quote re-arms Preview');
      // A typed amount is held to the same range.
      await move(field(), '40', 'change');
      assert.equal(card.calls.at(-1).args.amount_usdc, '25');
      // A chip asks for its amount at once.
      await card.click(card.$$('.amts button').find((b) => b.textContent === '$10'));
      assert.equal(card.calls.at(-1).args.amount_usdc, '10');
      assert.deepEqual(chips().find(([t]) => t === '$10'), ['$10', 'true']);
      assert.ok(!toolCalls(card).includes('execute_trade'), 'the amount never trades');
      // Preview YEET locks the quoted amount: the spend stays, the amount chips go.
      await card.preview();
      assert.equal(card.$('[data-k=total]').textContent, '$10.00');
      assert.equal(card.$('.amts'), null);
      assert.equal(primary(card).disabled, false);
    } finally { await card.close(); }
  });
}

// ---- The owner's card rules ----------------------------------------------------------------
const withLimits = (name, limits, amount) => {
  const r = withExpiry(fixture(name).result, VALID_MS); r.structuredContent.limits = limits;
  if (amount) r.structuredContent.amount_usdc = amount; return r;
};
const chipTexts = (card) => card.$$('.amts button').map((b) => b.textContent);

test('the amount chips and the maximum follow the tier from the server, and never offer more than is left today', async () => {
  const cases = [
    // [limits, quoted amount, chips, field max]
    [{tier: 'Noob', per_trade_usdc: '25', daily_limit_usdc: '100', left_today_usdc: '75'}, '20', ['$10', '$20', '$25'], '25'],
    [{tier: 'Winner', per_trade_usdc: '100', daily_limit_usdc: '420', left_today_usdc: '320'}, '20', ['$25', '$50', '$100'], '100'],
    [{tier: 'Winner', per_trade_usdc: '100', daily_limit_usdc: '420', left_today_usdc: '320'}, '75', ['$25', '$75', '$100'], '100'],
    [{tier: 'VIP', per_trade_usdc: '500', daily_limit_usdc: '6767', left_today_usdc: '6000'}, '20', ['$50', '$100', '$500'], '500'],
    // Less left today than the per-trade limit: the day's remainder is the ceiling.
    [{tier: 'Winner', per_trade_usdc: '100', daily_limit_usdc: '420', left_today_usdc: '60'}, '20', ['$25', '$50'], '60'],
    [{tier: 'VIP', per_trade_usdc: '500', daily_limit_usdc: '6767', left_today_usdc: '120.5'}, '20', ['$50', '$100'], '120.5'],
    [{tier: 'Noob', per_trade_usdc: '25', daily_limit_usdc: '100', left_today_usdc: '12'}, '10', ['$10'], '12'],
  ];
  for (const [limits, amount, chips, max] of cases) {
    const start = withLimits('basket', limits, amount);
    const card = await mount('basket', {step: 'change', bridge: 'apps', initial: start, tools: {yeet_quote: (args) => {
      const p = quoteHost(start)(args); if (args.amount_usdc) p.structuredContent.amount_usdc = args.amount_usdc; return p;
    }}});
    try {
      assert.deepEqual(chipTexts(card), chips, JSON.stringify(limits));
      const field = card.$('input[data-role=amount]');
      assert.equal(field.max, max, JSON.stringify(limits));
      // A typed amount above the ceiling is brought down to it.
      field.value = '9999'; field.dispatchEvent(new card.win.Event('change', {bubbles: true})); await flush();
      assert.equal(card.calls.at(-1).args.amount_usdc, max);
    } finally { await card.close(); }
  }
});

test('a basket says the numbers are an estimate and shows the minimum received; nothing says a price holds', async () => {
  const src = readFileSync(new URL('../src/yeet-card.js', import.meta.url), 'utf8');
  // The one footnote about winning is not price wording.
  assert.ok(!/price holds|holds for|holdsFor|locked for|guaranteed/i.test(src.replace("'*winning is not guaranteed.'", '')), 'no held-price wording in the card source');
  assert.ok(!/~\$\{[^}]*\} sec|\bsec\b`/.test(src), 'no estimate in seconds');
  let card = await mount('basket', {step: 'preview', bridge: 'apps', initial: withExpiry(fixture('basket').result, VALID_MS)});
  try {
    // Each coin's estimate (≈) with the least the trade keeps to, in its own row; one compact line for cost and time.
    assert.deepEqual(card.$$('.row [data-role=get] b').map((e) => e.textContent), ['≈ 4.4 WIF', '≈ 2,681 BOME', '≈ 187.2 PENGU']);
    assert.deepEqual(card.$$('.row [data-role=min]').map((e) => e.textContent), ['at least 4.35', 'at least 2,655', 'at least 185.33']);
    assert.equal(card.$('[data-role=quote]').textContent, 'Cost 2.7% · Lands in usually 2 to 3 minutes');
    assert.equal(card.$('.kv'), null, 'no quote table'); assert.equal(card.$('.route'), null, 'no route strip before the trade');
    assert.doesNotMatch(card.text(), /Price holds|\d+ ?sec\b|~\d/);
    assert.equal(card.$('.lock'), null, 'no countdown');
    assert.match(card.text(), /Memecoins can go to zero\./, 'the risk line is on a buy');
  } finally { await card.close(); }
  card = await mount('basket', {step: 'preview', bridge: 'apps', initial: withExpiry(fixture('basket-skeet').result, VALID_MS)});
  try {
    assert.equal(card.$('[data-role=quote]').textContent, 'At least $7.54 · Cost 2.4% · Lands in usually 2 to 3 minutes');
    assert.doesNotMatch(card.text(), /Memecoins can go to zero/, 'the risk line is not on a SKEET basket');
    assert.doesNotMatch(card.text(), /Price holds|\d+ ?sec\b/);
  } finally { await card.close(); }
  // A basket without minimums in the data shows none.
  const bare = withExpiry(fixture('basket').result, VALID_MS); for (const l of bare.structuredContent.legs) delete l.min_out;
  card = await mount('basket', {step: 'preview', bridge: 'apps', initial: bare});
  try { assert.equal(card.$('.row [data-role=min]'), null); } finally { await card.close(); }
});

test('when the offer runs out the card asks once for a fresh one without a word; if none comes Preview says it ran out', async () => {
  const start = withExpiry(fixture('basket').result, VALID_MS);
  const expire = async (card, ahead = VALID_MS + 1000) => {
    const realNow = Date.now; Date.now = () => realNow() + ahead;
    try { await card.fire(card.pendingDelays().find((ms) => ms > 100_000)); await flush(); } finally { Date.now = realNow; }
  };
  // A fresh quote comes back: the card is live again, on the next revision.
  let card = await mount('basket', {step: 'preview', bridge: 'apps', initial: start, tools: {yeet_quote: quoteHost(start)}});
  try {
    await expire(card);
    assert.deepEqual(card.calls, [{name: 'yeet_quote', args: {proposal_id: 'p_k3m9x2q7v4b8n1c5z6wa'}}]);
    assert.equal(primary(card).disabled, false, 'the fresh offer re-arms the button');
    assert.doesNotMatch(card.text(), /ran out/);
    // The second time it does not ask by itself again.
    await expire(card, 3 * VALID_MS);
    assert.equal(card.calls.length, 1, 'one quiet refresh per basket');
    assert.equal(primary(card).disabled, true);
    assert.match(card.text(), /This quote ran out\./);
    assert.ok(card.$('button[data-role=refresh]'));
  } finally { await card.close(); }
  // No fresh quote: no alarm, just the line.
  card = await mount('basket', {step: 'preview', bridge: 'apps', initial: start});
  try {
    await expire(card);
    assert.equal(primary(card).disabled, true);
    assert.match(card.text(), /This quote ran out\./);
    assert.equal(card.$('.alert.problem'), null, 'a failed quiet refresh shows no error');
  } finally { await card.close(); }
});

test('the daily wheel carries meme coins only: no SOL slice in any fixture or in the card\'s own list', async () => {
  for (const f of readdirSync(fixtureDir).filter((n) => n.endsWith('.json'))) {
    const walk = (v) => { if (v && typeof v === 'object') { if (Array.isArray(v.wheel)) assert.ok(v.wheel.every((w) => w.coin !== 'SOL' && w.coin !== 'USDC'), f); for (const k of Object.keys(v)) walk(v[k]); } };
    walk(JSON.parse(readFileSync(new URL(f, fixtureDir), 'utf8')));
  }
  // A home block that names no wheel and no stamps falls back to the card's list.
  const home = structuredClone(fixture('home').result); delete home.structuredContent.xp.wheel; delete home.structuredContent.xp.stamps;
  const card = await mount('home', {bridge: 'apps', initial: home});
  try { assert.deepEqual(card.$$('.wx-stage ol li').map((li) => li.textContent.split(' ')[0]), CATALOG); } finally { await card.close(); }
});

// The founder's rule: no wallets or chains on cards. What a person can read on a card: its text, and the labels a screen
// reader speaks. Links keep their targets (an explorer page); the words on them name no network.
const CHAIN_WORDS = /\b(Base|Solana|NEAR|Ethereum|Arbitrum|Polygon|Bitcoin|Intents|network|chain)\b|0x[0-9a-fA-F]{4}|[0-9A-Za-z]{4,6}…[0-9A-Za-z]{4}/;
const readable = (card) => [card.text(), ...card.$$('#root [aria-label], #root [title], #root [alt], #root [placeholder]')
  .flatMap((n) => ['aria-label', 'title', 'alt', 'placeholder'].map((a) => n.getAttribute(a) ?? ''))].join('\n');
const FIXTURE_VIEW = {coin: 'coin', terms: 'terms', fund: 'fund', referral: 'referral', overview: 'overview', basket: 'basket', receipt: 'receipt', home: 'home', spin: 'wheel', lucky: 'lucky', wheel: 'wheel', portfolio: 'portfolio', leaderboard: 'leaderboard', error: 'basket'};

test('no card names a chain or shows a wallet address, whatever the fixture', async () => {
  const names = readdirSync(fixtureDir).filter((f) => f.endsWith('.json')).map((f) => f.slice(0, -5));
  assert.ok(names.length >= 40);
  // The one exception: the Add funds card's Send USDC view shows the person's own deposit address and names its
  // network (test/fund.test.mjs holds that view to its exact lines). The fixtures of a followed deposit open on it too.
  const SEND_VIEW = new Set(['fund-crypto', 'fund-track', 'fund-track-ready']);
  for (const name of names.filter((n) => !SEND_VIEW.has(n))) for (const bridge of BRIDGES) {
    const card = await mount(FIXTURE_VIEW[name.split('-')[0]], {bridge, initial: fixture(name).result});
    // The terms card shows the server's statements word for word (one of them names the services a trade runs on):
    // those are left out here, and every word of the card's own is still checked.
    const own = (fixture(name).result.structuredContent?.terms?.statements ?? []).reduce((t, s) => t.replaceAll(s.text, ''), readable(card));
    try { assert.doesNotMatch(own, CHAIN_WORDS, `${name} on ${bridge}`); } finally { await card.close(); }
  }
});

test('one USDC number on home, and a route and receipt that name no network, whichever one pays', async () => {
  // Home: both balances summed into one number; no row per network, no address.
  const home = structuredClone(fixture('home').result);
  home.structuredContent.funding = {base_usdc: '42.5', solana_usdc: '12.25', chosen: 'base'};
  assert.deepEqual(validate(contract.tools.yeet_home.outputSchema, home.structuredContent), []);
  let card = await mount('home', {bridge: 'apps', initial: home});
  try {
    assert.equal(card.$('[data-k=usdc]').textContent, '$54.75');
    assert.equal(card.$('[data-k="usdc:base"]'), null); assert.equal(card.$('[data-k="usdc:solana"]'), null);
    assert.doesNotMatch(readable(card), CHAIN_WORDS);
  } finally { await card.close(); }
  // Without the per-network block the answer's own one number is shown.
  card = await mount('home', {bridge: 'apps', initial: fixture('home').result});
  try { assert.equal(card.$('[data-k=usdc]').textContent, '$42.50'); } finally { await card.close(); }
  // A balance that could not be read adds nothing; with neither read the number is a dash, never a zero.
  home.structuredContent.funding = {base_usdc: null, solana_usdc: '12.25', chosen: 'solana'};
  card = await mount('home', {bridge: 'apps', initial: home});
  try { assert.equal(card.$('[data-k=usdc]').textContent, '$12.25'); } finally { await card.close(); }
  home.structuredContent.funding = {base_usdc: null, solana_usdc: null, chosen: null};
  card = await mount('home', {bridge: 'apps', initial: home});
  try { assert.equal(card.$('[data-k=usdc]').textContent, '—'); } finally { await card.close(); }
  // The basket (no route before the trade) says the same thing whichever network pays a YEET or receives a SKEET.
  const routeLabel = (c) => c.$('.route').getAttribute('aria-label');
  const buy = withExpiry(fixture('basket').result, VALID_MS);
  buy.structuredContent.funding = {base_usdc: '2', solana_usdc: '80', chosen: 'solana'}; buy.structuredContent.lands_on = 'solana';
  assert.deepEqual(validate(contract.tools.yeet_propose.outputSchema, buy.structuredContent), []);
  for (const chosen of ['solana', 'base', null]) {
    buy.structuredContent.funding.chosen = chosen;
    card = await mount('basket', {step: 'preview', bridge: 'apps', initial: buy});
    try {
      assert.equal(card.$('.route'), null);
      assert.equal(card.$('.yc-h .meta').textContent, '3 coins'); assert.doesNotMatch(readable(card), CHAIN_WORDS);
      assert.match(card.text(), /Memecoins can go to zero\./);
    } finally { await card.close(); }
  }
  for (const lands of ['solana', 'base']) {
    const sale = withExpiry(fixture('basket-skeet').result, VALID_MS); sale.structuredContent.lands_on = lands;
    assert.deepEqual(validate(contract.tools.skeet_propose.outputSchema, sale.structuredContent), []);
    card = await mount('basket', {step: 'preview', bridge: 'apps', initial: sale});
    try {
      assert.equal(card.$('.route'), null);
      assert.equal(card.$('.yc-h .meta').textContent, '1 coin'); assert.doesNotMatch(readable(card), CHAIN_WORDS);
    } finally { await card.close(); }
  }
  // A receipt: where the funds are, in words without a network, whichever wallet paid.
  for (const from of ['solana', 'base']) {
    const part = structuredClone(fixture('receipt-partial').result); part.structuredContent.funded_from = from; part.structuredContent.lands_on = 'solana';
    assert.deepEqual(validate(contract.tools.trade_status.outputSchema, part.structuredContent), []);
    card = await mount('receipt', {bridge: 'apps', initial: part});
    try {
      assert.deepEqual(card.$$('.legs .where').map((s) => s.textContent), ['Funds in your wallet', 'Funds refunded to your wallet']);
      assert.equal(routeLabel(card), 'USDC to 2 coins: Done'); assert.doesNotMatch(readable(card), CHAIN_WORDS);
    } finally { await card.close(); }
  }
  // The finished card's small line: landed, and when. Not where.
  const done = structuredClone(fixture('receipt-success').result); done.structuredContent.lands_on = 'solana';
  card = await mount('receipt', {bridge: 'apps', initial: done});
  try { assert.match(card.$('.yc-h .meta').textContent, /^Landed( · .+)?$/); assert.doesNotMatch(readable(card), CHAIN_WORDS); } finally { await card.close(); }
});

test('BALANCE_LOW shows the server\'s sentence with what the person can trade, and Add funds', async () => {
  const message = 'Not enough USDC for this $20.00 basket: you can trade up to $7.50 right now. Add funds, or lower the amount.';
  const refusal = {isError: true, content: [{type: 'text', text: JSON.stringify({error: 'BALANCE_LOW', message, retryable: false, fund_url: 'https://chatgpt.yeet.win/fund'})}]};
  const card = await mount('basket', {bridge: 'apps', initial: refusal});
  try {
    assert.match(card.text(), /you can trade up to \$7\.50 right now/);
    assert.match(card.text(), /Add funds/);
  } finally { await card.close(); }
});

test('the share picture carries the logo, the coins and yeet.win, and never an address or a balance', async () => {
  for (const [view, name] of [['portfolio', 'portfolio'], ['receipt', 'receipt-success']]) {
    const card = await mount(view, {bridge: 'apps', initial: fixture(name).result});
    try {
      const texts = [], paths = []; const shared = [];
      const ctx = new Proxy({}, {get: (t, k) => k === 'fillText' ? (s) => texts.push(String(s)) : k === 'fill' ? (p) => { if (p) paths.push(p.d); }
        : k === 'createLinearGradient' ? () => ({addColorStop() {}}) : typeof k === 'string' ? (t[k] ?? (() => {})) : undefined, set: () => true});
      card.win.Path2D = class { constructor(d) { this.d = d; } };
      card.win.HTMLCanvasElement.prototype.getContext = () => ctx;
      card.win.HTMLCanvasElement.prototype.toBlob = function (done) { done(new card.win.Blob(['png'], {type: 'image/png'})); };
      Object.defineProperty(card.win.navigator, 'canShare', {value: () => true, configurable: true});
      Object.defineProperty(card.win.navigator, 'share', {value: async (d) => { shared.push(d); }, configurable: true});
      assert.equal(card.$('.share-panel'), null, 'closed until asked for');
      await card.click(card.$('button[data-role=share]'));
      const canvas = card.$('.share-panel canvas');
      assert.deepEqual([canvas.width, canvas.height], [1200, 630]);
      assert.ok(paths.length >= 4, 'logo, mark, headline and yeet.win are drawn as outlines');
      const coins = view === 'portfolio' ? ['WIF', 'BOM', 'PEN', 'NEA'] : ['WIF', 'BOM', 'PEN'];
      // A picture that says "win" (a finished YEET) carries the footnote in small type; the portfolio picture does not.
      const fine = '*winning is not guaranteed.';
      assert.equal(texts.includes(fine), view !== 'portfolio', 'the footnote is drawn on a win picture');
      assert.deepEqual(texts.filter((t) => t !== fine).sort(), coins.slice().sort(), 'the only other words drawn are the coin tickers');
      assert.doesNotMatch(canvas.getAttribute('aria-label'), /\$|0x|7Xq3/);
      await card.click(card.$('button[data-role=share-send]'));
      assert.equal(shared.length, 1);
      assert.deepEqual([shared[0].files.length, shared[0].files[0].name, shared[0].files[0].type, shared[0].text], [1, 'yeet-win.png', 'image/png', 'yeet.win']);
      assert.equal(card.calls.length, 0, 'sharing calls no tool');
    } finally { await card.close(); }
  }
  // A trade that is still running has nothing to share.
  const running = await mount('receipt', {bridge: 'apps', initial: fixture('receipt-settling').result});
  try { assert.equal(running.$('button[data-role=share]'), null); } finally { await running.close(); }
});

test('a running trade shows the wire from USDC through the swap to the coins, and names no network; a finished one stops it', async () => {
  const running = await mount('receipt', {bridge: 'apps', initial: fixture('receipt-settling').result});
  try { assert.equal(running.$('.route').dataset.state, 'run'); assert.equal(running.$('.route').textContent, 'USDCYou paySwapSwapping3 coinsYou get'); assert.equal(running.$('.route').getAttribute('aria-label'), 'USDC to 3 coins: Swapping'); } finally { await running.close(); }
  const partial = await mount('receipt', {bridge: 'apps', initial: fixture('receipt-partial').result});
  try { assert.equal(partial.$('.route').dataset.state, 'done'); assert.equal(partial.$('.route').textContent, 'USDCYou paySwapDone2 coinsYou get'); } finally { await partial.close(); }
  // A finished trade is Marlin's YEETED card: the word, the coins and the XP, no wire.
  const done = await mount('receipt', {bridge: 'apps', initial: fixture('receipt-success').result});
  try { assert.equal(done.$('.route'), null); assert.equal(done.$('.done-h').textContent, 'YEETED.'); } finally { await done.close(); }
});

test('portfolio: SKEET quotes skeet_propose at 100% and shows a SKEET basket', async () => {
  const card = await mount('portfolio', {bridge: 'apps', initial: fixture('portfolio').result, tools: {skeet_propose: () => withExpiry(fixture('basket-skeet').result, VALID_MS)}});
  try {
    const rows = card.$$('.prow');
    assert.equal(rows.length, 5, 'USDC plus four coins');
    assert.equal(card.$$('button[aria-label^="SKEET "]').length, 4);
    await card.click(card.$('button[aria-label="SKEET WIF"]'));
    const call = card.calls.at(-1);
    assert.equal(call.name, 'skeet_propose');
    assert.deepEqual(call.args.legs, [{symbol: 'WIF', percent: 100}]);
    assert.ok(call.args.request_id.length >= 1 && call.args.request_id.length <= 64);
    assert.equal(primary(card), null, 'a SKEET basket opens on its coins');
    await card.preview();
    assert.equal(primary(card).textContent, 'SKEET');
    assert.equal(primary(card).disabled, false);
    assert.equal(card.$$('.stp').length, 0, 'a SKEET has no parts');
  } finally { await card.close(); }
});

const SPIN = contract['x-yeet-spin'];
const hub = (card) => card.$('.wx-hub');
const wheelState = (card) => card.$('.wx')?.dataset.state;
const phase = (card) => card.$('.wx')?.dataset.phase;
const coins = (card) => card.$$('.wx-stage ol li').map((li) => li.textContent.split(' ')[0]);
/** The coin under the pointer at 9 o'clock, from the rotor's angle and the screen-reader list. */
function coinUnderPointer(card) {
  const deg = Number(card.$('.wx-rotor').style.transform.match(/rotate\(([-\d.]+)deg\)/)[1]);
  const list = coins(card);
  return list[Math.floor((((-deg % 360) + 360) % 360) / (360 / list.length))];
}
const future = (r) => { r.structuredContent.next_spin_at = new Date(Date.now() + 3600e3).toISOString().replace(/\.\d+Z$/, 'Z'); return r; };
/** Runs the landing: the spin, the hold, the snap; then the flying XP and the count-up (timers fire, frames run). */
async function land(card) {
  await card.frames(9000);
  for (const ms of [...new Set(card.pendingDelays())].filter((d) => d >= 1500 && d <= 4000).sort((a, b) => a - b)) { await card.fire(ms); await card.frames(700); }
}
const CATALOG = ['WIF', 'BOME', 'TRUMP', 'PENGU', 'MELANIA', 'SPX', 'TURBO', 'LOUD', 'NEARKAT'];

test('home: the wheel card is ready: a coin on every slice, total XP top left, streak with day 3 and day 7, nothing spun on open', async () => {
  const card = await mount('home', {bridge: 'openai', initial: fixture('home').result, tools: {daily_spin: () => fixture('spin').result}});
  try {
    assert.match(card.text(), /Ready to YEET/);
    assert.match(card.text(), /\$42\.50/);
    assert.equal(phase(card), 'ready');
    assert.equal(hub(card).disabled, false);
    assert.equal(card.$('.wx-hub-m').textContent, 'SPIN');
    assert.equal(card.calls.length, 0, 'opening never spins');
    assert.deepEqual(coins(card), CATALOG, 'one slice per coin, catalog order');
    assert.equal(card.$('.wx-total-n').textContent, '1,240');
    assert.match(card.$('.wx-chip').textContent, /4-day streak/);
    // The 7-day block: four done, today waiting, days 3 and 7 add a spin.
    assert.deepEqual(card.$$('.wx-day').map((d) => d.className.replace('wx-day', '').trim() || '-'), ['on', 'on', 'on ms', 'on', 'today', '-', 'ms']);
    assert.equal(card.$('.wx-next').textContent, 'Day 7: extra spin + 25 XP');
    assert.match(card.text(), /Tap the wheel to spin\./);
  } finally { await card.close(); }
  const fresh = await mount('home', {bridge: 'apps', initial: fixture('home-new').result});
  try { assert.match(fresh.text(), /Add USDC/); assert.doesNotMatch(fresh.text(), /Add USDC on Base/); assert.ok(!fresh.$('.wx')); } finally { await fresh.close(); }
});

for (const bridge of BRIDGES) {
  test(`${bridge}: a tap on the hub spins at once, the server draws, the wheel lands on the coin it names, the XP and a stamp arrive`, async () => {
    let answer; const drawn = new Promise((r) => { answer = r; });
    const drawnResult = future(fixture('spin').result);
    const card = await mount('home', {bridge, initial: fixture('home').result, tools: {daily_spin: () => drawn}});
    try {
      await card.click(hub(card));
      assert.deepEqual(card.calls, [{name: 'daily_spin', args: {}}]);
      await card.frames(160);
      assert.equal(wheelState(card), 'windup', 'moving before the server answers');
      await card.frames(400);
      assert.equal(wheelState(card), 'free');
      assert.equal(hub(card).disabled, true);
      answer(drawnResult); await card.frames(32);
      assert.equal(wheelState(card), 'spin');
      assert.doesNotMatch(card.text(), /WIF stamp/, 'no result before the wheel stops');
      // Every slice now shows what it pays: base XP plus its bonus value.
      assert.deepEqual(card.$$('.wx-stage ol li').map((li) => li.textContent), drawnResult.structuredContent.wheel.map((w) => `${w.coin} +${SPIN.base_xp + w.xp} XP`));
      await land(card);
      assert.equal(wheelState(card), 'landed');
      assert.equal(coinUnderPointer(card), 'WIF');
      assert.ok(card.$('.wx').classList.contains('won'), 'the landed slice is lit');
      assert.equal(card.$('.wx-hub-m').textContent, '+17');
      assert.match(card.$('.wx-rail').textContent, /WIF stamp3 of 7/);
      assert.equal(card.$$('.wx-rail .wx-slot.on').length, 3);
      assert.equal(card.$$('.wx-rail .wx-slot.fresh').length, 1);
      assert.equal(card.$('.wx-total-n').textContent, '1,257');
      assert.match(card.$('.wx-chip').textContent, /5-day streak/);
      assert.match(card.text(), /Next spin in \d+m|Next spin in \d+h \d+m/);
      assert.equal(hub(card).disabled, true, 'no spins left today');
      await card.click(hub(card));
      assert.equal(card.calls.length, 1);
      if (bridge === 'openai') assert.equal(card.states.at(-1).spin.stamp.coin, 'WIF');
    } finally { await card.close(); }
  });
}

test('a streak milestone grants an extra spin today; the extra spin lands on its own coin and a 7th stamp completes the set', async () => {
  const home = fixture('home').result; Object.assign(home.structuredContent.xp, {streak_days: 6});
  const card = await mount('home', {bridge: 'apps', initial: home, tools: {daily_spin: (() => { const q = [fixture('spin-streak').result, fixture('spin-extra').result]; return () => future(q.shift()); })()}});
  try {
    await card.click(hub(card));
    await land(card);
    assert.equal(coinUnderPointer(card), 'PENGU');
    assert.equal(phase(card), 'extra');
    assert.equal(hub(card).disabled, false, 'the extra spin is ready');
    assert.equal(card.$('.wx-hub-s').textContent, 'AGAIN');
    assert.match(card.text(), /Day 7 streak: 1 extra spin today/);
    assert.equal(card.$('.wx-total-n').textContent, '1,277', '5 base + 7 slice + 25 streak');
    assert.equal(card.$('.wx-next').textContent, 'Day 10: extra spin + 25 XP');
    await card.click(hub(card));
    assert.equal(card.calls.length, 2);
    await land(card);
    assert.equal(coinUnderPointer(card), 'BOME');
    assert.equal(phase(card), 'spent');
    assert.equal(card.$('.wx-hub-m').textContent, '+59', '29 from the slice and 30 for the set');
    assert.match(card.$('.wx-rail').textContent, /BOME stamp7 of 7/);
    assert.match(card.text(), /BOME set complete: \+30 XP/);
    assert.equal(card.$('.wx-total-n').textContent, '1,336');
    assert.equal(hub(card).disabled, true);
  } finally { await card.close(); }
});

test('stamps: every coin\'s card of 7, sets counted, the newest stamp marked', async () => {
  const card = await mount('home', {bridge: 'apps', initial: fixture('home').result, tools: {daily_spin: () => future(fixture('spin').result)}});
  try {
    await card.click(hub(card)); await land(card);
    assert.equal(card.$('[data-role=stamps]').textContent, 'Stamps · 1 set');
    await card.click(card.$('[data-role=stamps]'));
    assert.equal(card.$('.wx-book').hidden, false);
    assert.equal(card.$('.wx-stage').hidden, true);
    const rows = card.$$('.wx-book-r');
    assert.deepEqual(rows.map((r) => r.querySelector('b').textContent), CATALOG);
    const row = (coin) => rows[CATALOG.indexOf(coin)];
    assert.equal(row('WIF').querySelector('.wx-book-n span').textContent, '3/7');
    assert.ok(row('WIF').classList.contains('newest'));
    assert.equal(row('SPX').querySelector('.wx-book-n span').textContent, '2/7 · card 2');
    assert.equal(row('SPX').querySelector('.wx-sets').textContent, '1×');
    assert.equal(row('TRUMP').querySelector('.wx-book-n span').textContent, 'not yet');
    await card.click(card.$('[data-role=stamps]'));
    assert.equal(card.$('.wx-stage').hidden, false);
  } finally { await card.close(); }
});

for (const bridge of BRIDGES) {
  test(`${bridge}: a draw the host never answers times out after 20 s; the wheel stops and the person can try again`, async () => {
    const card = await mount('home', {bridge, initial: fixture('home').result, tools: {daily_spin: () => new Promise(() => {})}});
    try {
      await card.click(hub(card));
      await card.frames(1000);
      assert.equal(wheelState(card), 'free');
      assert.ok(card.pendingDelays().includes(20000), 'the call carries a 20 s deadline');
      await card.fire(20000);
      await card.frames(6000);
      assert.equal(wheelState(card), 'idle');
      assert.match(card.text(), new RegExp(contract['x-yeet-errors'].TEMPORARILY_UNAVAILABLE.title));
      assert.equal(hub(card).disabled, false);
    } finally { await card.close(); }
  });
}

test('a failed draw coasts the wheel to a stop, shows the error and lets the person try again', async () => {
  const card = await mount('home', {bridge: 'apps', initial: fixture('home').result});
  try {
    await card.click(hub(card));
    await card.frames(6000);
    assert.deepEqual(card.calls, [{name: 'daily_spin', args: {}}]);
    assert.equal(wheelState(card), 'idle');
    assert.match(card.text(), new RegExp(contract['x-yeet-errors'].TEMPORARILY_UNAVAILABLE.title));
    assert.equal(hub(card).disabled, false);
    assert.equal(card.$('.wx-hub-m').textContent, 'SPIN');
  } finally { await card.close(); }
});

test('already spun: a reopened card shows today\'s spin at rest, from widget state without a call, else from the server', async () => {
  const today = future(fixture('spin').result).structuredContent;
  const saved = await mount('home', {bridge: 'openai', initial: fixture('home-spun').result, widgetState: {version: 1, view: 'home', spin: today}});
  try {
    await saved.frames(32);
    assert.equal(wheelState(saved), 'landed');
    assert.equal(coinUnderPointer(saved), 'WIF');
    assert.equal(saved.$('.wx-hub-m').textContent, '+17');
    assert.equal(saved.calls.length, 0);
    assert.equal(hub(saved).disabled, true);
    assert.match(saved.text(), /Next spin in/);
  } finally { await saved.close(); }
  const reopened = await mount('home', {bridge: 'apps', initial: fixture('home-spun').result, tools: {daily_spin: () => future(fixture('spin').result)}});
  try {
    await reopened.frames(32);
    assert.deepEqual(reopened.calls, [{name: 'daily_spin', args: {}}], 'no spins left, so the call only reads the day\'s spin back');
    assert.equal(wheelState(reopened), 'landed', 'no spin, straight to the result');
    assert.equal(coinUnderPointer(reopened), 'WIF');
  } finally { await reopened.close(); }
  // With a spin left, opening never calls daily_spin (it would use the spin).
  const left = await mount('home', {bridge: 'apps', initial: fixture('home').result});
  try { await left.frames(32); assert.equal(left.calls.length, 0); } finally { await left.close(); }
});

test('the lucky wheel: five lucky coins, a spin picks one, the offer opens a 5 USDC YEET quote for it', async () => {
  const lucky = (slice) => ({structuredContent: {lucky: {lucky_id: 'l_7k2m9q4x8v1b', wheel: ['WIF', 'BOME', 'PENGU', 'TRUMP', 'NEARKAT'].map((coin) => ({coin})), slice, amount_usdc: '5', claimed: false}}});
  const card = await mount('lucky', {bridge: 'openai', initial: lucky(null), tools: {lucky_spin: () => lucky(2), yeet_propose: () => withExpiry(fixture('basket').result, VALID_MS)}});
  try {
    assert.equal(phase(card), 'lucky-ready');
    assert.deepEqual(coins(card), ['WIF', 'BOME', 'PENGU', 'TRUMP', 'NEARKAT']);
    assert.match(card.text(), /Today’s 5 lucky coins: WIF, BOME, PENGU, TRUMP, NEARKAT\./);
    assert.doesNotMatch(card.text(), /\bhot(test)?\b/i, 'the coins are picked at random: the card never calls them hot');
    assert.equal(card.$('.wx-total').hidden, true, 'the lucky wheel shows coins, not the XP total');
    assert.ok(!card.$('[data-role=lucky-yeet]'), 'no offer before the spin');
    await card.click(hub(card));
    assert.deepEqual(card.calls, [{name: 'lucky_spin', args: {lucky_id: 'l_7k2m9q4x8v1b'}}]);
    await land(card);
    assert.equal(phase(card), 'lucky-landed');
    assert.equal(coinUnderPointer(card), 'PENGU');
    const offer = card.$('[data-role=lucky-yeet]');
    assert.equal(offer.textContent, 'YEET $5 into PENGU');
    assert.match(card.text(), /YEET \$5 into PENGU and get a bonus spin: more XP and another stamp\./);
    assert.match(card.text(), /Memecoins can go to zero\./);
    await card.hold(offer);
    const call = card.calls.at(-1);
    assert.equal(call.name, 'yeet_propose');
    assert.deepEqual({...call.args, request_id: undefined}, {request_id: undefined, amount_usdc: '5', legs: [{symbol: 'PENGU', parts: 1}], lucky_id: 'l_7k2m9q4x8v1b'});
    assert.ok(card.$('.basket'), 'the trade itself is the basket card\'s tap');
    assert.ok(!card.calls.some((c) => c.name === 'execute_trade'));
  } finally { await card.close(); }
});

test('leaderboard: ranks, shared ranks and my place', async () => {
  const card = await mount('leaderboard', {bridge: 'apps', initial: fixture('leaderboard').result});
  try {
    // The ranks, then my place as the last row of the same list (Marlin's board).
    assert.deepEqual(card.$$('ol.lb li:not(.me) .rk').map((r) => r.textContent), ['1', '2', '2', '4', '5', '6']);
    assert.equal(card.$('ol.lb .xp').textContent, '4,820');
    assert.equal(card.$('.yc-h .meta').textContent, 'XP');
    const me = card.$('ol.lb li.me');
    assert.equal(me, card.$$('ol.lb li').at(-1));
    assert.deepEqual([me.querySelector('.rk').textContent, me.querySelector('.hn').textContent, me.querySelector('.xp').textContent], ['6', 'you', '1,290']);
  } finally { await card.close(); }
});

test('a reloaded card with a saved trade goes back to the receipt instead of the basket', async () => {
  const card = await mount('basket', {bridge: 'openai', initial: withExpiry(fixture('basket').result, VALID_MS),
    widgetState: {version: 1, view: 'basket', trade_id: 't_q8w2e6r4t1y9u3i7o5p0', proposal_id: 'p_k3m9x2q7v4b8n1c5z6wa'},
    tools: {trade_status: () => fixture('receipt-success').result}});
  try {
    assert.ok(card.$('.receipt'));
    await card.fire(0);
    assert.deepEqual(card.calls, [{name: 'trade_status', args: {trade_id: 't_q8w2e6r4t1y9u3i7o5p0'}}]);
    assert.match(card.text(), /YEETED\./);
  } finally { await card.close(); }
});

test('without a tool bridge the card says so and never enables the button', async () => {
  const card = await mount('basket', {step: 'preview', bridge: 'apps', serverTools: false, initial: withExpiry(fixture('basket').result, VALID_MS)});
  try {
    assert.equal(primary(card).disabled, true);
    assert.match(card.text(), /Open this card in the chat to trade/);
  } finally { await card.close(); }
});

test('needs funds: Add funds opens fund_url through the host on both bridges', async () => {
  const url = fixture('home-new').result.structuredContent.fund_url;
  const apps = await mount('home', {bridge: 'apps', initial: fixture('home-new').result});
  try {
    const a = apps.$('a[data-role=fund]');
    assert.equal(a.textContent, 'Add funds');
    assert.equal(a.getAttribute('href'), url);
    await apps.click(a);
    assert.equal(apps.outbound.find(({msg}) => msg.method === 'ui/open-link').msg.params.url, url);
  } finally { await apps.close(); }
  const openai = await mount('home', {bridge: 'openai', initial: fixture('home-new').result});
  try {
    await openai.click(openai.$('a[data-role=fund]'));
    assert.deepEqual(openai.outbound.at(-1), {via: 'openExternal', msg: {href: url}});
  } finally { await openai.close(); }
});

test('needs funds: no button without a safe https fund_url or outside the needs-funds state', async () => {
  const withUrl = (name, url) => { const r = fixture(name).result; r.structuredContent.fund_url = url; return r; };
  const plain = fixture('home-new').result; plain.structuredContent = Object.fromEntries(Object.entries(plain.structuredContent).filter(([k]) => k !== 'fund_url'));
  const cases = [plain, withUrl('home-new', 'http://chatgpt.yeet.win/fund'), withUrl('home-new', 'https://a:b@chatgpt.yeet.win/fund'), withUrl('home', 'https://chatgpt.yeet.win/fund')];
  for (const initial of cases) {
    const card = await mount('home', {bridge: 'apps', initial});
    try { assert.ok(!card.$('a[data-role=fund]')); } finally { await card.close(); }
  }
});

test('BALANCE_LOW: the error card offers Add funds when the error names fund_url', async () => {
  const card = await mount('basket', {bridge: 'apps', initial: fixture('error-BALANCE_LOW').result});
  try {
    const a = card.$('.problem a[data-role=fund]');
    assert.equal(a.getAttribute('href'), 'https://chatgpt.yeet.win/fund');
    await card.click(a);
    assert.equal(card.outbound.find(({msg}) => msg.method === 'ui/open-link').msg.params.url, 'https://chatgpt.yeet.win/fund');
  } finally { await card.close(); }
  const other = await mount('basket', {bridge: 'apps', initial: fixture('error-LIMIT_EXCEEDED').result});
  try { assert.ok(!other.$('a[data-role=fund]')); } finally { await other.close(); }
});

test('the win-code box has six slots: WIN stays, filled slots sit on the left, the rest are empty', async () => {
  const {Window} = await import('happy-dom');
  const {winCode} = await import('../index.mjs');
  const win = new Window({url: 'https://code.local/'});
  try {
    win.document.write('<form><input data-win-code name="referral_code" value="WIN"></form>');
    new Function('window', winCode()['win-code.js'])(win);
    const input = win.document.querySelector('input'), slots = () => [...win.document.querySelectorAll('.win-code > span')];
    assert.equal(slots().length, 6);
    assert.equal(input.value, 'WIN', 'the prefilled value stays');
    assert.deepEqual(slots().map((s) => [s.textContent, s.className.split(' ')[0]]), [['W', 'f'], ['I', 'f'], ['N', 'f'], ['', 'e'], ['', 'e'], ['', 'e']]);
    assert.equal(input.name, 'referral_code', 'the input is still the form field');
    input.value = 'win-9 zzzz'; input.dispatchEvent(new win.Event('input'));
    assert.equal(input.value, 'WIN9ZZ', 'capitals and digits only, six at most');
    assert.deepEqual(slots().map((s) => s.textContent), ['W', 'I', 'N', '9', 'Z', 'Z']);
    input.value = 'A'; input.dispatchEvent(new win.Event('input'));
    assert.deepEqual(slots().map((s) => s.textContent || '_').join(''), 'A_____');
  } finally { await win.happyDOM.close(); }
});

for (const bridge of BRIDGES) {
  test(`${bridge}: a coin under the minimum: its share is rounded down, and no amount over the per-trade limit is offered`, async () => {
    const base = withExpiry(fixture('basket').result, VALID_MS);
    const start = structuredClone(base); start.structuredContent.amount_usdc = '25'; start.structuredContent.totals.in_usd = '25';
    start.structuredContent.legs = [{...start.structuredContent.legs[0], parts: 98}, {...start.structuredContent.legs[1], parts: 1}];
    let card = await mount('basket', {step: 'change', bridge, initial: start, tools: {yeet_quote: quoteHost(start)}});
    try {
      await card.click(card.$$('.row')[0].querySelector('button[aria-label^=More]'));
      assert.deepEqual(parts(card), [99, 1]);
      const hold = card.$('[data-role=hold]').textContent;
      // 25 x 1/100 is 0.25 USDC; it would take 300 USDC, over the 25 USDC limit, so only the parts are offered.
      assert.match(hold, /BOME \(\$0\.25\) is under the \$3\.00 minimum per coin\. Give BOME more parts or set it to 0\.$/);
      assert.ok(!/ask in the chat|raise the amount/.test(hold));
    } finally { await card.close(); }
    // 5.999999 split 1:1 is 3.000000 and 2.999999: shown as $2.99, never as the $3.00 minimum itself.
    const near = structuredClone(base); near.structuredContent.amount_usdc = '5.999999'; near.structuredContent.totals.in_usd = '5.999999';
    near.structuredContent.legs = [{...near.structuredContent.legs[0], parts: 2}, {...near.structuredContent.legs[1], parts: 1}];
    card = await mount('basket', {step: 'change', bridge, initial: near, tools: {yeet_quote: quoteHost(near)}});
    try {
      await card.click(card.$$('.row')[0].querySelector('button[aria-label^=Less]'));
      assert.deepEqual(parts(card), [1, 1]);
      assert.match(card.$('[data-role=hold]').textContent, /BOME \(\$2\.99\) is under the \$3\.00 minimum per coin/);
    } finally { await card.close(); }
  });

  test(`${bridge}: a quote with a coin the card does not list puts it on the card, in place of a coin at 0 parts`, async () => {
    const start = withExpiry(fixture('basket-five').result, VALID_MS);
    const card = await mount('basket', {step: 'change', bridge, initial: start, tools: {yeet_quote: quoteHost(start)}});
    const syms = () => card.$$('.row .tk').map((n) => n.textContent);
    try {
      const listed = syms();
      assert.equal(listed.length, 5);
      // The last coin down to 0: it stays on the card, so the list is full.
      const less = () => card.$$('.row')[4].querySelector('button[aria-label^=Less]');
      while (!less().disabled) await card.click(less());
      assert.equal(syms().length, 5);
      // The chat re-quotes the same proposal with the first coin and one the card has never shown.
      const next = structuredClone(start); next.structuredContent.revision += 10;
      next.structuredContent.legs = [next.structuredContent.legs[0], {...next.structuredContent.legs[0], symbol: 'TURBO', parts: 1}];
      next._meta['yeet/confirm'] = {code: `R${'y'.repeat(42)}`, expires_at: new Date(Date.now() + VALID_MS).toISOString()};
      await card.deliver(next);
      assert.ok(syms().includes('TURBO'), 'the new coin is on the card');
      assert.equal(syms().length, 5);
      assert.ok(!syms().includes(listed[4]), 'the coin at 0 parts gave up its place');
      // The next step sends every coin in the trade, the new one included.
      await card.click(card.$$('.row')[0].querySelector('button[aria-label^=More]'));
      assert.ok(card.calls.at(-1).args.legs.some((l) => l.symbol === 'TURBO' && l.parts === 1));
    } finally { await card.close(); }
  });

  test(`${bridge}: a YEET button carries the bolt, a SKEET button its target, and a SKEET basket carries no bolt`, async () => {
    const mark = (b) => b.querySelector('svg.ic use')?.getAttribute('href');
    let card = await mount('basket', {step: 'preview', bridge, initial: withExpiry(fixture('basket').result, VALID_MS)});
    try {
      assert.equal(mark(primary(card)), '#i-bolt', 'bolt after YEET on the button');
      assert.equal(primary(card).textContent, 'YEET');
    } finally { await card.close(); }
    card = await mount('basket', {step: 'preview', bridge, initial: withExpiry(fixture('basket-skeet').result, VALID_MS)});
    try {
      assert.equal(mark(primary(card)), '#i-target', 'the SKEET mark on the button');
      assert.equal(card.$('.basket use[href="#i-bolt"]'), null, 'no bolt anywhere on a SKEET basket');
    } finally { await card.close(); }
    card = await mount('portfolio', {bridge, initial: fixture('portfolio').result});
    try {
      const buttons = card.$$('.prow .acts button');
      assert.ok(buttons.length > 0);
      for (const b of buttons) assert.equal(mark(b), b.textContent.startsWith('YEET') ? '#i-bolt' : '#i-target', b.textContent);
    } finally { await card.close(); }
  });

  test(`${bridge}: the trade button runs idle, then preparing, then the receipt; with no answer it says so and stays shut`, async () => {
    const start = withExpiry(fixture('basket').result, VALID_MS);
    let answer; const answered = new Promise((r) => { answer = r; });
    const card = await mount('basket', {step: 'preview', bridge, initial: start, tools: {execute_trade: () => answered}});
    try {
      assert.equal(primary(card).dataset.phase, 'idle');
      await card.hold(primary(card));
      assert.equal(primary(card).dataset.phase, 'preparing');
      assert.equal(primary(card).textContent, 'Getting it ready…');
      assert.equal(primary(card).disabled, true);
      answer(fixture('receipt-submitted').result); await flush();
      assert.ok(card.$('.receipt'));
    } finally { await card.close(); }
    const lost = await mount('basket', {step: 'preview', bridge, initial: withExpiry(fixture('basket').result, VALID_MS), tools: {execute_trade: () => new Promise(() => {})}});
    try {
      await lost.hold(primary(lost));
      assert.ok(lost.pendingDelays().includes(30000), 'the trade call carries a 30 s deadline');
      await lost.fire(30000);
      assert.equal(primary(lost).dataset.phase, 'failed');
      assert.equal(primary(lost).disabled, true);
      assert.match(lost.text(), /No answer yet\. Ask in the chat for your trade status/);
    } finally { await lost.close(); }
  });
}

// The amount row of the basket card on a narrow card (320 to 390 px, measured in Chrome): four chips share one row,
// every chip may shrink, and the words of the fourth one ("$ Other") stay inside it. jsdom lays nothing out, so this
// holds the rules that make it so.
test('the amount chips fit a narrow card: each may shrink, and the "Other" chip keeps its words inside itself', async () => {
  const {cardHtml} = await import('../index.mjs');
  const html = cardHtml('basket');
  assert.match(html, /\.amts>\*\{min-width:0;flex:1 1 0\}/);
  assert.match(html, /@media \(max-width:400px\)\{\.amts\{gap:4px\}[^@]*\.amts label\{justify-content:flex-start;padding-left:8px;overflow:hidden\}[^@]*\.amts label \.hint\{left:19px\}\}/);
  assert.match(html, /@media \(max-width:345px\)\{[^@]*font-size:13px[^@]*\.amts label \.hint\{left:16px\}\}/);
  assert.doesNotMatch(html, /\.amts\{[^}]*flex-wrap/, 'one row, not two');
});
