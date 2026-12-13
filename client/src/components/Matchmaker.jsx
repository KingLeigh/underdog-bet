import React, { useEffect, useRef, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { useGame } from '../contexts/GameContext'
import { generateSeed } from '../lib/matchmakerSolver'
import { runSolveSchedule } from '../lib/matchmakerRunner'
import { readyPlayers, scheduleStatus, scheduleProgress, sameSchedule } from '../lib/schedule'
import Character from './Character'
import './Matchmaker.css'

// The Matchmaker: the Host's step between the lobby and the start, where
// the night's Challenges are drawn up from the ready Players' Skillsets.
// It is a screen of the game like any other — the Host's own seat, at
// /game/:gameId/player/:playerId/matchmaker — so it renders the live game
// state and saves through the Host's own saveSchedule action. Someone
// saving a Skillset or leaving while the Host is here simply redraws the
// schedule in front of them; nothing is ever a reload away.
//
// Before the start it builds and saves. Once the game is running the
// schedule is fixed, and the same screen is the night's running order:
// what has been played, what was skipped, what is up next.

// A Challenge on this screen: { number, category, highId, lowId,
// highSkill, lowSkill, name } — the shape the game saves, so a schedule
// goes from solver to screen to server without translation.
const fromGame = (m) => ({
  number: m.number,
  category: m.category,
  highId: m.highId,
  lowId: m.lowId,
  highSkill: m.highSkill,
  lowSkill: m.lowSkill,
  name: m.name || ''
})

// The solver knows Players by an opaque key it calls a name: it is handed
// their ids, so its `high`/`low` are ids already
const fromSolver = (m) => ({
  number: m.number,
  category: m.category,
  highId: m.high,
  lowId: m.low,
  highSkill: m.highSkill,
  lowSkill: m.lowSkill,
  name: ''
})

// One Challenge of the schedule, laid out like the stage will lay it out:
// Favorite on the left, Underdog on the right, VS between
function Fight({ m, total, names, mark, editable, onName }) {
  const status = mark === 'live' ? 'On now · '
    : mark === 'next' ? 'Up next · '
    : mark === 'skipped' ? 'Skipped · '
    : mark === 'played' ? 'Played · '
    : ''
  // A played Challenge ticks its winner (games saved before 2026-12-12
  // did not record one, and show no tick)
  const fighter = (pid, skill, role) => (
    <div className={`mm-fighter ${role}${m.winnerId === pid ? ' won' : m.winnerId ? ' lost' : ''}`}>
      <span className="mm-fighter-name">
        {m.winnerId === pid ? <span className="mm-won" title="Won">✓ </span> : null}
        <Character pid={pid} /> {names[pid] || 'Unknown Player'}
      </span>
      <span className="mm-fighter-skill" title={`Skill #${skill} in ${m.category}`}>#{skill}</span>
    </div>
  )
  return (
    <li className={`mm-fight${mark ? ` ${mark}` : ''}`}>
      <div className="mm-fight-meta">{status}Challenge {m.number} of {total}</div>
      <div className="mm-fight-category">{m.category}</div>
      <div className="mm-duel">
        {fighter(m.highId, m.highSkill, 'favorite')}
        <div className="mm-vs">VS</div>
        {fighter(m.lowId, m.lowSkill, 'underdog')}
      </div>
      {editable ? (
        // The one editable field: name the actual Challenge and it becomes
        // the Challenge's title on the night
        <input
          className="mm-challenge-input"
          type="text"
          maxLength={80}
          placeholder="Name this Challenge (optional)"
          aria-label={`Name for Challenge ${m.number}`}
          value={m.name || ''}
          onChange={e => onName(m.number, e.target.value)}
        />
      ) : (
        m.name && <div className="mm-challenge-name">{m.name}</div>
      )}
    </li>
  )
}

function Matchmaker() {
  const { gameId, playerId: seat } = useParams()
  const navigate = useNavigate()
  const { gameState, isHost, sendGameAction } = useGame()
  const home = `/game/${gameId}/player/${seat}`

  const loaded = !!gameState && gameState.id === gameId
  const waiting = loaded && gameState.status === 'waiting'
  const names = (loaded && gameState.playerNames) || {}
  const categories = (loaded && gameState.categories) || []
  const cats = categories.map((name, i) => ({
    name,
    count: (gameState.challengesPerCategory && gameState.challengesPerCategory[i]) || 1
  }))
  const ready = loaded
    ? readyPlayers(gameState).map(pid => ({ pid, skills: gameState.playerSkillsets[pid] }))
    : []
  const seated = loaded ? (gameState.players || []).length : 0
  const status = loaded ? scheduleStatus(gameState) : 'none'
  // Everything a schedule is built from. When it changes, every schedule
  // drawn up so far is for a different game.
  const rosterKey = loaded
    ? JSON.stringify([ready.map(p => [p.pid, categories.map(c => p.skills[c])]), cats])
    : ''

  // Every schedule drawn up this visit, oldest first, and which one is on
  // screen: ‹ › step through them, and each NEW SCHEDULE adds one as far
  // from all the others as the solver can find
  const [candidates, setCandidates] = useState({ list: [], pos: -1 })
  const [solving, setSolving] = useState(false)
  const [solveError, setSolveError] = useState('')
  const [notice, setNotice] = useState('')
  // null | 'sending' | 'failed'
  const [saving, setSaving] = useState(null)
  // A solve belongs to the roster it was started for: a result that comes
  // back after the roster moved on is dropped
  const run = useRef(0)
  const seenRoster = useRef(null)
  useEffect(() => () => { run.current++ }, [])

  const solve = async (history) => {
    const mine = ++run.current
    setSolving(true)
    setSolveError('')
    const result = await runSolveSchedule({
      players: ready.map(p => ({ name: p.pid, skills: p.skills })),
      categories,
      cats,
      seed: generateSeed(),
      history: history.map(rows => rows.map(m => ({ high: m.highId, low: m.lowId, category: m.category })))
    })
    if (mine !== run.current) return
    setSolving(false)
    if (!result.ok) {
      setSolveError(result.error)
      return
    }
    setCandidates(s => ({ list: [...s.list, result.schedule.map(fromSolver)], pos: s.list.length }))
  }

  // Arriving, and again whenever the ready Players or their Skillsets
  // change underneath: start from the schedule saved for this roster if
  // there is one, else draw one up — one tap fewer for the Host
  useEffect(() => {
    if (!waiting || !isHost) return
    const changed = seenRoster.current !== null && seenRoster.current !== rosterKey
    seenRoster.current = rosterKey
    setSaving(null)
    if (status === 'fresh') {
      run.current++
      setSolving(false)
      setSolveError('')
      setNotice('')
      setCandidates({ list: [gameState.schedule.map(fromGame)], pos: 0 })
      return
    }
    setCandidates({ list: [], pos: -1 })
    setNotice(
      changed ? 'The ready Players changed, so this is a new schedule.'
        : status === 'stale' ? 'The ready Players changed since the last schedule was saved, so this is a new one.'
        : ''
    )
    solve([])
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rosterKey, waiting, isHost])

  // Before the start: the schedule on screen. After it: the game's own.
  const shown = waiting ? candidates.list[candidates.pos] || null : (loaded && gameState.schedule) || null
  // "Saved" is read off the game, never remembered: the schedule on screen
  // is the saved one when the game's schedule says so
  const savedPos = waiting && status === 'fresh'
    ? candidates.list.findIndex(rows => sameSchedule(gameState.schedule, rows))
    : -1
  const saved = savedPos !== -1 && savedPos === candidates.pos

  const showSchedule = (pos) => {
    setSaving(null)
    setCandidates(s => ({ ...s, pos: Math.max(0, Math.min(s.list.length - 1, pos)) }))
  }

  const setName = (number, value) => {
    setSaving(null)
    setCandidates(s => {
      const list = s.list.slice()
      list[s.pos] = list[s.pos].map(m => (m.number === number ? { ...m, name: value } : m))
      return { ...s, list }
    })
  }

  // Save the schedule into the game: it becomes the running order of the
  // night and unlocks START THE GAME. The answer is the game state itself
  // — the lobby is one step back once the game's schedule is this one.
  const save = () => {
    if (!shown || saved) return
    sendGameAction('saveSchedule', {
      schedule: shown.map(m => ({
        category: m.category,
        name: m.name || '',
        highId: m.highId,
        lowId: m.lowId,
        highSkill: m.highSkill,
        lowSkill: m.lowSkill
      })),
      // The ready roster this schedule was drawn up for: the server
      // refuses the save if it has changed in the instant since
      scheduleFor: ready.map(p => p.pid)
    })
    setSaving('sending')
  }

  useEffect(() => {
    if (saving !== 'sending') return
    if (saved) {
      navigate(home)
      return
    }
    const t = setTimeout(() => setSaving('failed'), 4000)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [saving, saved])

  if (!loaded) {
    return (
      <div className="matchmaker">
        <div className="mm-content">
          <div className="round-strip">Schedule</div>
          <h2>Loading game...</h2>
        </div>
      </div>
    )
  }

  // The schedule is the Host's to draw up and to consult
  if (!isHost) return <Navigate to={home} replace />

  const total = shown ? shown.length : 0
  const progress = scheduleProgress(waiting ? null : gameState.schedule)
  const live = !waiting && gameState.challenge && gameState.challenge.phase !== 'resolved' ? gameState.challenge : null
  const markOf = (m) => {
    if (waiting) return ''
    if (m.skipped) return 'skipped'
    if (m.played) return 'played'
    // The Challenge on the stage right now is not "up next": the Host who
    // opens the schedule mid-Challenge is looking for where the night is
    if (live && m.number === live.number) return 'live'
    return m.number === progress.nextNumber ? 'next' : ''
  }

  // Schedule summary: Challenges used per Category, the spread of Skill
  // gaps as a small histogram, and which Skills appear anywhere
  const summary = shown && shown.length > 0 && (() => {
    const used = {}
    for (const m of shown) used[m.category] = (used[m.category] || 0) + 1
    const M = categories.length
    const maxGap = M - 1
    const gapCounts = {}
    for (const m of shown) {
      const gap = m.lowSkill - m.highSkill
      gapCounts[gap] = (gapCounts[gap] || 0) + 1
    }
    const tallest = Math.max(1, ...Object.values(gapCounts))
    const skillsUsed = new Set(shown.flatMap(m => [m.highSkill, m.lowSkill]))

    return (
      <section className="mm-report" aria-label="Schedule summary">
        <div className="mm-report-title">Schedule summary</div>
          <div className="report-row">
            <div className="report-label">Challenges used</div>
            <div className="report-value">
              {cats.map(c => (
                <span
                  key={c.name}
                  className={`rep-cat ${used[c.name] ? '' : 'unused'}`}
                  title={`${used[c.name] || 0} of ${c.count} ${c.name} Challenges used`}
                >
                  {c.name}
                  <span className="mm-dots">
                    {Array.from({ length: c.count }, (_, i) => (
                      <span key={i} className={i < (used[c.name] || 0) ? 'dot on' : 'dot'} />
                    ))}
                  </span>
                </span>
              ))}
            </div>
          </div>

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
      </section>
    )
  })()

  // With a schedule on screen and the room for it (a laptop), the screen
  // is two columns: the Challenges, and beside them the summary and the
  // next step. On a phone the same pieces stack in the same order.
  const hasSchedule = !!shown && shown.length > 0

  return (
    <div className="matchmaker">
      <div className={`mm-content${hasSchedule ? ' wide' : ''}`}>
        {/* What the Host is here to do is the headline; how big the night
            is (or how far along) is the small print above it. Only ready
            Players are scheduled, so the count says so when someone in the
            lobby is not. */}
        <div className="round-strip">
          {waiting
            ? `${ready.length >= seated ? ready.length : `${ready.length} of ${seated} ready`} Player${Math.max(ready.length, seated) === 1 ? '' : 's'}${total ? ` · ${total} Challenge${total === 1 ? '' : 's'}` : ''}`
            : `${progress.played} of ${progress.total} played${progress.skipped ? ` · ${progress.skipped} skipped` : ''}`}
        </div>
        <h1 className="mm-title">{waiting ? 'Create Schedule' : 'Tonight\u2019s Schedule'}</h1>

        {!waiting && (
          <Link className="back-link" to={home}>← Back to the game</Link>
        )}

        {/* The screen's second button: draw up another schedule, with ‹ ›
            back through the ones already drawn up */}
        {waiting && (
          <div className="mm-shuffle">
            {candidates.list.length > 1 && (
              <button
                type="button"
                className="mm-step"
                onClick={() => showSchedule(candidates.pos - 1)}
                disabled={candidates.pos === 0 || solving}
                aria-label="Previous schedule"
              >‹</button>
            )}
            <button
              type="button"
              className="mega-btn violet mm-shuffle-btn"
              onClick={() => { setSaving(null); setNotice(''); solve(candidates.list) }}
              disabled={solving}
            >
              {solving ? 'SCHEDULING…' : 'NEW SCHEDULE'}
            </button>
            {candidates.list.length > 1 && (
              <button
                type="button"
                className="mm-step"
                onClick={() => showSchedule(candidates.pos + 1)}
                disabled={candidates.pos === candidates.list.length - 1 || solving}
                aria-label="Next schedule"
              >›</button>
            )}
          </div>
        )}
        {waiting && candidates.list.length > 1 && (
          <div className="mm-step-note">
            Schedule {candidates.pos + 1} of {candidates.list.length}
            {savedPos !== -1 && !saved ? ` · #${savedPos + 1} is saved` : ''}
          </div>
        )}

        {waiting && notice && shown && <div className="mm-notice">{notice}</div>}
        {solveError && <div className="mm-error">{solveError}</div>}

        <div className="mm-body">
        {hasSchedule && (
          <ol className="mm-fights">
            {shown.map(m => (
              <Fight
                key={m.number}
                m={m}
                total={shown.length}
                names={names}
                mark={markOf(m)}
                editable={waiting}
                onName={setName}
              />
            ))}
          </ol>
        )}

        <div className="mm-side">
        {summary}

        {/* The Host's next step, and the screen's one big button: save the
            schedule (which leads back to the lobby), or — it is saved —
            go and start the game */}
        {waiting && hasSchedule && (
          <div className="mm-save">
            {saved ? (
              <>
                <div className="mm-notice ready">This schedule will run the game</div>
                <Link className="mega-btn" to={home}>BACK TO THE LOBBY</Link>
              </>
            ) : (
              <>
                <button type="button" className="mega-btn" onClick={save} disabled={solving || saving === 'sending'}>
                  SAVE SCHEDULE
                </button>
                {saving === 'failed' && (
                  <div className="mm-error">That didn&rsquo;t save. Try again.</div>
                )}
              </>
            )}
          </div>
        )}
        {waiting && !saved && (
          <Link className="back-link" to={home}>← Back to the lobby</Link>
        )}
        </div>
        </div>

        {/* Under both columns, at the screen's full width: the matrix is as
            wide as the game has Categories */}
        <details className="game-details">
          <summary>Skillset matrix</summary>
          <div className="mm-matrix-wrap">
            <table className="mm-matrix">
              <thead>
                <tr>
                  <th></th>
                  {categories.map(c => <th key={c}>{c}</th>)}
                </tr>
              </thead>
              <tbody>
                {ready.map(p => (
                  <tr key={p.pid}>
                    <td className="mx-player"><Character pid={p.pid} /> {names[p.pid] || 'Unknown Player'}</td>
                    {categories.map(c => {
                      const r = p.skills[c]
                      const cls = r === 1 ? 'top' : r === categories.length ? 'bottom' : ''
                      return <td key={c} className={`mx-skill ${cls}`}>{r}</td>
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      </div>
    </div>
  )
}

export default Matchmaker
