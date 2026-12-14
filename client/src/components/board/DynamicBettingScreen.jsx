import React, { useEffect, useRef, useState } from 'react'
import { useGame } from '../../contexts/GameContext'
import Character from '../Character'
import ChallengeHeader from './ChallengeHeader'
import FighterDuel from './FighterDuel'
import PotArena from './PotArena'
import InProgressScreen from './InProgressScreen'
import BetSlip from './BetSlip'
import CancelChallengeButton from './CancelChallengeButton'
import useBatchedPool from '../../hooks/useBatchedPool'
import useDeadline from '../../hooks/useDeadline'
import { openingLine } from '../../lib/odds'

// Dynamic mode, phases 'ante' → 'raising' → 'locking': one pot, the market
// sets the prices. The ante is blind — the board shows only the opening
// line (the clean Skills ratio, it leaks nothing) while everyone commits
// their Free Bet on a side; contestants are already anted on themselves.
// The clocks run the show (2026-12-11): picking gets 60 seconds, or 10
// from the moment everyone is in (the room's notice that raising is about
// to open, 2026-12-12), then the pot arena reveals on a 30-second raising clock that
// every raise extends to at least 15 quiet seconds — the host's one
// control is CLOSE BETTING, which clamps it to 10. The tote: side totals
// and live prices, all moving in 4-second batches so no movement can be
// pinned on a face — only your own stake renders live, to you. On screen the ante phase is just "pick a
// winner" ("ante" is a code word, never UI copy); the pick and the raise
// are the same placeBet underneath — every press exactly one Free Bet,
// committed on the tap, the bet slip the whole feedback loop.
// When the closing clock runs out the stage goes to InProgressScreen, where
// the Challenge is played and the host names the winner — and comes back
// here if a late raise reopens the clock. (BettingScreen is fixed mode's;
// this screen is keyed by challenge id like it.)

