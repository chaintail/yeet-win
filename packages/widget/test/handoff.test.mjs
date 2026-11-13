// The hand-off to the YEET page for an account with no emailed code (it connected with Google or Apple): the machine
// (src/trade-signing.js) on a virtual clock, then the trade card against a fake host. The page itself is the
// connector's (yeet-ai connector/as/sign-page.mjs and its tests); here the card only opens it and follows trade_status.
//   open                      the one press ("Continue with Google"), execute_trade, the page opens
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
  legs: legs.map(([symbol, s]) => ({symbol, status: s, amount_in: '3', amount_out: s === 'SUCCESS' ? '4.4' : null, origin_tx: null, destination_tx: null, refund_reason: s === 'FAILED' ? 'Not sent; funds still in your Solana wallet' : null}))});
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
test('open, polling, approved: the trade is made, the page opens once, the card follows trade_status and settles by itself', async () => {
  const h = harness({
    execute_trade: (_a, t) => executeAnswer(['WIF', 'BOME'], T0 + t + 600_000),
    submit_trade_signature: () => { throw Error('the page submits, not the card'); },
    trade_status: (_a, t) => t < 12_000 ? open(['WIF', 'BOME']) : statusAnswer(t < 30_000 ? 'submitted' : 'success', [['WIF', t < 30_000 ? 'PENDING_DEPOSIT' : 'SUCCESS'], ['BOME', t < 30_000 ? 'PENDING_DEPOSIT' : 'SUCCESS']]),
  });
  const out = await h.run.run(ARGS);
  assert.equal(out.kind, 'done');
  assert.deepEqual(h.opened, [`${PAGE}?trade_id=${TRADE}`], 'the page opens once, for this trade');
  assert.deepEqual(h.signer.calls, [], 'the locked wallet in the card is never asked');
  assert.deepEqual([...new Set(h.names())], ['execute_trade', 'trade_status']);
  const page = h.updates.filter((u) => u.step === 'page');
  assert.ok(page.length >= 1 && page.every((u) => u.via === 'account' && u.error === null && u.page === h.opened[0] && u.phase === 'signing'));
  assert.deepEqual(h.slept.slice(0, 4), [3000, 3000, 3000, 3000], 'every 3 s while the page has the trade');
  assert.ok(h.slept.includes(5000), 'then the settle interval');
  assert.deepEqual(h.updates.filter((u) => u.step === 'settle').map((u) => u.status).filter(Boolean).slice(0, 1), ['submitted']);
  assert.equal(h.updates.at(-1).phase, 'done');
});

