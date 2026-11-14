#!/usr/bin/env node
// Checks one daily wheel spin from its daily_spin result (docs/FAIR-WHEEL.md).
// Usage: node packages/fair/verify.mjs <spin.json> [--commitment <hex shown before the spin>] [--client-seed <seed the card sent>]
// <spin.json> is the daily_spin result (its structuredContent), or any JSON object with a `fair` block. Exit code 0: every check passed.
import {readFileSync} from 'node:fs';
import {verifySpin, FAIR_VERSION} from './fair.mjs';

const args = process.argv.slice(2);
const file = args.find((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1].startsWith('--')));
if (!file) { console.error('Usage: node packages/fair/verify.mjs <spin.json> [--commitment <hex>] [--client-seed <seed>]'); process.exit(2); }
const flag = (name) => { const i = args.indexOf(name); return i >= 0 ? args[i + 1] : undefined; };
let doc = JSON.parse(readFileSync(file, 'utf8'));
if (doc && doc.structuredContent) doc = doc.structuredContent;
const expect = {};
if (flag('--commitment') !== undefined) expect.commitment = flag('--commitment');
if (flag('--client-seed') !== undefined) expect.client_seed = flag('--client-seed');
// A saved pair (what the card was shown before the spin, then the result) checks the pre-spin commitment and wheel too.
const before = doc.before_spin && typeof doc.before_spin === 'object' ? doc.before_spin : null;
if (before && before.fair_next && expect.commitment === undefined) expect.commitment = before.fair_next.commitment;
if (before && Array.isArray(before.wheel)) expect.wheel_before = before.wheel;
const r = await verifySpin(doc, expect);
const f = doc.fair || {};
console.log(`${FAIR_VERSION}  spin ${f.spin_id}`);
console.log(`  commitment   ${f.commitment}`);
console.log(`  server seed  ${f.server_seed}`);
console.log(`  client seed  ${f.client_seed}`);
if (r.outcome) console.log(`  outcome      ${r.outcome.coin}, bonus ${r.outcome.draw_xp} XP (streak draw ${r.outcome.streak_draw_xp} XP)`);
for (const c of r.checks) console.log(`  ${c.ok ? 'PASS' : 'FAIL'}  ${c.name}`);
console.log(r.ok ? 'MATCH' : 'NO MATCH');
process.exit(r.ok ? 0 : 1);
