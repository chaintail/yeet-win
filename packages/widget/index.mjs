// YEET card templates: one runtime (src/yeet-card.js) stamped per view, fully self-contained (inline CSS and
// JS, no fonts, images or network). The connector serves them as resources and attaches them to tools.
// The look is the brand's: brand/tokens.css, the display outlines brand/tools/outline.py writes, the logo and the mark.
import {readFileSync} from 'node:fs';

const here = (file) => new URL(file, import.meta.url);
const read = (file) => readFileSync(here(file), 'utf8');
const json = (file) => JSON.parse(read(file));

export const contract = json('../../contracts/yeet-tools.json');
export const VIEWS = Object.freeze(json('./src/views.json'));
export const CARDS = Object.freeze(contract['x-yeet-cards']);
export const CONFIRM_META_KEY = contract['x-yeet-meta'].confirm;
export const SPIN_TABLE = Object.freeze(contract['x-yeet-spin']);
/** The fair wheel's check (packages/fair/fair.mjs, verbatim) as an expression for the wheel views: {verifySpin, verify, outcome, commitmentOf, WEIGHTS, FAIR_VERSION}. */
export function fairSource() {
  const body = noLineComments(read('../fair/fair.mjs')).replace(/^export /gm, '');
  return `(()=>{${body}\nreturn {verifySpin,verify,outcome,commitmentOf,WEIGHTS,FAIR_VERSION};})()`;
}
/** The wheel engine (src/wheel.js): one function expression, called with a window. Also mounted by apps/landing. */
export const wheelSource = () => read('./src/wheel.js').trim();
export const wheelStyle = () => read('./src/wheel.css');
/** The wheel card (src/wheel-card.js): coins, stamps, streak milestones and the lucky wheel; one function expression, called with a window. */
export const wheelCardSource = () => read('./src/wheel-card.js').trim();
/** apps/landing/wheel.js and wheel.css, written by build.mjs: the engine as window.YeetWheel. */
export function landingWheel() {
  const banner = '/* Built from packages/widget/src by packages/widget/build.mjs. Edit the source, then run npm run build. */\n';
  return {'wheel.js': `${banner}window.YeetWheel = ${wheelSource()}(window);\n`, 'wheel.css': banner + wheelStyle()};
}

/** Design tokens, straight from brand/tokens.css. */
export const brandTokens = () => read('../../brand/tokens.css');
/** Display type outlines (Archivo Italic, wide and narrow) as written by brand/tools/outline.py for the landing page. */
export function typeData() {
  const text = read('../../apps/landing/type-data.js');
  return JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1));
}
/** Every line the share picture sets in display type (src/yeet-card.js shareScene and paintShare; a test keeps them equal). */
export const SHARE_WORDS = Object.freeze(['I got a', 'win.', 'Cashed', 'out.', 'My', 'coins.', 'yeet.win']);
/** The display outlines the cards carry: only the wide glyphs and kerning pairs of SHARE_WORDS (the whole set is 33 KB). */
export function shareType() {
  const t = typeData(), used = new Set(SHARE_WORDS.join(''));
  const wide = Object.fromEntries(Object.entries(t.wide).filter(([ch]) => used.has(ch)));
  for (const ch of used) if (ch !== ' ' && !wide[ch]) throw new Error(`No outline for ${JSON.stringify(ch)}`);
  const kern = Object.fromEntries(Object.entries(t.kern).filter(([pair]) => [...pair].every((ch) => used.has(ch))));
  return {em: t.em, space: t.space, wide, kern};
}
/** The wordmark and the mark as {box, d}: one path each, read from brand/logo.svg and brand/mark.svg. */
export function brandMarks() {
  const one = (file) => {
    const svg = read(file);
    const box = /viewBox="([^"]+)"/.exec(svg), d = /<path[^>]*\sd="([^"]+)"/.exec(svg);
    if (!box || !d) throw new Error(`${file}: expected one path with a viewBox`);
    return {box: box[1], d: d[1]};
  };
  return {logo: one('../../brand/logo.svg'), mark: one('../../brand/mark.svg')};
}

