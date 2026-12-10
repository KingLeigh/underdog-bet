import React, { useEffect, useRef, useState } from 'react'
import { useGame } from '../../contexts/GameContext'
import Character from '../Character'
import ChallengeHeader from './ChallengeHeader'
import FighterDuel from './FighterDuel'
import WinnerForm from './WinnerForm'
import CancelChallengeButton from './CancelChallengeButton'
import useBatchedPool from '../../hooks/useBatchedPool'
import { poolMath } from '../../lib/pool'

// Dynamic mode, phases 'ante' → 'raising' → 'locking': one pot, the market
// sets the prices. The ante is blind — the board shows only the opening
// line (seed-only prices, they leak nothing) while everyone commits their
// Free Bet on a side; contestants are already anted on themselves. Once the
// last ante lands (or the Host's countdown settles the stragglers) the tote
// reveals: side totals, live prices and the Bounty pair, all moving in
// 4-second batches so no movement can be pinned on a face — only your own
// stake renders live, to you. On screen the ante phase is just "pick a
// winner" ("ante" is a code word, never UI copy); the pick and the raise
// are the same placeBet underneath — every press exactly one Free Bet,
// committed on the tap, the position line the whole feedback loop.
// (BettingScreen is fixed mode's, untouched; this screen is keyed by
// challenge id like it.)

// Countdown against a server deadline, re-rendering while it runs — the
// same clock-derived pattern as fixed mode's bet lock.
function useDeadline(at) {
  const [now, setNow] = useState(Date.now())
  useEffect(() => {
    if (!at || Date.now() >= at + 1000) return
    const tick = setInterval(() => {
      setNow(Date.now())
      if (Date.now() >= at + 1000) clearInterval(tick)
    }, 250)
    return () => clearInterval(tick)
  }, [at])
  const expired = !!at && now >= at
  return {
    expired,
    secondsLeft: at && !expired ? Math.max(0, Math.ceil((at - now) / 1000)) : null
  }
}

