// The hand-off to the YEET page for an account with no emailed code (it connected with Google or Apple): the machine
// (src/trade-signing.js) on a virtual clock, then the trade card against a fake host. The page itself is the
// connector's (the private connector repo, with its own tests); here the card only opens it and follows trade_status.
//   open                      one tap on the YEET button (it says where the trade finishes),
//                             execute_trade, the page opens; the press and hold is on the page
//   polling                   trade_status every 3 s while the trade is `signing`
//   approved                  the status leaves `signing`: progress, then the result, by itself
//   closed without approving  the person is back and the trade is still open: open again, or cancel (nothing moved)
//   mismatch                  the page refused the person (another account there): for the card that is an open trade
//                             that nobody approved; it ends when the server closes it, and nothing was sent
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {tradeSigningSource, walletRequestSource} from '../index.mjs';
import {fixture, flush, mount, withExpiry} from './fake-host.mjs';

const wr = new Function(`return ${walletRequestSource()}`)();
const SIGNING = new Function('wr', `return (${tradeSigningSource()})(wr)`)(wr);

const T0 = Date.parse('2026-11-13T12:00:00Z');
const TRADE = 't_q8w2e6r4t1y9u3i7o5p0', PROPOSAL = 'p_k3m9x2q7v4b8n1c5z6wa';
const SOL_WALLET = '7x3qiZtcsqC2paa7p7XnfUffedPDNP7GvZVuMD7VXvDe';
const PAGE = 'https://chatgpt.yeet.win/sign';
const attempt = (n) => createHash('sha256').update(`attempt ${n}`).digest('hex');
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d+Z$/, 'Z');
/** One Solana transaction for the whole basket: one request, however many coins. */
function basketRequest(legs, expiresAt) {
  const sums = legs.map((leg) => ({leg, side: 'buy', asset: 'USDC', amount_raw: '3000000', decimals: 6, to: `Dep${leg}1ClickAddr111111111111111111111111111111`}));
  const {leg: _l, ...summary} = sums[0];
  return {trade_id: TRADE, leg: legs[0], attempt_id: attempt(1), kind: 'solana_tx', chain: 'sol', wallet: SOL_WALLET,
    payload: {transaction_base64: Buffer.from('unsigned solana transaction bytes').toString('base64'), last_valid_block_height: '312000000'},
    payload_sha256: attempt('p1'), expires_at: iso(expiresAt), summary, legs, leg_summaries: sums};
}
const executeAnswer = (symbols, expiresAt) => ({trade_id: TRADE, proposal_id: PROPOSAL, direction: 'yeet', status: 'awaiting_signature',
  legs: symbols.map((symbol) => ({symbol, deposit_address: 'Dep1ClickAddr1111111111111111111111111111111', tx_hash: null, explorer_url: null, status: 'awaiting_signature'})),
  sign_requests: [basketRequest(symbols.map((_, i) => i), expiresAt)]});
const statusAnswer = (status, legs) => ({trade_id: TRADE, direction: 'yeet', status, updated_at: '2026-11-13T12:03:00Z', xp_award: null,
  received: legs.filter(([, s]) => s === 'SUCCESS').map(([symbol]) => ({symbol, amount: '4.4'})),
  legs: legs.map(([symbol, s]) => ({symbol, status: s, amount_in: '3', amount_out: s === 'SUCCESS' ? '4.4' : null, origin_tx: null, destination_tx: null, refund_reason: s === 'FAILED' ? 'Not sent; funds still in your wallet' : null}))});
const open = (symbols) => statusAnswer('signing', symbols.map((s) => [s, 'PENDING_DEPOSIT']));

