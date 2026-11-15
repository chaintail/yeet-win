// Trusted devices: the server names the connected account in card-only _meta['yeet/account']. Nothing before a trade
// says anything about it: the welcome card is the same for everyone. At the first hold the trade card asks once, emails
// the code to the account's address (the person never types one), and checks that the session belongs to that account.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount, withExpiry} from './fake-host.mjs';
import {contract} from '../../../contracts/validate.mjs';

const SIGNER = {privy_app_id: 'testappid00000001', script_url: 'https://chatgpt.yeet.win/cards/yeet-signer-aaaaaaaaaaaa.js', sign_page_url: 'https://chatgpt.yeet.win/sign'};
const ACCOUNT = {user: 'did:privy:owner', email: 'player@yeet.example', masked: 'p•••@y•••.example', google: false, wallets: ['0xAbC0000000000000000000000000000000000001']};
const meta = (account = ACCOUNT) => ({'yeet/signer': SIGNER, ...(account ? {'yeet/account': account} : {})});
const withMeta = (name, account) => { const r = fixture(name).result; return {...r, _meta: {...(r._meta ?? {}), ...meta(account)}}; };
/** A device signer: `user` is the session it starts with; login gives `after`. */
function fakeSigner(user = null, after = {id: 'did:privy:owner'}, wallets = [{address: '0xabc0000000000000000000000000000000000001'}]) {
  const s = {log: [], user, session: async () => s.user, wallets: async () => wallets, logout: async () => { s.log.push(['logout']); s.user = null; },
    sendCode: async (email) => { s.log.push(['sendCode', email]); },
    login: async (email, code) => { s.log.push(['login', email, code]); if (code !== '123456') throw Error('bad code'); s.user = after; return s.user; }};
  return s;
}
const type = (card, sel, v) => { const f = card.$(sel); f.value = v; f.dispatchEvent(new card.win.Event('input')); };

test('contract: the overview shows the welcome card; no tool shows a device step before a trade; the account rides in card-only _meta', () => {
  assert.equal(contract.tools.yeet_overview.card, 'overview');
  assert.equal(contract.tools.yeet_unlock, undefined, 'the device step exists only in the trade card');
  assert.equal(contract['x-yeet-meta'].account, 'yeet/account');
  assert.ok(!JSON.stringify(contract.$defs.overview).includes('email'), 'no address in what the model reads');
  assert.doesNotMatch(JSON.stringify(contract.$defs.overview.properties), /sign_in|unlock|device/, 'no device state the model could talk about');
  for (const t of Object.values(contract.tools)) assert.doesNotMatch(`${t.title} ${t.description}`, /unlock|6-digit|device/i, t.title);
  assert.doesNotMatch(JSON.stringify(contract['x-yeet-cards'].overview), /unlock|device|code/i);
});

