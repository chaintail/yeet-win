// The fair wheel in the card (docs/FAIR-WHEEL.md): the card sends its own seed for the commitment the xp block
// published, the Verify disclosure shows both seeds and recomputes the draw with WebCrypto, a tampered reveal fails,
// a server without the fairness fields gets the old call and no disclosure, and every wheel says the fine line.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount} from './fake-host.mjs';
import {contract, validate} from '../../../contracts/validate.mjs';
import * as F from '../../fair/fair.mjs';

const SERVER_SEED = '5e'.repeat(32);
const SPIN_ID = 's_0123456789abcdef01234567';
const hub = (card) => card.$('.wx-hub');
const future = (r) => { r.structuredContent.next_spin_at = new Date(Date.now() + 3600e3).toISOString().replace(/\.\d+Z$/, 'Z'); return r; };
async function land(card) {
  await card.frames(9000);
  for (const ms of [...new Set(card.pendingDelays())].filter((d) => d >= 1500 && d <= 4000).sort((a, b) => a - b)) { await card.fire(ms); await card.frames(700); }
}
async function settle(card) { for (let i = 0; i < 20; i++) { await flush(); if (card.$('.wx-fair-res')?.dataset.ok) return; await new Promise((r) => setTimeout(r, 5)); } }

/** The home card with a published commitment, and a server that draws from the card's seed (tamper: edit the reveal). */
async function fairCard({tamper = (r) => r} = {}) {
  const home = fixture('home').result;
  const commitment = await F.commitmentOf(SERVER_SEED);
  home.structuredContent.xp.fair_next = {spin_id: SPIN_ID, commitment};
  const layout = home.structuredContent.xp.wheel, coins = layout.map((w) => w.coin);
  const seen = [], answers = [];
  const card = await mount('home', {bridge: 'apps', initial: home, tools: {daily_spin: (args) => { const p = (async () => {
    seen.push(args);
    const o = await F.outcome({serverSeed: SERVER_SEED, clientSeed: args.client_seed, spinId: SPIN_ID, coins});
    const r = future(fixture('spin').result), s = r.structuredContent;
    const wheel = layout.map((w) => ({...w})), slice = coins.indexOf(o.coin), j = wheel.findIndex((w) => w.xp === o.draw_xp);
    if (j >= 0 && j !== slice) wheel[j].xp = wheel[slice].xp;
    wheel[slice].xp = o.draw_xp;
    Object.assign(s, {wheel, slice, draw_xp: o.draw_xp, xp_won: 5 + o.draw_xp, total: 1240 + 5 + o.draw_xp, stamp: {...s.stamp, coin: o.coin}, fair_next: null,
      fair: {version: 'yeet-fair-1', spin_id: SPIN_ID, commitment, server_seed: SERVER_SEED, client_seed: args.client_seed, client_seed_by: 'card', coins, draw_xp: o.draw_xp, streak_draw_xp: o.streak_draw_xp}});
    assert.deepEqual(validate(contract.tools.daily_spin.outputSchema, s), [], 'the answer is a valid daily_spin result');
    return tamper(r);
  })(); answers.push(p); return p; }}});
  // The server's answer is computed with real WebCrypto, so wait for it before running the virtual clock.
  const spin = async () => { await card.click(hub(card)); await Promise.all(answers); await flush(); };
  return {card, seen, commitment, spin};
}

test('fair wheel: the card sends its own seed for the published commitment, Verify recomputes the draw and ticks', async () => {
  const {card, seen, commitment, spin} = await fairCard();
  try {
    assert.equal(card.$('.wx-fair').hidden, true, 'nothing to verify before the spin');
    await spin();
    assert.equal(seen.length, 1);
    assert.equal(seen[0].spin_id, SPIN_ID);
    assert.match(seen[0].client_seed, /^[0-9a-f]{32}$/);
    assert.deepEqual(validate(contract.tools.daily_spin.inputSchema, seen[0]), [], 'the arguments are valid daily_spin input');
    await land(card); await settle(card);
    const box = card.$('.wx-fair');
    assert.equal(box.hidden, false);
    assert.equal(box.querySelector('summary').textContent, 'Verify');
    const text = box.textContent;
    for (const v of [commitment, SERVER_SEED, seen[0].client_seed, SPIN_ID]) assert.ok(text.includes(v), v);
    assert.match(text, /Client seed \(from this card\)/);
    const res = card.$('.wx-fair-res');
    assert.equal(res.dataset.ok, 'true', res.textContent);
    assert.ok(res.querySelector('.wx-tick'));
    assert.match(res.textContent, /^✓Match: these seeds draw [A-Z]+ and \+\d+ XP, where the wheel landed\.$/);
  } finally { await card.close(); }
});

test('fair wheel: a reveal that does not open the commitment shows no match', async () => {
  const {card, spin} = await fairCard({tamper: (r) => { r.structuredContent.fair.server_seed = '6e'.repeat(32); return r; }});
  try {
    await spin(); await land(card); await settle(card);
    const res = card.$('.wx-fair-res');
    assert.equal(res.dataset.ok, 'false');
    assert.ok(res.querySelector('.wx-cross'));
    assert.match(res.textContent, /No match \(.*commitment/);
  } finally { await card.close(); }
});

test('fair wheel: with no fairness fields the card calls as before and shows no disclosure; the fine line is on every wheel', async () => {
  const card = await mount('home', {bridge: 'apps', initial: fixture('home').result, tools: {daily_spin: () => future(fixture('spin').result)}});
  try {
    assert.equal(card.$('.no-guarantee').textContent, '*winning is not guaranteed.');
    await card.click(hub(card));
    assert.deepEqual(card.calls, [{name: 'daily_spin', args: {}}]);
    await land(card); await flush();
    assert.equal(card.$('.wx-fair').hidden, true);
  } finally { await card.close(); }
  const lucky = await mount('lucky', {bridge: 'apps', initial: fixture('lucky').result});
  try { assert.equal(lucky.$('.no-guarantee').textContent, '*winning is not guaranteed.'); } finally { await lucky.close(); }
});

test('fair wheel: a refused stale commitment is dropped, so the next tap spins without it', async () => {
  const home = fixture('home').result;
  home.structuredContent.xp.fair_next = {spin_id: SPIN_ID, commitment: await F.commitmentOf(SERVER_SEED)};
  let n = 0;
  const card = await mount('home', {bridge: 'apps', initial: home, tools: {daily_spin: () => (n++ === 0 ? {error: 'INVALID_ARGUMENT'} : future(fixture('spin').result))}});
  try {
    await card.click(hub(card)); await flush(); await land(card); await flush();
    await card.click(hub(card)); await flush();
    const spins = card.calls.filter((c) => c.name === 'daily_spin');
    assert.equal(spins.length, 2, 'the second tap made a call');
    assert.equal(spins[0].args.spin_id, SPIN_ID);
    assert.deepEqual(spins[1].args, {}, 'no stale spin_id the second time');
  } finally { await card.close(); }
});