/** A device with no session in the card: every wallet call would be a bug in the hand-off. */
function lockedSigner() {
  const calls = [];
  const never = (what) => async () => { calls.push(what); throw Error(`${what}: the card must not use the wallet in a hand-off`); };
  return {calls, session: async () => null, sendCode: never('sendCode'), login: never('login'), wallets: never('wallets'), rpc: never('rpc'), logout: async () => {}};
}
/** The machine on a virtual clock. `onSleep(n, run)` runs after the n-th wait (the person coming back, or cancelling). */
function harness(server, {signer = lockedSigner(), signIn = async () => 'page', onSleep} = {}) {
  let t = 0; const calls = [], updates = [], opened = [], slept = [];
  const run = SIGNING.createTradeRun({
    async call(name, args) { calls.push({name, args, at: t}); const data = await server[name](args, t); return {data, meta: null}; },
    signer: async () => signer, signIn,
    openPage: async (url) => { opened.push(url); },
    pageUrl: (id) => `${PAGE}?trade_id=${id}`,
    now: () => T0 + t, sleep: async (ms) => { slept.push(ms); t += ms; onSleep?.(slept.length, run); },
    update: (s) => updates.push(s),
  });
  return {run, signer, calls, updates, opened, slept, names: () => calls.map((c) => c.name)};
}
const ARGS = {proposal_id: PROPOSAL, revision: 1, confirm: 'C'.repeat(43)};

// ---- The machine --------------------------------------------------------------------------------------------------
test('open, polling, approved: the trade is made, the machine opens nothing (the person\'s tap does), follows trade_status and settles by itself', async () => {
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], T0 + t + 600_000),
    submit_trade_signature: () => { throw Error('the page submits, not the card'); },
    trade_status: (_a, t) => t < 12_000 ? open(['WIF', 'BOME']) : statusAnswer(t < 30_000 ? 'submitted' : 'success', [['WIF', t < 30_000 ? 'PENDING_DEPOSIT' : 'SUCCESS'], ['BOME', t < 30_000 ? 'PENDING_DEPOSIT' : 'SUCCESS']]),
  });
  const out = await h.run.run(ARGS);
  assert.equal(out.kind, 'done');
  assert.deepEqual(h.opened, [], 'no open after the awaits: iOS would drop it; the card\'s button opens the page on a tap');
  assert.deepEqual(h.signer.calls, [], 'the locked wallet in the card is never asked');
  assert.deepEqual([...new Set(h.names())], ['execute_trade', 'trade_status']);
  const page = h.updates.filter((u) => u.step === 'page');
  assert.ok(page.length >= 1 && page.every((u) => u.via === 'account' && u.error === null && u.page === `${PAGE}?trade_id=${TRADE}` && u.phase === 'signing'));
  assert.deepEqual(h.slept.slice(0, 4), [3000, 3000, 3000, 3000], 'every 3 s while the page has the trade');
  assert.ok(h.slept.includes(5000), 'then the settle interval');
  assert.deepEqual(h.updates.filter((u) => u.step === 'settle').map((u) => u.status).filter(Boolean).slice(0, 1), ['submitted']);
  assert.equal(h.updates.at(-1).phase, 'done');
});

test('the older card answer (signIn rejects with no_email) is the same hand-off; a cancel before the press makes no trade', async () => {
  const h = harness({execute_trade: (_a, t) => executeAnswer(['WIF'], T0 + t + 600_000), trade_status: (_a, t) => (t < 6_000 ? open(['WIF']) : statusAnswer('success', [['WIF', 'SUCCESS']]))},
    {signIn: async () => { throw Object.assign(Error('no email'), {code: 'no_email'}); }});
  assert.equal((await h.run.run(ARGS)).kind, 'done');
  assert.equal(h.opened.length, 0); assert.deepEqual(h.signer.calls, []);
  assert.ok(h.updates.some((u) => u.step === 'page' && u.via === 'account'));
  const cancelled = harness({execute_trade: () => { throw Error('no trade after a cancel'); }}, {signIn: async () => { throw Error('cancelled'); }});
  assert.deepEqual(await cancelled.run.run(ARGS).then((o) => [o.kind, o.reason]), ['idle', 'cancelled']);
  assert.deepEqual(cancelled.calls, []); assert.deepEqual(cancelled.opened, []);
});

