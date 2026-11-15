// Card -> ChatGPT reports (owner, voice 39611): after a daily spin the model learns the coin, the XP, the stamp count,
// the streak and an extra spin; a refused or failed trade is told with its reason and what was protected; a finished
// trade is told with its result. One report per event, as context and as one chat message.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount, withExpiry} from './fake-host.mjs';

const VALID_MS = 110_000;
const trade = (card) => card.$('button[data-role=trade]');
const refusal = (error, message) => ({isError: true, content: [{type: 'text', text: JSON.stringify({error, message: message ?? 'x', retryable: true})}]});
const hub = (card) => card.$('.wx-hub');
const land = async (card) => { await card.frames(9000); await flush(); };

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: a daily spin tells the model the coin, the XP, the stamp count (n of 7), the streak and the extra spin, once`, async () => {
    const drawn = fixture('spin-streak').result; drawn.structuredContent.next_spin_at = new Date(Date.now() + 3600e3).toISOString().replace(/\.\d+Z$/, 'Z');
    const card = await mount('wheel', {bridge, initial: fixture('wheel').result, tools: {daily_spin: () => drawn}});
    try {
      await card.click(hub(card)); await land(card);
      const {context, said} = card.reports();
      const want = 'YEET card: Daily check-in done. The wheel landed on PENGU: 37 XP and a PENGU stamp, 6 of 7 on their PENGU card. Streak: 7 days; 1 extra spin earned and waiting (streak milestone); 1,277 XP in all.';
      assert.deepEqual(said, [want], 'one chat message');
      assert.equal(context.at(-1), want, 'and the same in the model context');
      // The same result delivered again (a re-render, a host repeat) adds nothing.
      await card.deliver(drawn); await flush();
      assert.equal(card.reports().said.length, 1);
    } finally { await card.close(); }
  });

  // A spin that landed with today's spins done: the report says today's spins are done.
  test(`${bridge}: a landed spin with today's spins done says today's spins are done; never while a spin is left or when the spin fails`, async () => {
    const REMIND = () => ` Today's spins are done.`;
    const spun = async (streak, left = 0) => {
      const drawn = fixture('spin').result; Object.assign(drawn.structuredContent, {streak_days: streak, spins_available: left, next_spin_at: new Date(Date.now() + 3600e3).toISOString().replace(/\.\d+Z$/, 'Z')});
      const card = await mount('wheel', {bridge, initial: fixture('wheel').result, tools: {daily_spin: () => drawn}});
      try { await card.click(hub(card)); await land(card); const {said} = card.reports(); assert.equal(said.length, 1); assert.ok(said[0].length <= 600 + 'YEET card: '.length); return said[0]; } finally { await card.close(); }
    };
    for (const n of [1, 2, 5]) {
      const s = await spun(n); assert.ok(s.endsWith(` XP in all.${REMIND()}`), s); assert.match(s, new RegExp(`Streak: ${n} days?;`));
      assert.doesNotMatch(s, /Not now|about this time/);
    }
    const waiting = await spun(5, 1);
    assert.doesNotMatch(waiting, /spins are done|Remind me/, 'a spin is still waiting');
    // A draw that fails tells the model nothing, so no reminder is offered.
    const card = await mount('wheel', {bridge, initial: fixture('wheel').result});
    try { await card.click(hub(card)); await land(card); await flush(); assert.deepEqual(card.reports().said.filter((t) => /Remind me|spins are done/.test(t)), []); } finally { await card.close(); }
  });

  test(`${bridge}: a trade refused for cost is told with the reason and that nothing left the wallet; the card keeps its own message`, async () => {
    const card = await mount('basket', {step: 'preview', bridge, initial: withExpiry(fixture('basket').result, VALID_MS), tools: {execute_trade: () => refusal('COST_TOO_HIGH')}});
    try {
      await card.hold(trade(card));
      assert.ok(card.$('.yc.problem'), 'the card shows the refusal'); assert.match(card.text(), /Fees too high right now/);
      const {said, context} = card.reports();
      assert.deepEqual(said, ['YEET card: The trade was stopped before anything was sent, because the swap cost had risen above the YEET limit. Nothing left their wallet.']);
      assert.equal(context.at(-1), said[0]);
    } finally { await card.close(); }
  });

  test(`${bridge}: a finished trade is told once, with what landed and the XP`, async () => {
    const seq = ['receipt-settling', 'receipt-success'];
    const card = await mount('basket', {step: 'preview', bridge, initial: withExpiry(fixture('basket').result, VALID_MS), tools: {execute_trade: () => fixture('receipt-submitted').result, trade_status: () => fixture(seq.shift() ?? 'receipt-success').result}});
    try {
      await card.hold(trade(card));
      assert.deepEqual(card.reports().said, [], 'nothing while it is on its way');
      await card.fire(5000); await card.fire(5000); await flush();
      const {said} = card.reports();
      assert.equal(said.length, 1); assert.match(said[0], /^YEET card: The YEET landed: they got .+\. They earned \d+ XP\.$/);
      await card.deliver(fixture('receipt-success').result); await flush();
      assert.equal(card.reports().said.length, 1, 'one report per trade');
    } finally { await card.close(); }
  });
}

