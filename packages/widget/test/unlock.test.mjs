// The wallet unlock on a device: the server names the connected account in card-only _meta['yeet/account'], the card
// emails the code to that address (the person never types one), checks that the device session belongs to that
// account, and reports wallet_unlocked to the model. In the trade card the step appears just in time, at the first hold.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount, withExpiry} from './fake-host.mjs';
import {contract} from '../../../contracts/validate.mjs';

const SIGNER = {privy_app_id: 'testappid00000001', script_url: 'https://chatgpt.yeet.win/cards/yeet-signer-aaaaaaaaaaaa.js', sign_page_url: 'https://chatgpt.yeet.win/sign'};
const ACCOUNT = {user: 'did:privy:owner', email: 'liam@chaintail.example', masked: 'l•••@c•••.example', google: false, wallets: ['0xAbC0000000000000000000000000000000000001']};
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

test('contract: the overview answers without a card; the unlock card has its own tool; the account rides in card-only _meta', () => {
  assert.equal(contract.tools.yeet_overview.card, null, 'ChatGPT presents the overview itself');
  assert.equal(contract.tools.yeet_unlock.card, 'overview'); assert.equal(contract.tools.yeet_unlock.visible, true);
  assert.match(contract.tools.yeet_unlock.description, /the one-time step/);
  assert.equal(contract['x-yeet-meta'].account, 'yeet/account');
  assert.ok(!JSON.stringify(contract.$defs.overview).includes('email'), 'no address in what the model reads');
});

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: the unlock card shows the masked email and one button; the code goes to the server-named address; no email is typed`, async () => {
    const signer = fakeSigner(null);
    const card = await mount('overview', {bridge, initial: withMeta('overview'), signer});
    try {
      assert.equal(card.$('.yc-h .meta').textContent, 'One-time setup');
      assert.match(card.text(), /You’re connected as Lucky Otter 42\. Unlock your wallet on this device to trade\./);
      assert.match(card.text(), /We email a 6-digit code to l•••@c•••\.example\./);
      assert.equal(card.$('[data-role=signin-email]'), null, 'no email field'); assert.equal(card.$$('input').length, 0);
      assert.equal(card.$('[data-role=signin-send]').textContent, 'Email me a code');
      assert.doesNotMatch(card.text(), /sign|liam@/i, 'no sign-in wording, no full address on the card');
      assert.match(card.text(), /Do this once here and the full YEET experience is ready in all your future ChatGPT chats\.$/);
      assert.match(card.reports().context.at(-1), /^YEET card: wallet_unlocked: false\./);
      await card.click(card.$('[data-role=signin-send]'));
      assert.deepEqual(signer.log, [['sendCode', 'liam@chaintail.example']]);
      const f = card.$('[data-role=signin-code]');
      assert.equal(card.$(`label[for=${f.id}]`).textContent, '6-digit code from your email'); assert.equal(f.getAttribute('autocomplete'), 'one-time-code'); assert.equal(f.getAttribute('inputmode'), 'numeric');
      assert.match(card.text(), /We emailed a 6-digit code to l•••@c•••\.example\./);
      assert.deepEqual(card.$$('.signin .acts-row button').map((b) => b.textContent), ['Send again'], 'no other email can be used');
      await card.click(card.$('[data-role=signin-again]'));
      assert.equal(signer.log.filter((l) => l[0] === 'sendCode').length, 2);
      type(card, '[data-role=signin-code]', '000000'); await card.click(card.$('[data-role=signin-go]'));
      assert.match(card.text(), /That didn’t work/);
      type(card, '[data-role=signin-code]', '123456'); await card.click(card.$('[data-role=signin-go]'));
      assert.equal(card.$('[data-role=signin]'), null);
      assert.match(card.$('[data-k=unlocked]').textContent, /^Your wallet is unlocked on this device, Lucky Otter 42\./);
      const {context, said} = card.reports();
      assert.equal(context.filter((t) => t.includes('wallet_unlocked: true')).length, 1, 'reported once');
      assert.deepEqual(said, [], 'context only');
    } finally { await card.close(); }
  });

  test(`${bridge}: a device unlocked with another account is logged out at once and asked for the connected one`, async () => {
    const signer = fakeSigner({id: 'did:privy:someone-else'});
    const card = await mount('overview', {bridge, initial: withMeta('overview'), signer});
    try {
      assert.deepEqual(signer.log, [['logout']]);
      assert.equal(card.$('.signin [role=alert]').textContent, 'This device was unlocked with a different YEET account. Use l•••@c•••.example.');
      assert.equal(card.$('[data-k=unlocked]'), null);
      assert.match(card.reports().context.at(-1), /wallet_unlocked: false/);
    } finally { await card.close(); }
  });

  test(`${bridge}: a code login that lands on another account (or on wallets that are not the account’s) is refused the same way`, async () => {
    for (const signer of [fakeSigner(null, {id: 'did:privy:someone-else'}), fakeSigner(null, {id: 'did:privy:owner'}, [{address: '0xdead000000000000000000000000000000000000'}])]) {
      const card = await mount('overview', {bridge, initial: withMeta('overview'), signer});
      try {
        await card.click(card.$('[data-role=signin-send]'));
        type(card, '[data-role=signin-code]', '123456'); await card.click(card.$('[data-role=signin-go]'));
        assert.equal(signer.log.at(-1)[0], 'logout');
        assert.equal(card.$('.signin [role=alert]').textContent, 'This device was unlocked with a different YEET account. Use l•••@c•••.example.');
        assert.match(card.reports().context.at(-1), /unlocked with a different YEET account than the one connected to ChatGPT/);
        assert.equal(card.reports().context.filter((t) => t.includes('wallet_unlocked: true')).length, 0);
      } finally { await card.close(); }
    }
  });

  test(`${bridge}: an account without an email gets no code step, and the card says where its trades finish`, async () => {
    const card = await mount('overview', {bridge, initial: withMeta('overview', {...ACCOUNT, email: null, masked: null, google: true}), signer: fakeSigner(null)});
    try {
      assert.equal(card.$('[data-k=no-email]').textContent, 'Nothing to do here. Your trades open secure trading on the YEET page, and you can trust this device there.');
      assert.equal(card.$('[data-role=signin-send]'), null); assert.equal(card.$$('input').length, 0);
    } finally { await card.close(); }
  });

  test(`${bridge}: the trade card asks for the unlock just in time, at the first hold, with the same one-button step`, async () => {
    const signer = fakeSigner(null);
    const card = await mount('basket', {bridge, initial: withExpiry(withMeta('basket'), 110_000), signer,
      tools: {execute_trade: () => fixture('error-TEMPORARILY_UNAVAILABLE').result}});
    try {
      assert.equal(card.$('[data-role=signin]'), null, 'nothing asks for the unlock before the hold');
      assert.equal(card.reports().context.filter((t) => t.includes('wallet_unlocked')).length, 0);
      await card.hold(card.$('button[data-role=trade]')); await flush();
      const box = card.$('[data-role=signin]');
      assert.ok(box, 'the step is in the trade card');
      assert.equal(box.querySelector('strong').textContent, 'Trust this device');
      assert.equal(box.querySelector('[data-k=unlock-lead]').textContent, 'For your security, confirm this device once. We’ll email a code to l•••@c•••.example.');
      assert.equal(box.querySelectorAll('input').length, 0); assert.doesNotMatch(box.textContent, /sign|log in/i);
      assert.equal(card.$('[data-role=signin-send]').textContent, 'Email me a code');
      assert.equal(card.calls.filter((c) => c.name === 'execute_trade').length, 0, 'no trade before the unlock');
      await card.click(card.$('[data-role=signin-send]'));
      assert.deepEqual(signer.log, [['sendCode', 'liam@chaintail.example']]);
      assert.equal(card.$('[data-role=signin] [data-k=unlock-lead]').textContent, 'Enter the code we emailed to l•••@c•••.example.');
      {const f = card.$('[data-role=signin-code]'); assert.equal(card.$(`label[for=${f.id}]`).textContent, 'Enter the 6-digit code'); assert.equal(f.getAttribute('autocomplete'), 'one-time-code');}
      type(card, '[data-role=signin-code]', '123456'); await card.click(card.$('[data-role=signin-go]')); await flush();
      assert.equal(card.calls.filter((c) => c.name === 'execute_trade').length, 1, 'the same trade goes on by itself');
      assert.equal(card.reports().context.at(-1).split('This device is now trusted').length - 1, 1, 'the model is told once');
      assert.match(card.reports().context.at(-1), /trading is unlocked in ChatGPT and their trade is continuing/);
    } finally { await card.close(); }
  });
}
