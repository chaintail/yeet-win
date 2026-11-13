// The wheel card's state logic (src/wheel-card.js), without a DOM: milestones, the streak block, spins left, the award,
// stamps, the lucky wheel, the words it says, and the landing math, which must agree with src/wheel.js.
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {describe, it} from 'node:test';
import {fixture} from './fake-host.mjs';
import {contract, validate} from '../../../contracts/validate.mjs';

const source = (file) => readFileSync(new URL(`../src/${file}`, import.meta.url), 'utf8');
const L = new Function(`return ${source('wheel-card.js')}`)()({}).logic;
const W = new Function(`return ${source('wheel.js')}`)()({document: {}});
const SPIN = contract['x-yeet-spin'];
const BASE = SPIN.base_xp;
const spin = (name) => fixture(name).result.structuredContent;
const xpOf = (name, patch = {}) => ({...fixture(name).result.structuredContent.xp, ...patch});
const SPINS = ['spin', 'spin-streak', 'spin-extra', 'spin-streak-draw'];
const lucky = (slice, more = {}) => ({lucky: {lucky_id: 'l_7k2m9q4x8v1b', wheel: ['WIF', 'BOME', 'PENGU', 'TRUMP', 'NEARKAT'].map((coin) => ({coin})), slice, amount_usdc: '5', claimed: false, ...more}});
const NOW = Date.parse('2026-11-13T13:47:00Z');

describe('streak milestones: days 3 and 7 of every 7-day block', () => {
  it('falls on 3, 7, 10, 14, 17, 21, 24, 28 and nowhere else up to 28', () => {
    const days = Array.from({length: 28}, (_, i) => i + 1).filter(L.isMilestone);
    assert.deepEqual(days, [3, 7, 10, 14, 17, 21, 24, 28]);
    assert.equal(L.isMilestone(0), false);
  });
  it('names the next one after any streak', () => {
    assert.deepEqual([0, 1, 2, 3, 6, 7, 9, 10, 13, 14].map(L.nextMilestone), [3, 3, 3, 7, 7, 10, 10, 14, 14, 17]);
  });
  it('shows the 7-day block that holds today, before and after today\'s spin', () => {
    const cls = (cells) => cells.map((c) => `${c.day}${c.on ? '+' : ''}${c.today ? '!' : ''}${c.milestone ? '*' : ''}`).join(' ');
    assert.equal(cls(L.streakCells(4, false)), '1+ 2+ 3+* 4+ 5! 6 7*');
    assert.equal(cls(L.streakCells(5, true)), '1+ 2+ 3+* 4+ 5+! 6 7*');
    assert.equal(cls(L.streakCells(7, true)), '1+ 2+ 3+* 4+ 5+ 6+ 7+!*');
    assert.equal(cls(L.streakCells(7, false)), '8! 9 10* 11 12 13 14*', 'day 8 opens the next block');
    assert.equal(cls(L.streakCells(0, false)), '1! 2 3* 4 5 6 7*');
  });
});

