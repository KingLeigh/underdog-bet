import React, { useEffect, useState } from 'react'
import { useGame } from '../../contexts/GameContext'
import { splitSeed } from '../../lib/pool'
import { openingLine } from '../../lib/odds'

// Between Challenges (game.challenge is null): the host browses the
// unresolved schedule with ‹ › and starts the next Challenge (or abandons
// it); everyone else gets ready. An exhausted schedule ends the night.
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

  // The line splits the house's seed between the sides; the total seed is
  // also the Challenge winner's flat Bounty. The quoted prices are the
  // opening line — net, 1dp, the clean Skills ratio the fighter cards
  // will quote (the pool itself settles on the integer split underneath).
  const totalSeed = dynamic
    ? (gameState?.houseBet || 0) * (gameState?.players?.length || 0)
    : 0
  const [seedFav, seedDog] = dynamic ? splitSeed(totalSeed, derivedDogOdds) : [0, 0]
  const openingPrices = dynamic ? openingLine([1, derivedDogOdds]) : null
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
      <div className="round-strip">{label}</div>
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
                <div className="category-title">{viewed.name || viewed.category}</div>
                {viewed.name ? <div className="category-sub">{viewed.category}</div> : null}
                <p className="next-teaser">
                  <b>{playerNames[viewed.highId] || '?'}</b>
                  <span className="teaser-skill" title={`Skill #${viewed.highSkill} in ${viewed.category}`}>#{viewed.highSkill}</span>
                  {' vs '}
                  <b>{playerNames[viewed.lowId] || '?'}</b>
                  <span className="teaser-skill" title={`Skill #${viewed.lowSkill} in ${viewed.category}`}>#{viewed.lowSkill}</span>
                </p>
              </div>
              <button
                className="nav-arrow"
                onClick={() => setPos(p => Math.min(maxPos, p + 1))}
                disabled={pos >= maxPos}
                aria-label="Next Challenge"
              >›</button>
            </div>
            <div className="pre-odds">
              {dynamic ? (
                // Display-only: the Skills set the line, the host just opens
                <span className="pre-odds-label">
                  <b>{playerNames[viewed.highId] || 'Favorite'}</b> opens at <b className="pre-odds-price">{openingPrices[0]}×</b>
                  <span className="pre-odds-dot"> · </span>
                  <b>{playerNames[viewed.lowId] || 'Underdog'}</b> at <b className="pre-odds-price">{openingPrices[1]}×</b>
                </span>
              ) : (
                <>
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
                </>
              )}
              <span className="pre-odds-hint">
                {dynamic
                  ? <>House opens <b>{seedFav}</b> on {playerNames[viewed.highId] || 'the Favorite'} · <b>{seedDog}</b> on {playerNames[viewed.lowId] || 'the Underdog'} — the winner’s Bounty is <b>{totalSeed}</b></>
                  : <>Skill gap suggests <b>{defaultDogOdds}×</b> · {playerNames[viewed.highId] || 'Favorite'} pays <b>1×</b></>}
              </span>
            </div>
            <button className="mega-btn mega-snug" onClick={() => startChallenge(viewed.number, dogOddsToStart)}>
              START THE CHALLENGE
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
            <div className="category-title">That's the Show!</div>
            <p className="waiting-line">
              {schedule.some(m => m.skipped)
                ? `Every scheduled Challenge is done: ${schedule.filter(m => m.played).length} played, ${schedule.filter(m => m.skipped).length} abandoned 🎉`
                : 'Every scheduled Challenge is played 🎉'}
            </p>
            <button className="mega-btn" onClick={finishGame}>
              FINISH GAME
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
