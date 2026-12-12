import React, { useEffect, useRef, useState } from 'react'
import { useGame } from '../../contexts/GameContext'
import Character from '../Character'
import ChallengeHeader from './ChallengeHeader'
import FighterDuel from './FighterDuel'
import WinnerForm from './WinnerForm'
import CancelChallengeButton from './CancelChallengeButton'
import useBatchedPool from '../../hooks/useBatchedPool'
import useDeadline from '../../hooks/useDeadline'
import { openingLine } from '../../lib/odds'

// Dynamic mode, phases 'ante' → 'raising' → 'locking': one pot, the market
// sets the prices. The ante is blind — the board shows only the opening
// line (the clean Skills ratio, it leaks nothing) while everyone commits
// their Free Bet on a side; contestants are already anted on themselves.
// The clocks run the show (2026-12-11): picking gets 60 seconds or
// everyone-in, then the tote reveals on a 30-second raising clock that
// every raise extends to at least 15 quiet seconds — the host's one
// control is CLOSE BETTING, which clamps it to 10. The tote: side totals
// and live prices, all moving in 4-second batches so no movement can be
// pinned on a face — only your own stake renders live, to you. On screen the ante phase is just "pick a
// winner" ("ante" is a code word, never UI copy); the pick and the raise
// are the same placeBet underneath — every press exactly one Free Bet,
// committed on the tap, the position line the whole feedback loop.
// (BettingScreen is fixed mode's, untouched; this screen is keyed by
// challenge id like it.)