describe('daily_spin results', () => {
  it('every spin fixture matches the patched contract and lands where wheel[slice] says', () => {
    for (const name of SPINS) {
      const s = spin(name);
      assert.deepEqual(validate(contract.tools.daily_spin.outputSchema, s), [], name);
      const n = L.normalizeSpin(s);
      assert.equal(n.wheel[n.slice].coin, n.stamp.coin, `${name}: the stamp is the landed coin`);
      assert.equal(n.wheel[n.slice].xp, n.draw_xp, `${name}: the slice shows the daily draw`);
      assert.equal(new Set(n.wheel.map((w) => w.xp)).size, n.wheel.length, `${name}: every slice a different value`);
      assert.ok(n.wheel.every((w) => SPIN.bonus_xp.includes(w.xp)), `${name}: values from the draw table`);
    }
  });
  it('the award parts add up to xp_won plus the set bonus, and the slice pays base plus its value', () => {
    for (const name of SPINS) {
      const s = L.normalizeSpin(spin(name)), parts = L.awardParts(s, BASE);
      assert.equal(parts.reduce((a, p) => a + p.xp, 0), s.xp_won + s.set_bonus_xp, name);
      assert.equal(parts[0].xp, L.sliceXp(s.wheel[s.slice].xp, BASE), name);
    }
    assert.deepEqual(L.awardParts(L.normalizeSpin(spin('spin-extra')), BASE).map((p) => p.kind), ['slice', 'set']);
    assert.deepEqual(L.awardParts(L.normalizeSpin(spin('spin-streak')), BASE), [{kind: 'slice', xp: 12}, {kind: 'streak', xp: 25}]);
  });
  it('rejects what is not a spin and tolerates an older result without stamps', () => {
    for (const bad of [null, {}, {xp_won: -1, total: 1, streak_days: 1, next_spin_at: 'x'}, {xp_won: 1, total: 1, streak_days: 1}]) assert.equal(L.normalizeSpin(bad), null);
    const old = L.normalizeSpin({xp_won: 17, draw_xp: 12, streak_xp: 0, total: 1257, streak_days: 5, next_spin_at: '2026-11-14T00:00:00Z'});
    assert.equal(old.wheel, null); assert.equal(old.stamp, null); assert.equal(old.spins_available, 0);
    // A slice index outside the wheel is dropped, never trusted.
    assert.equal(L.normalizeSpin({...spin('spin'), slice: 10}).slice, null);
    assert.equal(L.normalizeSpin({...spin('spin'), wheel: [{coin: 'wif', xp: 1}, {coin: 'BOME', xp: 2}]}).wheel, null);
  });
  it('stamp slots: filled up to the count on this card, the newest marked', () => {
    assert.deepEqual(L.stampSlots(7, 3, true).map((s) => (s.fresh ? 'N' : s.filled ? 'x' : '.')).join(''), 'xxN....');
    assert.deepEqual(L.stampSlots(7, 7, true).map((s) => (s.fresh ? 'N' : s.filled ? 'x' : '.')).join(''), 'xxxxxxN');
    assert.deepEqual(L.stampSlots(7, 0, false).map((s) => (s.filled ? 'x' : '.')).join(''), '.......');
  });
});

describe('phases', () => {
  const model = (o) => L.modelOf({base: BASE, streakBonus: SPIN.streak_bonus_xp, ...o});
  it('ready before the spin; spinning while it runs; spent after it; extra while a milestone spin is left', () => {
    assert.equal(L.phaseOf(model({xp: xpOf('home')})), 'ready');
    assert.equal(L.phaseOf(model({xp: xpOf('home'), busy: true})), 'spinning');
    assert.equal(L.phaseOf(model({xp: xpOf('home'), spin: spin('spin')})), 'spent');
    assert.equal(L.phaseOf(model({spin: spin('spin-streak')})), 'extra');
    assert.equal(L.phaseOf(model({spin: spin('spin-extra')})), 'spent');
    assert.equal(L.phaseOf(model({xp: xpOf('home-spun')})), 'spent', 'already spun, result not read back yet');
    // An older home block: spin_available alone.
    assert.equal(L.phaseOf(model({xp: {total: 10, streak_days: 1, spin_available: true}, fallbackCoins: ['USDC', 'SOL', 'WIF']})), 'ready');
  });
  it('a home block with an extra spin waiting is ready, says why, and counts today in the streak', () => {
    const m = model({xp: xpOf('home', {streak_days: 3, spin_available: true, spins_available: 1, extra_spin_reason: 'streak_milestone'})});
    assert.equal(L.phaseOf(m), 'ready');
    const d = L.describe(m, NOW);
    assert.deepEqual(d.say, ['Day 3 streak: 1 extra spin today']);
    assert.equal(d.streak.cells.find((c) => c.today).day, 3);
  });
  it('the wheel before the spin: the home block\'s xp.wheel; without it one slice per stamps coin, no values; the catalog when there are no stamps', () => {
    const home = xpOf('home');
    assert.deepEqual(model({xp: home}).slices, home.wheel);
    const m = model({xp: {...home, wheel: undefined}});
    assert.deepEqual(m.slices.map((s) => s.coin), ['WIF', 'BOME', 'TRUMP', 'PENGU', 'MELANIA', 'SPX', 'TURBO', 'LOUD', 'NEARKAT']);
    assert.ok(m.slices.every((s) => s.xp === null));
    assert.deepEqual(model({xp: {total: 0, streak_days: 0, spin_available: true}, fallbackCoins: ['SOL', 'WIF']}).slices.map((s) => s.coin), ['SOL', 'WIF']);
  });
  it('lucky: ready, landed, claimed; a spin after the claim is the daily wheel again', () => {
    assert.equal(L.phaseOf(model({lucky: lucky(null)})), 'lucky-ready');
    assert.equal(L.phaseOf(model({lucky: lucky(2)})), 'lucky-landed');
    assert.equal(L.phaseOf(model({lucky: lucky(2, {claimed: true})})), 'lucky-claimed');
    const after = model({lucky: lucky(2, {claimed: true}), spin: {...spin('spin'), spin_kind: 'extra', spin_reason: 'trade_bonus'}});
    assert.equal(after.mode, 'daily');
    for (const bad of [{lucky: {...lucky(null).lucky, lucky_id: 'x'}}, {lucky: {...lucky(null).lucky, amount_usdc: '5.0000001'}}, {lucky: {...lucky(null).lucky, wheel: [{coin: 'WIF'}]}}]) assert.equal(L.normalizeLucky(bad), null);
    assert.equal(L.normalizeLucky(lucky(9)).slice, null, 'a slice off the wheel is dropped');
  });
});