test('closed without approving: a look on return finds the trade still open and counts it; cancel stops, nothing was sent', async () => {
  const h = harness({execute_trade: (_a, t) => executeAnswer(['WIF'], T0 + t + 600_000), trade_status: () => open(['WIF'])},
    {onSleep: (n, run) => { if (n === 2 || n === 3) run.poke(); if (n === 5) run.cancelPage(); }});
  const out = await h.run.run(ARGS);
  assert.deepEqual([out.kind, out.reason], ['failed', 'page_cancelled']);
  assert.deepEqual(h.updates.filter((u) => u.step === 'page').map((u) => u.back).filter((b, i, a) => a.indexOf(b) === i), [0, 1, 2], 'each look on return that finds it open is counted');
  assert.ok(!h.names().includes('submit_trade_signature')); assert.deepEqual(h.signer.calls, []);
  assert.equal(h.opened.length, 0, 'the machine never opens the page; the card opens it on the person’s press');
  assert.equal(h.updates.at(-1).phase, 'failed'); assert.ok(h.updates.at(-1).ended > 0);
  // After the end neither call does anything.
  h.run.poke(); h.run.cancelPage(); assert.equal(h.run.state().reason, 'page_cancelled');
});

test('back and approved meanwhile: the look on return picks the trade up at once; an approval beats a late cancel', async () => {
  let n = 0;
  const h = harness({execute_trade: (_a, t) => executeAnswer(['WIF'], T0 + t + 600_000),
    trade_status: () => { n += 1; return n < 2 ? open(['WIF']) : statusAnswer(n < 4 ? 'submitted' : 'success', [['WIF', n < 4 ? 'PENDING_DEPOSIT' : 'SUCCESS']]); }},
  {onSleep: (k, run) => { if (k === 2) { run.poke(); run.cancelPage(); } }});
  const out = await h.run.run(ARGS);
  assert.equal(out.kind, 'done', 'the trade was approved on the page: it is followed, not reported as stopped');
  assert.equal(h.updates.filter((u) => u.back > 0).length, 0);
});

test('mismatch or nobody approves: the server closes the open trade, the card ends with time ran out and nothing sent; 15 minutes without an answer is a timeout', async () => {
  const closed = harness({execute_trade: (_a, t) => executeAnswer(['WIF'], T0 + t + 3_600_000),
    trade_status: (_a, t) => (t < 300_000 ? open(['WIF']) : statusAnswer('failed', [['WIF', 'FAILED']]))});
  const out = await closed.run.run(ARGS);
  assert.deepEqual([out.kind, out.reason], ['failed', 'page_expired']);
  assert.deepEqual(closed.updates.at(-1).send, {0: 'not_sent'});
  assert.ok(closed.slept.reduce((a, b) => a + b, 0) <= 303_000, 'at once, not after 15 minutes');
  // Every coin reads not sent while the trade still says signing: the same.
  const dropped = harness({execute_trade: (_a, t) => executeAnswer(['WIF'], T0 + t + 3_600_000),
    trade_status: (_a, t) => (t < 9_000 ? open(['WIF']) : statusAnswer('signing', [['WIF', 'FAILED']]))});
  assert.deepEqual(await dropped.run.run(ARGS).then((o) => [o.kind, o.reason]), ['failed', 'page_expired']);
  // The sign request runs out (expires_at) and nothing went out: time ran out, without waiting the full 15 minutes.
  const late = harness({execute_trade: (_a, t) => executeAnswer(['WIF'], T0 + t + 600_000), trade_status: () => open(['WIF'])});
  assert.deepEqual(await late.run.run(ARGS).then((o) => [o.kind, o.reason]), ['failed', 'page_expired']);
  const waited = late.slept.reduce((a, b) => a + b, 0);
  assert.ok(waited > 600_000 && waited <= 606_000, `stopped ${waited} ms in, just after the window`);
  // A coin that went out is never called expired: the trade is followed as before.
  const sent = harness({execute_trade: (_a, t) => executeAnswer(['WIF'], T0 + t + 3_000),
    trade_status: (_a, t) => { const a = open(['WIF']); if (t >= 6_000) a.legs[0].origin_tx = '5'.repeat(88); return t < 12_000 ? a : statusAnswer('success', [['WIF', 'SUCCESS']]); }});
  assert.equal((await sent.run.run(ARGS)).kind, 'done');
  const silent = harness({execute_trade: (_a, t) => executeAnswer(['WIF'], T0 + t + 3_600_000), trade_status: () => open(['WIF'])});
  assert.deepEqual(await silent.run.run(ARGS).then((o) => [o.kind, o.reason]), ['failed', 'page_timeout']);
  assert.equal(silent.slept.reduce((a, b) => a + b, 0), 900_000);
});

