import React from 'react'
import { useGame } from '../../contexts/GameContext'
import StandingsTable from './StandingsTable'
import PayoutBoard from './PayoutBoard'
import Confetti from './Confetti'
import { netPrice } from '../../lib/odds'

// Phase 'resolved': who won, what it paid, and the standings with this
// round's movement — on screen for everyone until the host moves on. For
// the two who just played it, the headline is their own: "You Win!" or
// "You Lost", with what the Challenge made or cost them as the big number
// under it (Bet and Bounty together); the Bet maths is the board below, and
// the winner's own phone gets the confetti (not a Host's: they have a show
// to run). The Host's button to move on sits above the leaderboard, never
// under it. Whether the leaderboard shows at all is lib/screens.js's call
// (not after the last Challenge: who won the night is the podium's to
// reveal). The
// payout board says who won and lost what, loud; a phone scrolls on to the
// standings, and the TV, which cannot scroll, leaves them to the next
// screen.
function ResultScreen({ standings, openCount, spectator = false, withStandings = false }) {
  const {
    gameState,
    players,
    playerNames,
    playerId,
    isHost,
    dismissResult
  } = useGame()

  const challenge = gameState.challenge
  const result = challenge.result
  const odds = challenge.odds || [1, 1]
  const contestants = challenge.contestants || []
  const amPlayer = players.includes(playerId)
  const winnerName = playerNames[result.winnerPlayerId] || 'Winner'

  // My own line in the result, and what it all came to
  const mine = amPlayer ? result.results.find(r => r.playerId === playerId) : null
  const amContestant = amPlayer && contestants.includes(playerId)
  const iWon = amContestant && playerId === result.winnerPlayerId
  const myBounty = iWon ? (result.bountyAmount || 0) : 0
  const myTake = myBounty + (mine ? (mine.correct ? mine.pointsAwarded : Number(mine.pointsChange)) : 0)

  return (
    <div className="challenge-area">
      {iWon && !isHost && <Confetti />}
      <div className="round-strip">Result</div>
      {amContestant ? (
        <>
          <div className={`category-title winner-title ${iWon ? 'you-win' : 'you-lost'}`}>
            {iWon ? 'You Win!' : 'You Lost'}
          </div>
          {myTake !== 0 && (
            <div className={`my-take ${myTake > 0 ? 'won' : 'lost'}`}>
              {myTake > 0 ? '+' : '\u2212'}{Math.abs(myTake)}
              <span className="my-take-label">Points</span>
            </div>
          )}
        </>
      ) : (
        <div className="category-title winner-title">{winnerName} Wins!</div>
      )}
      {/* How the win came about, in the duel screen's words: which
          side won, what bets on it paid, and the winner's bounty.
          In Dynamic the result carries the market's final price (gross
          in the protocol; shown net, 1dp — the app-wide convention),
          and the Favorite is whoever the money made the Favorite: the
          side holding more of the pot, even where the opening line had
          it the other way round. */}
      {(() => {
        const sides = result.pool && result.pool.sides
        // What each side paid: Classic's odds, or (inverted) the money
        // on each side of Dynamic's pot
        const won = sides ? sides[1 - result.correctChoice] : (odds[result.correctChoice] || 1)
        const lost = sides ? sides[result.correctChoice] : (odds[1 - result.correctChoice] || 1)
        const role = won === lost ? 'Even' : (won > lost ? 'Underdog' : 'Favorite')
        const paid = result.multiplier != null ? netPrice(result.multiplier) : (odds[result.correctChoice] || 1)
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
          an emcee host). The two contestants already have it as their
          headline. */}
      {amPlayer && !amContestant && (() => {
        const line = (cls, words, amount) => (
          <div className={`my-result ${cls}`}>
            {words}
            {amount ? <> <span className="my-result-amount">{amount}</span></> : null}
          </div>
        )
        if (mine && mine.correct) return line('won', 'You won your Bet!', mine.pointsChange)
        if (mine) return line('lost', 'You lost your Bet', mine.pointsChange)
        return line('out', 'You sat this one out')
      })()}

      <PayoutBoard result={result} tv={spectator} />

      {/* Next scheduled challenge goes via the pre-challenge odds screen;
          an exhausted schedule goes to the drum roll, then the podium */}
      {isHost && (
        openCount > 0 ? (
          <button onClick={dismissResult} className="btn btn-primary next-challenge-btn">
            NEXT CHALLENGE
          </button>
        ) : (
          // Two taps to the podium: this one clears the stage for the
          // drum roll ("And the Winner Is…" on the TV), and the Host's
          // next one, there, reveals it
          <button onClick={dismissResult} className="btn btn-primary next-challenge-btn">
            DRUM ROLL
          </button>
        )
      )}

      {withStandings && (
        <StandingsTable standings={standings} stats={gameState?.stats} roundResults={result} />
      )}
    </div>
  )
}

export default ResultScreen