describe('the server contract: yeet_home xp.wheel, lucky_wheel, lucky_spin, yeet_propose lucky_id', () => {
  const model = (o) => L.modelOf({base: BASE, streakBonus: SPIN.streak_bonus_xp, ...o});
  const at = '2026-11-14T00:00:00Z';
  it('the lucky fixtures and the card\'s lucky shape match lucky_wheel and lucky_spin', () => {
    for (const t of ['lucky_wheel', 'lucky_spin']) {
      assert.deepEqual(validate(contract.tools[t].outputSchema, lucky(null, {expires_at: at})), [], t);
      assert.deepEqual(validate(contract.tools[t].outputSchema, lucky(2, {expires_at: at})), [], t);
    }
    assert.equal(L.normalizeLucky(fixture('lucky').result.structuredContent).slice, null);
    assert.equal(L.normalizeLucky(fixture('lucky-landed').result.structuredContent).coin, 'PENGU');
    assert.deepEqual(validate(contract.tools.lucky_spin.inputSchema, {lucky_id: 'l_7k2m9q4x8v1b'}), []);
    assert.equal(contract.tools.lucky_spin.visible, false, 'lucky_spin is card only');
    assert.ok(contract.tools.yeet_propose.inputSchema.properties.lucky_id, 'yeet_propose takes the lucky_id the card sets');
  });
  it('a daily_spin that names no slice lands on the one xp.wheel slice that shows its draw', () => {
    const home = xpOf('home'), full = spin('spin');
    const bare = Object.fromEntries(['xp_won', 'draw_xp', 'streak_xp', 'total', 'streak_days', 'next_spin_at'].map((k) => [k, full[k]]));
    const m = model({xp: home, spin: bare});
    assert.deepEqual(m.slices, home.wheel);
    assert.equal(m.last.slice, full.slice);
    assert.equal(m.slices[m.last.slice].xp, bare.draw_xp);
    assert.equal(L.landOn(home.wheel, 999), null, 'a draw on no slice lands nowhere');
    assert.equal(L.landOn([{coin: 'WIF', xp: 3}, {coin: 'BOME', xp: 3}], 3), null, 'two slices alike: no guess');
  });
});

