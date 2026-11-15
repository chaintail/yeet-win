// A tiny fake host for the card tests: a happy-dom window, the built template's script, and either bridge.
//   bridge 'apps'   : postMessage JSON-RPC (ui/initialize, tools/call, ui/open-link, size reports)
//   bridge 'openai' : window.openai globals (toolOutput, toolResponseMetadata, callTool, openExternal, setWidgetState)
import {readFileSync} from 'node:fs';
import {Window} from 'happy-dom';

export const dist = new URL('../dist/', import.meta.url);
export const fixtureDir = new URL('../fixtures/', import.meta.url);
export const fixture = (name) => structuredClone(JSON.parse(readFileSync(new URL(`${name}.json`, fixtureDir), 'utf8')));
export const template = (view) => readFileSync(new URL(`${view}-v1.html`, dist), 'utf8');

/** A fixture result whose confirm code expires `ms` from now (negative: already expired). */
export function withExpiry(result, ms) {
  const r = structuredClone(result);
  if (r._meta?.['yeet/confirm']) r._meta['yeet/confirm'].expires_at = new Date(Date.now() + ms).toISOString().replace(/\.\d+Z$/, 'Z');
  return r;
}

export const flush = async (n = 6) => { for (let i = 0; i < n; i++) await new Promise((r) => setImmediate(r)); };

/**
 * Mounts one view. `tools` maps a tool name to (args) => result (or a promise of one).
 * Returns the window, the outbound log and helpers. Timers are fake: `fire(ms)` runs those due at that delay.
 */
