// Dynamic (pari-mutuel) pool math for display — a mirror of
// server/lib/pool.js (CommonJS there, ESM here; keep the two in step).
// The server's copy moves the money; this one only draws the tote, but it
// uses the same integer-exact floor(stake * pot / side) so every number a
// player sees is the number the ledger will pay.

// The house's seed for a Challenge, split by the opening line:
// seedF : seedU = dogOdds : 1, both sides floored at 1 Point.
export function splitSeed(totalSeed, dogOdds) {
  const seedU = Math.max(1, Math.round(totalSeed / (dogOdds + 1)))
  const seedF = Math.max(1, totalSeed - seedU)
  return [seedF, seedU]
}

// Each side's pool: its seed plus the stakes on it
export function sideTotals(challenge) {
  const seed = challenge.seed || [0, 0]
  const sides = [seed[0], seed[1]]
  for (const bet of Object.values(challenge.bets || {})) {
    sides[bet.choice] += bet.points
  }
  return sides
}

// The whole market as the challenge stands: side pools, the pot, gross
// display multipliers (stake-back included), the House bounty pair, and
// payout(stake, side) — the integer-exact gross return for a ticket.
export function poolMath(challenge, bounty) {
  const sides = sideTotals(challenge)
  const pot = sides[0] + sides[1]
  const seed = challenge.seed || [0, 0]
  const payout = (stake, sideIdx) => Math.floor(stake * pot / sides[sideIdx])
  return {
    sides,
    pot,
    multipliers: [pot / sides[0], pot / sides[1]],
    bounties: bounty === 'House' ? [payout(seed[0], 0), payout(seed[1], 1)] : null,
    payout
  }
}
