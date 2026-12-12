import React, { useState } from 'react'
import { useGame } from '../../contexts/GameContext'
import Character from '../Character'
import ChallengeHeader from './ChallengeHeader'
import FighterDuel from './FighterDuel'
import ChipBetForm from './ChipBetForm'
import WinnerForm from './WinnerForm'
import BetSlip from './BetSlip'
import CancelChallengeButton from './CancelChallengeButton'
import useDeadline from '../../hooks/useDeadline'
import { classicToWin } from '../../lib/odds'

// Phases 'betting' and 'locking': the market is open. Players pick a side
// and stack chips; the host locks the bets ('locking' starts the 10-second
// countdown, derived from betsLockAt against the clock) and then names the
// winner. The screen is keyed by challenge id, so every Challenge starts it
// fresh.
function BettingScreen({ label, standings, spectator = false }) {
  const {
    gameState,
    players,
    playerPoints,
    playerId,
    isHost,
    placeBet,
    lockBets,
    confirmWinner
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
  const [hasResolutionSelected, setHasResolutionSelected] = useState(false)

  // The bet lock: a deadline in game state, counted down against the
  // server's clock (the flip to "locked" needs no server round trip)
  const { expired: betsLocked, secondsLeft: lockSecondsLeft } = useDeadline(betsLockAt)

  // A Player's phone leads with their own next move (or, with nothing to
  // do, the state of play). A contestant may only back themselves.
  const amContestant = contestants.includes(playerId)
  const call = !amPlayer ? null
    : betsLocked ? 'Bets Are Locked'
    : myBet ? 'You\u2019re In'
    : selectedOption !== null ? 'Place Your Bet'
    : amContestant ? 'Bet on Yourself'
    : 'Pick Your Winner'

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
          to the clock, through the Host's 10-second countdown and on to
          the lock: one element, so its slot never empties */}
      {spectator && (
        <div className="tv-call">{betsLocked ? '🔒 Bets Are Locked' : '🎲 Place Your Bets!'}</div>
      )}

      {/* Last-chance countdown for players who haven't bet yet */}
      {amPlayer && !myBet && betsLockAt && !betsLocked && (
        <div className="lock-countdown">
          <span className="lock-count-num">{lockSecondsLeft}</span>
          <span className="lock-count-label">Last chance to bet!</span>
        </div>
      )}

      {amPlayer && !myBet && betsLocked && !amContestant && (
        <div className="lock-closed-note">You sat this one out</div>
      )}

      {/* The betting console appears once a winner is picked: one
          instruction on screen at a time */}
      {amPlayer && !myBet && !betsLocked && selectedOption !== null && (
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
      {betsLockAt && !betsLocked && (!amPlayer || !!myBet) && (
        <div className={`lock-status${spectator ? ' tv' : ''}`}>🔒 Betting closes in {lockSecondsLeft}s</div>
      )}
      {/* A Player's headline already says so */}
      {betsLocked && !spectator && !call && (
        <div className="lock-status locked">🔒 Bets are locked</div>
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

      {/* Host: lock the market, then judge the challenge */}
      {isHost && !betsLockAt && (
        <div className="host-lock">
          <button className="mega-btn lock-btn" onClick={lockBets}>
            LOCK BETS
          </button>
        </div>
      )}

      {isHost && betsLocked && (
        <div className="host-resolve">
          <div className="resolve-title">Who won?</div>
          <WinnerForm
            onSubmit={confirmWinner}
            options={options}
            onSelectionChange={setHasResolutionSelected}
          />
        </div>
      )}

      {isHost && <CancelChallengeButton disabled={hasResolutionSelected} />}
    </div>
  )
}

export default BettingScreen
