// Dynamic (pari-mutuel) pool math, pure and integer-exact. One pot: the
// house seed plus every stake; the winning side splits it pro rata. All
// payouts are computed as ceil(stake * pot / side) on integers — never via
// the float multiplier, whose only job is display. Ceil, not floor
// (decided 2026-12-09): winners are always made whole — the pot strictly
// exceeds the winning side (the losing side holds seed), so every winner
// nets at least +1 Point even on the heaviest favorite. The house eats
// the rounding as up-to-a-Point-per-winner inflation.

// The house's seed for a Challenge, split by the opening line: the same
// dogOdds number the host steps through in fixed mode, read as odds-style
// weight — seedF : seedU = dogOdds : 1, so the Underdog's opening price is
// (dogOdds + 1)× total return, i.e. the dogOdds× profit the number has
// always meant. Both sides keep at least 1 Point so no side's pool can be
// empty (division-safe whatever the crowd does), and the Underdog never
// opens with more than half — on an even line with an odd total the
// rounding used to hand the side labelled Favorite the smaller seed.
//
// The two sides sum to totalSeed exactly whenever totalSeed >= 2. Below
// that the 1-Point floor wins, because two non-empty sides cannot fit in
// fewer than 2 Points: splitSeed(1, d) and splitSeed(0, d) both return
// [1, 1], a seed of 2 from a smaller total. That is deliberate (an empty
// side divides by zero; a Point of extra seed does not) and out of reach
// in play: the total is House Bet × Players, createGame holds the House
// Bet to 1-20, and a game needs 2 ready Players to start. The client's
// copy (client/src/lib/pool.js) mirrors this exactly; change both or
// neither.
function splitSeed(totalSeed, dogOdds) {
  const seedU = Math.max(1, Math.min(Math.floor(totalSeed / 2), Math.round(totalSeed / (dogOdds + 1))));
  const seedF = Math.max(1, totalSeed - seedU);
  return [seedF, seedU];
}

// Each side's pool: its seed plus the stakes on it
function sideTotals(challenge) {
  const seed = challenge.seed || [0, 0];
  const sides = [seed[0], seed[1]];
  for (const bet of Object.values(challenge.bets || {})) {
    sides[bet.choice] += bet.points;
  }
  return sides;
}

// The whole market, computed from the challenge as it stands: side pools,
// the pot and display multipliers. payout(stake, side) is the integer-exact
// gross return for a ticket on a given side. The house's own ticket is
// never paid (it burns; the Challenge winner's prize is the flat
// seed-sized Bounty, handled outside the pool).
function poolMath(challenge) {
  const sides = sideTotals(challenge);
  const pot = sides[0] + sides[1];
  const payout = (stake, sideIdx) => Math.ceil(stake * pot / sides[sideIdx]);
  return {
    sides,
    pot,
    multipliers: [pot / sides[0], pot / sides[1]],
    payout
  };
}

module.exports = { splitSeed, sideTotals, poolMath };