describe('the words', () => {
  const model = (o) => L.modelOf({base: BASE, streakBonus: SPIN.streak_bonus_xp, ...o});
  const all = [];
  const say = (o) => { const d = L.describe(model(o), NOW); all.push(JSON.stringify(d)); return d; };
  it('ready, spent, extra, set complete', () => {
    let d = say({xp: xpOf('home')});
    assert.deepEqual([d.hub, d.say, d.streak.line], [{main: 'SPIN', sub: '', enabled: true}, ['Tap the wheel to spin.'], 'Day 7: extra spin + 25 XP']);
    d = say({spin: {...spin('spin'), next_spin_at: '2026-11-14T00:00:00Z'}});
    assert.deepEqual([d.hub, d.say, d.rail.label, d.rail.count, d.rail.set], [{main: '+17', sub: 'XP', enabled: false}, ['Next spin in 10h 13m'], 'WIF stamp', '3 of 7', null]);
    d = say({spin: spin('spin-streak')});
    assert.deepEqual([d.hub, d.say, d.streak.line], [{main: 'SPIN', sub: 'AGAIN', enabled: true}, ['Day 7 streak: 1 extra spin today'], 'Day 10: extra spin + 25 XP']);
    d = say({spin: spin('spin-extra')});
    assert.deepEqual([d.hub.main, d.rail.count, d.rail.set.line], ['+59', '7 of 7', 'BOME set complete: +30 XP']);
    d = say({spin: {...spin('spin'), spins_available: 1, extra_spin_reason: 'trade_bonus'}});
    assert.deepEqual(d.say, ['Bonus spin from your YEET']);
    d = say({spin: {...spin('spin'), next_spin_at: '2026-11-13T00:00:00Z'}});
    assert.deepEqual(d.say, ['Next spin tomorrow'], 'a time already past is never shown');
  });
  it('lucky: names the coins, then offers the YEET with its amount from the server', () => {
    let d = say({lucky: lucky(null)});
    assert.deepEqual(d.say, ['Today’s 5 hottest coins: WIF, BOME, PENGU, TRUMP, NEARKAT.', 'Tap the wheel to pick one.']);
    assert.equal(d.offer, null);
    d = say({lucky: lucky(2)});
    assert.deepEqual(d.offer, {coin: 'PENGU', amount_usdc: '5', lucky_id: 'l_7k2m9q4x8v1b', label: 'YEET $5 into PENGU', line: 'YEET $5 into PENGU and get a bonus spin: more XP and another stamp.'});
    d = say({lucky: lucky(2, {claimed: true})});
    // The lucky wheel never spins the daily wheel: the bonus spin it earned waits on the daily wheel card.
    assert.deepEqual([d.hub, d.say], [{main: 'PENGU', sub: '', enabled: false}, ['Bonus spin earned. It is waiting on your daily wheel.']]);
  });
  it('never says a banned word, never promises a multiplier, never "Only your tap trades"', () => {
    const text = all.join(' ') + readFileSync(new URL('../src/wheel-card.js', import.meta.url), 'utf8');
    assert.doesNotMatch(text, /\b(mcp|folio|demo|mock|sample|placeholder)\b/i);
    assert.doesNotMatch(text, /only your tap/i);
    assert.doesNotMatch(text, /[x×]\s?1\.\d|multiplier/i);
  });
  it('slice colours: no two neighbours alike, also across the seam', () => {
    for (let n = 2; n <= 12; n += 1) {
      const c = L.colorsFor(n).map((p) => p.fill);
      for (let i = 0; i < n; i += 1) if (n > 2 || i === 0) assert.notEqual(c[i], c[(i + 1) % n], `${n} slices at ${i}`);
    }
  });
  it('time left reads in hours and minutes', () => {
    assert.equal(L.timeLeft('2026-11-14T00:00:00Z', NOW), '10h 13m');
    assert.equal(L.timeLeft('2026-11-13T14:00:00Z', NOW), '13m');
    assert.equal(L.timeLeft('2026-11-13T13:47:30Z', NOW), 'under a minute');
    assert.equal(L.timeLeft('nope', NOW), null);
  });
});

describe('landing math: the same near-miss stop and snap as src/wheel.js', () => {
  it('plans the same spin for every slice and both sides, for the daily and the lucky wheel', () => {
    for (const n of [5, 10, 12]) {
      const a = L.geometry(n), b = W.geometry(n);
      for (let s = 0; s < n; s += 1) for (const side of ['crossed', 'shy']) {
        const args = {R0: 123.4, slice: s, side, distance: 1.3, v0: 900, targetDuration: 5.2};
        const p = a.planSpin(args), q = b.planSpin(args);
        assert.deepEqual(p, q, `${n}/${s}/${side}`);
        assert.equal(a.sliceAt(p.Rstop), s, 'stops inside the slice');
        assert.equal(a.sliceAt(p.Rrest), s, 'rests in it');
        assert.ok(Math.abs(L.rotationAt(p, p.duration) - p.Rstop) < 1e-9 && Math.abs(L.snapAt(p, 1) - p.Rrest) < 1e-9);
        assert.ok(p.theta >= 4 * 360, 'at least four turns');
      }
      assert.equal(a.restRotation(3), b.restRotation(3));
    }
    assert.deepEqual(L.BAND, W.BAND);
  });
});