function DynamicBettingScreen({ label, standings, spectator = false }) {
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

  const anteLock = useDeadline(challenge.anteLockAt)
  const betsLock = useDeadline(challenge.betsLockAt)
  const betsLocked = !!challenge.betsLockAt && betsLock.expired
  // The ante is blind: the board quotes the opening line — the clean
  // ratio off the Skills, leaking nothing about players. After the
  // reveal, the batched tote takes over with live net prices.
  const market = useBatchedPool(challenge, playerId)
  const opening = openingLine(challenge.odds)
  const prices = anteOpen ? opening : market.prices
  // The opening beat: the market is open but the tote still shows the
  // seed alone at the opening line; the Picks land on it two seconds in.
  // Until they do, the slip keeps quoting the line, as it did while picking.
  const quoted = anteOpen || market.opening

  // My position, in the one line that is the whole feedback loop: stake,
  // net price, and "to win" = profit if my side wins. During the ante the
  // pair multiplies exactly (stake × quoted line); once the tote reveals,
  // "to win" is the batched market's integer-exact payout and the 1dp
  // price is its rounded face.
  const myStake = myBet ? (quoted ? myBet.points : market.myStake) : 0
  const myChoice = myBet ? myBet.choice : null
  const myToWin = myBet
    ? (quoted
        ? Math.floor(myStake * opening[myChoice])
        : market.payout(myStake, myChoice) - myStake)
    : 0

  // Can I press the button? One Free Bet per press, cumulative ≤ balance
  // (the stake never leaves the balance, so the balance IS the ceiling).
  // The last press is whatever is left: with 8 Points to go the button
  // says RAISE 8, so nobody is stuck holding Points they cannot play.
  const canAnte = amPlayer && !myBet && !anteLock.expired && selectedOption !== null
  const raisingOpen = amPlayer && !!myBet && !anteOpen
  const pointsLeft = Math.max(0, myBalance - myStake)
  const raiseBy = Math.min(freeBet, pointsLeft)
  const canRaise = raisingOpen && raiseBy > 0

  const pressAnte = () => {
    placeBet(selectedOption, freeBet, false)
    setSelectedOption(null)
  }

  // Each raise press commits instantly and irreversibly (no undo by
  // design), so the button recharges for a second afterwards: party
  // fingers can't machine-gun a balance away, and the press is felt.
  // Client-only — the server already enforces the size of a raise (one
  // Free Bet, or the last of the balance) and solvency.
  const RAISE_COOLDOWN_MS = 1000
  const [cooling, setCooling] = useState(false)
  const coolRef = useRef(null)
  useEffect(() => () => clearTimeout(coolRef.current), [])
  const pressRaise = () => {
    if (cooling) return
    placeBet(myChoice, raiseBy, true)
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
  // Picking ends on the clock, or 10 seconds after the last pick lands:
  // the server pulls the clock in to that notice, so once everyone is in
  // the same countdown is the room's warning that raising is about to open
  const waitingOn = players.filter(pid => !bets[pid]).length
  const everyoneIn = anteOpen && waitingOn === 0
  const secs = n => `${n} second${n === 1 ? '' : 's'}`

  // A Player's phone leads with their own next move (or, with nothing to
  // do, the state of play): the same words the TV is calling to the room.
  const settled = amContestant ? 'You\u2019re Competing' : 'You\u2019re In'
  // The TV (and a Host who only runs the show) calls the room's move.
  // "Picks Are In" holds through the opening beat, until they land.
  const call = veiled || market.opening ? 'Picks Are In'
    : !amPlayer ? (!anteOpen ? 'Raise Your Bets' : everyoneIn ? 'Get Ready\u2026' : 'Pick Your Winner')
    : !myBet ? 'Pick Your Winner'
    : anteOpen ? 'Get Ready\u2026'
    : canRaise ? 'Raise Your Bet'
    : settled

  // Bets are locked: the Challenge is on, at the prices the market closed on
  if (betsLocked) {
    return (
      <InProgressScreen
        label={label}
        prices={market.prices}
        pot={market.pot}
        spectator={spectator}
        slip={myBet ? {
          stake: myStake,
          side: amContestant ? 'Yourself' : options[myChoice],
          toWin: myToWin,
          price: prices[myChoice]
        } : null}
      />
    )
  }

  return (
    <div className="challenge-area">
      <ChallengeHeader label={label} challenge={challenge} call={call} spectator={spectator} />

      {/* The fighter cards are for picking. Once the market opens, the
          pot takes the stage with the two fighters over its ends. */}
      {anteOpen ? (
        <FighterDuel
          challenge={challenge}
          interactive={amPlayer && !myBet && !veiled}
          // A card tapped but never confirmed stops being "selected" once
          // the pick clock has put this Player on the Favorite
          selectedOption={myBet ? null : selectedOption}
          myBet={myBet}
          onPick={setSelectedOption}
          prices={prices}
          opening
        />
      ) : (
        <PotArena
          challenge={challenge}
          // Each side's whole pool, the House's seed included: the two
          // sides add up to the pot (decided 2026-12-12). For the opening
          // beat that is the seed alone; then the Picks land as one batch.
          sides={market.sides}
          pot={market.pot}
          prices={prices}
          myChoice={myChoice}
          tv={spectator}
        />
      )}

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

      {/* The pick clock (60s, or 10 once everyone is in), for anyone who hasn't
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
              <span className="lock-count-label">{everyoneIn ? 'Raising begins!' : 'Last chance to pick!'}</span>
            </div>
          )}
        </div>
      )}
      {/* Everyone who has nothing left to tap — the Host running the
          show, the contestants, the Players already in — still needs to
          know what the room is waiting for: the picks still owed, or the
          clock, whichever comes first. One quiet line, never the shout.
          Once everyone is in, it is the 10-second warning before raising. */}
      {pickClockRunning && !spectator && !mustPick && !veiled && (
        <div className="lock-status">
          {everyoneIn
            ? `Raising begins in ${anteLock.secondsLeft}s`
            : `Waiting on ${waitingOn} more pick${waitingOn === 1 ? '' : 's'}, or ${secs(anteLock.secondsLeft)}`}
        </div>
      )}

      {/* The veil: the pick clock has run out here, and the server is
          about to open the market */}
      {veiled && (
        <div className={`lock-status${tv}`}>Opening the market…</div>
      )}

      {/* The closing clock sits right under the pot and above the slip: the
          two things that move — the money and the time left — read together */}
      {challenge.betsLockAt && (
        <div className={`lock-status${tv}${betsLock.secondsLeft <= 10 ? ' urgent' : ''}`}>🔒 Betting closes in {betsLock.secondsLeft}s</div>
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
          foot={canRaise ? <><b>{pointsLeft}</b> {pointsLeft === 1 ? 'Point' : 'Points'} remaining</> : null}
        >
          {canRaise && (
            <button
              className={`mega-btn ${cooling ? 'cooling' : ''}`}
              disabled={cooling}
              onClick={pressRaise}
            >
              RAISE {raiseBy}
            </button>
          )}
          {raisingOpen && pointsLeft === 0 && (
            <button className="mega-btn" disabled>YOU’RE ALL IN</button>
          )}
        </BetSlip>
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
      {isHost && !anteOpen && phase === 'raising' && (
        <div className="host-lock">
          {/* Never two greens: a Host who is also playing has RAISE above,
              and the clock closes the betting anyway, so this one steps
              down to violet */}
          <button className={`mega-btn lock-btn${raisingOpen ? ' violet' : ''}`} onClick={lockBets}>
            CLOSE BETTING
          </button>
        </div>
      )}
      {isHost && <CancelChallengeButton />}
    </div>
  )
}

export default DynamicBettingScreen
