// Dynamic (pari-mutuel) pool math, pure and integer-exact. One pot: the
// house seed plus every stake; the winning side splits it pro rata. All
// payouts are computed as floor(stake * pot / side) on integers — never via
// the float multiplier, whose only job is display.

// The house's seed for a Challenge, split by the opening line: the same
// dogOdds number the host steps through in fixed mode, read as odds-style
// weight — seedF : seedU = dogOdds : 1, so the Underdog's opening price is
// (dogOdds + 1)× total return, i.e. the dogOdds× profit the number has
// always meant. Both sides keep at least 1 Point so no side's pool can be
// empty (division-safe whatever the crowd does).
function splitSeed(totalSeed, dogOdds) {
  const seedU = Math.max(1, Math.round(totalSeed / (dogOdds + 1)));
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
// the pot, display multipliers, and (under a House bounty) what the house's
// ticket pays the Challenge winner on each outcome. payout(stake, side)
// is the integer-exact gross return for a ticket on a given side.
function poolMath(challenge, bounty) {
  const sides = sideTotals(challenge);
  const pot = sides[0] + sides[1];
  const seed = challenge.seed || [0, 0];
  const payout = (stake, sideIdx) => Math.floor(stake * pot / sides[sideIdx]);
  return {
    sides,
    pot,
    multipliers: [pot / sides[0], pot / sides[1]],
    bounties: bounty === 'House' ? [payout(seed[0], 0), payout(seed[1], 1)] : null,
    payout
  };
}

module.exports = { splitSeed, sideTotals, poolMath };
