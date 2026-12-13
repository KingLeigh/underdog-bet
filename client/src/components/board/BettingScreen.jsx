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
// and stack chips; the host locks the bets ('locking' starts the 10-second
// countdown, derived from betsLockAt against the clock). When the countdown
// ends the stage goes to InProgressScreen, where the Challenge is played
// and the host names the winner. The screen is keyed by challenge id, so
// every Challenge starts it fresh.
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

      {/* Last-chance countdown for players who haven't bet yet */}
      {amPlayer && !myBet && betsLockAt && (
        <div className="lock-countdown">
          <span className="lock-count-num">{lockSecondsLeft}</span>
          <span className="lock-count-label">Last chance to bet!</span>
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

      {/* Status line for everyone who isn't facing the big countdown */}
      {betsLockAt && (!amPlayer || !!myBet) && (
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

      {/* Host: lock the market */}
      {isHost && !betsLockAt && (
        <div className="host-lock">
          <button className="mega-btn lock-btn" onClick={lockBets}>
            LOCK BETS
          </button>
        </div>
      )}

      {isHost && <CancelChallengeButton />}
    </div>
  )
}

export default BettingScreen
