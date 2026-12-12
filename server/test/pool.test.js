// The pari-mutuel pool math (lib/pool.js): seed splits, side totals, and
// the integer-exact market. Fixtures come straight from the design spec's
// worked numbers (TODO.md's Dynamic bullet).

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { splitSeed, sideTotals, poolMath } = require('../lib/pool');

test('the seed splits by the opening line, favorite-heavy', () => {
  // 8 players × House Bet 5 at a 4× line: the spec's 32/8
  assert.deepEqual(splitSeed(40, 4), [32, 8]);
  // 8 players × House Bet 10 at 4×: the spec's 64/16
  assert.deepEqual(splitSeed(80, 4), [64, 16]);
  // An even line splits evenly
  assert.deepEqual(splitSeed(40, 1), [20, 20]);
  // An even line on an odd total: the spare Point goes to the Favorite
  assert.deepEqual(splitSeed(15, 1), [8, 7]);
  // Non-integer shares round, and the two sides always sum to the seed
  assert.deepEqual(splitSeed(40, 2.5), [29, 11]);
  assert.deepEqual(splitSeed(40, 1.5), [24, 16]);
});

test('neither side of the seed can be empty', () => {
  // 3 players × House Bet 1 at a 10× line: round(3/11) = 0 would make an
  // empty Underdog pool (division by zero if nobody backs the dog)
  assert.deepEqual(splitSeed(3, 10), [2, 1]);
  const [f, u] = splitSeed(2, 10);
  assert.ok(f >= 1 && u >= 1, 'even a 2-Point seed covers both sides');
});

test('the seed never exceeds its total, except where two sides cannot fit', () => {
  // From 2 Points up, whatever the line, the sides are whole, non-empty
  // and sum to exactly the total: the 1-Point floor costs nothing
  const lines = [1, 1.33, 1.5, 2, 2.5, 4, 7.25, 10];
  for (let total = 2; total <= 200; total++) {
    for (const dogOdds of lines) {
      const [f, u] = splitSeed(total, dogOdds);
      assert.ok(Number.isInteger(f) && Number.isInteger(u), `${total} at ${dogOdds}x splits into whole Points`);
      assert.ok(f >= 1 && u >= 1, `${total} at ${dogOdds}x leaves no side empty`);
      assert.ok(u <= f, `${total} at ${dogOdds}x never seeds the Underdog above the Favorite`);
      assert.equal(f + u, total, `${total} at ${dogOdds}x sums to the total`);
    }
  }
  // Below 2 the floor wins: two non-empty sides need 2 Points, so the seed
  // is 2 from a smaller total. Unreachable in play (House Bet >= 1, two
  // Players to start), and the safe way to be wrong: no empty pool.
  for (const dogOdds of lines) {
    assert.deepEqual(splitSeed(1, dogOdds), [1, 1]);
    assert.deepEqual(splitSeed(0, dogOdds), [1, 1]);
  }
});

test('side totals are seed plus stakes', () => {
  const challenge = {
    seed: [32, 8],
    bets: {
      a: { choice: 0, points: 10 },
      b: { choice: 0, points: 25 },
      c: { choice: 1, points: 10 }
    }
  };
  assert.deepEqual(sideTotals(challenge), [67, 18]);
});

test('the spec fixture: 7-vs-1 antes at seed 32/8', () => {
  // 8 players ante 10; 7 on the favorite, the dog contestant on themselves
  const bets = {};
  for (let i = 0; i < 7; i++) bets[`f${i}`] = { choice: 0, points: 10 };
  bets.dog = { choice: 1, points: 10 };
  const market = poolMath({ seed: [32, 8], bets });

  assert.deepEqual(market.sides, [102, 18]);
  assert.equal(market.pot, 120);
  // Payouts round UP (winners made whole): a favorite backer's 10 returns
  // 12 (+2); the dog's self-ante returns 67 (+57)
  assert.equal(market.payout(10, 0), 12);
  assert.equal(market.payout(10, 1), 67);
  // Display multipliers are the same ratios, as floats
  assert.ok(Math.abs(market.multipliers[0] - 120 / 102) < 1e-12);
  assert.ok(Math.abs(market.multipliers[1] - 120 / 18) < 1e-12);
});

test('an empty market is just the seed', () => {
  const market = poolMath({ seed: [32, 8], bets: {} });
  assert.equal(market.pot, 40);
});
