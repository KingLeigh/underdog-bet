import { useEffect, useRef, useState } from 'react'
import { poolMath, marketStage } from '../lib/pool'
import { netPrice, openingLine } from '../lib/odds'
import { serverNow } from '../lib/clock'

// The batched tote: crowd numbers move only when the wall-clock bucket
// ticks, so a movement can never be pinned on whoever just tapped — the
// one genuinely new mechanism of Dynamic mode (see TODO.md, visibility).
// Buckets are floor(now / 4s) of the SERVER's clock (lib/clock), so every
// screen in the room ticks together whatever its own clock says. Your OWN
// stake is folded in live: your press shows to you immediately, and leaks
// nothing of anyone else's unbatched raises.
// Pure presentation: the server broadcasts full state regardless, same
// stance as fixed mode's hidden contestant amounts.

const BUCKET_MS = 4000

export default function useBatchedPool(challenge, playerId) {
  const [bucket, setBucket] = useState(() => Math.floor(serverNow() / BUCKET_MS))
  useEffect(() => {
    const tick = setInterval(
      () => setBucket(Math.floor(serverNow() / BUCKET_MS)),
      250
    )
    return () => clearInterval(tick)
  }, [])

  // The opening beat: the reveal first shows the seed alone, at the line
  // the cards quoted, and the Picks land two seconds later as the first
  // batch (lib/pool, marketStage). Read fresh on every render; the timer
  // only makes sure a render happens when the beat ends.
  const stage = marketStage(challenge, serverNow())
  const [, setBeatOver] = useState(0)
  useEffect(() => {
    if (stage !== 'opening') return
    const poll = setInterval(() => {
      if (marketStage(challenge, serverNow()) !== 'opening') setBeatOver(n => n + 1)
    }, 100)
    return () => clearInterval(poll)
  }, [stage, challenge.id, challenge.raisingOpenedAt])

  // One snapshot of the bets per bucket: state arriving mid-bucket keeps
  // rendering from the frozen copy until the next tick.
  //
  // The reveal is its own snapshot. The picks are blind, so nothing is
  // batched while they come in; the moment the market opens the tote must
  // hold every pick. (Keyed on the bucket alone, the first frames of the
  // market would draw a pre-reveal copy up to 4 seconds old.) So is the
  // end of the opening beat: that snapshot is the batch the Picks land in.
  const snapRef = useRef(null)
  if (
    !snapRef.current ||
    snapRef.current.bucket !== bucket ||
    snapRef.current.challengeId !== challenge.id ||
    snapRef.current.stage !== stage
  ) {
    snapRef.current = {
      bucket,
      challengeId: challenge.id,
      stage,
      bets: { ...(challenge.bets || {}) }
    }
  }

  // During the opening beat nobody's money is on the tote, not even your
  // own: every screen in the room shows the same seed-only pot.
  const opening = stage === 'opening'
  const liveMine = playerId ? (challenge.bets || {})[playerId] : null
  const bets = opening ? {}
    : liveMine ? { ...snapRef.current.bets, [playerId]: liveMine }
    : snapRef.current.bets

  const market = poolMath({ ...challenge, bets })
  // Headcounts per side: disclosed by design once raising opens (every
  // ante is the same Free Bet, so the totals give them away anyway)
  const counts = [0, 0]
  for (const bet of Object.values(bets)) counts[bet.choice]++

  return {
    sides: market.sides,
    pot: market.pot,
    // Display prices are net profit multipliers, 1dp (the app-wide
    // convention); the payout function below stays integer-exact gross.
    // The beat quotes the clean opening line, as the cards did (the
    // integer seed split would round 3x into 3.2x).
    prices: opening ? openingLine(challenge.odds) : market.multipliers.map(netPrice),
    opening,
    counts,
    payout: market.payout,
    myStake: liveMine ? liveMine.points : 0,
    myChoice: liveMine ? liveMine.choice : null
  }
}
