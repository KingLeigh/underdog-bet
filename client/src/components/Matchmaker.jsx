import React, { useState, useEffect } from 'react'
import { Navigate } from 'react-router-dom'
import { generateSeed } from '../lib/matchmakerSolver'
import { runSolveSchedule } from '../lib/matchmakerRunner'
import Character from './Character'
import './Matchmaker.css'

// The Matchmaker loads a game's real Players and Skillsets (?game=CODE) and
// builds its schedule of Challenges. Skillsets come from the lobby; without
// a game code there is nothing to show, so it goes back to Home.

// Abandoned Challenges are counted apart, so a skip never reads as played
function progressNote(gameId, challenges) {
  const played = challenges.filter(m => m.played).length
  const skipped = challenges.filter(m => m.skipped).length
  return `Game ${gameId} · ${played} of ${challenges.length} played` +
    (skipped ? ` · ${skipped} skipped` : '') + ' · reload to see progress'
}

function Matchmaker() {
  const params = new URLSearchParams(window.location.search)
  const gameCode = (params.get('game') || '').toUpperCase()

  const [gameInfo, setGameInfo] = useState(null) // { gameId, players, categories, cats, status }
  const [loadError, setLoadError] = useState('')
  // Every schedule shown this visit, oldest first, and which one is on
  // screen: ‹ › step through them, and each RESHUFFLE adds one as far from
  // all the others as the solver can find. Each schedule is
  // [{ number, category, high, low, challenge, highSkill, lowSkill, gap, challenge }]
  const [schedules, setSchedules] = useState({ list: [], pos: -1 })
  const challenges = schedules.list[schedules.pos] || null
  // Change the schedule on screen (or start the list with one)
  const setChallenges = (next) => setSchedules(s => {
    const value = typeof next === 'function' ? next(s.list[s.pos]) : next
    if (s.pos < 0) return { list: [value], pos: 0 }
    const list = s.list.slice()
    list[s.pos] = value
    return { ...s, list }
  })
  const showSchedule = (pos) => setSchedules(s => ({ ...s, pos: Math.max(0, Math.min(s.list.length - 1, pos)) }))
  // Which schedule in the list is the one saved into the game, if any
  const [savedPos, setSavedPos] = useState(null)
  const saved = savedPos !== null && savedPos === schedules.pos
  const setSaved = (isSaved) => setSavedPos(isSaved ? schedules.pos : null)
  const [solveStatus, setSolveStatus] = useState('')
  const [solveError, setSolveError] = useState('')
  const [shareStatus, setShareStatus] = useState('')

  // Load the live game
  useEffect(() => {
    if (!gameCode) return

    let cancelled = false
    const load = async () => {
      try {
        const res = await fetch(`/api/games/${gameCode}`)
        if (!res.ok) throw new Error(`No game found with code ${gameCode}`)
        const game = await res.json()
        if (cancelled) return
        if (!game.categories || game.categories.length < 2) {
          throw new Error('This game has no Categories, so there is nothing to schedule.')
        }

        const players = game.players
          .filter(pid => game.playerSkillsets[pid])
          .map(pid => ({
            pid,
            name: game.playerNames[pid] || 'Unknown Player',
            skills: game.playerSkillsets[pid]
          }))

        const cats = game.categories.map((name, i) => ({
          name,
          count: (game.challengesPerCategory && game.challengesPerCategory[i]) || 1
        }))

        // In the lobby, a saved schedule made for a different ready roster
        // can't run the game: don't show it as saved, make a new one instead
        const hasSaved = Array.isArray(game.schedule) && game.schedule.length > 0
        const readyIds = players.map(p => p.pid).sort().join(',')
        const savedFor = [...(game.scheduleFor || [])].sort().join(',')
        const inSchedule = new Set((game.schedule || []).flatMap(m => [m.highId, m.lowId]))
        const savedIsStale = hasSaved && game.status === 'waiting' &&
          (readyIds !== savedFor || players.some(p => !inSchedule.has(p.pid)))

        setGameInfo({
          gameId: game.id,
          players,
          categories: game.categories,
          cats,
          status: game.status,
          savedIsStale,
          playerCharacters: game.playerCharacters || {}
        })

        // A schedule already saved into the game is the starting display
        if (hasSaved && !savedIsStale) {
          setChallenges(game.schedule.map(m => ({
            number: m.number,
            category: m.category,
            high: game.playerNames[m.highId] || 'Unknown',
            low: game.playerNames[m.lowId] || 'Unknown',
            skills: `${m.highSkill} vs ${m.lowSkill}`,
            highSkill: m.highSkill,
            lowSkill: m.lowSkill,
            gap: m.gap,
            name: m.name || '',
            played: !!m.played,
            skipped: !!m.skipped
          })))
          setSavedPos(0)
        }
      } catch (e) {
        if (!cancelled) setLoadError(e.message)
      }
    }
    load()
    return () => { cancelled = true }
  }, [gameCode])

  // A lobby-stage game with no saved schedule solves itself on open — the
  // first set of challenges is one click fewer for the host
  useEffect(() => {
    if (gameInfo && gameInfo.status === 'waiting' && !challenges && !solveStatus && !solveError) {
      makeMatches()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [gameInfo])

  const makeMatches = async () => {
    if (!gameInfo || solveStatus) return
    const { players, categories, cats } = gameInfo
    setSolveError('')
    setSolveStatus('Scheduling…')
    const result = await runSolveSchedule({
      players: players.map(p => ({ name: p.name, skills: p.skills })),
      categories,
      cats,
      seed: generateSeed(),
      history: schedules.list
    })
    setSolveStatus('')
    if (!result.ok) {
      setSolveError(result.error)
      return
    }
    setSchedules(s => ({ list: [...s.list, result.schedule], pos: s.list.length }))
  }

  // Save the schedule into the game itself: it becomes the running order of
  // the night, and unlocks Start Game in the lobby
  const saveSchedule = async () => {
    if (!challenges || challenges.length === 0 || !gameInfo) return
    const nameToPid = {}
    gameInfo.players.forEach(p => { nameToPid[p.name] = p.pid })
    const payload = challenges.map(m => ({
      category: m.category,
      name: m.name || '',
      highId: nameToPid[m.high],
      lowId: nameToPid[m.low],
      highSkill: m.highSkill,
      lowSkill: m.lowSkill,
      gap: m.gap
    }))
    try {
      const res = await fetch(`/api/games/${gameInfo.gameId}/schedule`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        // The ready roster this page was built for: the server refuses the
        // save if anyone became ready (or was removed) since it loaded
        body: JSON.stringify({ schedule: payload, scheduleFor: gameInfo.players.map(p => p.pid) })
      })
      if (!res.ok) {
        const body = await res.json().catch(() => ({}))
        throw new Error(body.error || `HTTP ${res.status}`)
      }
      setSaved(true)
      setShareStatus('Saved — this schedule will run the game ✓')
      setTimeout(() => setShareStatus(''), 4000)
    } catch (err) {
      // Stays up: the host has to act on it (usually by reloading)
      setShareStatus(`Could not save: ${err.message}`)
    }
  }

  // Schedule report card: challenges used per category, gap spread as a
  // small histogram, and which skills appear anywhere in the schedule
  const reportCard = challenges && challenges.length > 0 && (() => {
    const used = {}
    for (const m of challenges) used[m.category] = (used[m.category] || 0) + 1

    const catEntries = gameInfo.cats.map(c => ({ name: c.name, used: used[c.name] || 0, total: c.count }))

    const entries = challenges.filter(m => Number.isFinite(m.gap) && m.gap > 0)

    // Skill scale: #1 to the number of Categories
    const M = gameInfo.categories.length
    const maxGap = M - 1

    const gapCounts = {}
    for (const m of entries) gapCounts[m.gap] = (gapCounts[m.gap] || 0) + 1
    const tallest = Math.max(1, ...Object.values(gapCounts))

    const skillsUsed = new Set(entries.flatMap(m => [m.highSkill, m.lowSkill]))

    return (
      <div className="mm-report">
        <div className="mm-report-title">Schedule Summary</div>

        <div className="report-row">
          <div className="report-label">Challenges used</div>
          <div className="report-value">
            {catEntries.map(c => (
              <span
                key={c.name}
                className={`rep-cat ${c.used === 0 ? 'unused' : ''}`}
                title={`${c.used} of ${c.total} ${c.name} Challenges used`}
              >
                {c.name}
                <span className="mm-dots">
                  {Array.from({ length: c.total }, (_, i) => (
                    <span key={i} className={i < c.used ? 'dot on' : 'dot'} />
                  ))}
                </span>
              </span>
            ))}
          </div>
        </div>

        {entries.length > 0 && (
          <div className="report-row">
            <div className="report-label">Gap spread</div>
            <div className="report-value">
              <div className="gap-bars">
                {Array.from({ length: maxGap }, (_, i) => i + 1).map(g => {
                  const count = gapCounts[g] || 0
                  return (
                    <div
                      key={g}
                      className={`gap-col ${count === 0 ? 'unused' : ''}`}
                      title={`${count} Challenge${count === 1 ? '' : 's'} with a Skill gap of ${g}${g === maxGap ? ' (the maximum possible)' : ''}`}
                    >
                      <div className="gap-count">{count || ''}</div>
                      <div className="gap-bar" style={{ height: `${6 + (count / tallest) * 30}px` }} />
                      <div className="gap-num">{g}</div>
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        )}

        {entries.length > 0 && (
          <div className="report-row">
            <div className="report-label">Skills in play</div>
            <div
              className="report-value"
              title="Which Skills (#1 to last) appear somewhere in the schedule — using both #1 and the last makes a more interesting night"
            >
              <span className="mm-skill-pips">
                {Array.from({ length: M }, (_, i) => (
                  <span key={i} className={`mm-skill-pip ${skillsUsed.has(i + 1) ? 'on' : ''}`}>{i + 1}</span>
                ))}
              </span>
            </div>
          </div>
        )}
      </div>
    )
  })()

  // In a running game, the table shows progress: played rows dim (✕ for a
  // no-challenge), the earliest unresolved one gets the ▶ marker
  // Started, whether still playing or finished: the schedule is fixed
  const playing = gameInfo && gameInfo.status !== 'waiting'
  const nextNumber = playing && challenges
    ? (challenges.find(m => !m.played && !m.skipped) || {}).number
    : null

  // Before the start, the challenge column is the page's one editable
  // field: name the actual challenge and it becomes the challenge's title
  const editableNames = gameInfo && !playing
  const setChallenge = (number, value) => {
    setChallenges(rows => rows.map(r => r.number === number ? { ...r, name: value } : r))
    if (saved) setSavedPos(null) // the saved copy no longer matches
  }

  const challengesTable = challenges && challenges.length > 0 && (
    <table className="mm-table">
      <thead>
        <tr><th>#</th><th>Category</th><th>Favorite</th><th>Underdog</th><th>Skill</th><th>Name</th></tr>
      </thead>
      <tbody>
        {challenges.map((m) => {
          const done = playing && (m.played || m.skipped)
          const next = playing && m.number === nextNumber
          return (
            <tr key={m.number} className={done ? 'mm-done' : next ? 'mm-next' : ''}>
              <td>{m.skipped ? '✕' : next ? '▶' : m.number}</td>
              <td>{m.category}</td>
              <td className="mm-fav">{m.high}</td>
              <td>{m.low}</td>
              <td>{m.skills}</td>
              <td>
                {editableNames ? (
                  <input
                    className="mm-challenge-input"
                    type="text"
                    maxLength={80}
                    placeholder="name it…"
                    value={m.name || ''}
                    onChange={e => setChallenge(m.number, e.target.value)}
                  />
                ) : (
                  <span className="mm-challenge">{m.name || '–'}</span>
                )}
              </td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )

  if (!gameCode) return <Navigate to="/" replace />

  return (
    <div className="matchmaker">
      <div className="mm-content">
        <div className="round-strip">Matchmaker</div>

        {loadError && (
          <>
            <h1 className="mm-title">Hmm.</h1>
            <p className="mm-note">{loadError}</p>
          </>
        )}

        {/* Live game mode */}
        {gameInfo && (
          <>
            <h1 className="mm-title">{playing ? 'Saved Schedule' : `Game ${gameInfo.gameId}`}</h1>
            <p className="mm-note">
              {playing
                ? progressNote(gameInfo.gameId, challenges || [])
                : `${gameInfo.players.length} ready Player${gameInfo.players.length === 1 ? '' : 's'} · ${gameInfo.cats.reduce((s, c) => s + c.count, 0)} Challenges · reload to pick up new Skillsets`}
            </p>

            {!playing && (
              <div className="mm-shuffle">
                {schedules.list.length > 1 && (
                  <button
                    className="mm-step"
                    onClick={() => showSchedule(schedules.pos - 1)}
                    disabled={schedules.pos === 0 || !!solveStatus}
                    aria-label="Previous schedule"
                  >‹</button>
                )}
                <button className="mega-btn violet" onClick={makeMatches} disabled={!!solveStatus}>
                  {solveStatus || 'NEW SCHEDULE ★'}
                </button>
                {schedules.list.length > 1 && (
                  <button
                    className="mm-step"
                    onClick={() => showSchedule(schedules.pos + 1)}
                    disabled={schedules.pos === schedules.list.length - 1 || !!solveStatus}
                    aria-label="Next schedule"
                  >›</button>
                )}
              </div>
            )}
            {!playing && schedules.list.length > 1 && (
              <div className="mm-step-note">
                Schedule {schedules.pos + 1} of {schedules.list.length}
                {savedPos !== null && !saved ? ` · #${savedPos + 1} is saved` : ''}
              </div>
            )}

            {!playing && gameInfo.savedIsStale && savedPos === null && (
              <div className="mm-share-status">The saved schedule is out of date: the ready Players changed since it was saved. Save a new one to start.</div>
            )}
            {solveError && <div className="mm-error">{solveError}</div>}

            {reportCard}
            {challengesTable}

            {!playing && challenges && challenges.length > 0 && (
              <div className="mm-share">
                <button className="mega-btn" onClick={saveSchedule} disabled={saved}>
                  {saved ? 'SCHEDULE SAVED ✓' : 'SAVE SCHEDULE ★'}
                </button>
                {shareStatus && <div className="mm-share-status">{shareStatus}</div>}
                {saved && !shareStatus && (
                  <div className="mm-share-status">This schedule will run the game — make a new one any time before the start</div>
                )}
              </div>
            )}

            <details className="game-details">
              <summary>Skillset matrix</summary>
              <div className="mm-matrix-wrap">
                <table className="mm-matrix">
                  <thead>
                    <tr>
                      <th></th>
                      {gameInfo.categories.map(c => <th key={c}>{c}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {gameInfo.players.map(p => (
                      <tr key={p.pid}>
                        <td className="mx-player"><Character pid={p.pid} playerCharacters={gameInfo.playerCharacters} /> {p.name}</td>
                        {gameInfo.categories.map(c => {
                          const r = p.skills[c]
                          const cls = r === 1 ? 'top' : r === gameInfo.categories.length ? 'bottom' : ''
                          return <td key={c} className={`mx-skill ${cls}`}>{r}</td>
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </>
        )}
      </div>
    </div>
  )
}

export default Matchmaker
