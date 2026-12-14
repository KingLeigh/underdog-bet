import React from 'react'
import { useGame } from '../../contexts/GameContext'
import Character from '../Character'

// The result's payout board: what this Challenge did to everyone who had
// Points on it, as bars swinging out from the names — winnings to the
// right, losses to the left, biggest win on top. A big win or a big loss
// is a long bar, not a small number in a leaderboard column. The winner's
// Bounty is the gold end of their bar.
//
// Each row says what was bet, on the empty side of the name: left of it
// for a win (where a loss would have swung), right of it for a loss. The
// TV always says it; a laptop leaves it off a losing row, where a lost Bet
// is the whole stake and the number already says so.
//
// `tv` sizes the board to fit a screen that cannot scroll. On a narrow
// phone the CSS lays every bar out in one direction instead, told apart by
// colour, and the Bet goes under the name on every row, losers included
// (see .swings in GameBoard.css). A Player's own row is lit.
function PayoutBoard({ result, tv = false }) {
  const { playerNames, playerId } = useGame()
  const bounty = result.bountyAmount || 0

  const rows = result.results.map(r => ({
    id: r.playerId,
    bet: r.points,
    won: r.correct,
    change: r.correct ? r.pointsAwarded : Number(r.pointsChange),
    bounty: r.playerId === result.winnerPlayerId ? bounty : 0
  }))
  // A Challenge winner who placed no Bet still took the Bounty
  if (bounty > 0 && result.winnerPlayerId && !rows.some(r => r.id === result.winnerPlayerId)) {
    rows.push({ id: result.winnerPlayerId, bet: 0, won: true, change: 0, bounty })
  }
  rows.forEach(r => { r.total = r.change + r.bounty })
  rows.sort((a, b) => b.total - a.total)
  if (rows.length === 0) return null

  const max = Math.max(1, ...rows.map(r => Math.abs(r.total)))
  const sign = n => `${n < 0 ? '−' : '+'}${Math.abs(n)}`

  return (
    <div className={`swings${tv ? ' tv' : ''}`} style={{ '--rows': rows.length }}>
      {rows.map((r, i) => {
        const bar = (
          <div
            className="swing-bar"
            style={{ '--share': Math.abs(r.total) / max, animationDelay: `${0.08 * i}s` }}
          >
            {r.won && r.change > 0 && <span style={{ flex: r.change }} />}
            {r.bounty > 0 && <span className="swing-bounty" style={{ flex: r.bounty }} />}
          </div>
        )
        const num = <span className="swing-num">{sign(r.total)}</span>
        const meta = (
          <span className="swing-meta">
            {r.bet > 0 && <span>Bet {r.bet}</span>}
            {r.bounty > 0 && <span className="swing-meta-bounty">+{r.bounty}<span className="swing-meta-word"> Bounty</span></span>}
          </span>
        )
        return (
          <div key={r.id} className={`swing ${r.won ? 'won' : 'lost'}${r.id === playerId ? ' me' : ''}`}>
            <div className="swing-side left">
              {r.won ? meta : <>{num}{bar}</>}
            </div>
            <div className="swing-who">
              <Character pid={r.id} />
              <span className="swing-name">{playerNames[r.id] || 'Unknown Player'}</span>
            </div>
            <div className="swing-side right">
              {r.won ? <>{bar}{num}</> : meta}
            </div>
          </div>
        )
      })}
    </div>
  )
}

export default PayoutBoard
