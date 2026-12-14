import React from 'react'
import { useGame } from '../../contexts/GameContext'
import ChallengeHeader from './ChallengeHeader'
import FighterDuel from './FighterDuel'
import CancelChallengeButton from './CancelChallengeButton'
import { openingLine } from '../../lib/odds'

// Phase 'verses': the matchup on show while the host introduces the
// contestants. Nobody can bet yet — the fighter cards are spectator views,
// the empty space below the duel is the calm before the fight — and the
// host's one move is to open betting. Everyone's headline is the same
// call, "Introducing…", over the marquee and the two fighter cards (which
// already tell the two about to compete that it is them). In Dynamic the cards quote the
// opening line (the clean Skills ratio, net) and say so — it is the
// market's starting stance, not a promise, and the market will move it.
function VersesScreen({ label, spectator = false }) {
  const { gameState, isHost, openBetting } = useGame()
  const challenge = gameState.challenge

  const openingPrices = gameState.bettingMode === 'dynamic'
    ? openingLine(challenge.odds)
    : null

  return (
    <div className="challenge-area">
      <ChallengeHeader label={label} challenge={challenge} call={'Introducing\u2026'} spectator={spectator} />

      <FighterDuel
        challenge={challenge}
        prices={openingPrices}
        opening={!!openingPrices}
      />

      {isHost && (
        <div className="host-lock">
          {/* One button, one name, in both modes */}
          <button className="mega-btn mega-snug" onClick={openBetting}>
            OPEN THE BETTING
          </button>
        </div>
      )}

      {isHost && <CancelChallengeButton />}
    </div>
  )
}

export default VersesScreen
