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

// The one leaderboard, on every screen: each Player's Points as a bar
// with the number at its end, coloured by place (gold leads, red is last,
// green is everyone between) (the payout board's language: a lead is a long
// bar, not a bigger number in a column), then the quiet stats — challenge
// W-L, bet W-L, total bet — in orderStandings order with its positions
// (shared only when every tiebreak is level). With roundResults (the Result
// screen) it also shows this round's point change and how many places each
// player moved because of it: the earlier positions are reconstructed from
// the result (lib/standings), so no history is needed.
//
// One component, one markup. It is drawn in em and the font-size follows
// the screen, so `tv` is only a bigger, wider cut of the same board. A
// phone has no room for bars: there the CSS drops them and lays the same
// cells out as a tight table, Points on the right (see .standings in
// GameBoard.css).
function StandingsTable({ standings, stats, roundResults, tv = false }) {
  const before = roundResults ? earlierPositions(standings, stats, roundResults) : null
  const top = Math.max(1, ...standings.map(p => p.points))
  // Colour is place: gold for the lead, red for last, green for the pack
  // between them. With everyone level (before the first Challenge) nobody
  // leads and nobody trails, so the whole board is the pack.
  const lastPlace = Math.max(1, ...standings.map(p => p.position))
  const placeOf = (p) => lastPlace === 1 ? '' : p.position === 1 ? ' lead' : p.position === lastPlace ? ' last' : ''

  return (
    <div
      className={`standings${tv ? ' tv' : ''}${roundResults ? ' with-delta' : ''}`}
      role="table"
      aria-label="Leaderboard"
      style={{ '--rows': standings.length }}
    >
      <div className="st-row st-head" role="row">
        <span className="st-who" role="columnheader" />
        <span className="st-meter">
          <span className="st-points" role="columnheader"><ColLabel full="Points" short="P" /></span>
        </span>
        {roundResults && <span className="st-delta" role="columnheader">±</span>}
        <span className="st-stat c" role="columnheader"><ColLabel full="Challenges" short="C" /></span>
        <span className="st-stat b" role="columnheader"><ColLabel full="Bets" short="B" /></span>
        <span className="st-stat t" role="columnheader"><ColLabel full="Total Bet" short="T" /></span>
      </div>
      {standings.map((p, i) => {
        const s = statsFor(stats, p.id)
        const pos = p.position
        const moved = before ? before.get(p.id) - pos : 0 // places climbed
        let roundCell = null
        if (roundResults) {
          const { delta, active } = roundChange(roundResults, p.id)
          const cls = !active ? 'none' : delta > 0 ? 'gain' : delta < 0 ? 'loss' : 'even'
          roundCell = (
            <span className={`st-delta ${cls}`} role="cell">
              {active ? (delta > 0 ? `+${delta}` : `${delta}`) : '–'}
            </span>
          )
        }
        return (
          <div key={p.id} className={`st-row${placeOf(p)}${p.isMe ? ' me' : ''}`} role="row">
            <span className="st-who" role="cell">
              <span className="st-place">
                <span className="st-position">{p.leader ? '🏆' : `#${pos}`}</span>
                {moved !== 0 && (
                  <span className={`st-move ${moved > 0 ? 'up' : 'down'}`}>
                    {moved > 0 ? '▲' : '▼'}{Math.abs(moved)}
                  </span>
                )}
              </span>
              <Character pid={p.id} />
              <span className="st-name">{p.name}</span>
            </span>
            <span className="st-meter">
              <i
                className="st-bar"
                aria-hidden="true"
                style={{ '--share': Math.max(0, p.points) / top, animationDelay: `${0.05 * i}s` }}
              />
              <span className="st-points" role="cell">{p.points}</span>
            </span>
            {roundCell}
            <span className="st-stat c" role="cell">{s.challengeWins}–{s.challengeLosses}</span>
            <span className="st-stat b" role="cell">{s.betWins}–{s.betLosses}</span>
            <span className="st-stat t" role="cell">{s.totalBet}</span>
          </div>
        )
      })}
    </div>
  )
}

export default StandingsTable
