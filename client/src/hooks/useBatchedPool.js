import { useEffect, useRef, useState } from 'react'
import { poolMath } from '../lib/pool'
import { netPrice } from '../lib/odds'
import { serverNow } from '../lib/clock'

// The batched tote: crowd numbers move only when the wall-clock bucket
// ticks, so a movement can never be pinned on whoever just tapped — the
// one genuinely new mechanism of Dynamic mode (see TODO.md, visibility).
// Buckets are floor(now / 4s) of the SERVER's clock (lib/clock), so every
// screen in the room ticks together whatever its own clock says. Your OWN stake is folded in live: your press shows
// to you immediately, and leaks nothing of anyone else's unbatched raises.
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

  // One snapshot of the bets per bucket: state arriving mid-bucket keeps
  // rendering from the frozen copy until the next tick.
  //
  // The reveal is its own snapshot. The picks are blind, so nothing is
  // batched while they come in; the moment the market opens the tote must
  // hold every pick. (Keyed on the bucket alone, the first frames of the
  // market were drawn from a copy up to 4 seconds old: a partial pot, a
  // wrong "to win" — and then the missing picks landed as a second lump
  // that was, on an everyone-in reveal, exactly the last Player to tap.)
  const open = challenge.phase !== 'ante'
  const snapRef = useRef(null)
  if (
    !snapRef.current ||
    snapRef.current.bucket !== bucket ||
    snapRef.current.challengeId !== challenge.id ||
    snapRef.current.open !== open
  ) {
    snapRef.current = {
      bucket,
      challengeId: challenge.id,
      open,
      bets: { ...(challenge.bets || {}) }
    }
  }

  const liveMine = playerId ? (challenge.bets || {})[playerId] : null
  const bets = liveMine
    ? { ...snapRef.current.bets, [playerId]: liveMine }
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
    prices: market.multipliers.map(netPrice),
    counts,
    payout: market.payout,
    myStake: liveMine ? liveMine.points : 0,
    myChoice: liveMine ? liveMine.choice : null
  }
}
