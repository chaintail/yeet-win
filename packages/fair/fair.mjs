// The daily wheel's commit-reveal draw (docs/FAIR-WHEEL.md). Pure and dependency-free: it runs in a browser (the
// wheel card inlines it) and in Node 24, both through WebCrypto (globalThis.crypto.subtle).
//
// Before a spin the server publishes commitment = SHA-256(server_seed) and a spin_id. The card sends its own
// client_seed. The draw is HMAC-SHA256(key = server_seed, message = client_seed + ":" + spin_id), read as 32-bit
// big-endian words, mapped onto the published weights and the committed coin list by rejection sampling (no modulo
// bias). After the spin the server reveals server_seed, and anyone can run the same steps.
//
// Every seed is text: the commitment is SHA-256 of server_seed's UTF-8 bytes, so `printf %s <seed> | sha256sum`
// gives the same hex; the HMAC key is server_seed's UTF-8 bytes too.

export const FAIR_VERSION = 'yeet-fair-1';
/** The bonus XP table and its weights (whole numbers, sum 100), the same as contracts/yeet-tools.json x-yeet-spin. */
export const WEIGHTS = Object.freeze([
  [0, 23], [2, 21], [5, 15], [7, 10], [9, 8], [12, 6], [15, 5], [19, 4], [24, 2], [31, 2], [40, 4],
].map(([xp, weight]) => Object.freeze({xp, weight})));
export const SPIN_ID = /^s_[0-9a-f]{24}$/;
export const SERVER_SEED = /^[0-9a-f]{64}$/;
export const CLIENT_SEED = /^[0-9A-Za-z_-]{8,64}$/;
export const COMMITMENT = /^[0-9a-f]{64}$/;
/** Hash blocks tried before giving up (each block is 8 words; a word is rejected with probability below 1e-7). */
export const MAX_BLOCKS = 16;

const TWO32 = 2 ** 32;
const utf8 = (s) => new TextEncoder().encode(s);
const toHex = (buf) => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');
function subtle() {
  const s = globalThis.crypto && globalThis.crypto.subtle;
  if (!s) throw new Error('WebCrypto is not available here');
  return s;
}

/** SHA-256 of a text's UTF-8 bytes, as lowercase hex. */
export async function sha256Hex(text) {
  return toHex(await subtle().digest('SHA-256', utf8(text)));
}
/** The commitment the server publishes before the spin. */
export const commitmentOf = (serverSeed) => sha256Hex(serverSeed);
/** The HMAC message of block k: block 0 is exactly client_seed + ":" + spin_id; more blocks append ":" + k. */
export const message = (clientSeed, spinId, block = 0) => (block ? `${clientSeed}:${spinId}:${block}` : `${clientSeed}:${spinId}`);
/** The 8 big-endian 32-bit words of HMAC-SHA256(server_seed, message(block)). */
export async function blockWords(serverSeed, clientSeed, spinId, block = 0) {
  const key = await subtle().importKey('raw', utf8(serverSeed), {name: 'HMAC', hash: 'SHA-256'}, false, ['sign']);
  const mac = new DataView(await subtle().sign('HMAC', key, utf8(message(clientSeed, spinId, block))));
  return Array.from({length: 8}, (_, i) => mac.getUint32(i * 4, false));
}

/** Throws unless every weight is a whole number above 0 and every xp value is distinct. */
export function checkWeights(weights) {
  if (!Array.isArray(weights) || !weights.length) throw new Error('weights: a non-empty list');
  for (const r of weights) if (!r || !Number.isInteger(r.xp) || r.xp < 0 || !Number.isInteger(r.weight) || r.weight <= 0) throw new Error('weights: whole xp and weight above 0');
  if (new Set(weights.map((r) => r.xp)).size !== weights.length) throw new Error('weights: duplicate xp');
  return weights;
}

/**
 * The draw from a list of words, or null when the words run out (ask for another block). In order: the slice's bonus
 * XP by the weights, the coin (uniform over `coins`), the streak bonus draw by the weights. A word u maps to [0, n)
 * only when u < 2^32 - (2^32 mod n), so every value is equally likely; any other word is skipped.
 */
