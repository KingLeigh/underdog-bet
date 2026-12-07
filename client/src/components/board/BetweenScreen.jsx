import React, { useEffect, useState } from 'react'
import { useGame } from '../../contexts/GameContext'

// Between Challenges (game.challenge is null): the host browses the
// unresolved schedule with ‹ ›, sets the Underdog's odds and starts the
// next Challenge (or abandons it); everyone else gets ready. An exhausted
// schedule ends the night. The browsing position lives in GameBoard so a
// cancelled Challenge comes back at the same place.
function BetweenScreen({ label, viewed, pos, maxPos, setPos }) {
  const {
    playerNames,
    isHost,
    startChallenge,
    finishGame,
    abandonChallenge,
    gameState
  } = useGame()

  const schedule = Array.isArray(gameState?.schedule) ? gameState.schedule : []

  // Host sets the underdog's odds before the challenge goes live; the skill
  // gap provides the starting suggestion (favorite stays 1x)
  const defaultDogOdds = viewed
    ? Math.min(4, 1 + 0.5 * Math.max(1, viewed.gap || 1))
    : 2
  const [nextDogOdds, setNextDogOdds] = useState(defaultDogOdds)

  // Dynamic: the same stepper is also the allocator — the line splits the
  // house's seed between the sides (mirrors pool.splitSeed), and under a
  // House Bounty the seed on a side is that winner's expected prize.
  const dynamic = gameState?.bettingMode === 'dynamic'
  const seedTotal = dynamic
    ? (gameState?.houseBet || 0) * (gameState?.players?.length || 0)
    : 0
  const seedDog = dynamic ? Math.max(1, Math.round(seedTotal / (nextDogOdds + 1))) : 0
  const seedFav = Math.max(1, seedTotal - seedDog)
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
                  <span className="teaser-skill">Skill #{viewed.highSkill}</span>
                  {' vs '}
                  <b>{playerNames[viewed.lowId] || '?'}</b>
                  <span className="teaser-skill">Skill #{viewed.lowSkill}</span>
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
              <span className="pre-odds-label">
                {playerNames[viewed.lowId] || 'Underdog'} pays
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
              <span className="pre-odds-hint">
                {dynamic
                  ? `House opens ${seedFav} on ${playerNames[viewed.highId] || 'the Favorite'} · ${seedDog} on ${playerNames[viewed.lowId] || 'the Underdog'}${gameState?.bounty === 'House' ? ' — the seed sets each winner’s Bounty' : ''}`
                  : `Skill gap suggests ${defaultDogOdds}× · ${playerNames[viewed.highId] || 'Favorite'} pays 1×`}
              </span>
            </div>
            <button className="mega-btn" onClick={() => startChallenge(viewed.number, nextDogOdds)}>
              START THE CHALLENGE ★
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
              FINISH GAME ★
            </button>
          </>
        )
      ) : (
        <>
          <div className="category-title">Get Ready…</div>
          <p className="waiting-line">The Host is setting up the next Challenge</p>
        </>
      )}
    </div>
  )
}

export default BetweenScreen