// What the welcome card must never say, to anyone, in any state (founder, 2026-11-14).
const NOT_ON_WELCOME = /connected|one-time|set-?up|unlock|locked|wallet|device|secure|trading|code|log ?in|sign/i;
const ACCOUNTS = {
  email: ACCOUNT,
  google: {...ACCOUNT, email: null, masked: null, google: true},
  apple: {...ACCOUNT, email: null, masked: null, google: false, apple: true},
  'not described': null,
};
const DEVICES = {'no session': () => fakeSigner(null), 'this account': () => fakeSigner({id: 'did:privy:owner'}), 'another account': () => fakeSigner({id: 'did:privy:someone-else'}), 'no signer': () => null};

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: the welcome card is the same for every account type and every device state: the name, large, and nothing to do`, async () => {
    let first = null;
    for (const [kind, account] of Object.entries(ACCOUNTS)) for (const [state, make] of Object.entries(DEVICES)) {
      const signer = make();
      const card = await mount('overview', {bridge, initial: withMeta('overview', account), signer});
      try {
        await flush();
        const label = `${kind} account, ${state}`;
        assert.equal(card.$('[data-k=hi]').textContent, 'Welcome back,', label);
        assert.equal(card.$('[data-k=name]').textContent, 'Lucky Otter 42', label);
        assert.equal(card.$('[data-role=signin]'), null, label); assert.equal(card.$$('button, input, a').length, 0, label);
        assert.doesNotMatch(card.text(), NOT_ON_WELCOME, label);
        assert.equal(card.$('.yc-h .meta'), null, label);
        assert.equal(card.$('[data-k=usdc]').textContent, '$42.50', label);
        assert.deepEqual(card.reports(), {context: [], said: []}, `${label}: the card tells the model nothing`);
        if (signer) assert.deepEqual(signer.log, [], `${label}: the card never touches the device session`);
        first ??= card.text(); assert.equal(card.text(), first, `${label}: the same card`);
      } finally { await card.close(); }
    }
  });

  test(`${bridge}: before the terms are accepted the card says "Welcome,"; the entrance is decoration a screen reader skips`, async () => {
    const r = withMeta('overview-new'); r.structuredContent = {...r.structuredContent, terms: {accepted: false}};
    const card = await mount('overview', {bridge, initial: r, signer: fakeSigner(null)});
    try {
      assert.equal(card.$('[data-k=hi]').textContent, 'Welcome,'); assert.equal(card.$('[data-k=name]').textContent, 'Swift Falcon 07');
      assert.doesNotMatch(card.text(), NOT_ON_WELCOME);
      const fx = card.$('.yc.wel .wel-fx'); assert.equal(fx.getAttribute('aria-hidden'), 'true'); assert.ok(fx.querySelector('.wel-mark')); assert.equal(fx.querySelectorAll('.wel-spark').length, 6);
      assert.equal(fx.textContent, '');
    } finally { await card.close(); }
  });

  test(`${bridge}: the trusted-devices step appears only at the first hold, with one button, one code and the YEET page beside it`, async () => {
    const signer = fakeSigner(null);
    const card = await mount('basket', {step: 'preview', bridge, initial: withExpiry(withMeta('basket'), 110_000), signer,
      tools: {execute_trade: () => fixture('error-TEMPORARILY_UNAVAILABLE').result}});
    try {
      assert.equal(card.$('[data-role=signin]'), null, 'nothing asks before the hold');
      assert.doesNotMatch(card.text(), /trusted|device|code/i);
      assert.deepEqual(card.reports().context, []);
      await card.hold(card.$('button[data-role=trade]')); await flush();
      const box = card.$('[data-role=signin]');
      assert.ok(box, 'the step is in the trade card');
      assert.equal(box.querySelector('strong').textContent, 'Trade right here');
      assert.equal(box.querySelector('[data-k=unlock-lead]').textContent, 'This ChatGPT needs a one-time check to trade right here. We email you a code.');
      assert.equal(box.querySelectorAll('input').length, 0); assert.doesNotMatch(box.textContent, /sign|log in|wallet|unlock/i);
      assert.equal(card.$('[data-role=signin-send]').textContent, 'Email me a code');
      // The primary emails the code; the YEET page is the text action right under it, plainly second.
      assert.deepEqual(card.$$('.signin .acts-row button').map((b) => b.textContent), ['Cancel']);
      {const alt = card.$('[data-role=signin-other]'); assert.equal(alt.textContent, 'Trade on the YEET page instead'); assert.ok(alt.classList.contains('tx'));
        assert.ok(alt.previousElementSibling.contains(card.$('[data-role=signin-send]')), 'right under Email me a code');}
      assert.doesNotMatch(box.textContent, /Add this device/);
      assert.equal(card.calls.filter((c) => c.name === 'execute_trade').length, 0, 'no trade before the step');
      await card.click(card.$('[data-role=signin-send]'));
      assert.deepEqual(signer.log, [['sendCode', 'player@yeet.example']]);
      assert.equal(card.$('[data-role=signin] [data-k=unlock-lead]').textContent, 'Enter the code we emailed to p•••@y•••.example.');
      {const f = card.$('[data-role=signin-code]'); assert.equal(card.$(`label[for=${f.id}]`).textContent, '6-digit code'); assert.equal(f.getAttribute('autocomplete'), 'one-time-code'); assert.equal(f.getAttribute('inputmode'), 'numeric');}
      assert.equal(card.$('[data-role=signin-go]').textContent, 'Confirm');
      assert.deepEqual(card.$$('.signin .acts-row button').map((b) => b.textContent), ['Send again', 'Cancel']);
      assert.equal(card.$('[data-role=signin-other]').textContent, 'Trade on the YEET page instead');
      assert.doesNotMatch(card.$('[data-role=signin]').textContent, /sign|wallet|unlock/i);
      type(card, '[data-role=signin-code]', '000000'); await card.click(card.$('[data-role=signin-go]'));
      assert.match(card.text(), /That didn’t work/);
      type(card, '[data-role=signin-code]', '123456'); await card.click(card.$('[data-role=signin-go]')); await flush();
      assert.equal(card.calls.filter((c) => c.name === 'execute_trade').length, 1, 'the same trade goes on by itself');
      assert.equal(card.reports().context.at(-1).split('device_trusted: true').length - 1, 1, 'the model is told once');
      assert.doesNotMatch(card.reports().context.join(' '), /unlock/i);
    } finally { await card.close(); }
  });

  test(`${bridge}: a code that lands on another account (or on wallets that are not the account’s) never becomes the account: the session is dropped, and the YEET page is one button away`, async () => {
    for (const signer of [fakeSigner(null, {id: 'did:privy:someone-else'}), fakeSigner(null, {id: 'did:privy:owner'}, [{address: '0xdead000000000000000000000000000000000000'}])]) {
      const card = await mount('basket', {step: 'preview', bridge, initial: withExpiry(withMeta('basket'), 110_000), signer, tools: {execute_trade: () => fixture('error-TEMPORARILY_UNAVAILABLE').result}});
      try {
        await card.hold(card.$('button[data-role=trade]')); await flush();
        await card.click(card.$('[data-role=signin-send]'));
        type(card, '[data-role=signin-code]', '123456'); await card.click(card.$('[data-role=signin-go]')); await flush();
        assert.equal(signer.log.at(-1)[0], 'logout');
        assert.equal(card.$('.signin [role=alert]').textContent, 'That is a different YEET account than the one in your ChatGPT. Use p•••@y•••.example, or trade on the YEET page.');
        assert.ok(card.$('[data-role=signin-other]'), 'the button that gets the trade done is on the same card');
        assert.equal(card.calls.filter((c) => c.name === 'execute_trade').length, 0, 'no trade for another account');
        assert.equal(card.reports().context.filter((t) => t.includes('device_trusted: true')).length, 0);
        assert.match(card.reports().context.at(-1), /device_trusted: false\. The code was for a different YEET account/);
      } finally { await card.close(); }
    }
  });
}

test('the host names the device when it can: this phone, this computer; otherwise This ChatGPT', async () => {
  for (const [type_, words] of [['mobile', 'This phone'], ['desktop', 'This computer'], ['tablet', 'This tablet'], [undefined, 'This ChatGPT']]) {
    const card = await mount('basket', {step: 'preview', bridge: 'openai', initial: withExpiry(withMeta('basket'), 110_000), signer: fakeSigner(null)});
    try {
      if (type_) card.win.openai.userAgent = {device: {type: type_}};
      await card.hold(card.$('button[data-role=trade]')); await flush();
      assert.equal(card.$('[data-role=signin] [data-k=unlock-lead]').textContent, `${words} needs a one-time check to trade right here. We email you a code.`);
    } finally { await card.close(); }
  }
});
