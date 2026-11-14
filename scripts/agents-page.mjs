// Builds the /agents/ page from apps/landing/agents.md, the one source of the agent docs. The same file is served
// as /agents.md, so the page and the markdown cannot drift: `node scripts/agents-page.mjs` writes
// apps/landing/agents/index.html and `--check` fails when the committed page is not the render of the markdown.
import {readFileSync, writeFileSync, mkdirSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const ROOT = new URL('../apps/landing/', import.meta.url);
export const SOURCE = fileURLToPath(new URL('agents.md', ROOT));
export const PAGE = fileURLToPath(new URL('agents/index.html', ROOT));
export const MD_URL = 'https://yeet.win/agents.md';

const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
export const slug = s => s.toLowerCase().replace(/[`*]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/** Inline markdown: `code`, **strong**, *em*, [text](url). Code spans are taken first so nothing inside them is read. */
export function inline(text) {
  let out = '', last = 0;
  for (const m of text.matchAll(/\[([^\]]+)\]\(([^)\s]+)\)/g)) {
    out += spans(text.slice(last, m.index)) + `<a href="${esc(m[2])}">${spans(m[1])}</a>`;
    last = m.index + m[0].length;
  }
  return out + spans(text.slice(last));
}
const spans = text => text.split(/(`[^`]+`)/).map(part => /^`[^`]+`$/.test(part) ? `<code>${esc(part.slice(1, -1))}</code>`
  : esc(part).replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>').replace(/\*([^*]+)\*/g, '<em>$1</em>')).join('');

/** Splits the markdown into blocks: heading, code, table, ul, ol, p. */
export function blocks(md) {
  const lines = md.replace(/\r\n/g, '\n').split('\n'), out = [];
  for (let i = 0; i < lines.length;) {
    const l = lines[i];
    if (!l.trim()) { i++; continue; }
    let m;
    if ((m = /^(#{1,3}) (.+)$/.exec(l))) { out.push({t: 'h', level: m[1].length, text: m[2]}); i++; continue; }
    if ((m = /^```(\w*)$/.exec(l))) {
      const body = []; i++;
      while (i < lines.length && lines[i] !== '```') body.push(lines[i++]);
      if (i >= lines.length) throw new Error('agents.md: unclosed code fence');
      out.push({t: 'code', lang: m[1], text: body.join('\n')}); i++; continue;
    }
    if (l.startsWith('|') && /^\|[-| ]+\|$/.test(lines[i + 1] ?? '')) {
      const row = r => r.slice(1, -1).split(' | ').map(c => c.trim());
      const head = row(l), rows = []; i += 2;
      while (i < lines.length && lines[i].startsWith('|')) rows.push(row(lines[i++]));
      for (const r of rows) if (r.length !== head.length) throw new Error(`agents.md: table row has ${r.length} cells, not ${head.length}: ${r[0]}`);
      out.push({t: 'table', head, rows}); continue;
    }
    if (/^(- |\d+\. )/.test(l)) {
      const ordered = /^\d+\. /.test(l), items = [];
      while (i < lines.length && (ordered ? /^\d+\. /.test(lines[i]) : lines[i].startsWith('- '))) items.push(lines[i++].replace(/^(- |\d+\. )/, ''));
      out.push({t: ordered ? 'ol' : 'ul', items}); continue;
    }
    const para = [];
    while (i < lines.length && lines[i].trim() && !/^(#{1,3} |```|\||- |\d+\. )/.test(lines[i])) para.push(lines[i++]);
    out.push({t: 'p', text: para.join(' ')});
  }
  return out;
}

const block = b => {
  switch (b.t) {
    case 'h': return `<h${b.level}>${inline(b.text)}</h${b.level}>`;
    case 'p': return `<p>${inline(b.text)}</p>`;
    case 'ul': case 'ol': return `<${b.t}>\n${b.items.map(x => `      <li>${inline(x)}</li>`).join('\n')}\n    </${b.t}>`;
    case 'table': return `<div class="tbl"><table>\n      <thead><tr>${b.head.map(c => `<th>${inline(c)}</th>`).join('')}</tr></thead>\n      <tbody>\n${
      b.rows.map(r => `        <tr>${r.map(c => `<td>${inline(c)}</td>`).join('')}</tr>`).join('\n')}\n      </tbody>\n    </table></div>`;
    case 'code': return `<div class="snip"><pre${b.lang ? ` data-lang="${esc(b.lang)}"` : ''}><code>${esc(b.text)}</code></pre><button class="snip-copy" type="button" data-copy>Copy</button></div>`;
  }
  throw new Error(`agents.md: unknown block ${b.t}`);
};

