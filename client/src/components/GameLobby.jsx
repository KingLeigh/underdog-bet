import React, { useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { useGame } from '../contexts/GameContext'
import SettingsPanel from './SettingsPanel'
import Character from './Character'
import CharacterPicker, { takenBy } from './CharacterPicker'
import { readyPlayers, scheduleStatus } from '../lib/schedule'
import './GameLobby.css'

// The Matchmaker needs 3 ready Players: everyone plays two Challenges, as
// Favorite once and Underdog once, against two different opponents
const MIN_PLAYERS = 3

// spectator: rendered inside the TV screen (GameBoard spectator) while the
// game is waiting — the lobby minus everything tied to a seat
function GameLobby({ spectator = false }) {
  const { gameId } = useParams()
  const {
    gameState,
    players,
    playerNames,
    isHost,
    playerId,
    sendGameAction,
    error,
    categories,
    playerSkillsets,
    saveSkillset,
    removePlayer
  } = useGame()

  // Skillset state
  const [orderedCategories, setOrderedCategories] = useState([])
  const [nextSkill, setNextSkill] = useState(1)
  const [copied, setCopied] = useState(false)
  const [pickingCharacter, setPickingCharacter] = useState(false)
  // Re-ranking a saved Skillset (lobby only: the server refuses it later)
  const [changingSkillset, setChangingSkillset] = useState(false)

  // Deal the Category cards face up, shuffled, with nothing placed
  const dealCards = () => {
    const shuffledCategories = [...(categories || [])].sort(() => Math.random() - 0.5)
    setOrderedCategories(shuffledCategories.map((category) => ({
      id: category,
      name: category,
      skill: null
    })))
    setNextSkill(1)
  }

  // Shuffle the Category cards once per Category list. Every state update
  // brings a fresh categories array, so key on its contents: otherwise anyone
  // else joining or saving wipes a Skillset that is half placed.
  const categoriesKey = (categories || []).join('\n')
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useEffect(dealCards, [categoriesKey])

  const startChangingSkillset = () => {
    dealCards()
    setChangingSkillset(true)
  }

  const startGame = () => {
    if (isHost) {
      sendGameAction('startGame', {})
    }
  }

  // Skillset: click to assign the next skill; click the latest to undo
  const handleCategoryClick = (categoryId) => {
    setOrderedCategories(prevCategories => {
      return prevCategories.map(category => {
        if (category.id === categoryId) {
          if (category.skill === null) {
            return { ...category, skill: nextSkill }
          } else if (category.skill === nextSkill - 1) {
            return { ...category, skill: null }
          }
        }
        return category
      })
    })

    const clickedCategory = orderedCategories.find(cat => cat.id === categoryId)
    if (clickedCategory && clickedCategory.skill === null) {
      setNextSkill(prevSkill => prevSkill + 1)
    } else if (clickedCategory && clickedCategory.skill === nextSkill - 1) {
      setNextSkill(prevSkill => prevSkill - 1)
    }
  }

  const allCategoriesPlaced = orderedCategories.every(category => category.skill !== null)

  const handleSubmit = (e) => {
    e.preventDefault()
    const skillset = {}
    orderedCategories.forEach(item => {
      skillset[item.name] = item.skill
    })
    saveSkillset(skillset)
    setChangingSkillset(false)
  }

  const copyGameId = () => {
    const fullUrl = `${window.location.origin}?game=${gameId}`
    navigator.clipboard.writeText(fullUrl)
    setCopied(true)
    setTimeout(() => setCopied(false), 2500)
  }

  if (!gameState) {
    return (
      <div className="lobby">
        <div className="lobby-loading">
          <div className="round-strip">Connecting…</div>
          <h2>Joining the game</h2>
          <button onClick={() => window.location.href = '/'} className="mega-btn violet">
            BACK TO HOME
          </button>
        </div>
      </div>
    )
  }

  const amPlayer = players.includes(playerId)

  // Every game runs from a Matchmaker schedule: Start unlocks only once
  // saved challenges cover exactly the current set of ready players.
  // A roster change (player removed, or someone newly ready) makes a saved
  // schedule stale (lib/schedule).
  const readyCount = readyPlayers(gameState).length
  const notReadyCount = players.length - readyCount
  // A playing Host who hasn't ranked their Categories is one of the "not
  // ready": the start benches them to Host only (never removes them)
  const hostNotReady = isHost && amPlayer && !playerSkillsets[playerId]
  const schedule = scheduleStatus(gameState)
  const scheduleFresh = schedule === 'fresh'
  const scheduleStale = schedule === 'stale'
  // The Host's next step is one of two: draw up the schedule, or — it is
  // saved and still covers everyone ready — start the game. Each is the
  // screen's one big button in its turn.
  const matchmakerUrl = `/game/${gameId}/player/${playerId}/matchmaker`
  const needsSchedule = readyCount >= MIN_PLAYERS && !scheduleFresh

  return (
    <div className="lobby">
      <div className="lobby-content">
        <div className="round-strip">Game Lobby</div>
        <button className="game-code" onClick={copyGameId} title="Copy the invite link">
          {gameId}
        </button>
        <button className="copy-link" onClick={copyGameId}>
          {copied ? '✓ Invite link copied!' : 'Copy invite link'}
        </button>
        {isHost && (
          <a
            className="copy-link tv-link"
            href={`/tv/${gameId}`}
            target="_blank"
            rel="noopener noreferrer"
          >
            Open the TV screen
          </a>
        )}

        {/* Players (an emcee host is not shown — they have no row in the game) */}
        <div className="player-chips">
          {players.map((pid) => (
            <div
              key={pid}
              className={`player-chip ${playerSkillsets[pid] ? 'ready' : 'waiting'}`}
            >
              {pid === playerId && !spectator ? (
                <button
                  type="button"
                  className="chip-character mine"
                  title="Change your character"
                  onClick={() => setPickingCharacter(p => !p)}
                >
                  <Character pid={pid} />
                </button>
              ) : (
                <span className="chip-character"><Character pid={pid} /></span>
              )}
              <span className="chip-name">
                {playerNames[pid] || 'Unknown Player'}
              </span>
              <span className="chip-state">
                {playerSkillsets[pid] ? '✓ ready' : 'not ready'}
              </span>
              {isHost && pid !== gameState.host && (
                <button
                  className="kick-btn"
                  title={`Remove ${playerNames[pid] || 'Player'} from the game`}
                  onClick={() => removePlayer(pid)}
                >
                  ✕
                </button>
              )}
            </div>
          ))}
        </div>

        {/* Your character: tap your own chip's character (or this link) to swap
            it for any character nobody else holds */}
        {amPlayer && !spectator && (
          <button type="button" className="copy-link character-link" onClick={() => setPickingCharacter(p => !p)}>
            {pickingCharacter ? 'Done' : 'Change your character'}
          </button>
        )}
        {amPlayer && !spectator && pickingCharacter && (
          <div className="lobby-character-picker">
            <CharacterPicker
              label={null}
              value={gameState.playerCharacters?.[playerId]}
              taken={takenBy(gameState, playerId)}
              onChange={(id) => {
                sendGameAction('setCharacter', { character: id })
                setPickingCharacter(false)
              }}
            />
          </div>
        )}

        {/* Skillset (players only — an emcee host has no Skillset) */}
        {amPlayer && (!playerSkillsets[playerId] || changingSkillset) && (
          <div className="skillset-stage">
            <div className="skillset-title">Your Skillset</div>
            <p className="skillset-hint">
              Rank your own ability in these Categories, from strongest (1) to weakest.
            </p>
            {changingSkillset && schedule !== 'none' && (
              <p className="skillset-hint warn">
                Saving a different Skillset clears the saved schedule: the Host will need to make a new one.
              </p>
            )}

            <form onSubmit={handleSubmit}>
              <div className="skill-cards">
                {orderedCategories.map((item) => {
                  const isClickable = item.skill === null || item.skill === nextSkill - 1
                  const isLatest = item.skill === nextSkill - 1

                  return (
                    <button
                      type="button"
                      key={item.id}
                      className={`skill-card ${item.skill ? 'placed' : ''} ${isLatest ? 'latest' : ''}`}
                      disabled={!isClickable}
                      onClick={() => isClickable && handleCategoryClick(item.id)}
                    >
                      <span className="skill-num">{item.skill ? `#${item.skill}` : '·'}</span>
                      <span className="skill-name">{item.name}</span>
                    </button>
                  )
                })}
              </div>

              <button
                type="submit"
                className="mega-btn skillset-submit"
                disabled={!allCategoriesPlaced}
              >
                SAVE MY SKILLSET
              </button>
              {changingSkillset && (
                <button type="button" className="copy-link skillset-keep" onClick={() => setChangingSkillset(false)}>
                  Keep my Skillset
                </button>
              )}
            </form>
          </div>
        )}

        {playerSkillsets[playerId] && !changingSkillset && (
          <div className="skillset-saved">
            ✓ Skillset saved:&nbsp;
            {categories
              .map(category => ({ category, skill: playerSkillsets[playerId][category] }))
              .sort((a, b) => a.skill - b.skill)
              .map(({ category, skill }, i) => (
                <span key={category}>
                  {i > 0 && ' · '}
                  <b>#{skill}</b> {category}
                </span>
              ))}
          </div>
        )}
        {playerSkillsets[playerId] && !changingSkillset && !spectator && (
          <button type="button" className="copy-link skillset-change" onClick={startChangingSkillset}>
            Change my Skillset
          </button>
        )}

        <div className="ready-progress">
          {readyCount} of {players.length} Players ready
        </div>

        {/* A ready room with no schedule for it: the Matchmaker is the
            Host's next step (and comes back here when the schedule is saved) */}
        {isHost && needsSchedule && (
          <div className="start-area">
            <Link className="mega-btn violet start-btn" to={matchmakerUrl}>
              OPEN MATCHMAKER
            </Link>
            {scheduleStale ? (
              <p className="start-note warn">
                The ready Players changed since the schedule was saved — make a new one to start the game
              </p>
            ) : (
              <p className="start-note">Draw up the Challenge schedule, then start the game</p>
            )}
          </div>
        )}

        {/* Start / waiting */}
        {isHost && players.length >= MIN_PLAYERS && !needsSchedule && (
          <div className="start-area">
            <button
              onClick={startGame}
              className="mega-btn start-btn"
              disabled={readyCount < MIN_PLAYERS || !scheduleFresh}
            >
              START THE GAME
            </button>
            {readyCount < MIN_PLAYERS && (
              <p className="start-note">Waiting for at least {MIN_PLAYERS} Players to save their Skillsets…</p>
            )}
            {scheduleFresh && (
              <>
                <p className="start-note ready">
                  Challenge schedule is ready
                </p>
                <Link className="copy-link schedule-link" to={matchmakerUrl}>
                  View or change the schedule
                </Link>
              </>
            )}
            {readyCount >= MIN_PLAYERS && notReadyCount > 0 && (
              <p className="start-note warn">
                Starting now will drop {notReadyCount} not ready Player{notReadyCount === 1 ? '' : 's'}
                {hostNotReady ? ' — including you. Save your Skillset to play, or start now and run the show as Host only' : ''}
              </p>
            )}
          </div>
        )}

        {isHost && players.length < MIN_PLAYERS && (
          <p className="waiting-line">Share the invite link — you need at least {MIN_PLAYERS} Players</p>
        )}

        {!isHost && (
          <p className="waiting-line">Waiting for the game to start…</p>
        )}

        {error && <div className="error-message">{error}</div>}

        <details className="game-details">
          <summary>Game settings</summary>
          <SettingsPanel
            gameState={gameState}
            challengesPlayed={null}
            categories={categories}
          />
        </details>
      </div>
    </div>
  )
}

export default GameLobby
