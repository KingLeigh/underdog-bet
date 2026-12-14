import { describe, it, expect } from 'vitest'
import { SCREENS, screenName, showsStandings, showsCount } from './screens'

// Which screen a game state puts on the stage. These are the app's own
// rules of the night ("the fight has the stage to itself", "the last result
// keeps the podium's secret"), stated as rules: a row of the SCREENS table
// can change without touching this file, as long as the rule still holds.

const playing = (rest) => ({ status: 'playing', challenge: null, dynamic: false, inProgress: false, openCount: 3, ...rest })

describe('screenName', () => {
  it('the lobby and the podium win over anything else in the state', () => {
    const live = { phase: 'betting' }
    expect(screenName(playing({ status: 'waiting', challenge: live, inProgress: true }))).toBe('Lobby')
    expect(screenName(playing({ status: 'finished', challenge: live, openCount: 0 }))).toBe('Podium')
  })

  it('between Challenges: the next one, or the drum roll once none are left', () => {
    expect(screenName(playing({ openCount: 1 }))).toBe('Next Challenge')
    expect(screenName(playing({ openCount: 0 }))).toBe('Drum Roll')
  })

  it('a Challenge runs Verses, then its mode’s betting, then the fight, then the Result', () => {
    const walk = (dynamic, phases) => phases.map(([phase, inProgress]) =>
      screenName(playing({ challenge: { phase }, dynamic, inProgress: !!inProgress })))
    expect(walk(false, [['verses'], ['betting'], ['locking'], ['locking', true], ['resolved']]))
      .toEqual(['Verses', 'Betting', 'Betting', 'Playing', 'Result'])
    expect(walk(true, [['verses'], ['ante'], ['raising'], ['locking'], ['locking', true], ['resolved']]))
      .toEqual(['Verses', 'Pick', 'Raise', 'Raise', 'Playing', 'Result'])
  })

  it('a lock clock that has run out never takes the stage from Verses or the Result', () => {
    // inProgress is the client's clock; a stale deadline left on a Challenge
    // must not put "Playing" over an introduction or a winner
    for (const dynamic of [false, true]) {
      expect(screenName(playing({ challenge: { phase: 'verses' }, dynamic, inProgress: true }))).toBe('Verses')
      expect(screenName(playing({ challenge: { phase: 'resolved' }, dynamic, inProgress: true }))).toBe('Result')
    }
  })

  it('the night’s final result is its own screen', () => {
    expect(screenName(playing({ challenge: { phase: 'resolved' }, openCount: 0 }))).toBe('Last Result')
  })

  it('never names a screen the table does not have', () => {
    const phases = [null, 'verses', 'betting', 'ante', 'raising', 'locking', 'resolved']
    for (const status of ['waiting', 'playing', 'finished']) {
      for (const phase of phases) {
        for (const dynamic of [false, true]) {
          for (const inProgress of [false, true]) {
            for (const openCount of [0, 1]) {
              const name = screenName({ status, challenge: phase && { phase }, dynamic, inProgress, openCount })
              expect(SCREENS[name], `${status}/${phase}/${dynamic}/${inProgress}/${openCount} -> ${name}`).toBeTruthy()
            }
          }
        }
      }
    }
  })
})

describe('what the frame shows around a screen', () => {
  it('every screen has a rule for the leaderboard and for the count, from the known set', () => {
    for (const [name, row] of Object.entries(SCREENS)) {
      expect(['all', 'phone', 'none'], name).toContain(row.standings)
      expect(['all', 'staff', 'none'], name).toContain(row.count)
    }
  })

  it('reads each leaderboard rule the same way for every screen', () => {
    for (const [name, { standings }] of Object.entries(SCREENS)) {
      expect(showsStandings(name, false), `${name} on a phone`).toBe(standings !== 'none')
      expect(showsStandings(name, true), `${name} on the TV`).toBe(standings === 'all')
    }
  })

  it('reads each count rule the same way for every screen', () => {
    for (const [name, { count }] of Object.entries(SCREENS)) {
      expect(showsCount(name, false, false), `${name}, a Player`).toBe(count === 'all')
      expect(showsCount(name, true, false), `${name}, the TV`).toBe(count !== 'none')
      expect(showsCount(name, false, true), `${name}, the Host`).toBe(count !== 'none')
    }
  })

  it('a screen it has never heard of shows neither', () => {
    expect(showsStandings('No Such Screen', false)).toBe(false)
    expect(showsCount('No Such Screen', true, true)).toBe(false)
  })

  it('the fight has the stage to itself, and the last result keeps the podium’s secret', () => {
    // The two rules a wrong row would spoil the night with
    for (const tv of [false, true]) {
      expect(showsStandings('Playing', tv)).toBe(false)
      expect(showsStandings('Last Result', tv)).toBe(false)
      expect(showsStandings('Drum Roll', tv)).toBe(false)
    }
  })
})
