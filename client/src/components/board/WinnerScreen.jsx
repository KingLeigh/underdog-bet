import React from 'react'
import Character from '../Character'
import StandingsTable from './StandingsTable'

// Confetti is plain CSS: each piece is one <i> with its own start, speed,
// size and colour. The numbers come from a seeded generator, so the fall
// is worked out once and every screen in the room shows the same one.
const CONFETTI = (() => {
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const colours = ['#fde047', '#f472b6', '#8b5cf6', '#22d3ee', '#6ee7b7', '#ffffff', '#fb7185']
  return Array.from({ length: 90 }, () => {
    const t = 4 + rnd() * 5
    return {
      '--x': `${(rnd() * 100).toFixed(1)}vw`,
      '--w': `${Math.round(10 + rnd() * 14)}px`,
      '--c': colours[Math.floor(rnd() * colours.length)],
      '--t': `${t.toFixed(2)}s`,
      '--d': `${(-rnd() * t).toFixed(2)}s`
    }
  })
})()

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
function WinnerScreen({ standings, stats, spectator = false }) {
  // Everyone level on Points shares a step (so a tie for first is two
  // champions on the gold, each with a crown, and no silver)
  const steps = STEPS
    .map(s => ({ ...s, players: standings.filter(p => p.position === s.position) }))
    .filter(s => s.players.length > 0)
  const champions = standings.filter(p => p.position === 1)
  const rest = standings.filter(p => p.position > 3)

  return (
    <div className="winner-screen">
      <div className="confetti" aria-hidden="true">
        {CONFETTI.map((style, i) => <i key={i} style={style} />)}
      </div>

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

      <div className="thanks">Thanks For Playing!</div>

      {spectator ? (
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
