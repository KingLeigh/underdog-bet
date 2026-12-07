import React from 'react'
import Character from '../Character'
import StandingsTable from './StandingsTable'

// status 'finished': the Winner screen replaces the board for everyone —
// tonight's champion(s) in lights, the podium, and the final standings.
function WinnerScreen({ standings, stats }) {
  // Everyone level at the top is a champion; the podium is #2 and #3
  const champions = standings.filter(p => p.position === 1)
  const podium = standings.filter(p => p.position === 2 || p.position === 3)

  return (
    <div className="winner-screen">
      <div className="round-strip">Final Result</div>

      {champions.length > 0 && (
        <div className="champ-banner">
          <span className="champ-character">{champions.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ' '}<Character pid={p.id} /></React.Fragment>)}</span>
          <div className="champ-label">
            {champions.length > 1 ? "Tonight's Champions" : "Tonight's Champion"}
          </div>
          <div className="champ-name">{champions.map(p => p.name).join(' & ')}</div>
          <div className="champ-points">{champions[0].points} Points</div>
        </div>
      )}

      {podium.length > 0 && (
        <div className="podium">
          {podium.map(p => (
            <div key={p.id} className={`podium-step ${p.position === 2 ? 'second' : 'third'}`}>
              <span className="podium-character"><Character pid={p.id} /></span>
              <div className="podium-name">{p.name}</div>
              <div className="podium-block">
                <span className="podium-medal">{p.position === 2 ? '🥈' : '🥉'}</span>
                <span className="podium-points">{p.points}</span>
              </div>
            </div>
          ))}
        </div>
      )}

      <StandingsTable standings={standings} stats={stats} />
    </div>
  )
}

export default WinnerScreen