// ---- The card ------------------------------------------------------------------------------------------------------
const SIGNER_META = {privy_app_id: 'cm0yeetapp00000000000000', script_url: 'https://chatgpt.yeet.win/cards/yeet-signer.js', sign_page_url: PAGE};
const GOOGLE = {user: 'did:privy:gina', email: null, masked: null, google: true, apple: false, wallets: []};
function basket(account = GOOGLE) {
  const r = withExpiry(fixture('basket').result, 110_000);
  r._meta['yeet/signer'] = SIGNER_META;
  if (account) r._meta['yeet/account'] = account;
  return r;
}
const SYMBOLS = fixture('basket').result.structuredContent.legs.map((l) => l.symbol);
/** A server whose trade_status answers what `state.now` says. */
function tools(state) {
  return {
    execute_trade: () => ({structuredContent: executeAnswer(SYMBOLS, Date.now() + 600_000)}),
    submit_trade_signature: () => { throw Error('the page submits, not the card'); },
    trade_status: () => ({structuredContent: state.now === 'signing' ? open(SYMBOLS) : statusAnswer(state.now, SYMBOLS.map((s) => [s, state.now === 'success' ? 'SUCCESS' : state.now === 'failed' ? 'FAILED' : 'PENDING_DEPOSIT']))}),
  };
}
const opened = (card) => card.outbound.filter((o) => o.via === 'openExternal').map((o) => o.msg.href);
const executes = (card) => card.calls.filter((c) => c.name === 'execute_trade').length;
const back = async (card) => { card.doc.dispatchEvent(new card.win.Event('visibilitychange')); await flush(12); };
const WORDS = /\bsign(?!-in| in\b)\w*|signature/i;   // sign, signing, signed, signature: never in front of the person

test('card, a Google account (no emailed code): the YEET button is a tap, with no lock (owner ruling); one tap makes the trade, the person’s tap on Open the YEET page opens it, the card follows and finishes by itself', async () => {
  const state = {now: 'signing'};
  const signer = lockedSigner();
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: basket(), tools: tools(state), signer});
  try {
    // Decided before the person touches it: the same YEET button with its bolt, no lock, and one line under it.
    const b = card.$('button[data-role=trade]');
    assert.equal(b.dataset.mode, 'page'); assert.equal(b.textContent, 'YEET');
    assert.deepEqual([...b.querySelectorAll('svg use')].map((u) => u.getAttribute('href')), ['#i-bolt']);
    assert.ok(!b.classList.contains('hold'), 'not a press and hold'); assert.equal(b.querySelector('.hold-fill'), null);
    assert.equal(b.getAttribute('aria-label'), 'YEET. Finishes on the YEET page.');
    assert.equal(card.$('[data-role=page-hint]').textContent, 'Finishes on the YEET page.');
    assert.equal(card.$('[data-role=hold-hint]'), null);
    assert.doesNotMatch(card.text(), WORDS);
    assert.equal(executes(card), 0, 'nothing before the tap'); assert.deepEqual(opened(card), []);
    // One tap: no step in between, no email asked. The trade is made; nothing opens by itself after those awaits
    // (iOS drops an open that is no longer part of a tap), and nothing moves until the hold on the page.
    await card.click(b); await flush(12);
    assert.equal(card.$('[data-role=signin]'), null, 'no step in between');
    assert.equal(executes(card), 1);
    assert.deepEqual(opened(card), [], 'no open outside a tap');
    assert.match(card.$('.receipt .yc-h').textContent, /^Waiting on the YEET page/);
    assert.doesNotMatch(card.$('.receipt .yc-h').textContent, /Sending/, 'never called sending before anything went out');
    const page = card.$('[data-k=page]');
    assert.equal(page.querySelector('strong').textContent, 'Finish on the YEET page');
    assert.equal(page.querySelector('span').textContent, 'This trade waits for you on the YEET page. Nothing is sent until you press and hold there.');
    assert.deepEqual([...page.querySelectorAll('button')].map((b) => b.textContent), ['Open the YEET page', 'Cancel']);
    assert.ok(page.querySelector('[data-role=sign-page]').classList.contains('cta'), 'the open button is the prominent one');
    assert.doesNotMatch(card.text(), WORDS);
    // The person's tap opens the page, inside the tap.
    await card.click(page.querySelector('[data-role=sign-page]'));
    assert.deepEqual(opened(card), [`${PAGE}?trade_id=${TRADE}`]);
    assert.equal(card.$('[data-role=page-error]'), null);
    const told = card.reports();
    assert.match(told.context.at(-1), /this trade finishes on the YEET page, which they open from the card/);
    assert.deepEqual(told.said, [], 'the hand-off is context only: no chat message');
    // Polling: still open.
    await card.fire(3000); await flush(12);
    assert.ok(card.$('[data-k=page]'), 'still waiting, no error');
    assert.equal(card.calls.filter((c) => c.name === 'trade_status').length, 1);
    // Approved on the page: progress, then the result, with no press in the card.
    state.now = 'submitted';
    await card.fire(3000); await flush(12);
    assert.equal(card.$('[data-k=page]'), null); assert.equal(card.$('[data-k=page-back]'), null);
    assert.match(card.$('.yc-h .meta').textContent, /^0 of \d landed/);
    assert.equal(card.win.localStorage.getItem('yeet.page-device.did:privy:gina'), '1', 'this device has finished a trade on the page once');
    state.now = 'success';
    await card.fire(5000); await flush(12);
    assert.match(card.text(), /YEETED\./);
    assert.equal(card.reports().said.filter((t) => /The YEET landed/.test(t)).length, 1);
    assert.deepEqual(signer.calls, []);
    assert.ok(!card.calls.some((c) => c.name === 'submit_trade_signature'));
  } finally { await card.close(); }
});

