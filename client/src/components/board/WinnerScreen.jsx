import React from 'react'
import Character from '../Character'
import StandingsTable from './StandingsTable'
import Confetti from './Confetti'

const STEPS = [
  { position: 2, cls: 'second' },
  { position: 1, cls: 'first' },
  { position: 3, cls: 'third' }
]

// status 'finished': the Winner screen replaces the board for everyone —
// "Tonight's Champion" in lights over a cartoon podium, under falling
// confetti. One layout for every screen: the podium is sized in em and its
// font-size follows the viewport, so a phone gets the TV's podium, smaller.
// A phone or laptop scrolls on to the night's full standings; the TV cannot
// scroll, so there the rest of the room is one quiet line.
function WinnerScreen({ standings, stats, spectator = false, withStandings = !spectator }) {
  // Everyone level on Points shares a step (so a tie for first is two
  // champions on the gold, each with a crown, and no silver)
  const steps = STEPS
    .map(s => ({ ...s, players: standings.filter(p => p.position === s.position) }))
    .filter(s => s.players.length > 0)
  const champions = standings.filter(p => p.position === 1)
  const rest = standings.filter(p => p.position > 3)

  return (
    <div className="winner-screen">
      <Confetti />

      <div className="round-strip">Final Result</div>
      <div className="champ-title">
        {champions.length > 1 ? 'Tonight’s Champions' : 'Tonight’s Champion'}
      </div>

      <div className="pod">
        {steps.map(s => (
          <div key={s.cls} className={`pod-step ${s.cls}`}>
            <div className="pod-chars">
              {s.players.map(p => (
                <span key={p.id} className="pod-char">
                  <Character pid={p.id} />
                  {s.position === 1 && <span className="pod-crown" aria-hidden="true">👑</span>}
                </span>
              ))}
            </div>
            <div className="pod-block">
              <span className="pod-name">{s.players.map(p => p.name).join(' & ')}</span>
              <span className="pod-points">{s.players[0].points} Points</span>
              <span className="pod-rank" aria-hidden="true">{s.position}</span>
            </div>
          </div>
        ))}
      </div>
      <div className="pod-floor" />

      <div className="thanks">Thanks for Playing!</div>

      {!withStandings ? (
        rest.length > 0 && (
          <div className="pod-rest">
            {rest.map(p => (
              <span key={p.id}>#{p.position} {p.name}<b>{p.points}</b></span>
            ))}
          </div>
        )
      ) : (
        <StandingsTable standings={standings} stats={stats} />
      )}
    </div>
  )
}

export default WinnerScreen
