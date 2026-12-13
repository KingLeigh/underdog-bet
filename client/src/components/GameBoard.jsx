import React, { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useGame } from '../contexts/GameContext'
import SettingsPanel from './SettingsPanel'
import GameLobby from './GameLobby'
import Character from './Character'
import { orderStandings } from '../lib/standings'
import useDeadline from '../hooks/useDeadline'
import StandingsTable from './board/StandingsTable'
import WinnerScreen from './board/WinnerScreen'
import BetweenScreen from './board/BetweenScreen'
import VersesScreen from './board/VersesScreen'
import BettingScreen from './board/BettingScreen'
import DynamicBettingScreen from './board/DynamicBettingScreen'
import ResultScreen from './board/ResultScreen'
import './GameBoard.css'

// The stage frame. One screen owns the stage at a time, picked straight off
// the server's state — game.status, then challenge.phase (lib/flow.js on
// the server is the authority; the client just renders the phase it is
// given):
//   finished            → WinnerScreen
//   no challenge        → BetweenScreen (host picks the next Challenge)
//   phase 'verses'      → VersesScreen (introductions, betting closed)
//   phase 'betting' /
//         'locking'     → BettingScreen (fixed odds: the market, then the
//                         countdown) — in Dynamic mode the live phases
//                         ('ante'/'raising'/'locking') go to
//                         DynamicBettingScreen instead. Once the lock
//                         clock runs out, either one hands the stage to
//                         InProgressScreen while the Challenge is played
//   phase 'resolved'    → ResultScreen (until the host moves on)
// Everything below the screen (standings, game info, footer) is the frame.
//
// spectator: the presentation (TV) screen at /tv/:gameId — the same stage
// the players see, watched without a seat, so every player- and
// host-specific control simply drops away (no playerId, not host).
function GameBoard({ spectator = false }) {
  const { gameId } = useParams()
  const [isConnected, setIsConnected] = useState(false)
  const {
    gameState,
    players,
    playerPoints,
    playerNames,
    challengesPlayed,
    playerId,
    isHost,
    error,
    socket,
    categories,
    playerSkillsets
  } = useGame()

  const challenge = gameState?.challenge || null
  const phase = challenge ? challenge.phase : null
  // Bets locked and the Challenge being played: the bout has the stage to
  // itself, so the frame drops the leaderboard (see InProgressScreen)
  const betsLock = useDeadline(challenge?.betsLockAt)
  const inProgress = !!challenge && phase !== 'verses' && phase !== 'resolved' && betsLock.expired

  // A new screen starts at its top. The page is one long scroll (stage,
  // then the leaderboard), and without this a phone that was scrolled down
  // (reading the standings, or reaching a button low on the page) opened
  // the next screen part-way down, its headline off the top. The betting
  // phases after the pick count as one screen: the page must not jump
  // under a thumb that is about to press RAISE when the Host closes the
  // betting.
  const stage = !gameState ? 'loading'
    : gameState.status !== 'playing' ? gameState.status
    : !challenge ? 'between'
    : phase === 'verses' || phase === 'ante' || phase === 'resolved' ? `${challenge.id}:${phase}`
    : `${challenge.id}:${inProgress ? 'live' : 'betting'}`
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [stage])

  // Monitor connection status
  useEffect(() => {
    if (!socket) return

    const handleConnect = () => setIsConnected(true)
    const handleDisconnect = () => setIsConnected(false)

    socket.on('connect', handleConnect)
    socket.on('disconnect', handleDisconnect)
    setIsConnected(socket.connected)

    return () => {
      socket.off('connect', handleConnect)
      socket.off('disconnect', handleDisconnect)
    }
  }, [socket])

  // The schedule's order never changes; per-challenge played/skipped flags
  // track progress, and the host browses unresolved challenges with ‹ ›,
  // starting whichever one is in view. The position lives here, not in
  // BetweenScreen, so a cancelled Challenge comes back at the same place.
  // (Derived before the loading return below so the hooks always run.)
  const schedule = Array.isArray(gameState?.schedule) ? gameState.schedule : []
  const openChallenges = schedule.filter(m => !m.played && !m.skipped)
  const [viewPos, setViewPos] = useState(0)
  const safePos = Math.min(viewPos, Math.max(0, openChallenges.length - 1))
  const viewed = openChallenges[safePos] || null

  // Whenever the set of unresolved challenges changes (a resolution or a
  // skip), return to the earliest unresolved one
  useEffect(() => {
    setViewPos(0)
  }, [openChallenges.length])

  // Before the start, this same URL shows the lobby (the TV watches it
  // without a seat): one link per player for the whole night
  if (gameState && gameState.status === 'waiting') {
    return <GameLobby spectator={spectator} />
  }

  if (!gameState || (gameState.status !== 'playing' && gameState.status !== 'finished')) {
    return (
      <div className="game-board">
        <div className="stage-content">
          <h2>Loading game...</h2>
        </div>
      </div>
    )
  }

  // Every game runs from its saved schedule
  const challengeLabel = !challenge && !viewed ? 'All Challenges Done' : `Challenge ${challenge && challenge.number
    ? challenge.number
    : viewed
      ? viewed.number
      : schedule.length} of ${schedule.length}`

  const finished = gameState.status === 'finished'
  // Every Challenge played or abandoned, the champion not yet crowned: the
  // podium is next, so the leaderboard steps back and lets it land
  const allDone = !finished && !challenge && openChallenges.length === 0

  // Leaderboard order, ties broken the same way everywhere (lib/standings)
  const standings = orderStandings(
    players.map(pid => ({
      id: pid,
      name: playerNames[pid] || 'Unknown Player',
      points: playerPoints[pid] !== undefined ? playerPoints[pid] : 0,
      isMe: pid === playerId
    })),
    gameState?.stats
  )

  // The one screen that owns the stage right now. Live screens are keyed by
  // challenge id, so every Challenge mounts them fresh (selections, armed
  // cancel buttons and countdown ticks never leak between Challenges).
  const screen = finished ? (
    <WinnerScreen standings={standings} stats={gameState?.stats} spectator={spectator} />
  ) : !challenge ? (
    <BetweenScreen
      label={challengeLabel}
      viewed={viewed}
      pos={safePos}
      maxPos={Math.max(0, openChallenges.length - 1)}
      setPos={setViewPos}
      spectator={spectator}
    />
  ) : phase === 'verses' ? (
    <VersesScreen key={challenge.id} label={challengeLabel} spectator={spectator} />
  ) : phase === 'resolved' ? (
    <ResultScreen key={challenge.id} standings={standings} openCount={openChallenges.length} spectator={spectator} />
  ) : gameState.bettingMode === 'dynamic' ? (
    <DynamicBettingScreen key={challenge.id} label={challengeLabel} standings={standings} spectator={spectator} />
  ) : (
    <BettingScreen key={challenge.id} label={challengeLabel} standings={standings} spectator={spectator} />
  )

  return (
    <div className="game-board">
      <div className="stage-content">

        {screen}

        {error && <div className="error-message">{error}</div>}

        {/* ---- Standings, open below the fold: game state, not reference
             material (results and the finale show it in the stage) ---- */}
        {!finished && phase !== 'resolved' && !allDone && !inProgress && (
          <div className="standings-section">
            <StandingsTable standings={standings} stats={gameState?.stats} />
          </div>
        )}

        {/* ---- Collapsed reference, one disclosure per thing (not on the
             TV: nobody can open it) ---- */}
        {!spectator && (
          <details className="game-details">
            <summary>Game info</summary>
            <SettingsPanel
              gameState={gameState}
              challengesPlayed={challengesPlayed}
              categories={categories}
            />
          </details>
        )}
        {!spectator && categories && categories.length > 0 && (
          <details className="game-details">
            <summary>Skillsets</summary>
            <div className="skillsets-grid">
              {players.map(pid => (
                <div key={pid} className="player-skillset-card">
                  <h4><Character pid={pid} /> {playerNames[pid] || 'Unknown Player'}</h4>
                  <div className="skillset-items">
                    {categories
                      .map(category => ({ category, skill: playerSkillsets[pid]?.[category] || 999 }))
                      .sort((a, b) => a.skill - b.skill)
                      .map(({ category, skill }) => (
                        <div key={category} className="skillset-item">
                          <span className="skill-value">#{skill === 999 ? '–' : skill}</span>
                          <span className="category-name"> {category}</span>
                        </div>
                      ))}
                  </div>
                </div>
              ))}
            </div>
          </details>
        )}

        {isHost && (
          <div className="host-links">
            {/* The night's running order: the Matchmaker screen, read-only
                once the game is running, one tap from here and back */}
            <Link className="show-schedule-link" to={`/game/${gameId}/player/${playerId}/matchmaker`}>
              View Schedule
            </Link>
            <a
              className="show-schedule-link"
              href={`/tv/${gameId}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              Open TV Screen
            </a>
          </div>
        )}

        <div className="stage-footer">
          <span>Game {gameId}</span>
          <span className={isConnected ? 'connected' : 'disconnected'}>
            {isConnected ? '🟢 Connected' : '🔴 Disconnected'}
          </span>
        </div>
      </div>
    </div>
  )
}

export default GameBoard