test('card, later trades on that device: the same tap, the trade at once, the page on the next tap', async () => {
  const state = {now: 'signing'};
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: basket(), tools: tools(state), signer: lockedSigner()});
  try {
    card.win.localStorage.setItem('yeet.page-device.did:privy:gina', '1');
    // A press and hold does nothing on this button (the tap is its action), a tap opens the page.
    await card.hold(card.$('button[data-role=trade]')); await flush(12);
    assert.equal(executes(card), 0);
    await card.click(card.$('button[data-role=trade]')); await flush(12);
    assert.equal(card.$('[data-role=signin]'), null, 'nothing is asked');
    assert.equal(executes(card), 1); assert.deepEqual(opened(card), []);
    assert.equal(card.$('[data-k=page] strong').textContent, 'Finish on the YEET page');
    await card.click(card.$('[data-role=sign-page]')); assert.deepEqual(opened(card), [`${PAGE}?trade_id=${TRADE}`]);
  } finally { await card.close(); }
});

test('card: when the page cannot open (the open throws, or the host has no way to open links) the card says so and shows the link as text', async () => {
  for (const host of ['throws', 'none']) {
    const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: basket(), tools: tools({now: 'signing'}), signer: lockedSigner()});
    try {
      await card.click(card.$('button[data-role=trade]')); await flush(12);
      if (host === 'throws') card.win.openai.openExternal = async () => { throw Error('no gesture'); };
      else { delete card.win.openai.openExternal; card.win.open = () => null; }
      await card.click(card.$('[data-role=sign-page]')); await flush();
      const err = card.$('[data-role=page-error]');
      assert.ok(err, host); assert.equal(err.getAttribute('role'), 'alert');
      assert.equal(err.textContent, 'The YEET page couldn’t open here. Open this link in your browser:');
      assert.equal(card.$('[data-role=page-link]').textContent, `${PAGE}?trade_id=${TRADE}`, 'the link, as text to select');
      assert.ok(card.$('[data-role=sign-page]'), 'the button stays for another try');
      assert.doesNotMatch(card.text().replace(`${PAGE}?trade_id=${TRADE}`, ''), WORDS, 'the words, apart from the server\'s own link');
    } finally { await card.close(); }
  }
});

