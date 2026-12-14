import { describe, it, expect } from 'vitest'
import { readyPlayers, scheduleStatus, scheduleProgress, sameSchedule, challengeCount } from './schedule'

const skills = { Trivia: 1, Cardio: 2 }
const row = (highId, lowId, extra = {}) =>
  ({ number: 1, category: 'Trivia', highId, lowId, highSkill: 1, lowSkill: 2, name: '', ...extra })

const game = (over = {}) => ({
  players: ['p1', 'p2', 'p3', 'p4'],
  playerSkillsets: { p1: skills, p2: skills, p3: skills },
  schedule: [row('p1', 'p2'), row('p2', 'p3'), row('p3', 'p1')],
  scheduleFor: ['p3', 'p1', 'p2'],
  ...over
})

describe('readyPlayers', () => {
  it('is the roster minus anyone without a Skillset, in roster order', () => {
    expect(readyPlayers(game())).toEqual(['p1', 'p2', 'p3'])
  })

  it('ignores a Skillset whose Player has left the roster', () => {
    expect(readyPlayers(game({ players: ['p2', 'p3'] }))).toEqual(['p2', 'p3'])
  })

  it('is empty before the game state arrives', () => {
    expect(readyPlayers(null)).toEqual([])
  })
})

describe('scheduleStatus', () => {
  it('is none until a schedule is saved', () => {
    expect(scheduleStatus(game({ schedule: null, scheduleFor: [] }))).toBe('none')
    expect(scheduleStatus(game({ schedule: [] }))).toBe('none')
    expect(scheduleStatus(null)).toBe('none')
  })

  it('is fresh when the schedule was saved for exactly the ready Players', () => {
    expect(scheduleStatus(game())).toBe('fresh')
  })

  it('goes stale when someone becomes ready after the save', () => {
    const g = game()
    g.playerSkillsets.p4 = skills
    expect(scheduleStatus(g)).toBe('stale')
  })

  it('goes stale when a scheduled Player is removed', () => {
    expect(scheduleStatus(game({ players: ['p1', 'p2', 'p4'] }))).toBe('stale')
  })

  it('is stale when a ready Player is in no Challenge', () => {
    expect(scheduleStatus(game({ schedule: [row('p1', 'p2')] }))).toBe('stale')
  })
})

describe('scheduleProgress', () => {
  it('counts played and skipped apart, and names the next Challenge', () => {
    const schedule = [
      row('p1', 'p2', { number: 1, played: true }),
      row('p2', 'p3', { number: 2, skipped: true }),
      row('p3', 'p1', { number: 3 }),
      row('p1', 'p3', { number: 4 })
    ]
    expect(scheduleProgress(schedule)).toEqual({ total: 4, played: 1, skipped: 1, nextNumber: 3 })
  })

  it('has no next Challenge once every one is resolved', () => {
    const schedule = [row('p1', 'p2', { played: true }), row('p2', 'p3', { skipped: true })]
    expect(scheduleProgress(schedule).nextNumber).toBe(null)
    expect(scheduleProgress(null)).toEqual({ total: 0, played: 0, skipped: 0, nextNumber: null })
  })
})

describe('sameSchedule', () => {
  const saved = [row('p1', 'p2'), row('p2', 'p3', { category: 'Cardio', name: 'Plank-off' })]

  it('matches the same pairings, Categories and names in the same order', () => {
    const onScreen = [row('p1', 'p2'), row('p2', 'p3', { category: 'Cardio', name: ' Plank-off ' })]
    expect(sameSchedule(saved, onScreen)).toBe(true)
  })

  it('tells a renamed, re-paired, re-ordered or shorter schedule apart', () => {
    expect(sameSchedule(saved, [saved[0], { ...saved[1], name: 'Wall sit' }])).toBe(false)
    expect(sameSchedule(saved, [row('p2', 'p1'), saved[1]])).toBe(false)
    expect(sameSchedule(saved, [saved[1], saved[0]])).toBe(false)
    expect(sameSchedule(saved, [saved[0]])).toBe(false)
  })

  it('is false when either side is missing', () => {
    expect(sameSchedule(null, saved)).toBe(false)
    expect(sameSchedule(saved, undefined)).toBe(false)
  })
})

describe('challengeCount', () => {
  const slots = (...flags) => flags.map((f, i) => ({ number: i + 1, ...f }))

  it('counts from the first Challenge', () => {
    expect(challengeCount(slots({}, {}, {}))).toEqual({ n: 1, of: 3 })
  })

  it('holds its number while a Challenge is live and once it is resolved', () => {
    expect(challengeCount(slots({ played: true }, {}, {}), 2)).toEqual({ n: 2, of: 3 })
    expect(challengeCount(slots({ played: true }, { played: true }, {}), 2)).toEqual({ n: 2, of: 3 })
  })

  it('drops an abandoned Challenge from the number and the total', () => {
    const list = slots({ played: true }, { skipped: true }, {}, {})
    expect(challengeCount(list)).toEqual({ n: 2, of: 3 })
    expect(challengeCount(list, 3)).toEqual({ n: 2, of: 3 })
  })

  it('never runs past the total when the last one is abandoned', () => {
    expect(challengeCount(slots({ played: true }, { skipped: true }))).toEqual({ n: 1, of: 1 })
  })
})
