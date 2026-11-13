// YEET card signer: the person's own Privy embedded wallet, inside the ChatGPT card. Bundled by
// scripts/build-signer.mjs to dist/yeet-signer.js and served by the connector next to the cards; the trade card loads
// it with a <script> from a declared resource domain. Method: @privy-io/js-sdk-core with Privy's hidden iframe on
// auth.privy.io (proven inside the ChatGPT iOS app).
// Sign only: the only wallet calls are the RPC bodies from wallet-request.mjs (signTransaction / eth_signTransaction,
// and for a Base basket eth_sign7702Authorization then eth_signTypedData_v4, the same rpc route, no modal).
// Nothing here sends a transaction.
//
// window.YeetSigner.create({appId}) -> {session, sendCode, login, linkEmail, wallets, rpc, accessToken, logout}
//   session()            the signed-in Privy user, or null
//   accessToken()        the Privy access token of that session (refreshed when due), or null
//   sendCode(email)      emails a 6-digit code (existing users only: login uses 'no-signup')
//   login(email, code)   signs in; resolves to the user
//   wallets()            [{address, id, chain_type}] of the user's embedded wallets
//   rpc(walletId, body)  the wallet RPC through Privy's iframe (user signer); answer {data: {signed_transaction}}, or
//                        {data: {signature}} / {data: {authorization}} for the evm_7702 calls
//   linkEmail(email, code)  links that email as a login of the signed-in user (Privy auth.email.linkWithCode; the
//                        code comes from sendCode). Resolves to the user.
//   logout()
// When Privy's iframe refuses its ancestors ("Frame ancestor is not allowed") every pending and later call fails at
// once with code FRAME_ANCESTOR instead of running into Privy's own timeout, so the card can open the signing page.
import Privy, {LocalStorage, InMemoryCache, rpc as sdkRpc} from '@privy-io/js-sdk-core';

const FRAME_REFUSED = /frame ancestor/i;
const LOAD_MS = 15000, SIGN_MS = 45000;
const tag = (e, code) => Object.assign(e instanceof Error ? e : Error(String(e?.message ?? e)), {code: e?.code ?? code});

function create({appId}) {
  if (!/^[a-z0-9]{10,40}$/i.test(appId || '')) throw tag(Error('Privy app id missing'), 'SIGNER_CONFIG');
  let privy = null, ready = null, refused = null;
  const waiting = new Set();
  const refuse = (e) => { refused = e; for (const w of waiting) w(e); waiting.clear(); };
  // Every call races Privy against a deadline and the iframe's refusal.
  const guard = (p, ms, what) => new Promise((resolve, reject) => {
    if (refused) return reject(refused);
    const out = (e) => { clearTimeout(t); waiting.delete(out); reject(e); };
    const t = setTimeout(() => out(tag(Error(`${what} timed out`), 'TIMEOUT')), ms);
    waiting.add(out);
    Promise.resolve(p).then((v) => { clearTimeout(t); waiting.delete(out); resolve(v); }, out);
  });
  function init() {
    ready ??= (async () => {
      let storage;
      try { localStorage.setItem('__yeet', '1'); localStorage.removeItem('__yeet'); storage = new LocalStorage(); } catch { storage = new InMemoryCache(); }
      const p = new Privy({appId, storage});
      await p.initialize();
      const frame = document.createElement('iframe');
      frame.src = p.embeddedWallet.getURL(); frame.title = 'Privy wallet'; frame.style.display = 'none';
      const origin = new URL(frame.src).origin;
      window.addEventListener('message', (e) => {
        if (e.source !== frame.contentWindow || e.origin !== origin) return;
        const err = e.data?.error;
        if (err && FRAME_REFUSED.test(String(err.message ?? ''))) refuse(tag(Error(String(err.message)), 'FRAME_ANCESTOR'));
        try { p.embeddedWallet.onMessage(e.data); } catch { /* not a wallet message */ }
      });
      const loaded = new Promise((resolve, reject) => { frame.addEventListener('load', resolve, {once: true}); setTimeout(() => reject(tag(Error('Privy iframe did not load'), 'FRAME_BLOCKED')), LOAD_MS); });
      document.body.append(frame);
      p.setMessagePoster({postMessage: (msg, o, transfer) => frame.contentWindow.postMessage(msg, o, transfer), reload: () => { frame.src = frame.src; }});
      await loaded;
      privy = p;
      return p;
    })();
    ready.catch(() => { ready = null; });
    return ready;
  }
  const walletsOf = (user) => (user?.linked_accounts || [])
    .filter((a) => a.type === 'wallet' && (a.wallet_client_type === 'privy' || a.connector_type === 'embedded') && a.id)
    .map((a) => ({address: a.address, id: a.id, chain_type: a.chain_type}));
  return {
    async session() {
      const p = await init();
      try { if (!(await p.getAccessToken())) return null; const {user} = await p.user.get(); return user ?? null; } catch { return null; }
    },
    async sendCode(email) { const p = await init(); await guard(p.auth.email.sendCode(email), SIGN_MS, 'Sending the code'); },
    async login(email, code) { const p = await init(); const s = await guard(p.auth.email.loginWithCode(email, code, 'no-signup'), SIGN_MS, 'Signing in'); return s.user; },
    async linkEmail(email, code) { const p = await init(); const s = await guard(p.auth.email.linkWithCode(email, code), SIGN_MS, 'Confirming the email'); return s.user; },
    async wallets() { const p = await init(); const {user} = await p.user.get(); return walletsOf(user); },
    async rpc(walletId, body) {
      const p = await init();
      return guard(sdkRpc(p, ({message}) => p.embeddedWallet.signWithUserSigner({message}), {wallet_id: walletId, ...body}), SIGN_MS, 'Signing');
    },
    async accessToken() { const p = await init(); return (await guard(p.getAccessToken(), SIGN_MS, 'Reading the session')) ?? null; },
    async logout() { const p = await init(); await p.auth.logout(); },
  };
}

window.YeetSigner = Object.freeze({version: 1, create});