test('card, closed without approving: back in the chat the card offers the page again or a cancel; cancel says nothing was sent', async () => {
  const state = {now: 'signing'};
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: basket(), tools: tools(state), signer: lockedSigner()});
  try {
    await card.click(card.$('button[data-role=trade]')); await flush(12);
    await back(card);
    const again = card.$('[data-k=page-back]');
    assert.equal(again.querySelector('strong').textContent, 'Not finished yet');
    assert.equal(again.querySelector('span').textContent, 'Nothing has moved. Open the YEET page again to finish, or cancel.');
    assert.equal(again.getAttribute('role'), 'status');
    await card.click(card.$('[data-role=sign-page]'));
    assert.deepEqual(opened(card), [`${PAGE}?trade_id=${TRADE}`], 'the page, for this trade, on the tap');
    assert.equal(executes(card), 1, 'never a second trade');
    await card.click(card.$('[data-role=page-cancel]')); await flush(12);
    assert.equal(card.$('[data-k=page-back]'), null); assert.equal(card.$('[data-k=page]'), null);
    assert.match(card.$('.receipt .yc-h').textContent, /^Stopped/);
    assert.deepEqual(card.$$('.legs .stat').map((s) => s.textContent), SYMBOLS.map(() => 'Not sent'), 'every coin reads not sent');
    assert.equal(card.$('[data-k=note]').textContent, 'You stopped this trade. Nothing was sent. Your funds are still in your wallet.');
    const {said} = card.reports();
    assert.equal(said.length, 1); assert.match(said[0], /^YEET card: They stopped the trade before finishing it on the YEET page\. Nothing left their wallet\./);
    assert.equal(card.win.localStorage.getItem('yeet.page-device.did:privy:gina'), null, 'an unfinished hand-off is not remembered');
    assert.doesNotMatch(card.text(), WORDS);
    // Nothing keeps polling after the stop.
    const before = card.calls.length; await card.fire(3000); await flush(); assert.equal(card.calls.length, before);
  } finally { await card.close(); }
});

test('card, mismatch on the page: nobody approved, the server closes the trade, time ran out, nothing was sent, a fresh quote is one tap', async () => {
  const state = {now: 'signing'};
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: basket(), tools: {...tools(state), yeet_quote: () => basket()}, signer: lockedSigner()});
  try {
    await card.click(card.$('button[data-role=trade]')); await flush(12);
    await back(card);
    assert.ok(card.$('[data-k=page-back]'), 'back from the page with the trade still open');
    state.now = 'failed';
    await card.fire(3000); await flush(12);
    assert.equal(card.$('[data-k=page-back]'), null);
    assert.match(card.$('.receipt .yc-h').textContent, /^Time ran out/);
    assert.equal(card.$('[data-k=note]').textContent, 'Time ran out. Nothing was sent.');
    assert.match(card.text(), /Not sent/);
    assert.equal(card.win.localStorage.getItem('yeet.page-device.did:privy:gina'), null);
    assert.doesNotMatch(card.text(), WORDS);
    assert.match(card.reports().said.at(-1), /not finished on the YEET page in time|not signed on the YEET page in time|in time, so it closed/);
    // Get a fresh quote: the same basket, quoted again; the old trade is left behind.
    const fresh = card.$('[data-role=fresh-quote]');
    assert.equal(fresh.textContent, 'Get a fresh quote');
    await card.click(fresh); await flush(12);
    assert.deepEqual(card.calls.at(-1), {name: 'yeet_quote', args: {proposal_id: PROPOSAL}});
    assert.ok(card.$('.yc.basket'), 'the basket is back');
    assert.equal(executes(card), 1, 'nothing traded again by itself');
  } finally { await card.close(); }
});

