// Built templates and fixtures: size, self-containment, wording, contract shapes.
import assert from 'node:assert/strict';
import {readFileSync, readdirSync} from 'node:fs';
import {test} from 'node:test';
import {dist, fixture, fixtureDir} from './fake-host.mjs';
import {contract, validate} from '../../../contracts/validate.mjs';
import {CARDS, VIEWS, cardHtml, landingWheel, toolMeta} from '../index.mjs';

const runtime = readFileSync(new URL('../src/yeet-card.js', import.meta.url), 'utf8');
const templates = JSON.parse(readFileSync(new URL('templates.json', dist), 'utf8'));
const BANNED = /\b(mcp|folio|demo|mock|sample|placeholder)\b/gi;

test('templates.json lists one versioned ui://yeet URI per view', () => {
  assert.deepEqual(Object.keys(templates), VIEWS.map((v) => `ui://yeet/${v}-v1.html`));
  assert.deepEqual(VIEWS.map((v) => CARDS[v].uri), Object.keys(templates));
});

for (const [uri, file] of Object.entries(templates)) {
  test(`${file}: under 300 KB, self-contained, no banned words`, () => {
    const html = readFileSync(new URL(file, dist), 'utf8');
    assert.equal(html, cardHtml(file.replace('-v1.html', '')), 'dist is up to date');
    assert.ok(Buffer.byteLength(html) < 300 * 1024, `${Buffer.byteLength(html)} bytes`);
    assert.deepEqual(html.match(BANNED) ?? [], [], `${uri}: banned words`);
    assert.ok(!/__[A-Z_]+__/.test(html), 'every stamp filled');
    assert.equal((html.match(/<\/script>/g) || []).length, 1, 'one script element, never closed early');
    assert.ok(!/<(img|link|iframe|object|embed)\b/i.test(html), 'no external elements');
    assert.ok(!/\b(src|href)\s*=\s*["']?https?:/i.test(html), 'no remote assets');
    const style = html.slice(html.indexOf('<style>'), html.indexOf('</style>'));
    // Fonts ride inline as data: URIs (src/fonts.css); nothing else is loaded.
    assert.ok(!/@import|url\((?!data:font\/woff2;base64,)/i.test(style), 'no remote CSS or fonts');
    assert.ok(!/\bfetch\(|XMLHttpRequest|WebSocket|EventSource|sendBeacon/.test(html), 'no network calls');
    assert.ok(!/console\./.test(html), 'no logging');
  });
}

test('the landing page carries the same wheel, built from the same source', () => {
  for (const [file, text] of Object.entries(landingWheel())) {
    assert.equal(readFileSync(new URL(`../../../apps/landing/${file}`, import.meta.url), 'utf8'), text, `apps/landing/${file} is up to date`);
    assert.deepEqual(text.match(BANNED) ?? [], [], `${file}: banned words`);
  }
  const page = readFileSync(new URL('../../../apps/landing/index.html', import.meta.url), 'utf8');
  // The page may version its asset URLs (wheel.js?v=7).
  const at = (file) => page.search(new RegExp(`src="${file.replace('.', '\\.')}(\\?[^"]*)?"`));
  assert.ok(at('wheel.js') >= 0 && at('wheel.js') < at('app.js'), 'the engine loads before the page script');
});

test('rendering uses textContent only', () => {
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\.srcdoc/.test(runtime));
  // The code lives in one closure variable: never in widget state, attributes or storage.
  // The one thing the card stores is a flag, per account, that a trade was finished on the YEET page from this device
  // (an account with no emailed code): its own key, the value '1', never a code. The flag is dropped once the account
  // has an email login (the person confirmed it on the YEET page).
  assert.ok(!/sessionStorage|document\.cookie/.test(runtime));
  assert.deepEqual(runtime.match(/localStorage\.\w+\([^)]*\)/g), ['localStorage.getItem(PAGE_DEVICE+account.user)', "localStorage.setItem(PAGE_DEVICE+account.user,'1')", 'localStorage.removeItem(PAGE_DEVICE+account.user)']);
  assert.equal(runtime.match(/localStorage/g).length, 3);
  assert.ok(!/(setAttribute|dataset|textContent|el\()[^;]*confirm\b/.test(runtime.replace(/^\/\/.*$/gm, '')));
  // The wheel builds its DOM node by node; the only thing it stores is the sound switch, under its own key.
  const wheel = readFileSync(new URL('../src/wheel.js', import.meta.url), 'utf8');
  assert.ok(!/innerHTML|outerHTML|insertAdjacentHTML|document\.write|\.srcdoc|sessionStorage|document\.cookie|confirm/.test(wheel));
  assert.deepEqual(wheel.match(/localStorage\?\.\w+\([^)]*\)/g), ['localStorage?.getItem(SOUND_KEY)', 'localStorage?.setItem(SOUND_KEY,String(value)']);
});

test('every fixture matches its tool output schema in the contract', () => {
  const files = readdirSync(fixtureDir).filter((f) => f.endsWith('.json'));
  assert.ok(files.length >= 5 + 13);
  for (const f of files) {
    const {tool, result} = fixture(f.slice(0, -5));
    const t = contract.tools[tool];
    assert.ok(t, `${f}: tool ${tool}`);
    if (result.isError) {
      const body = JSON.parse(result.content[0].text);
      assert.deepEqual(validate(contract.$defs.failure, body), [], f);
      assert.ok(t.errors.includes(body.error), `${f}: ${tool} can return ${body.error}`);
      continue;
    }
    assert.deepEqual(validate(t.outputSchema, result.structuredContent), [], f);
    for (const [key, schema] of Object.entries(result._meta ?? {})) {
      assert.ok(t.resultMeta?.[key], `${f}: ${tool} may carry ${key}`);
      assert.deepEqual(validate(t.resultMeta[key], result._meta[key]), [], f);
    }
    assert.ok(!JSON.stringify(result.structuredContent).includes(result._meta?.['yeet/confirm']?.code ?? '\u0000'), `${f}: code only in _meta`);
  }
  const views = new Set(files.map((f) => f.split(/[-.]/)[0]));
  for (const v of VIEWS) assert.ok(views.has(v), `a fixture for ${v}`);
});

test('tool _meta follows the contract: the trade tool is card-only', () => {
  assert.deepEqual(toolMeta('execute_trade'), {
    'openai/outputTemplate': 'ui://yeet/receipt-v1.html',
    ui: {resourceUri: 'ui://yeet/receipt-v1.html', visibility: ['app']},
    'openai/widgetAccessible': true,
    'openai/visibility': 'private',
  });
  assert.equal(toolMeta('yeet_propose')['openai/widgetAccessible'], true);
  assert.deepEqual(toolMeta('yeet_coins'), {ui: {visibility: ['model', 'app']}, 'openai/widgetAccessible': false});
});

// ChatGPT never types an address. What the model reads of a result is `structuredContent` and `content`; `_meta` is
// card-only. No fixture of a tool the model can call carries an EVM or a Solana address there (a transaction id on a
// receipt is longer than either and is not an address).
test('no result the model reads carries an address: every fixture of a model-visible tool, content and structuredContent', () => {
  const EVM = /(?<![0-9a-fA-F])0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/, SOL = /(?<![1-9A-HJ-NP-Za-km-z])[1-9A-HJ-NP-Za-km-z]{32,44}(?![1-9A-HJ-NP-Za-km-z])/;
  assert.match('to 0x7a3f9c21b84e5d06c1a2f3e4d5b6a7980c1d2e3f.', EVM); assert.match('"7Xq3vLmZp9RtYbW2cH5kNfJ8sD4gA6eU1oQzKxVnBr3T"', SOL);
  let seen = 0, withMeta = 0;
  for (const f of readdirSync(fixtureDir).filter((x) => x.endsWith('.json'))) {
    const {tool, result} = fixture(f.slice(0, -5));
    if (!contract.tools[tool].visible) continue;
    seen += 1;
    const read = JSON.stringify([result.structuredContent ?? null, result.content ?? null]);
    assert.doesNotMatch(read, EVM, `${f}: an EVM address where the model reads`);
    assert.doesNotMatch(read, SOL, `${f}: a Solana address where the model reads`);
    if (result._meta?.['yeet/deposit']) withMeta += 1;
  }
  assert.ok(seen >= 30, `${seen} fixtures`); assert.equal(withMeta, 3, 'the deposit addresses ride in _meta of the three yeet_fund fixtures only');
});
