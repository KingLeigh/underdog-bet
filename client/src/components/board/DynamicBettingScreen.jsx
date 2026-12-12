import React, { useEffect, useRef, useState } from 'react'
import { useGame } from '../../contexts/GameContext'
import Character from '../Character'
import ChallengeHeader from './ChallengeHeader'
import FighterDuel from './FighterDuel'
import WinnerForm from './WinnerForm'
import BetSlip from './BetSlip'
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
// committed on the tap, the bet slip the whole feedback loop.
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
  const raisingOpen = amPlayer && !!myBet && !anteOpen && !betsLocked
  const canRaise = raisingOpen && myStake + freeBet <= myBalance
  const pointsLeft = Math.max(0, myBalance - myStake)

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

  // A Player's phone leads with their own next move (or, with nothing to
  // do, the state of play): the same words the TV is calling to the room.
  const settled = amContestant ? 'You\u2019re Competing' : 'You\u2019re In'
  const call = !amPlayer ? null
    : veiled ? 'Picks Are In'
    : betsLocked ? 'Bets Are Locked'
    : !myBet ? 'Pick Your Winner'
    : anteOpen ? settled
    : canRaise ? 'Raise Your Bet'
    : settled

  return (
    <div className="challenge-area">
      <ChallengeHeader label={label} challenge={challenge} call={call} spectator={spectator} />

      {/* The TV announces what the room is doing */}
      {/* ...through the Host's final 10 seconds too, and on to the lock:
          one element, so the call's slot never empties and the cards
          never jump (only the veil, below, takes its place) */}
      {spectator && !veiled && (
        <div className="tv-call">
          {anteOpen ? '🎯 Pick Your Winner!' : betsLocked ? '🔒 Bets Are Locked' : '📈 Raise Your Bets!'}
        </div>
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
        opening={anteOpen}
        // Each side's whole pool, the House's seed included: the two cards
        // add up to the pot (decided 2026-12-12)
        pools={anteOpen ? null : market.sides}
      />

      {/* THE pick button sits directly under the cards and ABOVE the pick
          clock: the two things a player taps under pressure never move
          when the clock changes voice at 10 seconds. (The pick and the
          raise are the same press underneath — placeBet, one Free Bet —
          but the pick talks no money: picking a winner IS the stake, and
          the bet slip is the receipt.) */}
      {canAnte && (
        <button className="mega-btn mega-snug" onClick={pressAnte}>
          PICK {(options[selectedOption] || '').toUpperCase()} TO WIN
        </button>
      )}

      {/* The tote, once raising opens: the money on each side is on its
          card; this line is the whole pot, batched. */}
      {!anteOpen && (
        <div className="tote-strip">
          {/* Keyed by value: a batch tick remounts the pot so its bump
              animation runs — anonymous heat, never a face (TV theatre
              follows the disclosure levels; see TODO.md, visibility) */}
          <span className="tote-pot" key={market.pot}>Pot {market.pot}</span>
        </div>
      )}

      {/* The pick clock (60s or everyone-in), for anyone who hasn't
          tapped. On a phone it is one quiet line that turns red for the
          last 10 seconds: nothing moves under a thumb. The TV is the
          room's clock, so there the last 10 seconds are the loud number,
          in a slot (.pick-clock) tall enough that the switch shifts
          nothing. */}
      {pickClockRunning && mustPick && !spectator && !veiled && (
        <div className={`lock-status${anteLock.secondsLeft <= 10 ? ' urgent' : ''}`}>
          {anteLock.secondsLeft}s left
        </div>
      )}
      {pickClockRunning && spectator && (
        <div className="pick-clock tv">
          {anteLock.secondsLeft > 10 ? (
            <div className="lock-status tv">{anteLock.secondsLeft}s left</div>
          ) : (
            <div className="lock-countdown tv">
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
        <div className="lock-status">Raising begins in {anteLock.secondsLeft}s</div>
      )}

      {/* The veil: the pick clock has run out here, and the server is
          about to open the market */}
      {veiled && (
        <div className={`lock-status${tv}`}>{call ? 'Opening the market…' : '🙈 Picks are in — opening the market…'}</div>
      )}

      {/* My bet: the slip that re-renders after every press, with the raise
          inside it — one Free Bet per press. A contestant's first bet was
          placed for them the moment betting opened. */}
      {myBet && (
        <BetSlip
          stake={myStake}
          side={amContestant ? 'Yourself' : options[myChoice]}
          toWin={myToWin}
          price={prices[myChoice]}
          foot={!raisingOpen ? null
            : canRaise || pointsLeft === 0 ? <><b>{pointsLeft}</b> Points left to raise with</>
            : <><b>{pointsLeft}</b> Points left: not enough for another raise</>}
        >
          {canRaise && (
            <button
              className={`mega-btn ${cooling ? 'cooling' : ''}`}
              disabled={cooling}
              onClick={pressRaise}
            >
              RAISE {freeBet}
            </button>
          )}
          {raisingOpen && pointsLeft === 0 && (
            <button className="mega-btn" disabled>ALL IN</button>
          )}
        </BetSlip>
      )}

      {/* Status lines around the final lock, as in fixed mode */}
      {challenge.betsLockAt && !betsLocked && (
        <div className={`lock-status${tv}`}>🔒 Betting closes in {betsLock.secondsLeft}s</div>
      )}
      {/* A Player's headline already says so */}
      {betsLocked && !spectator && !call && (
        <div className="lock-status locked">🔒 Bets are locked</div>
      )}

      {/* During the ante: who's in, who's still deciding — participation
          only, and the chip's colour is the whole message. No amounts, no
          sides; the chips retire at the reveal. */}
      {anteOpen && (
        <div className="bet-chips ante-chips">
          {standings.map((p) => {
            const anted = !!bets[p.id]
            // The 'placed' class landing on the chip runs the ante pop —
            // the roll-call flourish (participation is already public;
            // side hidden, amount fixed, so the pop leaks nothing)
            return (
              <span key={p.id} className={`bet-chip ${anted ? 'placed' : 'waiting'}`}>
                {p.leader ? <span className="bet-chip-crown">🏆</span> : null}
                <span className="bet-chip-character"><Character pid={p.id} /></span>
                <span className="bet-chip-name">{p.name}</span>
                <span className="sr-only">{anted ? 'in' : 'still to pick'}</span>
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
