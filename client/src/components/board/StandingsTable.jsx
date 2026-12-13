import React from 'react'
import Character from '../Character'
import { earlierPositions, roundChange, statsFor } from '../../lib/standings'

// A column header with a one-letter form for phone widths
function ColLabel({ full, short }) {
  return (
    <>
      <span className="col-full">{full}</span>
      <span className="col-short" title={full}>{short}</span>
    </>
  )
}

// The one leaderboard: challenge W-L, bet W-L, total bet, score — in
// orderStandings order with its positions (shared only when every tiebreak
// is level). With roundResults (the Result screen) it also shows this
// round's point change and how many places each player moved because of it:
// the earlier positions are reconstructed from the result (lib/standings),
// so no history is needed. Same table, same visual language, everywhere.
function StandingsTable({ standings, stats, roundResults }) {
  const before = roundResults ? earlierPositions(standings, stats, roundResults) : null

  return (
    <table className="night-summary">
      <thead>
        <tr>
          <th></th>
          <th><ColLabel full="Challenges" short="C" /></th>
          <th><ColLabel full="Bets" short="B" /></th>
          <th><ColLabel full="Total Bet" short="T" /></th>
          {roundResults && <th><ColLabel full="±" short="±" /></th>}
          <th><ColLabel full="Points" short="P" /></th>
        </tr>
      </thead>
      <tbody>
        {standings.map((p) => {
          const s = statsFor(stats, p.id)
          const pos = p.position
          const moved = before ? before.get(p.id) - pos : 0 // places climbed
          let roundCell = null
          if (roundResults) {
            const { delta, active } = roundChange(roundResults, p.id)
            const cls = !active ? 'none' : delta > 0 ? 'gain' : delta < 0 ? 'loss' : 'even'
            roundCell = (
              <td className={`sum-delta ${cls}`}>
                {active ? (delta > 0 ? `+${delta}` : `${delta}`) : '–'}
              </td>
            )
          }
          return (
            <tr key={p.id} className={p.isMe ? 'me' : ''}>
              <td className="sum-name">
                <span className="sum-place">
                  <span className="sum-position">{p.leader ? '🏆' : `#${pos}`}</span>
                  {moved !== 0 && (
                    <span className={`sum-move ${moved > 0 ? 'up' : 'down'}`}>
                      {moved > 0 ? '▲' : '▼'}{Math.abs(moved)}
                    </span>
                  )}
                </span>
                {' '}<Character pid={p.id} /> {p.name}
              </td>
              <td>{s.challengeWins}–{s.challengeLosses}</td>
              <td>{s.betWins}–{s.betLosses}</td>
              <td>{s.totalBet}</td>
              {roundCell}
              <td className="sum-score">{p.points}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

export default StandingsTable
