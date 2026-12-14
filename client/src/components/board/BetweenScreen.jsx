import React, { useEffect, useState } from 'react'
import { useGame } from '../../contexts/GameContext'
import { openingLine } from '../../lib/odds'
import ChallengePlate from './ChallengePlate'
import FighterDuel from './FighterDuel'

// Between Challenges (game.challenge is null): the host browses the
// unresolved schedule with ‹ › and starts the next Challenge (or abandons
// it); everyone else gets ready. An exhausted schedule ends the night.
// The Host's preview is the picking screen's own layout — the marquee over
// the two fighter cards, at the prices they will open on — so what the
// Host checks is exactly what the Players are about to see (2026-12-12;
// it used to be a text summary of the same facts).
// In Classic the host sets the Underdog's odds here; in Dynamic there is
// nothing to set — the opening line comes straight from the matchup's
// Skills (decided 2026-12-09, killing the stepper: fewer Host inputs).
// The browsing position lives in GameBoard so a cancelled Challenge comes
// back at the same place.
function BetweenScreen({ label, viewed, pos, maxPos, setPos, spectator = false }) {
  const {
    playerNames,
    isHost,
    startChallenge,
    finishGame,
    abandonChallenge,
    gameState
  } = useGame()

  const schedule = Array.isArray(gameState?.schedule) ? gameState.schedule : []
  const dynamic = gameState?.bettingMode === 'dynamic'

  // Classic: the host steps the Underdog's odds; the skill gap provides
  // the starting suggestion (favorite stays 1x)
  const defaultDogOdds = viewed
    ? Math.min(4, 1 + 0.5 * Math.max(1, viewed.gap || 1))
    : 2
  const [nextDogOdds, setNextDogOdds] = useState(defaultDogOdds)

  // Dynamic: the line IS the Skills — dogOdds = lowSkill / highSkill
  // (#1 vs #2 opens 2x, #2 vs #3 opens 1.5x; self-capped at the Category
  // count since Skills are ranks of the Categories). The market corrects
  // any line the crowd disagrees with, and the flat Bounty means a wrong
  // line costs only bounded house subsidy, never the prize.
  const derivedDogOdds = viewed
    ? Math.round(((viewed.lowSkill || 1) / Math.max(1, viewed.highSkill || 1)) * 100) / 100
    : 2
  const dogOddsToStart = dynamic ? derivedDogOdds : nextDogOdds

  // Dynamic: the house's whole seed is the Challenge winner's Bounty, and
  // the quoted prices are the opening line — net, 1dp, the clean Skills
  // ratio (the pool itself settles on the integer split underneath).
  const totalSeed = dynamic
    ? (gameState?.houseBet || 0) * (gameState?.players?.length || 0)
    : 0
  const openingPrices = dynamic ? openingLine([1, derivedDogOdds]) : null
  // The Bounty this Challenge will carry, where it is known before a Bet
  // lands: Dynamic's seed, or Classic's Fixed amount (Average and Max
  // are made of the Bets, so they have nothing to show yet)
  const knownBounty = dynamic
    ? totalSeed
    : gameState?.bounty === 'Fixed' ? (gameState?.bountyAmount || 0) : 0
  // The Challenge as the fighter cards will show it once it is called
  const preview = viewed ? {
    options: [playerNames[viewed.highId] || '?', playerNames[viewed.lowId] || '?'],
    odds: [1, dogOddsToStart],
    contestants: [viewed.highId, viewed.lowId],
    category: viewed.category
  } : null
  const [skipConfirm, setSkipConfirm] = useState(false)
  const viewedKey = viewed ? viewed.number : 'none'
  useEffect(() => {
    setNextDogOdds(defaultDogOdds)
    setSkipConfirm(false)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [viewedKey, schedule.length])
  useEffect(() => {
    if (!skipConfirm) return
    const t = setTimeout(() => setSkipConfirm(false), 4000)
    return () => clearTimeout(t)
  }, [skipConfirm])

  return (
    <div className="challenge-area">
      {label && <div className="round-strip">{label}</div>}
      {isHost ? (
        viewed ? (
          <>
            <div className="challenge-nav">
              <button
                className="nav-arrow"
                onClick={() => setPos(p => Math.max(0, p - 1))}
                disabled={pos === 0}
                aria-label="Previous Challenge"
              >‹</button>
              <div className="challenge-nav-body">
                <div className="category-title">Next Challenge</div>
              </div>
              <button
                className="nav-arrow"
                onClick={() => setPos(p => Math.min(maxPos, p + 1))}
                disabled={pos >= maxPos}
                aria-label="Next Challenge"
              >›</button>
            </div>
            <ChallengePlate
              name={viewed.name}
              category={viewed.category}
              bounty={knownBounty > 0 ? knownBounty : null}
            />
            <FighterDuel challenge={preview} prices={openingPrices} opening={dynamic} />
            {/* Classic: the one thing the Host sets is what the Underdog
                pays, and the card above shows it as they step it */}
            {!dynamic && (
              <div className="pre-odds">
                <span className="pre-odds-label">
                  <b>{playerNames[viewed.lowId] || 'Underdog'}</b> pays
                </span>
                <div className="odds-stepper">
                  <button
                    type="button"
                    onClick={() => setNextDogOdds(o => Math.max(1, +(o - 0.5).toFixed(1)))}
                    disabled={nextDogOdds <= 1}
                  >−</button>
                  <span>{nextDogOdds}×</span>
                  <button
                    type="button"
                    onClick={() => setNextDogOdds(o => Math.min(10, +(o + 0.5).toFixed(1)))}
                    disabled={nextDogOdds >= 10}
                  >+</button>
                </div>
                <span className="pre-odds-hint">Skill gap suggests <b>{defaultDogOdds}×</b></span>
              </div>
            )}
            <button className="mega-btn mega-snug" onClick={() => startChallenge(viewed.number, dogOddsToStart)}>
              CALL THE PLAYERS
            </button>
            <div className="pre-challenge-tools">
              <button
                onClick={() => {
                  if (skipConfirm) { setSkipConfirm(false); abandonChallenge(viewed.number) }
                  else setSkipConfirm(true)
                }}
                className={`cancel-btn ${skipConfirm ? 'danger' : ''}`}
              >
                {skipConfirm ? 'Abandon this Challenge — sure?' : 'Abandon Challenge'}
              </button>
            </div>
          </>
        ) : (
          <>
            <div className="category-title">Drum Roll Please…</div>
            <button className="mega-btn mega-snug" onClick={finishGame}>
              REVEAL WINNERS
            </button>
          </>
        )
      ) : viewed ? (
        <>
          <div className="category-title">Hold Tight…</div>
          <p className="waiting-line">The Host is setting up the next Challenge</p>
        </>
      ) : (
        // Nothing left to set up: the Host's next tap crowns the champion.
        // On the TV this is the drumroll, alone in the middle of the screen
        <div className={`category-title${spectator ? ' tv-drumroll' : ''}`}>And the Winner Is…</div>
      )}
    </div>
  )
}

export default BetweenScreen