/** The six-slot win-code box for any page (the connector's code screen, the brand kit): a plain script and stylesheet. */
export const winCode = () => ({'win-code.js': read('./src/win-code.js'), 'win-code.css': read('./src/win-code.css')});

const scriptJson = (value) => JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('\u2028', '\\u2028').replaceAll('\u2029', '\\u2029');

/** Error copy for the cards: code -> [title, message, retryable], straight from the contract catalogue. */
export function errorCards() {
  return Object.fromEntries(Object.entries(contract['x-yeet-errors']).map(([code, e]) => [code, [e.title, e.message, e.retryable]]));
}

/** Coin display names from the router catalogue (tradable coins only). */
export function coinNames() {
  const catalog = json('../router/src/catalog.json');
  return Object.fromEntries(catalog.filter((c) => c.kind !== 'funding').map((c) => [c.symbol, c.name]));
}

/**
 * The optional parts of the runtime and the views that carry them. A template holds only its own view's parts, which
 * keeps every one under build.mjs's size cap:
 *   wheel  src/wheel-card.js and its stylesheet
 *   trade  the basket, the trade run (src/trade-signing.js, the wallet request contract), the receipt, the share picture
 *   daily  the daily wheel's fair check (packages/fair) and its Verify disclosure; the lucky card spins no daily wheel
 * In src/yeet-card.js a block between `//#if a,b` and `//#end` lines stays only in views that carry part a or b; in
 * the stylesheet the same with a `#if a,b` comment and an `#end` comment. A name that is not a part is a view.
 */