test('card: an Apple account gets the same tap; an account the server could not describe keeps the hold and the email step, with a way to the page', async () => {
  const apple = await mount('basket', {step: 'preview', bridge: 'openai', initial: basket({...GOOGLE, google: false, apple: true}), tools: tools({now: 'signing'}), signer: lockedSigner()});
  try {
    assert.equal(apple.$('button[data-role=trade]').dataset.mode, 'page');
    assert.equal(apple.$('[data-role=page-hint]').textContent, 'Finishes on the YEET page.');
  } finally { await apple.close(); }
  const other = await mount('basket', {step: 'preview', bridge: 'openai', initial: basket({...GOOGLE, google: false}), tools: tools({now: 'signing'}), signer: lockedSigner()});
  try {
    assert.equal(other.$('button[data-role=trade]').dataset.mode, 'page', 'no email and no provider named: still the page');
  } finally { await other.close(); }
  const unknown = await mount('basket', {step: 'preview', bridge: 'openai', initial: basket(null), tools: tools({now: 'signing'}), signer: lockedSigner()});
  try {
    assert.equal(unknown.$('button[data-role=trade]').dataset.mode, 'hold', 'the card cannot know: press and hold, as before');
    await unknown.hold(unknown.$('button[data-role=trade]'));
    assert.ok(unknown.$('[data-role=signin-email]'), 'the email step, as before');
    assert.equal(unknown.$('[data-role=signin-other]').textContent, 'Trade on the YEET page instead');
    assert.ok(unknown.$('[data-role=signin-other]').classList.contains('tx'), 'a text action, second to the code');
    await unknown.click(unknown.$('[data-role=signin-other]')); await flush(12);
    assert.equal(executes(unknown), 1); assert.deepEqual(opened(unknown), []);
    await unknown.click(unknown.$('[data-role=sign-page]')); assert.deepEqual(opened(unknown), [`${PAGE}?trade_id=${TRADE}`]);
  } finally { await unknown.close(); }
});

test('card: an account with an email login keeps the press and hold and the emailed code, worded as trusting this device; no page, no lock', async () => {
  const email = {user: 'did:privy:owner', email: 'player@yeet.example', masked: 'p•••@y•••.example', google: true, apple: false, wallets: []};
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: basket(email), tools: tools({now: 'signing'}), signer: lockedSigner()});
  try {
    card.win.localStorage.setItem('yeet.page-device.did:privy:owner', '1');
    const b = card.$('button[data-role=trade]');
    assert.equal(b.dataset.mode, 'hold'); assert.ok(b.classList.contains('hold')); assert.equal(b.querySelector('use[href="#i-lock"]'), null);
    assert.equal(card.$('[data-role=hold-hint]').textContent, 'Press and hold to YEET'); assert.equal(card.$('[data-role=page-hint]'), null);
    await card.click(b); await flush(12);
    assert.equal(executes(card), 0, 'a tap never trades on the hold button');
    await card.hold(card.$('button[data-role=trade]'));
    assert.equal(card.$('[data-role=signin] strong').textContent, 'Trade right here');
    assert.equal(card.$('[data-role=signin] [data-k=unlock-lead]').textContent, 'This ChatGPT needs a one-time check to trade right here. We email you a code.');
    assert.deepEqual(card.$$('[data-role=signin] button').map((b) => b.textContent), ['Email me a code', 'Trade on the YEET page instead', 'Cancel']);
    assert.equal(card.$('[data-role=signin-page]'), null);
    assert.equal(executes(card), 0); assert.deepEqual(opened(card), []);
    assert.ok(!card.reports().context.some((t) => t.includes(LINKED_SAID)), 'nothing is said about an email that was always there');
  } finally { await card.close(); }
});

// ---- The email confirmed on the YEET page (the connector's page links it after the trade; the server's account
// facts then name it, on trade_status while the card follows the trade and on every later basket) -----------------
const LINKED_SAID = 'They confirmed their email on the YEET page, so future trades on this YEET account finish inside ChatGPT.';
const GINA_LINKED = {...GOOGLE, email: 'gina@gmail.example', masked: 'g•••@g•••.example'};
const times = (card, text) => (card.reports().context.at(-1) ?? '').split(text).length - 1;

