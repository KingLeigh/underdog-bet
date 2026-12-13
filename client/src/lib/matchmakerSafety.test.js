// The safety meter's verdicts should match the measured feasibility law:
// two categories are never safe, four with spare slots are.

import { describe, test, expect } from 'vitest'
import {
  assessPlayerCount, configSeed, meterCounts, readSafety, formatCounts
} from './matchmakerSafety'

describe('assessPlayerCount', () => {
  test('two categories are unsafe', async () => {
    const cats = [{ name: 'A', count: 5 }, { name: 'B', count: 5 }]
    const res = await assessPlayerCount(cats, 8, { seed: configSeed(cats, 8) })
    expect(res.verdict).toBe('unsafe')
    expect(res.ran).toBeLessThan(50) // early-stopped once clearly unsafe
  })

  test('four categories with spare slots are safe', async () => {
    const cats = ['A', 'B', 'C', 'D'].map(name => ({ name, count: 3 }))
    const res = await assessPlayerCount(cats, 8, { seed: configSeed(cats, 8) })
    expect(res.verdict).toBe('safe')
  })

  test('cancellation returns null', async () => {
    const cats = [{ name: 'A', count: 4 }, { name: 'B', count: 4 }]
    const res = await assessPlayerCount(cats, 8, { isCancelled: () => true })
    expect(res).toBeNull()
  })

  test('configSeed is stable and config-sensitive', () => {
    const cats = [{ name: 'A', count: 2 }, { name: 'B', count: 2 }]
    expect(configSeed(cats, 6)).toBe(configSeed(cats, 6))
    expect(configSeed(cats, 6)).not.toBe(configSeed(cats, 7))
    expect(configSeed(cats, 6)).not.toBe(configSeed([{ name: 'A', count: 3 }, { name: 'B', count: 2 }], 6))
  })
})

// CREATE GAME waits on these: a config with no safe Player count used to be
// creatable, and only failed once everyone had joined and ranked.
describe('readSafety', () => {
  const assessAll = async (cats) => {
    const counts = meterCounts(cats)
    const verdicts = {}
    for (const n of counts) {
      verdicts[n] = (await assessPlayerCount(cats, n, { seed: configSeed(cats, n) })).verdict
    }
    return readSafety(counts, verdicts)
  }

  test('counts run from 3 to the Challenge count, capped at 12', () => {
    expect(meterCounts([{ name: 'A', count: 2 }, { name: 'B', count: 3 }])).toEqual([3, 4, 5])
    expect(meterCounts([{ name: 'A', count: 9 }, { name: 'B', count: 9 }]).at(-1)).toBe(12)
    expect(meterCounts([{ name: 'A', count: 1 }, { name: 'B', count: 1 }])).toEqual([])
    expect(meterCounts([{ name: 'A', count: 5 }])).toEqual([])
  })

  test('nothing can be created until a count is safe', () => {
    expect(readSafety([3, 4], {})).toMatchObject({ checking: true, canCreate: false, blocked: false })
    expect(readSafety([3, 4], { 3: 'risky' })).toMatchObject({ checking: true, canCreate: false, blocked: false })
    expect(readSafety([3, 4], { 3: 'risky', 4: 'unsafe' })).toMatchObject({ checking: false, canCreate: false, blocked: true })
  })

  test('one safe count is enough, even before the rest are in', () => {
    expect(readSafety([3, 4, 5], { 3: 'risky', 4: 'safe' })).toMatchObject({ checking: true, canCreate: true, blocked: false, safeCounts: [4] })
  })

  test('too few Challenges for any Player count is blocked', () => {
    expect(readSafety([], {})).toMatchObject({ checking: false, canCreate: false, blocked: true })
  })

  test('three Categories, one Challenge each, cannot be created', async () => {
    const res = await assessAll(['Speed', 'Luck', 'Trivia'].map(name => ({ name, count: 1 })))
    expect(res.blocked).toBe(true)
    expect(res.canCreate).toBe(false)
  })

  test('two Categories cannot be created however many Challenges', async () => {
    const res = await assessAll([{ name: 'Speed', count: 4 }, { name: 'Luck', count: 4 }])
    expect(res.blocked).toBe(true)
  })

  test('five Categories, two Challenges each, can', async () => {
    const res = await assessAll(['A', 'B', 'C', 'D', 'E'].map(name => ({ name, count: 2 })))
    expect(res.canCreate).toBe(true)
    expect(res.safeCounts).toContain(4)
  })

  test('safe counts read as runs', () => {
    expect(formatCounts([4, 5, 6, 7])).toBe('4–7')
    expect(formatCounts([6])).toBe('6')
    expect(formatCounts([3, 5, 6, 8])).toBe('3, 5–6, 8')
  })
})
