// The overview (welcome) card: "Welcome back," and the name, USDC as one number, XP and tier, streak; nothing about
// wallets, networks or devices, for anyone (test/unlock.test.mjs covers every account type and device state).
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
      assert.equal(card.$('.yc.overview [data-k=hi]').textContent, 'Welcome back,'); assert.equal(card.$('.yc.overview [data-k=name]').textContent, 'Lucky Otter 42');
      assert.equal(card.$('[data-k=usdc]').textContent, '$42.50');
      assert.equal(card.$('[data-k=xp]').textContent, '1,240');
      assert.equal(card.$('[data-k=streak]').textContent, '4');
      const text = card.text();
      assert.match(text, /VIP/); assert.match(text, /days/); assert.match(text, /Daily check-in ready/); assert.match(text, /Your top coin: WIF \+12%/);
      assert.doesNotMatch(text, /wallet|Base|Solana|network|chain|0x[0-9a-f]{4}/i);
      assert.equal(card.$$('button').length, 0, 'no action of its own: the chat offers the next steps');
      assert.equal(card.$('[data-role=signin]'), null, 'no signer named: no sign-in box');
    } finally { await card.close(); }
  });

}

test('the overview template carries no wheel, no trade run and no share type; it may load the signer', () => {
  const html = cardHtml('overview');
  // 250 KB: the welcome card also carries the terms card (about 8 KB), which it shows while the terms wait.
  assert.ok(Buffer.byteLength(html) < 250 * 1024, `${Buffer.byteLength(html)} bytes`);
  assert.doesNotMatch(html, /yeetWheelCardFactory|yeetTradeSigning/);
  assert.match(html, /function renderOverview/);
  assert.doesNotMatch(cardHtml('basket'), /function renderOverview/, 'other views do not carry the overview');
  assert.ok(!hasPart('overview', 'wheel') && !hasPart('overview', 'trade'));
  assert.ok(SIGNING_VIEWS.includes('overview'));
  assert.deepEqual(resourceMeta('overview', {signOrigin: 'https://chatgpt.yeet.win'}).ui.csp.frameDomains, ['https://auth.privy.io', 'https://chatgpt.yeet.win']);
});
