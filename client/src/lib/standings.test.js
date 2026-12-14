import { describe, it, expect } from 'vitest'
import { earlierPositions, orderStandings, positionsBefore } from './standings'

const st = (challengeWins, betWins, totalBet) =>
  ({ challengeWins, challengeLosses: 0, betWins, betLosses: 0, totalBet })

const order = (sorted) => sorted.map(p => `${p.id}:${p.position}`).join(' ')

describe('orderStandings', () => {
  it('orders by points', () => {
    const sorted = orderStandings(
      [{ id: 'a', name: 'A', points: 90 }, { id: 'b', name: 'B', points: 120 }],
      {}
    )
    expect(order(sorted)).toBe('b:1 a:2')
  })

  it('breaks a points tie by challenges won, then bets won, then total bet', () => {
    const players = ['a', 'b', 'c', 'd'].map(id => ({ id, name: id, points: 100 }))
    const stats = {
      a: st(1, 2, 50),
      b: st(2, 0, 10), // most challenges won
      c: st(1, 3, 10), // same challenges as a, more bets won
      d: st(1, 2, 80) // same as a, more bet
    }
    expect(order(orderStandings(players, stats))).toBe('b:1 c:2 d:3 a:4')
    expect(orderStandings(players, stats).filter(p => p.leader).map(p => p.id)).toEqual(['b'])
  })

  it('shares a position only when everything is level, listing by name', () => {
    const players = [
      { id: 'z', name: 'Zed', points: 100 },
      { id: 'y', name: 'Amy', points: 100 },
      { id: 'x', name: 'Max', points: 80 }
    ]
    expect(order(orderStandings(players, {}))).toBe('y:1 z:1 x:3')
    // a shared lead is nobody's trophy
    expect(orderStandings(players, {}).filter(p => p.leader)).toEqual([])
  })

  it('a leader out on their own holds the trophy, however crowded second place is', () => {
    const players = [
      { id: 'a', name: 'A', points: 150 },
      { id: 'b', name: 'B', points: 100 },
      { id: 'c', name: 'C', points: 100 }
    ]
    const sorted = orderStandings(players, {})
    expect(order(sorted)).toBe('a:1 b:2 c:2')
    expect(sorted.filter(p => p.leader).map(p => p.id)).toEqual(['a'])
  })

  it('a Player with no stats yet is level with one whose stats are all nought', () => {
    const players = [{ id: 'a', name: 'A', points: 100 }, { id: 'b', name: 'B', points: 100 }]
    expect(order(orderStandings(players, { a: st(0, 0, 0) }))).toBe('a:1 b:1')
    expect(order(orderStandings(players, undefined))).toBe('a:1 b:1')
  })
})

describe('positionsBefore', () => {
  it('takes the round back out of points and every tiebreak stat', () => {
    // Before: a and b level on 100 points, b ahead on challenges won (1 vs 0).
    // Challenge: a beats c, collecting a 20 bounty and nothing else; b lost a
    // 20 bet. After: a 120, b 80.
    const players = [
      { id: 'a', name: 'A', points: 120 },
      { id: 'b', name: 'B', points: 80 },
      { id: 'c', name: 'C', points: 100 }
    ]
    const stats = { a: st(1, 0, 0), b: st(1, 0, 20), c: st(0, 0, 0) }
    const result = {
      winnerPlayerId: 'a',
      bountyAmount: 20,
      results: [{ playerId: 'b', points: 20, correct: false, pointsChange: '-20' }]
    }
    const before = positionsBefore(players, stats, result)
    // b: 100 pts, 1 challenge win; a: 100 pts, 0 wins; c: 100, 0 wins, 0 bet
    expect(before.get('b')).toBe(1)
    expect(before.get('a')).toBe(2)
    expect(before.get('c')).toBe(2)
  })
})

describe('earlierPositions', () => {
  it('has nothing to compare against after the first Challenge of the night', () => {
    // Everyone began level on 110. a beat b for a 30 bounty; c won a 10 bet
    // and gained 24; d lost 10. Against the all-level start, c (who gained)
    // would read as "down one place": there are no moves to draw.
    const players = [
      { id: 'a', name: 'A', points: 140 },
      { id: 'b', name: 'B', points: 110 },
      { id: 'c', name: 'C', points: 134 },
      { id: 'd', name: 'D', points: 100 }
    ]
    const stats = { a: st(1, 0, 0), b: st(0, 0, 0), c: st(0, 1, 10), d: st(0, 0, 10) }
    const result = {
      winnerPlayerId: 'a',
      bountyAmount: 30,
      results: [
        { playerId: 'c', points: 10, correct: true, pointsChange: '24' },
        { playerId: 'd', points: 10, correct: false, pointsChange: '-10' }
      ]
    }
    expect(earlierPositions(players, stats, result)).toBe(null)
  })

  it('gives the earlier positions once the field has spread out', () => {
    const players = [
      { id: 'a', name: 'A', points: 120 },
      { id: 'b', name: 'B', points: 80 },
      { id: 'c', name: 'C', points: 100 }
    ]
    const stats = { a: st(1, 0, 0), b: st(1, 0, 20), c: st(0, 0, 0) }
    const result = {
      winnerPlayerId: 'a',
      bountyAmount: 20,
      results: [{ playerId: 'b', points: 20, correct: false, pointsChange: '-20' }]
    }
    expect(earlierPositions(players, stats, result).get('b')).toBe(1)
  })
})