test('the older card answer (signIn rejects with no_email) is the same hand-off; a cancel before the press makes no trade', async () => {
  const h = harness({execute_trade: (_a, t) => executeAnswer(['WIF'], T0 + t + 600_000), trade_status: (_a, t) => (t < 6_000 ? open(['WIF']) : statusAnswer('success', [['WIF', 'SUCCESS']]))},
    {signIn: async () => { throw Object.assign(Error('no email'), {code: 'no_email'}); }});
  assert.equal((await h.run.run(ARGS)).kind, 'done');
  assert.equal(h.opened.length, 1); assert.deepEqual(h.signer.calls, []);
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
  assert.equal(h.opened.length, 1, 'the machine opens the page once; the card opens it again on the person’s press');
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

test('mismatch or nobody approves: the server closes the open trade, the card ends with nothing sent; 15 minutes without an answer is a timeout', async () => {
  const closed = harness({execute_trade: (_a, t) => executeAnswer(['WIF'], T0 + t + 600_000),
    trade_status: (_a, t) => (t < 600_000 ? open(['WIF']) : statusAnswer('failed', [['WIF', 'FAILED']]))});
  const out = await closed.run.run(ARGS);
  assert.deepEqual([out.kind, out.reason], ['failed', 'failed']);
  assert.equal(out.data.legs[0].refund_reason, 'Not sent; funds still in your Solana wallet');
  const silent = harness({execute_trade: (_a, t) => executeAnswer(['WIF'], T0 + t + 600_000), trade_status: () => open(['WIF'])});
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

test('card, first trade on a device (Google): one press, the page opens, the card follows and finishes by itself', async () => {
  const state = {now: 'signing'};
  const signer = lockedSigner();
  const card = await mount('basket', {bridge: 'openai', initial: basket(), tools: tools(state), signer});
  try {
    await card.hold(card.$('button[data-role=trade]'));
    const box = card.$('[data-role=signin]');
    assert.equal(box.querySelector('strong').textContent, 'First trade on this device');
    assert.equal(box.querySelector('[data-k=page-lead]').textContent, 'Confirm it’s you on the YEET page.');
    assert.deepEqual([...box.querySelectorAll('button')].map((b) => b.textContent), ['Continue with Google', 'Cancel']);
    assert.equal(box.querySelectorAll('input').length, 0, 'no email is asked of an account that has no emailed code');
    assert.doesNotMatch(box.textContent, WORDS);
    assert.equal(executes(card), 0, 'no trade before the press'); assert.deepEqual(opened(card), []);
    // Cancel keeps the quote: the YEET button is back, nothing was made.
    await card.click(card.$('[data-role=signin-cancel]'));
    assert.ok(card.$('button[data-role=trade]')); assert.equal(executes(card), 0);
    await card.hold(card.$('button[data-role=trade]'));
    await card.click(card.$('[data-role=signin-page]')); await flush(12);
    assert.equal(executes(card), 1);
    assert.deepEqual(opened(card), [`${PAGE}?trade_id=${TRADE}`]);
    assert.match(card.$('.receipt .yc-h').textContent, /^Finish on the YEET page/);
    const page = card.$('[data-k=page]');
    assert.equal(page.querySelector('strong').textContent, 'The YEET page is open');
    assert.equal(page.querySelector('span').textContent, 'Press and hold there to send this trade. This card continues by itself.');
    assert.deepEqual([...page.querySelectorAll('button')].map((b) => b.textContent), ['Open the YEET page', 'Cancel']);
    assert.match(card.text(), /Finish on the YEET page, then come back here\./);
    assert.doesNotMatch(card.text(), WORDS);
    const told = card.reports();
    assert.match(told.context.at(-1), /this trade finishes on the YEET page the card opened/);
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

test('card, later trades on that device: the hold opens the page at once, no question in the card', async () => {
  const state = {now: 'signing'};
  const card = await mount('basket', {bridge: 'openai', initial: basket(), tools: tools(state), signer: lockedSigner()});
  try {
    card.win.localStorage.setItem('yeet.page-device.did:privy:gina', '1');
    await card.hold(card.$('button[data-role=trade]')); await flush(12);
    assert.equal(card.$('[data-role=signin]'), null, 'nothing is asked');
    assert.equal(executes(card), 1); assert.deepEqual(opened(card), [`${PAGE}?trade_id=${TRADE}`]);
    assert.equal(card.$('[data-k=page] strong').textContent, 'The YEET page is open');
  } finally { await card.close(); }
});

test('card, closed without approving: back in the chat the card offers the page again or a cancel; cancel says nothing was sent', async () => {
  const state = {now: 'signing'};
  const card = await mount('basket', {bridge: 'openai', initial: basket(), tools: tools(state), signer: lockedSigner()});
  try {
    await card.hold(card.$('button[data-role=trade]'));
    await card.click(card.$('[data-role=signin-page]')); await flush(12);
    await back(card);
    const again = card.$('[data-k=page-back]');
    assert.equal(again.querySelector('strong').textContent, 'Not finished yet');
    assert.equal(again.querySelector('span').textContent, 'Nothing has moved. Open the YEET page again to finish, or cancel.');
    assert.equal(again.getAttribute('role'), 'status');
    await card.click(card.$('[data-role=sign-page]'));
    assert.deepEqual(opened(card), [`${PAGE}?trade_id=${TRADE}`, `${PAGE}?trade_id=${TRADE}`], 'the same page, for the same trade');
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

test('card, mismatch on the page: nobody approved, the server closes the trade, the card says nothing was sent', async () => {
  const state = {now: 'signing'};
  const card = await mount('basket', {bridge: 'openai', initial: basket(), tools: tools(state), signer: lockedSigner()});
  try {
    await card.hold(card.$('button[data-role=trade]'));
    await card.click(card.$('[data-role=signin-page]')); await flush(12);
    await back(card);
    assert.ok(card.$('[data-k=page-back]'), 'back from the page with the trade still open');
    state.now = 'failed';
    await card.fire(3000); await flush(12);
    assert.equal(card.$('[data-k=page-back]'), null);
    assert.match(card.$('.receipt .yc-h').textContent, /^Didn’t go through/);
    assert.match(card.text(), /Not sent/);
    assert.equal(card.win.localStorage.getItem('yeet.page-device.did:privy:gina'), null);
    assert.doesNotMatch(card.text(), WORDS);
  } finally { await card.close(); }
});

test('card: Apple is named for an Apple account; an account the server could not describe keeps the email step and gets a way to the page', async () => {
  const apple = await mount('basket', {bridge: 'openai', initial: basket({...GOOGLE, google: false, apple: true}), tools: tools({now: 'signing'}), signer: lockedSigner()});
  try {
    await apple.hold(apple.$('button[data-role=trade]'));
    assert.equal(apple.$('[data-role=signin-page]').textContent, 'Continue with Apple');
  } finally { await apple.close(); }
  const other = await mount('basket', {bridge: 'openai', initial: basket({...GOOGLE, google: false}), tools: tools({now: 'signing'}), signer: lockedSigner()});
  try {
    await other.hold(other.$('button[data-role=trade]'));
    assert.equal(other.$('[data-role=signin-page]').textContent, 'Open the YEET page');
  } finally { await other.close(); }
  const unknown = await mount('basket', {bridge: 'openai', initial: basket(null), tools: tools({now: 'signing'}), signer: lockedSigner()});
  try {
    await unknown.hold(unknown.$('button[data-role=trade]'));
    assert.ok(unknown.$('[data-role=signin-email]'), 'the email step, as before');
    assert.equal(unknown.$('[data-role=signin-other]').textContent, 'I use Google or Apple');
    await unknown.click(unknown.$('[data-role=signin-other]')); await flush(12);
    assert.equal(executes(unknown), 1); assert.deepEqual(opened(unknown), [`${PAGE}?trade_id=${TRADE}`]);
  } finally { await unknown.close(); }
});

test('card: an account with an email login keeps the emailed code, with no page and no new button', async () => {
  const email = {user: 'did:privy:owner', email: 'liam@chaintail.example', masked: 'l•••@c•••.example', google: true, apple: false, wallets: []};
  const card = await mount('basket', {bridge: 'openai', initial: basket(email), tools: tools({now: 'signing'}), signer: lockedSigner()});
  try {
    card.win.localStorage.setItem('yeet.page-device.did:privy:owner', '1');
    await card.hold(card.$('button[data-role=trade]'));
    assert.equal(card.$('[data-role=signin] [data-k=unlock-lead]').textContent, 'For your security, confirm this device once. We’ll email a code to l•••@c•••.example.');
    assert.deepEqual(card.$$('[data-role=signin] button').map((b) => b.textContent), ['Email me a code', 'Cancel']);
    assert.equal(card.$('[data-role=signin-page]'), null); assert.equal(card.$('[data-role=signin-other]'), null);
    assert.equal(executes(card), 0); assert.deepEqual(opened(card), []);
  } finally { await card.close(); }
});
