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
  // Removing a Player takes two taps, like every other Host action that
  // cannot be undone: the ✕ sits a thumb-width from CREATE SCHEDULE, and
  // one stray tap used to throw someone out (their Skillset with them, and
  // any saved schedule made stale). The armed ✕ stands down after 5s.
  const [kickArmed, setKickArmed] = useState(null)
  useEffect(() => {
    if (!kickArmed) return
    const timeout = setTimeout(() => setKickArmed(null), 5000)
    return () => clearTimeout(timeout)
  }, [kickArmed])
  const pressKick = (pid) => {
    if (kickArmed === pid) {
      removePlayer(pid)
      setKickArmed(null)
    } else {
      setKickArmed(pid)
    }
  }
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

  // The address the room reads off the TV: the real domain, even for
  // someone who opened the show on the old herokuapp.com address.
  // localhost stays itself so a dev game's join code is honest.
  const joinHost = window.location.host.endsWith('.herokuapp.com')
    ? 'underdogs.party'
    : window.location.host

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
          <h2>Joining the Game…</h2>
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
  // saved and still covers everyone ready — start the game.
  const matchmakerUrl = `/game/${gameId}/player/${playerId}/matchmaker`
  const needsSchedule = readyCount >= MIN_PLAYERS && !scheduleFresh

  // Ranking a Skillset is a Player's first job here, and SAVE MY SKILLSET
  // is then the green button: the Host's own next step waits below it in
  // violet. With the Skillset saved, the next step leads the screen.
  const ranking = amPlayer && (!playerSkillsets[playerId] || changingSkillset)
  const hostCta = `mega-btn start-btn${ranking ? ' violet' : ''}`

  const skillsetForm = (
    <div className="skillset-stage">
      <div className="skillset-title">Rank Your Skills</div>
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
                {/* The two ends of the ranking name themselves as they are
                    tapped: the first is the strongest, the last the
                    weakest, and that is the whole instruction */}
                {item.skill === 1 && <span className="skill-end best">Strongest</span>}
                {item.skill === orderedCategories.length && orderedCategories.length > 1 && (
                  <span className="skill-end worst">Weakest</span>
                )}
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
          <button type="button" className="back-link skillset-keep" onClick={() => setChangingSkillset(false)}>
            ← Back to the lobby
          </button>
        )}
      </form>
    </div>
  )

  const skillsetSaved = playerSkillsets[playerId] && !changingSkillset && (
    <div className="skillset-saved">
      <div className="skillset-saved-label">✓ Your Skillset is saved</div>
      <ol className="skillset-saved-list">
        {categories
          .map(category => ({ category, skill: playerSkillsets[playerId][category] }))
          .sort((a, b) => a.skill - b.skill)
          .map(({ category, skill }, i, all) => (
            <li key={category}>
              <b>#{skill}</b> {category}
              {/* A light word on the two ends of the list, once it is long
                  enough to have ends */}
              {all.length > 2 && i === 0 && <span className="skill-end best">Strongest</span>}
              {all.length > 2 && i === all.length - 1 && <span className="skill-end worst">Weakest</span>}
            </li>
          ))}
      </ol>
      {!spectator && (
        <button type="button" className="copy-link skillset-change" onClick={startChangingSkillset}>
          Edit my Skillset
        </button>
      )}
    </div>
  )

  // Who is here (an emcee Host is not shown — they have no row in the
  // game). Green is ready, pink is not: the colour is the whole message.
  const roster = (
    <>
      <div className="player-chips">
        {players.map((pid) => {
          const ready = !!playerSkillsets[pid]
          const name = playerNames[pid] || 'Unknown Player'
          return (
            <div
              key={pid}
              className={`player-chip ${ready ? 'ready' : 'waiting'}`}
              title={`${name}: ${ready ? 'ready' : 'not ready'}`}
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
              <span className="chip-name">{name}</span>
              <span className="sr-only">{ready ? 'ready' : 'not ready'}</span>
              {isHost && pid !== gameState.host && (
                <button
                  className={`kick-btn ${kickArmed === pid ? 'armed' : ''}`}
                  title={`Remove ${name} from the game`}
                  onClick={() => pressKick(pid)}
                >
                  {kickArmed === pid ? 'Remove?' : '✕'}
                </button>
              )}
            </div>
          )
        })}
      </div>

      {/* Your character: tap your own chip's character to swap it for any
          character nobody else holds */}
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
    </>
  )

  const nextStep = (
    <>
      {/* A ready room with no schedule for it: the schedule is the Host's
          next step (its screen comes back here once one is saved) */}
      {isHost && needsSchedule && (
        <div className="start-area">
          <Link className={hostCta} to={matchmakerUrl}>
            CREATE SCHEDULE
          </Link>
          {scheduleStale && (
            <p className="start-note warn">
              The ready Players changed since the schedule was saved — make a new one to start the game
            </p>
          )}
        </div>
      )}

      {/* Start / waiting */}
      {isHost && players.length >= MIN_PLAYERS && !needsSchedule && (
        <div className="start-area">
          <button
            onClick={startGame}
            className={hostCta}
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
                Edit Schedule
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
        ranking ? (
          // The ranking form holds the headline: this waits as a note
          <p className="start-note">Invite more Players: you need at least {MIN_PLAYERS} to start</p>
        ) : (
          <>
            <p className="waiting-line">Invite More Players</p>
            <p className="start-note">You need at least {MIN_PLAYERS} to start</p>
          </>
        )
      )}

      {/* A Player still ranking has their own job to do first */}
      {!isHost && !ranking && (
        <p className="waiting-line">Waiting to Start…</p>
      )}
    </>
  )

  return (
    <div className={`lobby${spectator ? ' tv-splash' : ''}`}>
      <div className="lobby-content">
        {/* The TV before the start is the show's title screen: the name in
            lights, then the way in. It is the one place the code leads —
            it is how the room finds the game; on a phone it is a footnote
            (below). */}
        {spectator ? (
          <>
            <div className="round-strip">A Gambling Party Game</div>
            <h1 className="splash-title">UNDERDOGS</h1>
            <div className="splash-join">Join at <b>{joinHost}</b> with code</div>
            <div className="game-code">{gameId}</div>
          </>
        ) : (
          <div className="round-strip">Game Lobby</div>
        )}

        {spectator ? (
          <>{roster}{nextStep}</>
        ) : ranking ? (
          <>{skillsetForm}{roster}{nextStep}</>
        ) : (
          <>{nextStep}{skillsetSaved}{roster}</>
        )}

        {error && <div className="error-message">{error}</div>}

        {/* Nobody can open a disclosure on a TV */}
        {!spectator && (
          <details className="game-details">
            <summary>Game settings</summary>
            <SettingsPanel
              gameState={gameState}
              challengesPlayed={null}
              categories={categories}
            />
          </details>
        )}

        {/* The way in, for anyone still to join: tap the code to copy the
            invite link */}
        {!spectator && (
          <div className="lobby-invite">
            <button type="button" className="invite-code" onClick={copyGameId} title="Copy the invite link">
              <span className="invite-code-label">Game code</span>
              <span className="invite-code-value">{gameId}</span>
              <svg className="invite-code-icon" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
                <path
                  d="M10 14a4 4 0 0 0 5.66 0l3-3a4 4 0 0 0-5.66-5.66l-1 1M14 10a4 4 0 0 0-5.66 0l-3 3a4 4 0 0 0 5.66 5.66l1-1"
                  fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"
                />
              </svg>
            </button>
            <div className="invite-copied" aria-live="polite">{copied ? '✓ Invite link copied' : ''}</div>
            {isHost && (
              <a
                className="copy-link tv-link"
                href={`/tv/${gameId}`}
                target="_blank"
                rel="noopener noreferrer"
              >
                Open TV Screen
              </a>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default GameLobby
