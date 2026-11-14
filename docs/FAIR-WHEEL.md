# Fair wheel

The daily wheel's draw is commit-reveal: the server fixes its seed before your card picks its own, so neither side
alone chooses where the wheel lands, and anyone can check a spin afterwards with one command.

## Check a spin in one command

```sh
node packages/fair/verify.mjs packages/fair/examples/spin.json
```

Node 24, no install step, no network. It prints every check and ends with `MATCH` (exit code 0) or `NO MATCH`
(exit code 1). `examples/spin.json` holds one spin in the YEET server's answer format: what the card was shown before the
spin (`before_spin`: the wheel and `fair_next`), then the `daily_spin` result with its `fair` block.

To check a spin of your own, save the `daily_spin` result (the card's Verify disclosure shows the same values) and run:

```sh
node packages/fair/verify.mjs my-spin.json --commitment <commitment shown before the spin> --client-seed <your seed>
```

The cards with the daily wheel (home and check-in) also run the same check in the browser (WebCrypto) and shows the result under **Verify**: a tick and
"Match" when the revealed seeds give the coin and the XP the wheel landed on.

## The steps

1. **Commit.** When the card shows the wheel, the server creates the next spin: a random 32-byte `server_seed`
   (64 hex characters) and a `spin_id` (`s_` + 24 hex), and stores them before answering. The card receives only
   `fair_next = {spin_id, commitment}`, where `commitment = SHA-256(server_seed)` (hex of the SHA-256 of the seed's
   UTF-8 text, the same as `printf %s <server_seed> | sha256sum`).
2. **Client seed.** On the tap, the card makes its own random `client_seed` (16 bytes, 32 hex characters) and sends
   `daily_spin {spin_id, client_seed}`. The server refuses a seed for a spin it has not committed, or for a commitment
   that already took a seed: each commitment draws exactly one spin.
3. **Draw.** `HMAC-SHA256(key = server_seed, message = client_seed + ":" + spin_id)`, read as 8 big-endian 32-bit
   words. In order, the draw takes:
   - the bonus XP, by the published weights (below): a whole number in `[0, 100)`, then the row it falls in;
   - the coin, uniform over the committed coin list (`fair.coins`, the wheel's coins in the order shown);
   - the streak draw, by the weights again (paid only on a streak milestone: `streak_xp = 25 + streak draw`).

   A word `u` becomes a number in `[0, n)` as `u mod n` only when `u < 2^32 - (2^32 mod n)`; any other word is skipped
   and the next one is read, so every value is exactly equally likely (no modulo bias). If the 8 words run out, the
   next block is `HMAC-SHA256(server_seed, client_seed + ":" + spin_id + ":" + k)` for k = 1, 2, ...
4. **Reveal.** The `daily_spin` result carries `fair = {version, spin_id, commitment, server_seed, client_seed,
   client_seed_by, coins, draw_xp, streak_draw_xp}`. The landed slice (`wheel[slice]`) is the drawn coin with the drawn
   bonus XP; the XP won is `base_xp (5) + draw_xp`, plus the streak part on a milestone day.

`client_seed_by` is `server` only when an older card sent no seed: then the server picked the client seed after it
committed, and the check still shows the seed matches its commitment.

## The weights

Published in `contracts/yeet-tools.json` (`x-yeet-spin.bonus_xp`, `x-yeet-spin.bonus_weights`) and in
`packages/fair/fair.mjs` (`WEIGHTS`); a test keeps them equal.

| Bonus XP | 0 | 2 | 5 | 7 | 9 | 12 | 15 | 19 | 24 | 31 | 40 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| Weight (of 100) | 23 | 21 | 15 | 10 | 8 | 6 | 5 | 4 | 2 | 2 | 4 |

Mean bonus 7.52 XP. Every coin on the wheel has the same chance.

## Where it is

- `packages/fair/fair.mjs`: the check (`commitmentOf`, `outcome`, `verify`, `verifySpin`), browser and Node.
- `packages/fair/verify.mjs`: the command above. `packages/fair/test/`: vectors, an independent HMAC check, the
  rejection rule, the weights against the contract, a tampered reveal.
- The wheel card (`packages/widget/src/wheel-card.js`) inlines `fair.mjs` and shows the Verify disclosure.
- The lucky wheel (five coins, a trading offer) is a different draw and has no reveal.

*winning is not guaranteed.
