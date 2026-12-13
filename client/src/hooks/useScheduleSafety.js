import { useEffect, useState } from 'react'
import { assessPlayerCount, configSeed, meterCounts, readSafety } from '../lib/matchmakerSafety'

// Schedule safety for a Category config [{ name, count }]: a verdict per
// Player count, computed by quietly running the real feasibility check
// against random Skillsets, and what those verdicts mean for setup. The
// setup form owns this (it decides whether CREATE GAME is live) and hands
// it to the meter to draw.
export default function useScheduleSafety(cats) {
  // Verdicts are kept with the config they belong to, so a config that has
  // just changed never reads the last one's answers
  const [assessed, setAssessed] = useState({ key: null, verdicts: {} })
  const configKey = JSON.stringify(cats)

  useEffect(() => {
    let cancelled = false
    const counts = meterCounts(cats)
    if (counts.length === 0) return undefined

    // Debounce typing, then assess each player count in turn
    const timer = setTimeout(async () => {
      for (const n of counts) {
        const res = await assessPlayerCount(cats, n, {
          seed: configSeed(cats, n),
          isCancelled: () => cancelled
        })
        if (cancelled || !res) return
        setAssessed(prev => ({
          key: configKey,
          verdicts: { ...(prev.key === configKey ? prev.verdicts : {}), [n]: res.verdict }
        }))
      }
    }, 400)

    return () => { cancelled = true; clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [configKey])

  const counts = meterCounts(cats)
  const verdicts = assessed.key === configKey ? assessed.verdicts : {}
  return { counts, verdicts, ...readSafety(counts, verdicts) }
}