export const PARTS = Object.freeze({
  wheel: Object.freeze(['home', 'wheel', 'lucky']),
  trade: Object.freeze(['basket', 'receipt', 'portfolio', 'lucky']),
  daily: Object.freeze(['home', 'wheel']),
});
export const hasPart = (view, part) => (PARTS[part] ?? [part]).includes(view);
const keep = (view, parts) => parts.split(',').some((p) => hasPart(view, p.trim()));
export function forView(text, view) {
  return text
    .replace(/^[ \t]*\/\/#if ([a-z, ]+)\n([\s\S]*?)^[ \t]*\/\/#end\n/gm, (_m, parts, body) => (keep(view, parts) ? body : ''))
    .replace(/\/\*#if ([a-z, ]+)\*\/([\s\S]*?)\/\*#end\*\//g, (_m, parts, body) => (keep(view, parts) ? body : ''));
}
/** What a view without the wheel card gets in its place: the two readers the shared code calls, both answering null. */
const NO_WHEEL = '(()=>({logic:{normalizeSpin:()=>null,normalizeLucky:()=>null}}))';
/** Full-line `//` comments out: the stamped modules keep their code, the template its size budget. */
const noLineComments = (text) => text.replace(/^[ \t]*\/\/.*\n/gm, '');
/** The card stylesheets' comments out, after the `#if` blocks are cut: the same budget. */
const noCssComments = (text) => text.replace(/\/\*[\s\S]*?\*\//g, '');
/** The vendored card-builder contract (src/vendor/wallet-request.mjs, verbatim) as an expression: {privyRpcBody, privyRpcBodies, checkBatch, checkIntent, reactSdkArgs, signedFromWallet, signedFromWallets}. */
export function walletRequestSource() {
  const body = noLineComments(read('./src/vendor/wallet-request.mjs')).replace(/^export /gm, '');
  return `(()=>{${body}\nreturn {privyRpcBody,privyRpcBodies,checkBatch,checkIntent,reactSdkArgs,signedFromWallet,signedFromWallets};})()`;
}
/** The vendored QR generator (src/vendor/qr.mjs, verbatim: the funding page's own) as an expression: {qrCode, qrPath}. Only the fund card carries it. */
export function qrSource() {
  const body = noLineComments(read('./src/vendor/qr.mjs')).replace(/^export /gm, '');
  return `(()=>{${body}\nreturn {qrCode,qrPath};})()`;
}
/** The signing state machine (src/trade-signing.js): one function expression, called with the contract above. */
export const tradeSigningSource = () => noLineComments(read('./src/trade-signing.js')).trim();
/**
 * Where the card finds its signer, stamped at build time from the environment (all optional; a tool result's
 * `_meta['yeet/signer']` overrides each field at run time):
 *   YEET_PRIVY_APP_ID        the Privy app id (public)
 *   YEET_SIGNER_SCRIPT_URL   https URL of dist/yeet-signer.js as the connector serves it (on a declared resource domain)
 *   YEET_SIGN_PAGE_URL       https URL of the first-party signing page (the fallback; on a declared redirect domain)
 */
export function signerConfig(env = process.env) {
  const https = (v) => { try { const u = new URL(v); return u.protocol === 'https:' && !u.username && !u.password ? u.href : null; } catch { return null; } };
  const id = /^[a-z0-9]{10,40}$/i.test(env.YEET_PRIVY_APP_ID || '') ? env.YEET_PRIVY_APP_ID : null;
  return {app_id: id, script: https(env.YEET_SIGNER_SCRIPT_URL), page: https(env.YEET_SIGN_PAGE_URL)};
}

/** The yeet-win commit a template is built from (YEET_CARD_BUILD, set by the connector's vendoring script), or null for
 *  a local build. A card sends it with its own tool calls and compares it with the server's `_meta['yeet/build']`. */
export function cardBuild(env = process.env) {
  return /^[0-9a-f]{7,40}$/.test(env.YEET_CARD_BUILD || '') ? env.YEET_CARD_BUILD : null;
}
/** Where the person manages the app in ChatGPT and what to do there (contract `x-yeet-app`; the tools version stays
 *  with the server and the entry tool's schema, a card has no use for it). */
export const APP = Object.freeze((({manage_url, refresh_label, refresh_steps}) => ({manage_url, refresh_label, refresh_steps}))(contract['x-yeet-app']));

/** CoinGecko's check (src/check-panel.js): one function expression, called with a window. On the cards that hold a basket
 *  and on the check card. */
export const checkSource = () => noLineComments(read('./src/check-panel.js')).trim();
const checkStyle = () => read('./src/check-panel.css');
/** The card of the connector's own yeet_check tool. Not in the contract's card list: a card there changes the tools
 *  version, and with it every connected person has to refresh (docs/CARDS.md "Tools version"). */
export const CHECK_CARD = Object.freeze({file: 'check-v1.html', uri: 'ui://yeet/check-v1.html', title: 'Yeet Check'});
/** The two looks of the check card: src/check-calm.css and src/check-bold.css, over src/check-card.css. YEET_CHECK_LOOK picks one at build time. */
export const CHECK_LOOKS = Object.freeze(['calm', 'bold']);
export const checkLook = (env = process.env) => (CHECK_LOOKS.includes(env.YEET_CHECK_LOOK) ? env.YEET_CHECK_LOOK : 'calm');
export function checkCardHtml({build = cardBuild(), look = checkLook()} = {}) {
  if (!CHECK_LOOKS.includes(look)) throw new Error(`Unknown check card look: ${look}`);
  const script = noLineComments(read('./src/check-card.js')).replace('__CHECK__', () => checkSource()).replace('__BUILD__', () => scriptJson(build)).replace('__LOOK__', () => scriptJson(look));
  return read('./src/yeet-card.html')
    .replace('__TITLE__', () => CHECK_CARD.title)
    .replace('__VIEW_NAME__', () => 'check')
    .replace('__STYLE__', () => read('./src/fonts.css') + brandTokens() + noCssComments(forView(read('./src/yeet-card.css'), 'check')) + checkStyle() + noCssComments(read('./src/check-card.css') + read(`./src/check-${look}.css`)))
    .replace('__SCRIPT__', () => script.replaceAll('</script', '<\\/script'));
}

/** The complete HTML for one view. */
export function cardHtml(view, {signer = signerConfig(), build = cardBuild()} = {}) {
  if (!VIEWS.includes(view)) throw new Error(`Unknown card view: ${view}`);
  const wheel = hasPart(view, 'wheel'), trade = hasPart(view, 'trade');
  const script = noLineComments(forView(read('./src/yeet-card.js'), view))
    .replace('__SIGNER__', () => scriptJson(signer))
    .replace('__SIGNING__', () => (trade ? tradeSigningSource() : '(()=>null)'))
    .replace('__WALLET_REQUEST__', () => (trade ? walletRequestSource() : 'null'))
    .replace('__QR__', () => (view === 'fund' ? qrSource() : 'null'))
    .replace('__VIEW__', () => scriptJson(view))
    .replace('__BUILD__', () => scriptJson(build))
    .replace('__APP__', () => scriptJson(APP))
    .replace('__ERRORS__', () => scriptJson(errorCards()))
    .replace('__COINS__', () => scriptJson(coinNames()))
    .replace('__LOGOS__', () => scriptJson(json('./src/coin-logos.json')))
    .replace('__SPIN__', () => scriptJson(SPIN_TABLE))
    .replace('__TYPE__', () => (trade ? scriptJson(shareType()) : 'null'))
    .replace('__BRAND__', () => scriptJson(brandMarks()))
    .replace('__WHEELCARD__', () => (wheel ? noLineComments(forView(wheelCardSource(), view)) : NO_WHEEL))
    .replace('__CHECK__', () => (trade ? checkSource() : '(()=>null)'))
    .replace('__FAIR__', () => (hasPart(view, 'daily') ? fairSource() : 'null'));
  // Function replacers: inserted text may contain `$` sequences that string replacement would expand.
  return read('./src/yeet-card.html')
    .replace('__TITLE__', () => CARDS[view].title)
    .replace('__VIEW_NAME__', () => view)
    .replace('__STYLE__', () => read('./src/fonts.css') + brandTokens() + noCssComments(forView(read('./src/yeet-card.css'), view) + (wheel ? forView(read('./src/wheel-card.css'), view) : '')) + (trade ? checkStyle() : ''))
    .replace('__SCRIPT__', () => script.replaceAll('</script', '<\\/script'));
}

/** The cards that load the person's wallet in the card: the overview (the device sign-in), and those that hold a YEET or
 *  SKEET button (basket; portfolio opens a SKEET basket in place; the lucky wheel opens its YEET basket in place) or
 *  follow a trade. */
export const SIGNING_VIEWS = Object.freeze(['overview', 'basket', 'portfolio', 'receipt', 'lucky']);
const PRIVY_AUTH = 'https://auth.privy.io', PRIVY_API = 'https://api.privy.io';
/**
 * The domains a signing card declares: Privy, and the server origin that serves yeet-signer.js and the YEET page.
 *   connect: Privy auth + wallet API, the connector   resource: the connector (the signer script)
 *   frame: Privy's wallet iframe, the connector       redirect: the connector (openExternal to the signing page)
 */
export function signingCsp(origin) {
  const o = new URL(origin).origin;
  return {connect: [PRIVY_AUTH, PRIVY_API, o], resource: [o], frame: [PRIVY_AUTH, o], redirect: [o]};
}
/** Resource _meta for every card: no host border (the card draws its own frame), inline. Without `signOrigin`, or for
 *  a card that never signs, no network access from the frame; with it, the signing domains above. */
export function resourceMeta(view, {signOrigin = null} = {}) {
  const c = signOrigin && SIGNING_VIEWS.includes(view) ? signingCsp(signOrigin) : null;
  return {
    ui: {prefersBorder: false, csp: c ? {connectDomains: c.connect, resourceDomains: c.resource, frameDomains: c.frame} : {connectDomains: [], resourceDomains: []}},
    'openai/widgetDescription': CARDS[view].description,
    'openai/widgetPrefersBorder': false,
    'openai/widgetCSP': c ? {connect_domains: c.connect, resource_domains: c.resource, frame_domains: c.frame, redirect_domains: c.redirect} : {connect_domains: [], resource_domains: []},
  };
}

/** Tool _meta from the contract: card template, model visibility and whether the card may call the tool. */
export function toolMeta(name) {
  const t = contract.tools[name];
  if (!t) throw new Error(`Unknown tool: ${name}`);
  const uri = t.card ? CARDS[t.card].uri : null;
  return {
    ...(uri ? {'openai/outputTemplate': uri} : {}),
    ui: {...(uri ? {resourceUri: uri} : {}), visibility: t.visible ? ['model', 'app'] : ['app']},
    'openai/widgetAccessible': t.widgetAccessible,
    ...(t.visible ? {} : {'openai/visibility': 'private'}),
  };
}
