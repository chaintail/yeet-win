// The leaderboard card: boards by XP, biggest winner in USD, biggest percent win on one SKEET, biggest loser, most yeeted
// coins; today and 7 days (XP also all time). Tabs ask the server; the measure under the rows is the server's sentence.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount} from './fake-host.mjs';

const tab = (card, k) => card.$(`.tabs button[data-tab="${k}"]`);
const pressed = (card) => card.$$('.tabs button[aria-pressed=true]').map((b) => b.dataset.tab);
const rows = (card) => card.$$('ol.lb li:not(.me)').map((li) => [li.querySelector('.rk').textContent, li.querySelector('.hn').textContent, li.querySelector('.xp').textContent]);

for (const bridge of ['apps', 'openai']) {
  test(`${bridge}: tabs for the five boards and the windows; a tab asks the server for that board and shows it in place`, async () => {
    const card = await mount('leaderboard', {bridge, initial: fixture('leaderboard').result, tools: {yeet_leaderboard: (a) => fixture(a.board === 'winners' ? 'leaderboard-winners' : a.board === 'best_trade' ? 'leaderboard-best' : 'leaderboard-coins').result}});
    try {
      assert.deepEqual(card.$$('.tabs').map((t) => [...t.querySelectorAll('button')].map((b) => b.textContent)), [['XP', 'Winners', 'Best %', 'Losers', 'Coins'], ['Today', '7 days', 'All time']]);
      assert.deepEqual(pressed(card), ['xp', 'all'], 'an answer without board and window is the all-time XP board');
      await card.click(tab(card, 'winners'));
      assert.deepEqual(card.calls.at(-1), {name: 'yeet_leaderboard', args: {board: 'winners', window: 'today'}}, 'XP all time has no winners board: today');
      assert.deepEqual(pressed(card), ['winners', 'today']);
      assert.equal(card.$$('.tabs')[1].querySelectorAll('button').length, 2, 'no All time off the XP board');
      assert.deepEqual(rows(card), [['1', 'moonmaxi', '+$412.50'], ['2', 'pengu_pat', '+$96.10'], ['3', 'Lucky Otter 42', '+$18.40'], ['4', 'bome_bro', '+$3.05']]);
      assert.equal(card.$('.yc-h .meta').textContent, 'USDC made');
      assert.deepEqual([card.$('li.me .rk').textContent, card.$('li.me .xp').textContent], ['3', '+$18.40']);
      assert.match(card.$('[data-role=measure]').textContent, /^USDC made on SKEETs today \(UTC\): USDC received minus the average YEET cost of the coins sold\./);
      await card.click(tab(card, '7d'));
      assert.deepEqual(card.calls.at(-1).args, {board: 'winners', window: '7d'});
      await card.click(tab(card, 'best_trade'));
      assert.deepEqual(rows(card), [['1', 'skeetqueen PENGU', '+212%'], ['2', 'moonmaxi WIF', '+64%'], ['3', 'wifhat.sol BOME', '+8.2%']]);
      assert.equal(card.$('li.me .hn').textContent, 'you · not ranked yet');
      assert.equal(card.$$('#root > .yc:not(.outgoing)').length, 1, 'one card');
    } finally { await card.close(); }
  });
}

test('losers show their loss in red with a minus; the coins board shows each coin, its USDC and how many people', async () => {
  let card = await mount('leaderboard', {bridge: 'openai', initial: fixture('leaderboard-losers').result});
  try {
    assert.deepEqual(rows(card), [['1', 'bome_bro', '−$88.20'], ['2', 'Lucky Otter 42', '−$12.75']]);
    assert.ok(card.$('ol.lb li .xp').classList.contains('dn'));
    assert.deepEqual(pressed(card), ['losers', '7d']);
  } finally { await card.close(); }
  card = await mount('leaderboard', {bridge: 'openai', initial: fixture('leaderboard-coins').result});
  try {
    assert.deepEqual(rows(card), [['1', 'WIF 31 people', '$1,840.00'], ['2', 'PENGU 12 people', '$920.50'], ['3', 'BOME 1 person', '$75.00']]);
    assert.equal(card.$('li.me'), null, 'no place of your own on the coins board');
    assert.ok(card.$('ol.lb li .av .cv'), 'the coin’s own logo');
  } finally { await card.close(); }
});

test('an empty board reads well: one line that says how to get on it, your own row, the measure', async () => {
  const card = await mount('leaderboard', {bridge: 'openai', initial: fixture('leaderboard-empty').result});
  try {
    assert.equal(card.$('[data-role=empty]').textContent, 'No winning SKEET in this window yet. The first one takes the top spot.');
    assert.equal(rows(card).length, 0); assert.equal(card.$('li.me .hn').textContent, 'you · not ranked yet');
    assert.ok(card.$('[data-role=measure]'));
  } finally { await card.close(); }
});

test('a board that fails to load keeps the one on screen and says so; without a host the card has no tabs', async () => {
  const card = await mount('leaderboard', {bridge: 'openai', initial: fixture('leaderboard').result, tools: {}});
  try {
    await card.click(tab(card, 'losers')); await flush();
    assert.deepEqual(pressed(card), ['xp', 'all']); assert.match(card.text(), /That board couldn’t load\. Try again in a minute\./);
    assert.equal(card.$('ol.lb .xp').textContent, '4,820');
  } finally { await card.close(); }
  const alone = await mount('leaderboard', {bridge: 'apps', initial: fixture('leaderboard').result, serverTools: false});
  try { assert.equal(alone.$('.tabs'), null); } finally { await alone.close(); }
});