export async function mount(view, {bridge = 'apps', initial = null, tools = {}, serverTools = true, widgetState = null, signer = null, html: custom = null, step = null} = {}) {
  const win = new Window({url: 'https://card.local/', width: 400, height: 720});
  // `html`: a template built another way than dist/ (a card stamped with a build id).
  const html = custom ?? template(view);
  const start = html.indexOf('<script>'), end = html.lastIndexOf('</script>');
  const script = html.slice(start + 8, end);
  win.document.write(html.slice(0, start) + html.slice(end + 9));

  const outbound = [];        // every message or call that leaves the card, in order
  const states = [];          // every setWidgetState payload
  const calls = [];           // tool calls, from either bridge: {name, args}
  const timers = new Map(); let timerId = 0;
  win.setTimeout = (fn, ms = 0) => { const id = ++timerId; timers.set(id, {fn, ms}); return id; };
  win.clearTimeout = (id) => { timers.delete(id); };
  // Animation frames run on a virtual clock: `frames(ms)` steps it 16 ms at a time.
  let frameClock = 1000; let frameId = 0; const frameQueue = new Map();
  Object.defineProperty(win, 'performance', {value: {now: () => frameClock}, configurable: true});
  win.requestAnimationFrame = (fn) => { const id = ++frameId; frameQueue.set(id, fn); return id; };
  win.cancelAnimationFrame = (id) => { frameQueue.delete(id); };

  const answer = async (name, args) => {
    calls.push({name, args});
    const handler = tools[name];
    if (!handler) return {isError: true, content: [{type: 'text', text: JSON.stringify({error: 'TEMPORARILY_UNAVAILABLE', message: 'x', retryable: true})}]};
    return handler(args);
  };

  let parent = win;
  if (bridge === 'apps') {
    parent = {
      postMessage(msg) {
        outbound.push({via: 'postMessage', msg: structuredClone(msg)});
        if (msg.id === undefined) return;
        const reply = (result) => queueMicrotask(() => win.dispatchEvent(new win.MessageEvent('message', {data: {jsonrpc: '2.0', id: msg.id, result}, source: parent})));
        if (msg.method === 'ui/initialize') reply({protocolVersion: '2026-01-26', hostCapabilities: {openLinks: {}, ...(serverTools ? {serverTools: {}} : {})}, hostContext: {}});
        else if (msg.method === 'tools/call') Promise.resolve(answer(msg.params.name, msg.params.arguments)).then(reply);
        else if (msg.method === 'ui/open-link' || msg.method === 'ui/update-model-context' || msg.method === 'ui/message') reply({});
      },
    };
    Object.defineProperty(win, 'parent', {value: parent, configurable: true});
  } else {
    win.openai = {
      theme: 'dark',
      toolOutput: initial?.structuredContent ?? null,
      toolResponseMetadata: initial?._meta ?? null,
      widgetState,
      setWidgetState: (s) => { states.push(structuredClone(s)); outbound.push({via: 'setWidgetState', msg: structuredClone(s)}); },
      callTool: async (name, args) => { outbound.push({via: 'callTool', msg: structuredClone({name, args})}); return answer(name, args); },
      openExternal: async (o) => { outbound.push({via: 'openExternal', msg: structuredClone(o)}); },
      sendFollowUpMessage: async (o) => { outbound.push({via: 'sendFollowUpMessage', msg: structuredClone(o)}); },
    };
  }

  // `signer`: the Privy signer the card would load by <script> (signer/yeet-signer.js), already on the window.
  if (signer) win.YeetSigner = {version: 1, create: () => signer};
  new Function('window', script)(win);
  await flush();
  const card = {
    win, outbound, states, calls, timers,
    doc: win.document,
    $: (sel) => win.document.querySelector(sel),
    $$: (sel) => [...win.document.querySelectorAll(sel)],
    text: () => win.document.getElementById('root').textContent,
    html: () => win.document.documentElement.outerHTML,
    /** Delivers a tool result the way the host does for the tool that owns the card. */
    async deliver(result) {
      if (bridge === 'apps') win.dispatchEvent(new win.MessageEvent('message', {data: {jsonrpc: '2.0', method: 'ui/notifications/tool-result', params: result}, source: parent}));
      else {
        win.openai.toolOutput = result.structuredContent ?? null; win.openai.toolResponseMetadata = result._meta ?? null;
        win.dispatchEvent(new win.CustomEvent('openai:set_globals', {detail: {globals: {toolOutput: result.structuredContent ?? null, toolResponseMetadata: result._meta ?? null}}}));
      }
      await flush();
    },
    async click(el) { el.click(); await flush(); },
    /** Press and hold: pointer down, then the hold time passes (HOLD_MS in src/yeet-card.js). `ms` under 800 lets go early. */
    async hold(el, ms = 800) {
      el.dispatchEvent(new win.Event('pointerdown', {bubbles: true}));
      if (ms >= 800) { for (const [id, t] of [...timers]) if (t.ms === 800) { timers.delete(id); t.fn(); } }
      else el.dispatchEvent(new win.Event('pointerup', {bubbles: true}));
      await flush();
    },
    /** What the card reported to the model: context updates (either bridge) and chat messages, as text, in order. */
    reports() {
      const context = [], said = [];
      for (const o of outbound) {
        if (o.via === 'postMessage' && o.msg.method === 'ui/update-model-context') context.push(o.msg.params.content[0].text);
        if (o.via === 'setWidgetState' && typeof o.msg.modelContent === 'string') context.push(o.msg.modelContent);
        if (o.via === 'postMessage' && o.msg.method === 'ui/message') said.push(o.msg.params.content.text);
        if (o.via === 'sendFollowUpMessage') said.push(o.msg.prompt);
      }
      return {context, said};
    },
    /** Runs (once) every pending timer scheduled with exactly `ms`. */
    async fire(ms) { for (const [id, t] of [...timers]) if (t.ms === ms) { timers.delete(id); t.fn(); } await flush(); },
    pendingDelays: () => [...timers.values()].map((t) => t.ms),
    /** Advances the animation clock by `ms`, running every queued frame at each 16 ms step. */
    async frames(ms, step = 16) {
      for (let t = 0; t < ms; t += step) {
        frameClock += step;
        const due = [...frameQueue]; frameQueue.clear();
        for (const [, fn] of due) fn(frameClock);
        if (t % 400 === 0) await flush(1);
      }
      await flush();
    },
    /** Preview YEET, as a person taps it: the shares lock, each coin shows its estimate, the YEET button appears. */
    async preview() { const b = win.document.querySelector('button[data-role=preview]'); if (b) await card.click(b); return card; },
    /** Change, as a person taps it on a locked basket: back to the steppers and the amount (the basket opens there). */
    async change() { const b = win.document.querySelector('button[data-role=change]'); if (b) await card.click(b); return card; },
    async close() { await win.happyDOM.abort(); await win.happyDOM.close(); },
  };
  if (initial && bridge === 'apps') await card.deliver(initial);
  // `step`: 'preview' or 'change', taken once the first result is on the card.
  if (step === 'preview') await card.preview(); else if (step === 'change') await card.change();
  return card;
}
