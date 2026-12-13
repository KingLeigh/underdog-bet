/**
 * Challenge safety assessment: for a category configuration, estimate whether a
 * full challenge schedule is likely to exist for a given number of players.
 *
 * There is no absolute guarantee — identical skillset from every player break
 * any configuration — so verdicts are probabilistic, measured by running the
 * real feasibility check against random Skillsets. Timeouts count as
 * failures, which makes the meter conservative.
 */

import { rng, shuffle, checkFeasible, buildSlots } from './matchmakerSolver'

// Players with uniformly random self-skillset
export function randomReadyPlayers(categoryNames, numPlayers, rand) {
  const M = categoryNames.length
  return Array.from({ length: numPlayers }, (_, i) => {
    const perm = shuffle(Array.from({ length: M }, (_, k) => k + 1), rand)
    const skills = {}
    categoryNames.forEach((name, k) => { skills[name] = perm[k] })
    return { name: `P${i + 1}`, skills }
  })
}

/**
 * Verdict for one player count against a category config [{ name, count }].
 * Returns { verdict: 'safe' | 'risky' | 'unsafe', infeasible, ran } or null
 * when cancelled. Stops early once clearly unsafe; yields to the event loop
 * between batches so it can run during typing.
 */
export async function assessPlayerCount(cats, numPlayers, {
  trials = 50,
  timeLimitMs = 80,
  unsafeAt = 7, // infeasible count that proves "unsafe" (>= ~14%)
  safeAt = 1, // max infeasible count still called "safe" (<= 2%)
  seed = 1,
  yieldEvery = 5,
  isCancelled = () => false
} = {}) {
  const names = cats.map(c => c.name)
  const slots = buildSlots(cats)
  const rand = rng(seed)

  let infeasible = 0
  for (let t = 0; t < trials; t++) {
    if (isCancelled()) return null
    const players = randomReadyPlayers(names, numPlayers, rand)
    const ok = checkFeasible(players, names, slots, {
      selectN: numPlayers,
      requireCoverAll: false,
      timeLimitMs
    })
    if (!ok) {
      infeasible++
      if (infeasible >= unsafeAt) {
        return { verdict: 'unsafe', infeasible, ran: t + 1 }
      }
    }
    if ((t + 1) % yieldEvery === 0) {
      await new Promise(r => setTimeout(r))
    }
  }

  return {
    verdict: infeasible <= safeAt ? 'safe' : 'risky',
    infeasible,
    ran: trials
  }
}

// Stable seed per configuration + player count, so verdicts don't flicker
// between recomputes of the same config
export function configSeed(cats, numPlayers) {
  let h = numPlayers * 7919
  for (const c of cats) {
    for (const ch of c.name) h = (h * 31 + ch.charCodeAt(0)) >>> 0
    h = (h * 131 + c.count) >>> 0
  }
  return (h % 2147483646) + 1
}

// The Player counts worth a verdict for a config. Starts at 3: a 2-player
// schedule is impossible by construction (each player must appear once as
// favorite and once as underdog, and the same pair can never meet twice).
// Stops at the Challenge count: N Players play N Challenges.
export const MAX_METER_PLAYERS = 12
export function meterCounts(cats) {
  if (cats.length < 2) return []
  const totalChallenges = cats.reduce((sum, c) => sum + c.count, 0)
  const counts = []
  for (let n = 3; n <= Math.min(MAX_METER_PLAYERS, totalChallenges); n++) counts.push(n)
  return counts
}

/**
 * What the verdicts so far mean for setup. A game can be created once any
 * Player count is safe, and not before: a config with no safe count used to
 * be creatable, and the dead end ("No valid schedule exists") only showed
 * after everyone had joined and ranked their Skills, with a new game the
 * only way out. `blocked` is the settled refusal; while `checking` the
 * answer is simply not in yet.
 */
export function readSafety(counts, verdicts) {
  const safeCounts = counts.filter(n => verdicts[n] === 'safe')
  const checking = counts.some(n => !verdicts[n])
  return {
    safeCounts,
    checking,
    canCreate: safeCounts.length > 0,
    blocked: !checking && safeCounts.length === 0
  }
}

// [4, 5, 6, 8] -> "4–6, 8": the safe counts are usually one run, not always
export function formatCounts(counts) {
  const runs = []
  for (const n of counts) {
    const last = runs[runs.length - 1]
    if (last && n === last[1] + 1) last[1] = n
    else runs.push([n, n])
  }
  return runs.map(([a, b]) => (a === b ? `${a}` : `${a}–${b}`)).join(', ')
}
