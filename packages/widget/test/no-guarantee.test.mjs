// Every card that talks about winning (the welcome card with XP, home, the wheels, the boards, the win code) carries
// the footnote "*winning is not guaranteed." in small type; a card about a trade's numbers does not.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {fixture, flush, mount} from './fake-host.mjs';

const LINE = '*winning is not guaranteed.';

for (const [view, name] of [['overview', 'overview'], ['home', 'home'], ['wheel', 'wheel'], ['lucky', 'lucky'], ['leaderboard', 'leaderboard'], ['referral', 'referral']]) {
  test(`${view}: the footnote about winning is on the card, in small type`, async () => {
    const card = await mount(view, {initial: fixture(name).result});
    try {
      await flush();
      const lines = card.$$('[data-role=no-guarantee]');
      assert.ok(lines.length >= 1, 'the footnote is there');
      for (const p of lines) { assert.equal(p.textContent, LINE); assert.ok(p.classList.contains('fine'), 'small type'); }
    } finally { await card.close(); }
  });
}

test('a basket carries no footnote about winning: it is about the numbers of one trade', async () => {
  const card = await mount('basket', {initial: fixture('basket').result});
  try {
    await flush();
    assert.equal(card.$$('[data-role=no-guarantee]').length, 0);
  } finally { await card.close(); }
});
