import React from 'react'
import { useGame } from '../../contexts/GameContext'
import StandingsTable from './StandingsTable'
import PayoutBoard from './PayoutBoard'
import { netPrice } from '../../lib/odds'

// Phase 'resolved': who won, what it paid, and the standings with this
// round's movement — on screen for everyone until the host moves on. The
// payout board says who won and lost what, loud; a phone scrolls on to the
// standings, and the TV, which cannot scroll, leaves them to the next
// screen.
function ResultScreen({ standings, openCount, spectator = false }) {
  const {
    gameState,
    players,
    playerNames,
    playerId,
    isHost,
    dismissResult,
    finishGame
  } = useGame()

  const challenge = gameState.challenge
  const result = challenge.result
  const odds = challenge.odds || [1, 1]
  const contestants = challenge.contestants || []
  const amPlayer = players.includes(playerId)

  return (
    <div className="challenge-area">
      <div className="round-strip">Result</div>
      <div className="category-title winner-title">
        {playerNames[result.winnerPlayerId] || 'Winner'} WINS!
      </div>
      {/* How the win came about, in the duel screen's words: which
          side won, what bets on it paid, and the winner's bounty.
          In Dynamic the result carries the market's final price (gross
          in the protocol; shown net, 1dp — the app-wide convention);
          the opening line still decides the Favorite/Underdog role. */}
      {(() => {
        const won = odds[result.correctChoice] || 1
        const lost = odds[1 - result.correctChoice] || 1
        const role = won === lost ? 'Even' : (won > lost ? 'Underdog' : 'Favorite')
        const paid = result.multiplier != null ? netPrice(result.multiplier) : won
        return (
          <div className="winner-sub">
            <span className="ws-role">{role}</span>
            <span className="ws-stat"><b>{paid}×</b> payout</span>
            {result.bountyAmount > 0 && (
              <span className="ws-stat bounty"><b>+{result.bountyAmount}</b> Bounty</span>
            )}
          </div>
        )
      })()}

      {/* What this challenge did for you (players only, not the TV or
          an emcee host) */}
      {amPlayer && (() => {
        const mine = result.results.find(r => r.playerId === playerId)
        // The bounty already shows under the winner title; it gets its
        // own line only for a challenge winner who didn't bet
        const bounty = playerId === result.winnerPlayerId && result.bountyAmount > 0
          ? result.bountyAmount
          : 0
        const line = (cls, words, amount) => (
          <div className={`my-result ${cls}`}>
            {words}
            {amount ? <> <span className="my-result-amount">{amount}</span></> : null}
          </div>
        )
        if (mine && mine.correct) return line('won', 'You won your Bet!', mine.pointsChange)
        if (mine) return line('lost', 'You lost your Bet.', mine.pointsChange)
        if (bounty) return line('won', 'You won the Bounty! 💰', `+${bounty}`)
        // A contestant who didn't bet on themselves still played
        if (contestants.includes(playerId)) {
          return playerId === result.winnerPlayerId
            ? line('won', 'You won the Challenge!')
            : line('lost', 'You lost the Challenge.')
        }
        return line('out', 'You sat this one out.')
      })()}

      <PayoutBoard result={result} tv={spectator} />
      {!spectator && (
        <StandingsTable standings={standings} stats={gameState?.stats} roundResults={result} />
      )}

      {/* Next scheduled challenge goes via the pre-challenge odds screen;
          an exhausted schedule ends the night with the Winner screen */}
      {isHost && (
        openCount > 0 ? (
          <button onClick={dismissResult} className="btn btn-primary next-challenge-btn">
            NEXT CHALLENGE
          </button>
        ) : (
          <button onClick={finishGame} className="btn btn-primary next-challenge-btn">
            FINISH GAME
          </button>
        )
      )}
    </div>
  )
}

export default ResultScreen