export function drawFromWords(words, {weights = WEIGHTS, coins}) {
  checkWeights(weights);
  if (!Array.isArray(coins) || !coins.length) throw new Error('coins: a non-empty list');
  let i = 0;
  const uniform = (n) => {
    const limit = TWO32 - (TWO32 % n);
    while (i < words.length) {
      const u = words[i++];
      if (u < limit) return u % n;
    }
    return null;
  };
  const total = weights.reduce((a, r) => a + r.weight, 0);
  const pick = () => {
    let r = uniform(total);
    if (r === null) return null;
    for (const row of weights) {
      if (r < row.weight) return row.xp;
      r -= row.weight;
    }
    return null;
  };
  const draw_xp = pick();
  if (draw_xp === null) return null;
  const coin_index = uniform(coins.length);
  if (coin_index === null) return null;
  const streak_draw_xp = pick();
  if (streak_draw_xp === null) return null;
  return {draw_xp, coin: coins[coin_index], coin_index, streak_draw_xp, words_used: i};
}

/** The outcome of one spin: {draw_xp, coin, coin_index, streak_draw_xp, words_used}. */
export async function outcome({serverSeed, clientSeed, spinId, coins, weights = WEIGHTS}) {
  const words = [];
  for (let k = 0; k < MAX_BLOCKS; k += 1) {
    words.push(...await blockWords(serverSeed, clientSeed, spinId, k));
    const r = drawFromWords(words, {weights, coins});
    if (r) return r;
  }
  throw new Error('no draw within the block limit');
}

/**
 * Checks one revealed spin. `fair` is daily_spin's `fair` block ({spin_id, commitment, server_seed, client_seed,
 * coins, draw_xp, streak_draw_xp}); `expect` optionally holds what the card saw before the spin ({commitment,
 * client_seed, wheel_before}) and what it landed on ({coin, draw_xp}). Returns {ok, checks: [{name, ok}], outcome}.
 */
export async function verify(fair, expect = {}, weights = WEIGHTS) {
  const checks = [];
  const add = (name, ok) => { checks.push({name, ok: !!ok}); return !!ok; };
  const f = fair && typeof fair === 'object' ? fair : {};
  const shaped = add('fields', SPIN_ID.test(f.spin_id || '') && SERVER_SEED.test(f.server_seed || '') && CLIENT_SEED.test(f.client_seed || '')
    && COMMITMENT.test(f.commitment || '') && Array.isArray(f.coins) && f.coins.length > 0);
  if (!shaped) return {ok: false, checks, outcome: null};
  add('commitment', (await commitmentOf(f.server_seed)) === f.commitment);
  if (expect.commitment !== undefined) add('commitment before the spin', expect.commitment === f.commitment);
  if (expect.client_seed !== undefined) add('client seed', expect.client_seed === f.client_seed);
  const out = await outcome({serverSeed: f.server_seed, clientSeed: f.client_seed, spinId: f.spin_id, coins: f.coins, weights});
  if (f.draw_xp !== undefined) add('draw', f.draw_xp === out.draw_xp);
  if (f.streak_draw_xp !== undefined && f.streak_draw_xp !== null) add('streak draw', f.streak_draw_xp === out.streak_draw_xp);
  if (expect.draw_xp !== undefined) add('landed xp', expect.draw_xp === out.draw_xp);
  if (expect.coin !== undefined) add('landed coin', expect.coin === out.coin);
  if (Array.isArray(expect.wheel_before)) add('wheel coins as shown before the spin', expect.wheel_before.map((w) => w && w.coin).join() === f.coins.join());
  return {ok: checks.every((c) => c.ok), checks, outcome: out};
}

/**
 * Checks a whole daily_spin result: its `fair` block, and that the slice it landed on carries the drawn coin and the
 * drawn XP. Returns verify's answer.
 */
export function verifySpin(result, expect = {}, weights = WEIGHTS) {
  const r = result && typeof result === 'object' ? result : {};
  const landed = Array.isArray(r.wheel) && Number.isInteger(r.slice) ? r.wheel[r.slice] : null;
  return verify(r.fair, {
    ...expect,
    ...(landed ? {coin: landed.coin, draw_xp: landed.xp} : {}),
    ...(Number.isInteger(r.draw_xp) && !landed ? {draw_xp: r.draw_xp} : {}),
  }, weights);
}
