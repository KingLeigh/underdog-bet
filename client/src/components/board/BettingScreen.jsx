import React, { useState } from 'react'
import { useGame } from '../../contexts/GameContext'
import Character from '../Character'
import ChallengeHeader from './ChallengeHeader'
import FighterDuel from './FighterDuel'
import ChipBetForm from './ChipBetForm'
import InProgressScreen from './InProgressScreen'
import BetSlip from './BetSlip'
import CancelChallengeButton from './CancelChallengeButton'
import useDeadline from '../../hooks/useDeadline'
import { classicToWin } from '../../lib/odds'

// Phases 'betting' and 'locking': the market is open. Players pick a side
// and stack chips, one Bet each. Betting closes by itself the moment the
// last Player is in; until then the Host can close it ('locking' starts
// the 10-second countdown, derived from betsLockAt against the clock),
// and whoever is still out when it ends has their Free Bet put on the
// Favorite by the server, as in Dynamic.
// Either way the stage then goes to InProgressScreen, where the Challenge
// is played and the host names the winner. The screen is keyed by
// challenge id, so every Challenge starts it fresh.
function BettingScreen({ label, standings, spectator = false }) {
  const {
    gameState,
    players,
    playerPoints,
    playerId,
    isHost,
    placeBet,
    lockBets
  } = useGame()

  const challenge = gameState.challenge
  const bets = challenge.bets || {}
  const contestants = challenge.contestants || []
  const options = challenge.options || []
  const odds = challenge.odds || [1, 1]
  const betsLockAt = challenge.betsLockAt

  // An emcee host runs the game without being a player: no betting UI
  const amPlayer = players.includes(playerId)
  const myBet = bets[playerId]
  // Still has a Bet to place: the one the closing clock is urgent for
  const mustBet = amPlayer && !myBet

  const [selectedOption, setSelectedOption] = useState(null)

  // The bet lock: a deadline in game state, counted down against the
  // server's clock (the flip to "locked" needs no server round trip)
  const { expired: betsLocked, secondsLeft: lockSecondsLeft } = useDeadline(betsLockAt)

  // A Player's phone leads with their own next move (or, with nothing to
  // do, the state of play). A contestant may only back themselves.
  const amContestant = contestants.includes(playerId)
  const call = !amPlayer ? null
    : myBet ? 'You\u2019re In'
    : selectedOption !== null ? 'Place Your Bet'
    : amContestant ? 'Bet on Yourself'
    : 'Pick Your Winner'

  // Bets are locked: the Challenge is on
  if (betsLocked) {
    return (
      <InProgressScreen
        label={label}
        prices={odds}
        spectator={spectator}
        slip={myBet ? {
          stake: myBet.points,
          side: amContestant ? 'Yourself' : options[myBet.choice],
          toWin: classicToWin(myBet.points, odds[myBet.choice] || 1),
          price: odds[myBet.choice] || 1
        } : null}
      />
    )
  }

  return (
    <div className="challenge-area">
      <ChallengeHeader label={label} challenge={challenge} call={call} spectator={spectator} />

      <FighterDuel
        challenge={challenge}
        interactive={amPlayer}
        selectedOption={selectedOption}
        myBet={myBet}
        onPick={setSelectedOption}
      />

      {/* The TV announces what the room is doing, under the cards and next
          to the clock, through the Host's 10-second countdown */}
      {spectator && <div className="tv-call">🎲 Place Your Bets!</div>}

      {/* The closing clock for a Player who has not bet yet: one red line,
          as in Dynamic, in a slot that is there from the start, so the
          chips and the BET button under it never move when the Host
          starts the countdown (it used to be a big number dropped in
          above the form, which shoved the form down mid-tap) */}
      {mustBet && (
        <div className="lock-slot">
          {betsLockAt && <div className="lock-status urgent">🔒 Betting closes in {lockSecondsLeft}s</div>}
        </div>
      )}

      {/* The betting console appears once a winner is picked: one
          instruction on screen at a time */}
      {amPlayer && !myBet && selectedOption !== null && (
        <ChipBetForm
          selectedName={selectedOption !== null ? (amContestant ? 'Yourself' : options[selectedOption]) : null}
          selectedOdds={selectedOption !== null ? (odds[selectedOption] || 1) : null}
          currentPoints={playerPoints[playerId] !== undefined ? playerPoints[playerId] : 0}
          maxBet={gameState?.maxBet}
          freeBet={gameState?.freeBet || 0}
          onSubmit={(points) => {
            placeBet(selectedOption, points)
            setSelectedOption(null)
          }}
        />
      )}

      {myBet && (
        <BetSlip
          stake={myBet.points}
          side={amContestant ? 'Yourself' : options[myBet.choice]}
          toWin={classicToWin(myBet.points, odds[myBet.choice] || 1)}
          price={odds[myBet.choice] || 1}
        />
      )}

      {/* The same clock for everyone with nothing left to tap */}
      {betsLockAt && !mustBet && (
        <div className={`lock-status urgent${spectator ? ' tv' : ''}`}>🔒 Betting closes in {lockSecondsLeft}s</div>
      )}
      {/* One chip per player, leader first: who's bet, who's still
          deciding — after your own bet story, before the host controls.
          Just the name and their bet: balances live on the leaderboard. */}
      <div className="bet-chips">
        {standings.map((p) => {
          // Everyone receives every bet; contestants' amounts are
          // hidden here, by design, to keep the tension
          const c = bets[p.id]
          const secret = contestants.includes(p.id)
          return (
            <span key={p.id} className={`bet-chip ${c ? 'placed' : 'waiting'}`}>
              {p.leader ? <span className="bet-chip-crown">🏆</span> : null}
              <span className="bet-chip-character"><Character pid={p.id} /></span>
              <span className="bet-chip-name">{p.name}</span>
              {c ? <span className="bet-chip-amount">▸ {secret ? '??' : (c.points || 0)}</span> : null}
            </span>
          )
        })}
      </div>

      {/* Host: close the betting (the same button, in the same words, as
          Dynamic's). Never two greens: a Host who still has their own Bet
          to place has BET above, so this one steps down to violet */}
      {isHost && !betsLockAt && (
        <div className="host-lock">
          <button className={`mega-btn lock-btn${mustBet ? ' violet' : ''}`} onClick={lockBets}>
            CLOSE BETTING
          </button>
        </div>
      )}

      {isHost && <CancelChallengeButton />}
    </div>
  )
}

export default BettingScreen