function DynamicBettingScreen({ label, standings, spectator = false }) {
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
  const phase = challenge.phase
  const anteOpen = phase === 'ante'
  const freeBet = gameState.freeBet || 0
  const bets = challenge.bets || {}
  const contestants = challenge.contestants || []
  const options = challenge.options || []

  const amPlayer = players.includes(playerId)
  const amContestant = contestants.includes(playerId)
  const myBet = bets[playerId]
  const myBalance = playerPoints[playerId] !== undefined ? playerPoints[playerId] : 0

  const [selectedOption, setSelectedOption] = useState(null)
  const [hasResolutionSelected, setHasResolutionSelected] = useState(false)

  const anteLock = useDeadline(challenge.anteLockAt)
  const betsLock = useDeadline(challenge.betsLockAt)
  const betsLocked = !!challenge.betsLockAt && betsLock.expired
  // The winner form lives only while betting is closed: if a late raise
  // reopens the clock under it, its selection goes with it (and stops
  // holding the Cancel button disabled)
  useEffect(() => {
    if (!betsLocked) setHasResolutionSelected(false)
  }, [betsLocked])

  // The ante is blind: the board quotes the opening line — the clean
  // ratio off the Skills, leaking nothing about players. After the
  // reveal, the batched tote takes over with live net prices.
  const market = useBatchedPool(challenge, playerId)
  const opening = openingLine(challenge.odds)
  const prices = anteOpen ? opening : market.prices

  // My position, in the one line that is the whole feedback loop: stake,
  // net price, and "to win" = profit if my side wins. During the ante the
  // pair multiplies exactly (stake × quoted line); once the tote reveals,
  // "to win" is the batched market's integer-exact payout and the 1dp
  // price is its rounded face.
  const myStake = myBet ? (anteOpen ? myBet.points : market.myStake) : 0
  const myChoice = myBet ? myBet.choice : null
  const myToWin = myBet
    ? (anteOpen
        ? Math.floor(myStake * opening[myChoice])
        : market.payout(myStake, myChoice) - myStake)
    : 0

  // Can I press the button? One Free Bet per press, cumulative ≤ balance
  // (the stake never leaves the balance, so the balance IS the ceiling).
  const canAnte = amPlayer && !myBet && !anteLock.expired && selectedOption !== null
  const canRaise = amPlayer && !!myBet && !anteOpen && !betsLocked &&
    myStake + freeBet <= myBalance

  const pressAnte = () => {
    placeBet(selectedOption, freeBet, false)
    setSelectedOption(null)
  }

  // Each raise press commits instantly and irreversibly (no undo by
  // design), so the button recharges for a second afterwards: party
  // fingers can't machine-gun a balance away, and the press is felt.
  // Client-only — the server already enforces one-Free-Bet increments
  // and solvency.
  const RAISE_COOLDOWN_MS = 1000
  const [cooling, setCooling] = useState(false)
  const coolRef = useRef(null)
  useEffect(() => () => clearTimeout(coolRef.current), [])
  const pressRaise = () => {
    if (cooling) return
    placeBet(myChoice, freeBet, true)
    setCooling(true)
    coolRef.current = setTimeout(() => setCooling(false), RAISE_COOLDOWN_MS)
  }

  // The veil: this screen's clock has passed the deadline but the server's
  // own ante timer hasn't broadcast the settled market yet — normally a
  // sub-second beat (the server owns the clock; lazy settlement covers a
  // timer lost to a restart, where any next action still reveals it).
  const veiled = anteOpen && anteLock.expired

  // The TV reads from across the room: its clock and status lines get
  // the room-sized voice (.lock-status.tv)
  const tv = spectator ? ' tv' : ''
  // The pick clock is on screen for as long as it is counting; who it is
  // loud for is whoever still has a winner to pick (and the TV)
  const mustPick = amPlayer && !myBet
  const pickClockRunning = anteOpen && anteLock.secondsLeft !== null

  return (
    <div className="challenge-area">
      <ChallengeHeader label={label} challenge={challenge} />

      {/* The TV announces what the room is doing */}
      {/* ...through the Host's final 10 seconds too, and on to the lock:
          one element, so the call's slot never empties and the cards
          never jump (only the veil, below, takes its place) */}
      {spectator && !veiled && (
        <div className="tv-call">
          {anteOpen ? '🎯 Pick Your Winner!' : betsLocked ? '🔒 Bets Are Locked' : '📈 Raise Your Bets!'}
        </div>
      )}

      {/* The one non-obvious tap on the phone: the cards are the choice */}
      {anteOpen && amPlayer && !myBet && !veiled && selectedOption === null && (
        <div className="pick-winner-hint">Pick Your Winner</div>
      )}

      <FighterDuel
        challenge={challenge}
        interactive={amPlayer && anteOpen && !myBet && !veiled}
        // A card tapped but never confirmed stops being "selected" once
        // the pick clock has put this Player on the Favorite
        selectedOption={myBet ? null : selectedOption}
        myBet={myBet}
        onPick={setSelectedOption}
        prices={prices}
        oddsNote={anteOpen ? 'opening line' : 'payout'}
      />

      {/* THE pick button sits directly under the cards and ABOVE the pick
          clock: the two things a player taps under pressure never move
          when the clock changes voice at 10 seconds. (The pick and the
          raise are the same press underneath — placeBet, one Free Bet —
          but the pick talks no money: picking a winner IS the stake, and
          the position line is the receipt.) */}
      {canAnte && (
        <button className="mega-btn mega-snug" onClick={pressAnte}>
          PICK {(options[selectedOption] || '').toUpperCase()} TO WIN
        </button>
      )}

      {/* The tote, once raising opens: side totals and the pot, batched.
          Headcounts are public by design at the reveal. */}
      {!anteOpen && (
        <div className="tote-strip">
          <span className="tote-side">{options[0]} {market.sides[0]} · {market.counts[0]} in</span>
          {/* Keyed by value: a batch tick remounts the pot so its bump
              animation runs — anonymous heat, never a face (TV theatre
              follows the disclosure levels; see TODO.md, visibility) */}
          <span className="tote-pot" key={market.pot}>Pot {market.pot}</span>
          <span className="tote-side">{options[1]} {market.sides[1]} · {market.counts[1]} in</span>
        </div>
      )}

      {/* The pick clock (60s or everyone-in), for anyone who hasn't tapped:
          a quiet meta line for most of the minute, then the loud number
          for the last 10 seconds — the quiet layer is what makes the
          last chance read as one. Both voices live in one fixed-height
          slot (.pick-clock), so the switch shifts nothing on the page.
          The TV carries it too: the room's shared screen is where a
          countdown does its work. */}
      {pickClockRunning && (spectator || mustPick) && (
        <div className={`pick-clock${tv}`}>
          {anteLock.secondsLeft > 10 ? (
            <div className={`lock-status${tv}`}>{anteLock.secondsLeft}s to pick your winner</div>
          ) : (
            <div className={`lock-countdown${tv}`}>
              <span className="lock-count-num">{anteLock.secondsLeft}</span>
              <span className="lock-count-label">Last chance to pick!</span>
            </div>
          )}
        </div>
      )}
      {/* Everyone who has nothing left to tap — the Host running the
          show, the contestants, the Players already in — still needs to
          know how long the room has: one quiet line, never the shout */}
      {pickClockRunning && !spectator && !mustPick && (
        <div className="lock-status">Picks close in {anteLock.secondsLeft}s</div>
      )}

      {/* The veil: the pick clock has run out here, and the server is
          about to open the market */}
      {veiled && (
        <div className={`lock-status${tv}`}>🙈 Picks are in — opening the market…</div>
      )}

      {/* My position: the line that re-renders after every press. A
          contestant's ante was placed for them the moment betting opened. */}
      {myBet && (
        <div className="bet-locked">
          <span className="bet-line">
            {/* The stake is keyed by value: a landed raise replays the pop */}
            ✓ You have <b key={myStake} className="stake-tick">{myStake}</b> on <b>{amContestant ? 'yourself' : options[myChoice]}</b>
          </span>
          <span className="bet-line">
            at <b className="bet-price">{prices[myChoice]}×</b> to win <b>{myToWin}</b>
          </span>
        </div>
      )}

      {/* The raise: one Free Bet per press, under the position line */}
      {canRaise && (
        <button
          className={`mega-btn mega-snug ${cooling ? 'cooling' : ''}`}
          disabled={cooling}
          onClick={pressRaise}
        >
          RAISE {freeBet} ON {amContestant ? 'YOURSELF' : (options[myChoice] || '').toUpperCase()}
        </button>
      )}
      {amPlayer && !!myBet && !anteOpen && !betsLocked && !canRaise && (
        <div className="raise-dry">Not enough Points for another raise</div>
      )}

      {/* Status lines around the final lock, as in fixed mode */}
      {challenge.betsLockAt && !betsLocked && (
        <div className={`lock-status${tv}`}>🔒 Betting closes in {betsLock.secondsLeft}s</div>
      )}
      {betsLocked && !spectator && (
        <div className="lock-status locked">🔒 Bets are locked</div>
      )}

      {/* During the ante: who's in, who's still deciding — participation
          only. No amounts, no sides; the chips retire at the reveal. */}
      {anteOpen && (
        <div className="bet-chips ante-chips">
          {standings.map((p) => {
            const anted = !!bets[p.id]
            // The 'placed' class landing on the chip runs the ante pop —
            // the roll-call flourish (participation is already public;
            // side hidden, amount fixed, so the pop leaks nothing)
            return (
              <span key={p.id} className={`bet-chip ${anted ? 'placed' : 'waiting'}`}>
                {p.position === 1 ? <span className="bet-chip-crown">🏆</span> : null}
                <span className="bet-chip-character"><Character pid={p.id} /></span>
                <span className="bet-chip-name">{p.name}</span>
                {anted ? <span className="bet-chip-amount">▸ in</span> : null}
              </span>
            )
          })}
        </div>
      )}

      {/* Host: the clocks run the picks and the raises by themselves —
          the one host control left is closing the betting early */}
      {isHost && !anteOpen && phase === 'raising' && !betsLocked && (
        <div className="host-lock">
          <button className="mega-btn lock-btn" onClick={lockBets}>
            CLOSE BETTING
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

export default DynamicBettingScreen
