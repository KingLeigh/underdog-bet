import { useEffect, useState } from 'react'
import { serverNow, onClockSync } from '../lib/clock'

// Countdown against a server deadline, re-rendering while it runs. Both
// modes' clocks are this: the pick clock, the raising clock and the bet
// lock are all "a timestamp in game state", and "expired" is derived from
// it — no server round trip, no timer to rehydrate.
//
// Time is the SERVER's (lib/clock): a phone with a wrong clock counts down
// with the room. And it is read fresh on every render — a `now` kept in
// state sat frozen from mount until the first tick, so a countdown that
// started later opened on a stale number ("90s" on a 30-second clock).
export default function useDeadline(at) {
  const [, setTick] = useState(0)
  const [synced, setSynced] = useState(0)
  useEffect(() => onClockSync(() => setSynced(n => n + 1)), [])
  useEffect(() => {
    if (!at || serverNow() >= at + 1000) return
    const tick = setInterval(() => {
      setTick(n => n + 1)
      if (serverNow() >= at + 1000) clearInterval(tick)
    }, 250)
    return () => clearInterval(tick)
  }, [at, synced])
  const now = serverNow()
  const expired = !!at && now >= at
  return {
    expired,
    secondsLeft: at && !expired ? Math.max(0, Math.ceil((at - now) / 1000)) : null
  }
}
