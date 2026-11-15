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

test('a basket carries the footnote too, last on the card, at rest and in Preview', async () => {
  for (const step of [null, 'preview']) {
    const card = await mount('basket', {step, initial: fixture('basket').result});
    try {
      await flush();
      const lines = card.$$('[data-role=no-guarantee]');
      assert.equal(lines.length, 1, String(step));
      assert.equal(lines[0].textContent, LINE);
      assert.equal(card.$('.yc.basket').lastElementChild, lines[0], 'at the bottom');
    } finally { await card.close(); }
  }
});