const TILT = ['-3s', '-1.5s', '-6.5s', '-4s', '-5s', '-2s', '-7s', '-0.5s', '-3.5s'];

/** The page: h1, the lede (the first paragraph), the copy button, the contents, one card per h2. */
export function render(md) {
  const bs = blocks(md);
  if (bs[0]?.t !== 'h' || bs[0].level !== 1) throw new Error('agents.md: starts with the h1');
  if (bs[1]?.t !== 'p') throw new Error('agents.md: the h1 is followed by the lede paragraph');
  const title = bs[0].text, lede = bs[1].text, rest = bs.slice(2);
  if (rest[0]?.t !== 'h' || rest[0].level !== 2) throw new Error('agents.md: the lede is followed by a section');
  const sections = [];
  for (const b of rest) {
    if (b.t === 'h' && b.level === 1) throw new Error('agents.md: one h1 only');
    if (b.t === 'h' && b.level === 2) sections.push({title: b.text, id: slug(b.text), body: []});
    else sections.at(-1).body.push(b);
  }
  const ids = new Set();
  for (const s of sections) { if (ids.has(s.id)) throw new Error(`agents.md: two sections named ${s.id}`); ids.add(s.id); }
  const plainLede = lede.replace(/[`*]/g, '');
  const cards = sections.map((s, n) => `  <section class="card edge rise" id="${s.id}"${n ? ` style="--ed:${TILT[(n - 1) % TILT.length]}"` : ''}>
    <h2 data-type>${inline(s.title)}</h2>
${s.body.map(b => `    ${block(b)}`).join('\n')}
  </section>`).join('\n\n');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>AI agent docs · YEET</title>
<meta name="description" content="${esc(plainLede)}">
<meta name="theme-color" content="#06071C">
<link rel="icon" href="/favicon.ico" sizes="32x32">
<link rel="icon" type="image/svg+xml" href="/icons/favicon.svg">
<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32.png" media="(prefers-color-scheme: dark)">
<link rel="icon" type="image/png" sizes="16x16" href="/icons/favicon-16.png" media="(prefers-color-scheme: dark)">
<link rel="icon" type="image/png" sizes="32x32" href="/icons/favicon-32-light.png" media="(prefers-color-scheme: light)">
<link rel="icon" type="image/png" sizes="16x16" href="/icons/favicon-16-light.png" media="(prefers-color-scheme: light)">
<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png">
<link rel="manifest" href="/manifest.json">
<link rel="alternate" type="text/markdown" href="/agents.md">
<link rel="stylesheet" href="/tokens.css?v=15">
<link rel="stylesheet" href="/ui.css?v=15">
<link rel="stylesheet" href="/pages.css?v=15">
<link rel="stylesheet" href="/agents.css?v=1">
<script>document.documentElement.className = "js";</script>
</head>
<body>
<!-- Generated from /agents.md by scripts/agents-page.mjs. Edit the markdown, then run: node scripts/agents-page.mjs -->
<svg width="0" height="0" style="position:absolute" aria-hidden="true" focusable="false">
  <defs>
    <symbol id="i-bolt" viewBox="0 0 24 24"><path d="M14.2 1.5 4.5 13.6h6.1L9 22.5l10.5-12.7h-6.4z" fill="currentColor" stroke="currentColor" stroke-width="1.2" stroke-linejoin="round"/></symbol>
  </defs>
</svg>
<div class="page-ground" aria-hidden="true"><div class="stars" data-tw="18"></div></div>

<div class="scroller" id="scroller">
<header class="doc-head">
  <a class="logo" href="/" aria-label="yeet.win home"><img class="appmark" src="/icons/app-icon.svg" alt="" width="30" height="30"><img src="/icons/logo.svg" alt="" width="156" height="30"></a>
  <a class="back" href="/">Home</a>
</header>

<main class="doc">
  <h1 data-type>${inline(title)}</h1>
  <p class="lede">${inline(lede)}</p>

  <div class="md-link">
    <button class="btn act" type="button" data-press data-copy-text="${MD_URL}">Copy markdown link</button>
    <a href="/agents.md">${MD_URL.replace('https://', '')}</a>
  </div>
  <p class="copied sr" role="status" aria-live="polite"></p>

  <nav class="toc" aria-label="On this page">
${sections.map(s => `    <a href="#${s.id}">${inline(s.title)}</a>`).join('\n')}
  </nav>

${cards}
</main>

<footer class="doc-foot">
  <p>YEET is operated by Chaintail Labs Inc.</p>
  <p class="credit">&copy; 2026 Chaintail Labs Inc. Powered by <a href="https://tryfolio.io" target="_blank" rel="noopener">Folio</a>'s execution layer.</p>
  <p class="foot-links"><a href="/">Home</a><a href="/docs/">Docs</a><a href="/agents/" aria-current="page">AI agent docs</a><a href="/terms/">Terms of Service</a><a href="/privacy/">Privacy Policy</a></p>
</footer>
</div>

<script src="/type-data.js?v=15"></script>
<script src="/ui.js?v=15"></script>
<script>
(function () {
  var UI = window.YeetUI;
  UI.init(document);
  var live = document.querySelector(".copied");
  function copy(text, el, done) {
    var ok = function () { el.textContent = done; live.textContent = done; setTimeout(function () { el.textContent = el.getAttribute("data-idle"); }, 1600); };
    if (navigator.clipboard && navigator.clipboard.writeText) { navigator.clipboard.writeText(text).then(ok, function () { fallback(text); ok(); }); }
    else { fallback(text); ok(); }
  }
  function fallback(text) {
    var t = document.createElement("textarea"); t.value = text; t.setAttribute("readonly", ""); t.style.position = "fixed"; t.style.opacity = "0";
    document.body.appendChild(t); t.select(); try { document.execCommand("copy"); } catch (e) {} document.body.removeChild(t);
  }
  document.addEventListener("click", function (e) {
    var b = e.target.closest && e.target.closest("[data-press]");
    if (b) { UI.pressBurst(e, b); UI.glint(b); }
    var m = e.target.closest && e.target.closest("[data-copy-text]");
    if (m) { if (!m.getAttribute("data-idle")) m.setAttribute("data-idle", m.textContent); copy(m.getAttribute("data-copy-text"), m, "Link copied"); }
    var s = e.target.closest && e.target.closest("[data-copy]");
    if (s) { if (!s.getAttribute("data-idle")) s.setAttribute("data-idle", s.textContent); copy(s.parentNode.querySelector("code").textContent, s, "Copied"); }
  });
  var cards = Array.prototype.slice.call(document.querySelectorAll(".card.rise"));
  if (!("IntersectionObserver" in window) || UI.reduced) { cards.forEach(function (c) { c.classList.add("in"); }); return; }
  var io = new IntersectionObserver(function (es) {
    es.forEach(function (en) { en.target.classList.toggle("in", en.isIntersecting); });
  }, { rootMargin: "0px 0px -8% 0px", threshold: .04 });
  cards.forEach(function (c) { io.observe(c); });
})();
</script>
</body>
</html>
`;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const html = render(readFileSync(SOURCE, 'utf8'));
  if (process.argv.includes('--check')) {
    let now = '';
    try { now = readFileSync(PAGE, 'utf8'); } catch {}
    if (now !== html) { console.error('apps/landing/agents/index.html is not the render of agents.md: run node scripts/agents-page.mjs'); process.exit(1); }
    console.log('agents page matches agents.md');
  } else {
    mkdirSync(new URL('agents/', ROOT), {recursive: true});
    writeFileSync(PAGE, html);
    console.log(`wrote ${PAGE}`);
  }
}
