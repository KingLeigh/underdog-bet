import React, { useState } from 'react'
import { useGame } from '../../contexts/GameContext'
import ChallengeHeader from './ChallengeHeader'
import Bout from './Bout'
import BetSlip from './BetSlip'
import CancelChallengeButton from './CancelChallengeButton'

// Bets are locked and the Challenge is being played: the screen the room
// looks at longest. Both betting screens hand over to it the moment their
// lock clock runs out, each passing the prices its mode ended on (and, in
// Dynamic, the pot) and the Player's own bet as a slip.
//
// The TV is the bout, big, under "Now Playing". A Player's phone says
// "Phones Down!" over the bout and their slip; the two contestants' say
// "You're Up!". The Host sees this the instant Bets close, before anyone
// has lifted a finger, so their call is "Run the Game!"; "Who won?" is the quiet question
// over the two fighters, which are the buttons, and the one green button
// names the pick before it is final. No leaderboard here (GameBoard drops
// it too): the fight is the only thing on.
function InProgressScreen({ label, prices = null, pot = null, slip = null, spectator = false }) {
  const { gameState, players, playerId, isHost, confirmWinner } = useGame()

  const challenge = gameState.challenge
  const options = challenge.options || []
  const contestants = challenge.contestants || []
  const myBet = (challenge.bets || {})[playerId]

  const host = isHost && !spectator
  const amPlayer = !spectator && players.includes(playerId)
  const amContestant = amPlayer && contestants.includes(playerId)

  // The Host's pick: a tap selects, a second tap on the same fighter
  // takes it back (Cancel stays disabled while a winner is selected)
  const [winner, setWinner] = useState(null)

  // The headline is the call: the Host's (playing or not) is to run it,
  // the TV's is the state of play.
  const call = host ? 'Run the Game!'
    : !amPlayer ? 'Now Playing'
    : amContestant ? 'You’re Up!'
    : 'Phones Down!'

  const mine = host ? null
    : amContestant ? contestants.indexOf(playerId)
    : myBet ? myBet.choice
    : null

  return (
    <div className={`challenge-area${spectator ? ' tv-live' : ''}`}>
      <ChallengeHeader label={label} challenge={challenge} call={call} spectator={spectator} />

      {host && <div className="resolve-title">Who won?</div>}

      <Bout
        challenge={challenge}
        prices={prices}
        tv={spectator}
        mine={mine}
        onPick={host ? (idx) => setWinner(w => (w === idx ? null : idx)) : null}
        picked={host ? winner : null}
      />

      {host && winner !== null && (
        <button className="mega-btn mega-snug" onClick={() => confirmWinner(winner)}>
          {(options[winner] || '').toUpperCase()} WON
        </button>
      )}

      {spectator && (
        <div className="live-foot">
          Bets are locked{pot != null ? <> · <b>{pot}</b> in the pot</> : null}
        </div>
      )}

      {slip && <BetSlip {...slip} />}
      {/* Sitting out only exists in a game with no Free Bet. With one, a
          Player who did not bet is put on the Favorite as betting closes
          (both modes), and their slip arrives a beat after this screen
          does: saying "sat out" in that beat would be wrong. */}
      {amPlayer && !myBet && !amContestant && !(gameState.freeBet > 0) && (
        <div className="lock-closed-note">You sat this one out</div>
      )}

      {host && <CancelChallengeButton disabled={winner !== null} />}
    </div>
  )
}

export default InProgressScreen