test('every refusal has its own sentence and says what was protected; the server’s own sentence rides along for limits and balance', async () => {
  const cases = [
    ['REQUOTE_REQUIRED', null, /the price moved past their minimum between the quote and the hold\. Nothing left their wallet\. The card shows a fresh quote\./],
    ['TRADING_PAUSED', null, /because trading is paused right now\. Nothing left their wallet\./],
    ['CONFIRMATION_REQUIRED', null, /because the quote had expired\. Nothing left their wallet\. A fresh quote is needed\./],
    ['LIMIT_EXCEEDED', 'That’s over your 25 USDC per-trade limit as a Noob (5 XP), so lower the amount.', /over their limit\. Nothing left their wallet\. That’s over your 25 USDC per-trade limit as a Noob/],
    ['BALANCE_LOW', 'Not enough USDC for this $20.00 basket: you can trade up to $3.00 right now.', /do not hold enough USDC for it\. Nothing left their wallet\. Not enough USDC for this \$20\.00 basket/],
    ['TEMPORARILY_UNAVAILABLE', null, /The trade did not go out \(Try again in a minute\)\. Nothing left their wallet\./],
  ];
  for (const [code, message, want] of cases) {
    const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: withExpiry(fixture('basket').result, VALID_MS), tools: {execute_trade: () => refusal(code, message)}});
    try { await card.hold(trade(card)); const {said} = card.reports(); assert.equal(said.length, 1, code); assert.match(said[0], want, code); } finally { await card.close(); }
  }
  // The price moved at the hold: the answer carries a fresh quote, the card shows it and the model is told.
  const moved = fixture('receipt-requote').result;
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: withExpiry(fixture('basket').result, VALID_MS), tools: {execute_trade: () => moved}});
  try { await card.hold(trade(card)); assert.match(card.reports().said[0], /the price moved past their minimum/); assert.ok(card.$('.yc.basket'), 'the fresh quote, in the same card'); } finally { await card.close(); }
});

test('a trade this card only looked up when it was already final is not reported; partial and refunded read as such', async () => {
  const seen = await mount('receipt', {bridge: 'openai', initial: fixture('receipt-success').result});
  try { assert.deepEqual(seen.reports().said, []); } finally { await seen.close(); }
  for (const [end, want] of [['receipt-partial', /^YEET card: The YEET is done: 1 of 2 coins landed \(4\.4 WIF\) and the rest was refunded to their wallet\. They earned 20 XP\.$/]]) {
    const open = fixture('receipt-settling').result, done = fixture(end).result; done.structuredContent.trade_id = open.structuredContent.trade_id;
    const card = await mount('receipt', {bridge: 'openai', initial: open, tools: {trade_status: () => done}});
    try { await card.fire(5000); await flush(); assert.match(card.reports().said[0], want); } finally { await card.close(); }
  }
});

test('not enough USDC: the YEET button is shut and the reason stands beside it; nothing can be held', async () => {
  const r = withExpiry(fixture('basket').result, VALID_MS); r.structuredContent.warnings = ['BALANCE_LOW'];
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: r, tools: {execute_trade: () => fixture('receipt-submitted').result}});
  try {
    assert.equal(trade(card).disabled, true);
    assert.equal(card.$('[data-role=short]').textContent, 'Not enough USDC for this basket. Deposit USDC or pick a smaller amount.');
    assert.equal(card.$('[data-role=short]').previousElementSibling, trade(card), 'right under the button');
    assert.equal(card.$('[data-role=hold-hint]'), null); assert.equal(card.$('[data-role=refresh]'), null, 'not an expired quote');
    assert.doesNotMatch(card.$('.chips')?.textContent ?? '', /Not enough funds/);
    await card.hold(trade(card)); assert.deepEqual(card.calls, []);
  } finally { await card.close(); }
});
