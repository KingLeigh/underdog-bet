import { describe, it, expect } from 'vitest'
import { splitSeed, sideTotals, poolMath, marketStage, OPENING_BEAT_MS } from './pool'

// These fixtures pin the client mirror to server/test/pool.test.js: the
// numbers a player sees must be the numbers the ledger pays.

describe('splitSeed', () => {
  it('splits the spec seed: 40 at 4x -> 32/8', () => {
    expect(splitSeed(40, 4)).toEqual([32, 8])
  })
  it('splits evens down the middle: 40 at 1x -> 20/20', () => {
    expect(splitSeed(40, 1)).toEqual([20, 20])
    expect(splitSeed(15, 1)).toEqual([8, 7])
  })
  it('floors both sides at 1 Point', () => {
    expect(splitSeed(3, 10)).toEqual([2, 1])
  })
})

describe('poolMath', () => {
  // The spec's 7v1 market: 8 players, seed 32/8, everyone antes 10 on the
  // favorite except the dog's forced self-ante.
  const bets = {}
  for (let i = 1; i <= 7; i++) bets[`p${i}`] = { choice: 0, points: 10 }
  bets.p8 = { choice: 1, points: 10 }
  const challenge = { seed: [32, 8], bets }

  it('reproduces the worked 7v1 fixture', () => {
    const m = poolMath(challenge)
    expect(m.sides).toEqual([102, 18])
    expect(m.pot).toBe(120)
    // Payouts round UP: winners are always made whole
    expect(m.payout(10, 0)).toBe(12)
    expect(m.payout(10, 1)).toBe(67)
  })

  it('totals sides from seed plus stakes', () => {
    expect(sideTotals(challenge)).toEqual([102, 18])
  })
})

describe('marketStage', () => {
  const t = 1_000_000
  it('is dark while the picks are blind', () => {
    expect(marketStage({ phase: 'ante', raisingOpenedAt: null }, t)).toBe('ante')
  })
  it('holds the opening beat from the reveal, then opens', () => {
    const c = { phase: 'raising', raisingOpenedAt: t }
    expect(marketStage(c, t)).toBe('opening')
    expect(marketStage(c, t + OPENING_BEAT_MS - 1)).toBe('opening')
    expect(marketStage(c, t + OPENING_BEAT_MS)).toBe('open')
  })
  it('never replays the beat: later phases and unstamped games are open', () => {
    expect(marketStage({ phase: 'locking', raisingOpenedAt: t }, t + 20000)).toBe('open')
    expect(marketStage({ phase: 'raising' }, t)).toBe('open')
  })
})
