// Dynamic (pari-mutuel) pool math for display — a mirror of
// server/lib/pool.js (CommonJS there, ESM here; keep the two in step).
// The server's copy moves the money; this one only draws the tote, but it
// uses the same integer-exact ceil(stake * pot / side) so every number a
// player sees is the number the ledger will pay. Ceil, not floor
// (2026-12-09): winners are always made whole — at least +1 Point.

// The house's seed for a Challenge, split by the opening line:
// seedF : seedU = dogOdds : 1, both sides floored at 1 Point, the
// Underdog never above half (mirrors server/lib/pool.js exactly).
export function splitSeed(totalSeed, dogOdds) {
  const seedU = Math.max(1, Math.min(Math.floor(totalSeed / 2), Math.round(totalSeed / (dogOdds + 1))))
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
// display multipliers (stake-back included) and
// payout(stake, side) — the integer-exact gross return for a ticket.
// The house's own ticket is never paid (it burns; the winner's prize is
// the flat seed-sized Bounty, which the server carries on the challenge).
export function poolMath(challenge) {
  const sides = sideTotals(challenge)
  const pot = sides[0] + sides[1]
  const payout = (stake, sideIdx) => Math.ceil(stake * pot / sides[sideIdx])
  return {
    sides,
    pot,
    multipliers: [pot / sides[0], pot / sides[1]],
    payout
  }
}

// The opening beat (2026-12-13): for its first two seconds the open market
// shows the pot the cards promised (the seed alone, at the opening line),
// and then the Picks land on it as the first batch. The room watches the
// crowd's money move the line, instead of meeting a price that never
// matched the quote. Timed off the server's stamp of the reveal, so every
// screen plays it together and a reload mid-raise does not replay it.
export const OPENING_BEAT_MS = 2000

// Where the market is for display: 'ante' (dark, picks blind), 'opening'
// (the beat: seed only) or 'open' (the batched tote). `now` is the
// server's time (lib/clock).
export function marketStage(challenge, now) {
  if (challenge.phase === 'ante') return 'ante'
  const openedAt = challenge.raisingOpenedAt
  return openedAt && now < openedAt + OPENING_BEAT_MS ? 'opening' : 'open'
}
