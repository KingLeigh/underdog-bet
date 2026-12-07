import React, { useEffect, useState } from 'react'
import { useGame } from '../../contexts/GameContext'
import Character from '../Character'
import ChallengeHeader from './ChallengeHeader'
import FighterDuel from './FighterDuel'
import ChipBetForm from './ChipBetForm'
import WinnerForm from './WinnerForm'
import CancelChallengeButton from './CancelChallengeButton'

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

  // Tick while a bet-lock countdown is running so the remaining seconds
  // (and the flip to "locked") render without any server round trip
  const [lockNow, setLockNow] = useState(Date.now())
  useEffect(() => {
    if (!betsLockAt || Date.now() >= betsLockAt + 1000) return
    const tick = setInterval(() => {
      setLockNow(Date.now())
      if (Date.now() >= betsLockAt + 1000) clearInterval(tick)
    }, 250)
    return () => clearInterval(tick)
  }, [betsLockAt])
  const betsLocked = !!betsLockAt && lockNow >= betsLockAt
  const lockSecondsLeft = betsLockAt && !betsLocked
    ? Math.max(0, Math.ceil((betsLockAt - lockNow) / 1000))
    : null

  return (
    <div className="challenge-area">
      <ChallengeHeader label={label} challenge={challenge} />

      {/* The TV announces what the room is doing; once the Host starts the
          lock countdown the closing-in status line takes over */}
      {spectator && !betsLockAt && (
        <div className="tv-call">🎲 Place Your Bets!</div>
      )}

      {/* The one non-obvious tap on the phone: the cards are the choice.
          The instruction retires once a winner is picked and the betting
          console takes over. */}
      {amPlayer && !myBet && !betsLocked && selectedOption === null && (
        <div className="pick-winner-hint">Pick a Winner</div>
      )}

      <FighterDuel
        challenge={challenge}
        interactive={amPlayer}
        selectedOption={selectedOption}
        myBet={myBet}
        onPick={setSelectedOption}
      />

      {/* Last-chance countdown for players who haven't bet yet */}
      {amPlayer && !myBet && betsLockAt && !betsLocked && (
        <div className="lock-countdown">
          <span className="lock-count-num">{lockSecondsLeft}</span>
          <span className="lock-count-label">Last chance to bet!</span>
        </div>
      )}

      {amPlayer && !myBet && betsLocked && (
        <div className="lock-closed-note">
          {contestants.includes(playerId) ? '🔒 Betting closed' : '🔒 Betting closed — you sat this one out'}
        </div>
      )}

      {/* The betting console appears once a winner is picked: one
          instruction on screen at a time */}
      {amPlayer && !myBet && !betsLocked && selectedOption !== null && (
        <ChipBetForm
          selectedName={selectedOption !== null ? options[selectedOption] : null}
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
        <div className="bet-locked">
          {/* Stated as a position, not an event: under pari-mutuel betting
              the price and the win move with the tote, and this line simply
              re-renders */}
          ✓ You have <b>{myBet.points}</b> on <b>{options[myBet.choice]}</b> at {odds[myBet.choice] || 1}×, to win <b>{Math.floor(myBet.points * (odds[myBet.choice] || 1))}</b>
        </div>
      )}

      {/* Status line for everyone who isn't facing the big countdown */}
      {betsLockAt && !betsLocked && (!amPlayer || !!myBet) && (
        <div className="lock-status">🔒 Betting closes in {lockSecondsLeft}s</div>
      )}
      {betsLocked && (!amPlayer || !!myBet) && (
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
              {p.position === 1 ? <span className="bet-chip-crown">🏆</span> : null}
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
            🔒 LOCK BETS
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