test('card, the email was confirmed on the page while the card follows the trade: the model is told once, in one sentence; the device mark is dropped', async () => {
  const state = {now: 'signing', account: null};
  const base = tools(state);
  const server = {...base, trade_status: () => ({...base.trade_status(), ...(state.account ? {_meta: {'yeet/account': state.account}} : {})})};
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: basket(), tools: server, signer: lockedSigner()});
  try {
    await card.click(card.$('button[data-role=trade]')); await flush(12);
    // The status answers repeat "no email" while the person is on the page: nothing is said.
    state.account = GOOGLE;
    await card.fire(3000); await flush(12);
    state.now = 'submitted';
    await card.fire(3000); await flush(12);
    assert.equal(card.win.localStorage.getItem('yeet.page-device.did:privy:gina'), '1');
    assert.equal(times(card, LINKED_SAID), 0);
    // They confirm the email on the page; the next status answer names it.
    state.account = GINA_LINKED;
    await card.fire(5000); await flush(12);
    assert.equal(times(card, LINKED_SAID), 1);
    assert.match(card.reports().context.at(-1), new RegExp(`^(.*\\n)*YEET card: ${LINKED_SAID.replace(/\./g, '\\.')}$`, 'm'));
    assert.equal(LINKED_SAID.split('. ').length, 1, 'one sentence');
    assert.equal(card.win.localStorage.getItem('yeet.page-device.did:privy:gina'), null, 'this account has no use for the page any more');
    assert.ok(!card.reports().said.some((t) => t.includes('confirmed their email')), 'context only: no chat message of its own');
    // More status answers, then the result: said once, and the mark does not come back.
    await card.fire(5000); await flush(12);
    state.now = 'success';
    await card.fire(5000); await flush(12);
    assert.match(card.text(), /YEETED\./);
    assert.equal(times(card, LINKED_SAID), 1, 'once');
    assert.equal(card.win.localStorage.getItem('yeet.page-device.did:privy:gina'), null);
    assert.equal(card.reports().said.filter((t) => /The YEET landed/.test(t)).length, 1);
    assert.doesNotMatch(card.text(), WORDS);
  } finally { await card.close(); }
});

test('card, a later basket on a device that finished a trade on the page: the account now has an email, the model is told once and the card emails the code', async () => {
  const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: basket(null), tools: tools({now: 'signing'}), signer: lockedSigner()});
  try {
    card.win.localStorage.setItem('yeet.page-device.did:privy:gina', '1');
    await card.deliver(basket(GINA_LINKED));
    assert.equal(times(card, LINKED_SAID), 1);
    assert.equal(card.win.localStorage.getItem('yeet.page-device.did:privy:gina'), null);
    await card.deliver(basket(GINA_LINKED));
    assert.equal(times(card, LINKED_SAID), 1, 'once');
    // The same idea as on the page, "trust this device": the button is a press and hold again, and the one code
    // this card's own wallet needs is asked under that name.
    assert.equal(card.$('button[data-role=trade]').dataset.mode, 'hold'); assert.equal(card.$('[data-role=page-hint]'), null);
    await card.hold(card.$('button[data-role=trade]'));
    assert.equal(card.$('[data-role=signin] strong').textContent, 'Trade right here');
    assert.equal(card.$('[data-role=signin] [data-k=unlock-lead]').textContent, 'This ChatGPT needs a one-time check to trade right here. We email you a code.');
    assert.deepEqual(opened(card), [], 'no page any more');
  } finally { await card.close(); }
});

test('card: nothing is said when no email was confirmed on the page (still none, always had one, another account, an email account with a stray mark)', async () => {
  const quiet = async (first, mark, then) => {
    const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: basket(first), tools: tools({now: 'signing'}), signer: lockedSigner()});
    try {
      if (mark) card.win.localStorage.setItem(`yeet.page-device.${mark}`, '1');
      await card.deliver(basket(then));
      assert.equal(times(card, LINKED_SAID), 0, JSON.stringify([first, mark, then]));
      return card.win.localStorage.getItem(`yeet.page-device.${mark}`);
    } finally { await card.close(); }
  };
  const owner = {user: 'did:privy:owner', email: 'player@yeet.example', masked: 'p•••@y•••.example', google: false, apple: false, wallets: []};
  assert.equal(await quiet(GOOGLE, 'did:privy:gina', GOOGLE), '1', 'still no email: the mark stays, later holds open the page');
  await quiet(GINA_LINKED, null, GINA_LINKED);
  await quiet(GOOGLE, null, owner);
  // The server could not describe the account a moment ago (no provider named), now it has an email: not a confirmation.
  await quiet({...owner, email: null, masked: null}, null, owner);
  assert.equal(await quiet(null, 'did:privy:owner', owner), null, 'an email account with a mark: the mark goes, nothing is said');
});
