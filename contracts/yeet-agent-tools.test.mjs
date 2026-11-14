// contracts/yeet-agent-tools.json: the input schemas of the agent endpoint (https://mcp.yeet.win), and its match with
// the agent docs (apps/landing/agents.md, served as /agents.md and rendered to /agents/). Run: node --test contracts/*.test.mjs
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {lint, validate} from './validate.mjs';
import {render, SOURCE, PAGE} from '../scripts/agents-page.mjs';

const agent = JSON.parse(readFileSync(new URL('./yeet-agent-tools.json', import.meta.url), 'utf8'));
const md = readFileSync(SOURCE, 'utf8');
const NAMES = ['agent_overview', 'agent_how_it_works', 'agent_register_key', 'agent_balance', 'agent_quote', 'agent_prepare_trade',
  'agent_submit_signature', 'agent_trade_status', 'agent_positions', 'agent_return_budget'];

test('the ten agent tools, each with an input schema in the shared schema subset', () => {
  assert.deepEqual(Object.keys(agent.tools), NAMES);
  for (const [name, t] of Object.entries(agent.tools)) {
    assert.deepEqual(lint(t.inputSchema, `#/tools/${name}`, agent), [], name);
    assert.match(t.scope, /^yeet:(read|write|prepare)$/, name);
    assert.equal(typeof t.annotations.readOnlyHint, 'boolean', name);
    assert.equal(t.inputSchema.additionalProperties, false, name);
  }
  for (const [k, d] of Object.entries(agent.$defs)) assert.deepEqual(lint(d, `#/$defs/${k}`, agent), [], k);
});

test('schemas take what the docs show and refuse the rest', () => {
  const ok = (tool, v) => assert.deepEqual(validate(agent.tools[tool].inputSchema, v, '$', agent), [], `${tool} ${JSON.stringify(v)}`);
  const no = (tool, v) => assert.notDeepEqual(validate(agent.tools[tool].inputSchema, v, '$', agent), [], `${tool} ${JSON.stringify(v)}`);
  ok('agent_register_key', {public_key: 'a'.repeat(64), budget_usdc: '20'});
  no('agent_register_key', {public_key: 'a'.repeat(64), budget_usdc: 20});
  no('agent_register_key', {public_key: 'a'.repeat(64)});
  ok('agent_quote', {side: 'buy', coins: ['WIF', 'BOME'], amount_usdc: '5'});
  ok('agent_quote', {side: 'sell', coins: ['WIF'], percent: 50});
  no('agent_quote', {side: 'buy', coins: ['A', 'B', 'C', 'D', 'E', 'F'].map(c => c + c), amount_usdc: '5'});
  no('agent_quote', {side: 'sell', coins: ['WIF'], percent: 101});
  ok('agent_quote', {side: 'buy', coins: ['WIF'], amount_usdc: '5', account: 'owner'});
  ok('agent_quote', {side: 'sell', coins: ['WIF'], percent: 50, account: 'agent'});
  no('agent_quote', {side: 'buy', coins: ['WIF'], amount_usdc: '5', account: 'person'});
  ok('agent_prepare_trade', {quote_id: 'p_' + 'a'.repeat(20)});
  ok('agent_prepare_trade', {quote_id: 'p_' + 'a'.repeat(20), account: 'owner'});
  no('agent_prepare_trade', {quote_id: 'p_' + 'a'.repeat(20), account: 'Owner'});
  no('agent_prepare_trade', {quote_id: 't_' + 'a'.repeat(20)});
  ok('agent_submit_signature', {request_id: 't_' + 'a'.repeat(20) + '.' + 'f'.repeat(64), signature: 'A'.repeat(88)});
  ok('agent_trade_status', {trade_id: 't_' + 'a'.repeat(20)});
  ok('agent_overview', {});
  no('agent_overview', {x: 1});
});

test('the docs list every tool with exactly its parameters, and every error code', () => {
  const rows = md.split('\n').filter(l => /^\| `agent_/.test(l)).map(l => l.slice(1, -1).split(' | ').map(c => c.trim()));
  assert.deepEqual(rows.map(r => r[0].replace(/`/g, '')), NAMES);
  for (const [cell, params] of rows.map(r => [r[0].replace(/`/g, ''), r[1]])) {
    const named = params === 'none' ? [] : [...params.matchAll(/(?:^|, )`([a-z_]+)`/g)].map(m => m[1]);
    assert.deepEqual(named.sort(), Object.keys(agent.tools[cell].inputSchema.properties).sort(), cell);
  }
  for (const code of agent['x-yeet-errors']) assert.ok(md.includes(`- \`${code}\`:`), code);
  for (const [k, v] of Object.entries({max_trade_usdc: 'Per buy', max_day_usdc: 'Per UTC day, buys', max_budget_usdc: 'Budget held by one agent'}))
    assert.ok(md.includes(`| ${v} | ${agent['x-yeet-limits-default'][k]} USDC |`), k);
  assert.ok(md.includes(agent['x-yeet-endpoint'].url));
});

test('/agents/ is the render of /agents.md (node scripts/agents-page.mjs rewrites it)', () => {
  assert.equal(readFileSync(PAGE, 'utf8'), render(md));
});

test('the agent docs keep to the product voice and name no sign-in internals', () => {
  const page = readFileSync(PAGE, 'utf8');
  for (const text of [md, page]) {
    assert.doesNotMatch(text, /\b(demo|mock|sample|placeholder|unverified)\b/i);
    assert.doesNotMatch(text, /introspect|extraTokenClaims|security-policy|yeet_route|confirm code|refresh token|access token|HPKE|authorization-signature|device_authorization/i);
  }
  // Way 1 names its risk in these words, once.
  assert.equal(md.split('Approval lets the agent sign anything with your wallet until you revoke it. YEET\'s trade limits apply to trades sent through this route only.').length, 2);
  assert.ok(page.includes('data-copy-text="https://yeet.win/agents.md"'));
  const home = readFileSync(new URL('../apps/landing/index.html', import.meta.url), 'utf8');
  assert.equal(home.match(/>AI agent docs</g)?.length, 2, 'the home page links the agent docs twice: top right and footer');
});

test('account: owner or agent on quote and prepare, agent when left out; the docs show both ways in order', () => {
  assert.deepEqual(agent.$defs.account.enum, ['owner', 'agent']);
  assert.match(agent.$defs.account.description, /agent \(the default when left out\)/);
  for (const t of ['agent_quote', 'agent_prepare_trade']) {
    assert.deepEqual(agent.tools[t].inputSchema.properties.account, {$ref: '#/$defs/account'}, t);
    assert.ok(!agent.tools[t].inputSchema.required.includes('account'), t);
  }
  const h2 = md.split('\n').filter(l => l.startsWith('## ')).map(l => l.slice(3));
  assert.deepEqual(h2, ['Connect', 'Way 1: the same wallet', 'Way 2: its own key and a budget', 'Tools', 'Limits', 'Errors']);
  assert.ok(md.includes('https://chatgpt.yeet.win/agent/approve'));
  assert.ok(md.includes('`account: "owner"`') && md.includes('`account: "agent"`'));
});
