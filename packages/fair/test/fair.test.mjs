// The public check of the daily wheel's commit-reveal draw: vectors, an independent HMAC, no modulo bias, the
// weights against the contract, a tampered reveal, and the saved example spin (docs/FAIR-WHEEL.md).
import assert from 'node:assert/strict';
import {createHash, createHmac} from 'node:crypto';
import {readFileSync} from 'node:fs';
import {execFileSync} from 'node:child_process';
import {describe, it} from 'node:test';
import * as F from '../fair.mjs';

const json = (rel) => JSON.parse(readFileSync(new URL(rel, import.meta.url), 'utf8'));
const VECTORS = json('./vectors.json');
const EXAMPLE = json('../examples/spin.json');
const contract = json('../../../contracts/yeet-tools.json');

describe('fair wheel check', () => {
  it('matches the vectors (the server computes the same with node:crypto)', async () => {
    for (const v of VECTORS) {
      assert.equal(await F.commitmentOf(v.server_seed), v.commitment);
      const o = await F.outcome({serverSeed: v.server_seed, clientSeed: v.client_seed, spinId: v.spin_id, coins: v.coins});
      assert.deepEqual({draw_xp: o.draw_xp, coin: o.coin, coin_index: o.coin_index, streak_draw_xp: o.streak_draw_xp}, v.expect);
    }
  });
  it('reads HMAC-SHA256(server_seed, client_seed:spin_id) as big-endian words (checked against node:crypto)', async () => {
    const v = VECTORS[0];
    const mac = createHmac('sha256', v.server_seed).update(`${v.client_seed}:${v.spin_id}`).digest();
    assert.deepEqual(await F.blockWords(v.server_seed, v.client_seed, v.spin_id), Array.from({length: 8}, (_, i) => mac.readUInt32BE(i * 4)));
    const mac2 = createHmac('sha256', v.server_seed).update(`${v.client_seed}:${v.spin_id}:2`).digest();
    assert.equal((await F.blockWords(v.server_seed, v.client_seed, v.spin_id, 2))[0], mac2.readUInt32BE(0));
    assert.equal(await F.commitmentOf(v.server_seed), createHash('sha256').update(v.server_seed).digest('hex'));
  });
  it('skips a word past the last whole multiple instead of folding it (no modulo bias)', () => {
    const coins = ['A', 'B', 'C'];
    assert.equal(F.drawFromWords([4294967200], {coins}), null, '2^32 mod 100 = 96: 4294967200 is rejected');
    assert.equal(F.drawFromWords([4294967199, 0, 0], {coins}).draw_xp, 40, '4294967199 is kept: 99, the last row');
    const r = F.drawFromWords([4294967200, 0, 4294967295, 1, 22], {coins});
    assert.deepEqual([r.draw_xp, r.coin, r.streak_draw_xp, r.words_used], [0, 'B', 0, 5]);
  });
  it('publishes the weights the contract publishes', () => {
    const spin = contract['x-yeet-spin'];
    assert.deepEqual(F.WEIGHTS.map((r) => r.xp), spin.bonus_xp);
    assert.deepEqual(F.WEIGHTS.map((r) => r.weight), spin.bonus_weights);
    assert.equal(F.WEIGHTS.reduce((a, r) => a + r.weight, 0), 100);
    assert.equal(spin.fair_version, F.FAIR_VERSION);
  });
  it('passes the saved example and fails any tampered field', async () => {
    const ok = await F.verifySpin(EXAMPLE, {commitment: EXAMPLE.before_spin.fair_next.commitment, wheel_before: EXAMPLE.before_spin.wheel});
    assert.equal(ok.ok, true, JSON.stringify(ok.checks));
    const flip = (hex) => hex.slice(0, -1) + (hex.endsWith('0') ? '1' : '0');
    const bad = [
      {...EXAMPLE, fair: {...EXAMPLE.fair, server_seed: flip(EXAMPLE.fair.server_seed)}},
      {...EXAMPLE, fair: {...EXAMPLE.fair, client_seed: EXAMPLE.fair.client_seed + 'x'}},
      {...EXAMPLE, slice: (EXAMPLE.slice + 1) % EXAMPLE.wheel.length},
    ];
    for (const b of bad) assert.equal((await F.verifySpin(b)).ok, false);
    assert.equal((await F.verifySpin(EXAMPLE, {commitment: flip(EXAMPLE.fair.commitment)})).ok, false);
    assert.equal((await F.verifySpin({})).ok, false);
  });
  it('runs as one node command', () => {
    const out = execFileSync(process.execPath, [new URL('../verify.mjs', import.meta.url).pathname, new URL('../examples/spin.json', import.meta.url).pathname], {encoding: 'utf8'});
    assert.match(out, /MATCH\n$/);
    assert.doesNotMatch(out, /FAIL/);
  });
});
