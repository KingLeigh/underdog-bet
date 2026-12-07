import React from 'react'
import { useGame } from '../../contexts/GameContext'
import ChallengeHeader from './ChallengeHeader'
import FighterDuel from './FighterDuel'
import CancelChallengeButton from './CancelChallengeButton'

// Phase 'verses': the matchup on show while the host introduces the
// contestants. Nobody can bet yet — the fighter cards are spectator views,
// the empty space below the duel is the calm before the fight — and the
// host's one move is to open betting.
function VersesScreen({ label }) {
  const { gameState, isHost, openBetting } = useGame()
  const challenge = gameState.challenge

  return (
    <div className="challenge-area">
      <ChallengeHeader label={label} challenge={challenge} />

      <FighterDuel challenge={challenge} />

      {isHost && (
        <div className="host-lock">
          <button className="mega-btn" onClick={openBetting}>
            {gameState.bettingMode === 'dynamic' ? '🎲 OPEN THE ANTE ★' : '🎲 OPEN BETTING ★'}
          </button>
        </div>
      )}

      {isHost && <CancelChallengeButton />}
    </div>
  )
}

export default VersesScreen
