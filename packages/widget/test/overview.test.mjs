// The overview card: name, USDC as one number, XP and tier, streak; nothing about wallets or networks. On a device
// that is not signed in it is the sign-in card (email, then code), and it tells the model once the person is in.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount} from './fake-host.mjs';
import {cardHtml, hasPart, SIGNING_VIEWS, resourceMeta} from '../index.mjs';

const SIGNER = {'yeet/signer': {privy_app_id: 'testappid00000001', script_url: 'https://chatgpt.yeet.win/cards/yeet-signer-aaaaaaaaaaaa.js', sign_page_url: 'https://chatgpt.yeet.win/sign'}};
const withSigner = (name) => { const r = fixture(name).result; return {...r, _meta: SIGNER}; };
/** A signer whose session starts as `user` (null: signed out); records the calls the card makes. */
function fakeSigner(user = null) {
  const s = {log: [], user, session: async () => s.user, sendCode: async (email) => { s.log.push(['sendCode', email]); if (email === 'bad@x.io') throw Error('no'); },
    login: async (email, code) => { s.log.push(['login', email, code]); if (code !== '123456') throw Error('bad code'); s.user = {id: 'u'}; return s.user; }};
  return s;
}

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: the overview shows name, one USDC number, XP with the tier and the streak; no wallet, network or address`, async () => {
    const card = await mount('overview', {bridge, initial: fixture('overview').result});
    try {
      assert.equal(card.$('.yc.overview [data-k=name]').textContent, 'Lucky Otter 42');
      assert.equal(card.$('[data-k=usdc]').textContent, '$42.50');
      assert.equal(card.$('[data-k=xp]').textContent, '1,240');
      assert.equal(card.$('[data-k=streak]').textContent, '4');
      const text = card.text();
      assert.match(text, /VIP/); assert.match(text, /days/); assert.match(text, /Daily check-in open/); assert.match(text, /WIF \+12%/);
      assert.doesNotMatch(text, /wallet|Base|Solana|network|chain|0x[0-9a-f]{4}/i);
      assert.equal(card.$$('button').length, 0, 'no action of its own: the chat offers the next steps');
      assert.equal(card.$('[data-role=signin]'), null, 'no signer named: no sign-in box');
    } finally { await card.close(); }
  });

  test(`${bridge}: signed out on this device, the card is the sign-in (email, then code); signing in tells the model, once`, async () => {
    const signer = fakeSigner(null);
    const card = await mount('overview', {bridge, initial: withSigner('overview'), signer});
    try {
      assert.ok(card.$('[data-role=signin]'), 'the sign-in box');
      assert.match(card.text(), /Hi Lucky Otter 42/); assert.match(card.text(), /Sign in to YEET/);
      assert.equal(card.$('[data-k=usdc]'), null, 'the numbers wait for the sign-in');
      assert.equal(card.$('[data-role=signin-cancel]'), null, 'the sign-in cannot be dismissed');
      assert.match(card.reports().context.at(-1), /^YEET card: This device is not signed in to YEET yet\./);
      const email = card.$('[data-role=signin-email]'); email.value = 'me@yeet.win'; email.dispatchEvent(new card.win.Event('input'));
      await card.click(card.$('[data-role=signin-send]'));
      assert.deepEqual(signer.log, [['sendCode', 'me@yeet.win']]);
      const code = card.$('[data-role=signin-code]'); code.value = '000000'; code.dispatchEvent(new card.win.Event('input'));
      await card.click(card.$('[data-role=signin-go]'));
      assert.match(card.text(), /That didn’t work/); assert.ok(card.$('[data-role=signin]'));
      const again = card.$('[data-role=signin-code]'); again.value = '123456'; again.dispatchEvent(new card.win.Event('input'));
      await card.click(card.$('[data-role=signin-go]'));
      assert.equal(card.$('[data-role=signin]'), null);
      assert.equal(card.$('[data-k=usdc]').textContent, '$42.50');
      const {context, said} = card.reports();
      assert.match(context.at(-1), /YEET card: The person is signed in to YEET on this device\.$/);
      assert.equal(context.filter((t) => t.endsWith('signed in to YEET on this device.')).length, 1, 'reported once');
      assert.deepEqual(said, [], 'sign-in is context only: no chat message');
    } finally { await card.close(); }
  });

  test(`${bridge}: already signed in on this device, the overview shows at once and the model is told`, async () => {
    const card = await mount('overview', {bridge, initial: withSigner('overview-new'), signer: fakeSigner({id: 'u'})});
    try {
      assert.equal(card.$('[data-role=signin]'), null);
      assert.equal(card.$('[data-k=usdc]').textContent, '$0.00'); assert.match(card.text(), /Noob/);
      assert.match(card.reports().context.at(-1), /signed in to YEET on this device\.$/);
    } finally { await card.close(); }
  });
}

test('a card report never repeats: the same event after a reload of the card is not told again', async () => {
  const card = await mount('overview', {bridge: 'openai', initial: withSigner('overview'), signer: fakeSigner({id: 'u'}), widgetState: {version: 1, view: 'overview', told: ['signin']}});
  try { await flush(); assert.deepEqual(card.reports(), {context: [], said: []}); } finally { await card.close(); }
});

test('the overview template carries no wheel, no trade run and no share type; it may load the signer', () => {
  const html = cardHtml('overview');
  assert.ok(Buffer.byteLength(html) < 240 * 1024, `${Buffer.byteLength(html)} bytes`);
  assert.doesNotMatch(html, /yeetWheelCardFactory|yeetTradeSigning/);
  assert.match(html, /function renderOverview/);
  assert.doesNotMatch(cardHtml('basket'), /function renderOverview/, 'other views do not carry the overview');
  assert.ok(!hasPart('overview', 'wheel') && !hasPart('overview', 'trade'));
  assert.ok(SIGNING_VIEWS.includes('overview'));
  assert.deepEqual(resourceMeta('overview', {signOrigin: 'https://chatgpt.yeet.win'}).ui.csp.frameDomains, ['https://auth.privy.io', 'https://chatgpt.yeet.win']);
});