function DynamicBettingScreen({ label, standings, spectator = false }) {
  const {
    gameState,
    players,
    playerPoints,
    playerId,
    isHost,
    placeBet,
    lockAntes,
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

  // The ante is blind: prices come from the seed alone (the opening line —
  // honest quotes that leak nothing about players). After the reveal, the
  // batched tote takes over.
  const market = useBatchedPool(challenge, playerId)
  const opening = poolMath({ seed: challenge.seed, bets: {} })
  const prices = anteOpen
    ? opening.multipliers.map(m => Math.round(m * 100) / 100)
    : market.prices

  // My position, in the one line that is the whole feedback loop: stake,
  // price, and "to win" = balance delta if my side wins (gross − stake).
  // During the ante it is a quote at the opening line; once the tote
  // reveals it is the batched market's integer-exact payout.
  const myStake = myBet ? (anteOpen ? myBet.points : market.myStake) : 0
  const myChoice = myBet ? myBet.choice : null
  const myToWin = myBet
    ? (anteOpen
        ? Math.floor(myStake * opening.pot / opening.sides[myChoice]) - myStake
        : market.payout(myStake, myChoice) - myStake)
    : 0

  // Can I press the button? One Free Bet per press, cumulative ≤ balance
  // (the stake never leaves the balance, so the balance IS the ceiling).
  const canAnte = amPlayer && !myBet && !anteLock.expired && selectedOption !== null
  const canRaise = amPlayer && !!myBet && !anteOpen && !betsLocked &&
    myStake + freeBet <= myBalance

  const pressAnte = () => {
    placeBet(selectedOption, freeBet)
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
    placeBet(myChoice, freeBet)
    setCooling(true)
    coolRef.current = setTimeout(() => setCooling(false), RAISE_COOLDOWN_MS)
  }

  // The veil: the ante clock ran out but no action has reached the server
  // to settle it yet — the room is one tap away from the reveal.
  const veiled = anteOpen && anteLock.expired

  return (
    <div className="challenge-area">
      <ChallengeHeader label={label} challenge={challenge} />

      {/* The TV announces what the room is doing */}
      {spectator && anteOpen && !veiled && (
        <div className="tv-call">🎯 Pick Your Winner!</div>
      )}
      {spectator && !anteOpen && !challenge.betsLockAt && (
        <div className="tv-call">📈 Raise Your Bets!</div>
      )}

      {/* The one non-obvious tap on the phone: the cards are the choice */}
      {anteOpen && amPlayer && !myBet && !veiled && selectedOption === null && (
        <div className="pick-winner-hint">Pick Your Winner</div>
      )}

      <FighterDuel
        challenge={challenge}
        interactive={amPlayer && anteOpen && !myBet && !veiled}
        selectedOption={selectedOption}
        myBet={myBet}
        onPick={setSelectedOption}
        prices={prices}
        oddsNote={anteOpen ? 'opening line' : 'payout'}
      />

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

      {/* Ante countdown: last chance for anyone who hasn't tapped */}
      {anteOpen && amPlayer && !myBet && challenge.anteLockAt && !anteLock.expired && (
        <div className="lock-countdown">
          <span className="lock-count-num">{anteLock.secondsLeft}</span>
          <span className="lock-count-label">Last chance to pick!</span>
        </div>
      )}

      {/* The veil: antes are in, the next tap reveals the market */}
      {veiled && (
        <div className="lock-status">🙈 Picks are in — opening the market…</div>
      )}

      {/* My position: the line that re-renders after every press. A
          contestant's ante was placed for them the moment betting opened. */}
      {myBet && (
        <div className="bet-locked">
          <span className="bet-line">
            {/* The stake is keyed by value: a landed raise replays the pop */}
            ✓ {amContestant ? 'You’re in — ' : 'You have '}<b key={myStake} className="stake-tick">{myStake}</b> on <b>{amContestant ? 'yourself' : options[myChoice]}</b>
          </span>
          <span className="bet-line">
            at <b className="bet-price">{prices[myChoice]}×</b> to win <b>{myToWin}</b>
          </span>
        </div>
      )}

      {/* THE button: the pick and the raise are the same press underneath
          (placeBet, one Free Bet), but the pick talks no money — picking a
          winner IS the stake, and the position line is the receipt */}
      {canAnte && (
        <button className="mega-btn mega-snug" onClick={pressAnte}>
          PICK {(options[selectedOption] || '').toUpperCase()} TO{' '}WIN{' '}★
        </button>
      )}
      {canRaise && (
        <button
          className={`mega-btn mega-snug ${cooling ? 'cooling' : ''}`}
          disabled={cooling}
          onClick={pressRaise}
        >
          RAISE {freeBet} ON {amContestant ? 'YOURSELF' : (options[myChoice] || '').toUpperCase()} ★
        </button>
      )}
      {amPlayer && !!myBet && !anteOpen && !betsLocked && !canRaise && (
        <div className="raise-dry">Not enough Points for another raise</div>
      )}

      {/* Status lines around the final lock, as in fixed mode */}
      {challenge.betsLockAt && !betsLocked && (
        <div className="lock-status">🔒 Betting closes in {betsLock.secondsLeft}s</div>
      )}
      {betsLocked && (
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

      {/* Host: settle a room that won't tap, then lock, then judge */}
      {isHost && anteOpen && !challenge.anteLockAt && (
        <div className="host-lock">
          <button className="mega-btn lock-btn" onClick={lockAntes}>
            LOCK PICKS
          </button>
        </div>
      )}
      {/* The veil's exit: ante settlement is lazy (the server settles at
          the next action, whatever it is), so the host's reveal just pokes
          it with lockAntes — settled first, then gate-refused as a silent
          no-op. If the host's clock ran ahead of the server's, it lands as
          a legal lockAntes and merely restarts the 10s countdown. */}
      {isHost && veiled && (
        <div className="host-lock">
          <button className="mega-btn" onClick={lockAntes}>
            REVEAL THE MARKET ★
          </button>
        </div>
      )}
      {isHost && !anteOpen && !challenge.betsLockAt && (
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

export default DynamicBettingScreen
