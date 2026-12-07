import React, { useEffect, useState } from 'react'
import { useParams } from 'react-router-dom'
import { useGame } from '../contexts/GameContext'
import SettingsPanel from './SettingsPanel'
import GameLobby from './GameLobby'
import Character from './Character'
import { orderStandings, positionsBefore, roundChange, statsFor } from '../lib/standings'
import './GameBoard.css'

// spectator: the presentation (TV) screen at /tv/:gameId — the same stage
// the players see, watched without a seat, so every player- and
// host-specific control simply drops away (no playerId, not host).
function GameBoard({ spectator = false }) {
  const { gameId } = useParams()
  const [selectedOption, setSelectedOption] = useState(null)
  const [isConnected, setIsConnected] = useState(false)
  const [hasResolutionSelected, setHasResolutionSelected] = useState(false)
  const [cancelConfirmationActive, setCancelConfirmationActive] = useState(false)
  const {
    gameState,
    players,
    playerPoints,
    playerNames,
    challengesPlayed,
    playerId,
    isHost,
    placeBet,
    confirmWinner,
    cancelChallenge,
    openBetting,
    lockBets,
    dismissResult,
    startChallenge,
    finishGame,
    abandonChallenge,
    error,
    socket,
    categories,
    challengesPerCategory,
    playerSkillsets
  } = useGame()

  // The current challenge, straight from game state: none between challenges;
  // live (taking bets, then awaiting a winner) until it has a result; then
  // the Result screen until the host moves on
  const challenge = gameState?.challenge || null
  const result = challenge?.result || null
  const live = !!challenge && !result
  const bets = challenge?.bets || {}
  const contestants = challenge?.contestants || []
  const options = challenge?.options || []
  const odds = challenge?.odds || [1, 1]
  const betsLockAt = live ? challenge.betsLockAt : null
  // A live challenge starts on the VERSES screen: the matchup on show, no
  // betting until the host opens it. (A challenge restored from an older
  // save has no flag and counts as open.)
  const bettingOpen = live && challenge.bettingOpen !== false

  // Tick while a bet-lock countdown is running so the remaining seconds
  // (and the flip to "locked") render without any server round trip
  const [lockNow, setLockNow] = useState(Date.now())
  useEffect(() => {
    if (!betsLockAt || Date.now() >= betsLockAt + 1000) return
    const tick = setInterval(() => {
      setLockNow(Date.now())
      if (Date.now() >= betsLockAt + 1000) clearInterval(tick)
    }, 250)
    return () => clearInterval(tick)
  }, [betsLockAt])
  const betsLocked = !!betsLockAt && lockNow >= betsLockAt
  const lockSecondsLeft = betsLockAt && !betsLocked
    ? Math.max(0, Math.ceil((betsLockAt - lockNow) / 1000))
    : null

  // Reset local selection state whenever the challenge changes or resolves
  const challengeKey = challenge ? `${challenge.id}|${result ? 'done' : 'live'}` : ''
  useEffect(() => {
    setSelectedOption(null)
    setHasResolutionSelected(false)
    setCancelConfirmationActive(false)
  }, [challengeKey])

  // Handle cancel button clicks (two taps to confirm)
  const handleCancelClick = () => {
    if (cancelConfirmationActive) {
      cancelChallenge()
      setCancelConfirmationActive(false)
    } else {
      setCancelConfirmationActive(true)
    }
  }

  useEffect(() => {
    if (hasResolutionSelected) {
      setCancelConfirmationActive(false)
    }
  }, [hasResolutionSelected])

  // Auto-reset cancel confirmation after 5 seconds
  useEffect(() => {
    if (cancelConfirmationActive) {
      const timeout = setTimeout(() => setCancelConfirmationActive(false), 5000)
      return () => clearTimeout(timeout)
    }
  }, [cancelConfirmationActive])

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
  // starting whichever one is in view. (Derived before the loading return
  // below so the hooks always run — hooks must be unconditional.)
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

  // Host sets the underdog's odds before the challenge goes live; the skill
  // gap provides the starting suggestion (favorite stays 1x)
  const defaultDogOdds = viewed
    ? Math.min(4, 1 + 0.5 * Math.max(1, viewed.gap || 1))
    : 2
  const [nextDogOdds, setNextDogOdds] = useState(defaultDogOdds)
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

  // Bounty on show for everyone while a challenge is live: the server keeps
  // challenge.bounty current as bets arrive
  const bountyPreview = live && challenge.bounty > 0 ? challenge.bounty : null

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
  const challengeLabel = `Challenge ${live && challenge.number
    ? challenge.number
    : viewed
      ? viewed.number
      : schedule.length} of ${schedule.length}`

  const finished = gameState?.status === 'finished'
  const myBet = bets[playerId]
  // An emcee host runs the game without being a player: no betting UI
  const amPlayer = players.includes(playerId)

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
  // Everyone level at the top is a champion; the podium is #2 and #3
  const champions = standings.filter(p => p.position === 1)
  const podium = standings.filter(p => p.position === 2 || p.position === 3)

  return (
    <div className="game-board">
      <div className="stage-content">

        {/* ---- Finished: the Winner screen ---- */}
        {finished && (
          <div className="winner-screen">
            <div className="round-strip">Final Result</div>

            {champions.length > 0 && (
              <div className="champ-banner">
                <span className="champ-character">{champions.map((p, i) => <React.Fragment key={p.id}>{i > 0 && ' '}<Character pid={p.id} /></React.Fragment>)}</span>
                <div className="champ-label">
                  {champions.length > 1 ? "Tonight's Champions" : "Tonight's Champion"}
                </div>
                <div className="champ-name">{champions.map(p => p.name).join(' & ')}</div>
                <div className="champ-points">{champions[0].points} Points</div>
              </div>
            )}

            {podium.length > 0 && (
              <div className="podium">
                {podium.map(p => (
                  <div key={p.id} className={`podium-step ${p.position === 2 ? 'second' : 'third'}`}>
                    <span className="podium-character"><Character pid={p.id} /></span>
                    <div className="podium-name">{p.name}</div>
                    <div className="podium-block">
                      <span className="podium-medal">{p.position === 2 ? '🥈' : '🥉'}</span>
                      <span className="podium-points">{p.points}</span>
                    </div>
                  </div>
                ))}
              </div>
            )}

            <StandingsTable standings={standings} stats={gameState?.stats} />
          </div>
        )}

        {/* ---- Between challenges: the host advances the show ---- */}
        {!finished && !challenge && (
          <div className="challenge-area">
            <div className="round-strip">{challengeLabel}</div>
            {isHost ? (
              viewed ? (
                <>
                  <div className="challenge-nav">
                    <button
                      className="nav-arrow"
                      onClick={() => setViewPos(p => Math.max(0, p - 1))}
                      disabled={safePos === 0}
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
                      onClick={() => setViewPos(p => Math.min(openChallenges.length - 1, p + 1))}
                      disabled={safePos >= openChallenges.length - 1}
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
                      Skill gap suggests {defaultDogOdds}× · {playerNames[viewed.highId] || 'Favorite'} pays 1×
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
        )}

        {/* ---- Live challenge: the duel ---- */}
        {!finished && live && (() => {
          const odds0 = odds[0] || 1
          const odds1 = odds[1] || 1
          const category = challenge.category
          const challengeName = challenge.name

          // Lower odds on the left
          const sorted = [
            { name: options[0], odds: odds0, idx: 0 },
            { name: options[1], odds: odds1, idx: 1 }
          ].sort((a, b) => a.odds - b.odds)

          const isPlayerInChallenge = contestants.includes(playerId)
          const canBetOn = (idx) => !isPlayerInChallenge || contestants[idx] === playerId

          const tagFor = (f, other) =>
            f.odds === other.odds ? 'Even' : (f.odds < other.odds ? 'Favorite' : 'Underdog')

          const skillFor = (idx) => {
            if (!category || !playerSkillsets) return null
            const pid = contestants[idx]
            return (pid && playerSkillsets[pid]?.[category]) || null
          }

          const fighter = (f, other, side) => (
            <button
              key={side}
              className={[
                'fighter', side,
                selectedOption === f.idx || (myBet && myBet.choice === f.idx) ? 'picked' : '',
                !amPlayer || !bettingOpen ? 'spectator' : (!canBetOn(f.idx) || myBet ? 'locked' : '')
              ].join(' ')}
              onClick={() => { if (amPlayer && bettingOpen && !myBet && canBetOn(f.idx)) setSelectedOption(f.idx) }}
            >
              <span className="character"><Character pid={contestants[f.idx] || f.name} /></span>
              <span className="fighter-name">{f.name}</span>
              <span className={`fighter-tag ${f.odds === other.odds ? 'even' : (f.odds < other.odds ? 'favorite' : 'underdog')}`}>
                {tagFor(f, other)}
              </span>
              <span className="fighter-odds">{f.odds}× <span className="odds-word">payout</span></span>
              {skillFor(f.idx) ? <span className="fighter-skill">Skill #{skillFor(f.idx)}</span> : null}
            </button>
          )

          return (
            <div className="challenge-area">
              <div className="round-strip">{challengeLabel}</div>
              <div className="category-title">{challengeName || category || 'Who Wins?'}</div>
              {challengeName && category ? (
                <div className="category-sub">{category}</div>
              ) : null}
              {bountyPreview ? (
                <div className="bounty-banner">💰 {bountyPreview} Point Bounty</div>
              ) : null}

              {/* One chip per player, leader first: who's bet, who's still
                  deciding — betting progress at the top of the stage.
                  Not on the VERSES screen: nobody can bet yet. */}
              {bettingOpen && <div className="bet-chips">
                {standings.map((p) => {
                  // Everyone receives every bet; contestants' amounts are
                  // hidden here, by design, to keep the tension
                  const c = bets[p.id]
                  const secret = contestants.includes(p.id)
                  return (
                    <span key={p.id} className={`bet-chip ${c ? 'placed' : 'waiting'}`}>
                      {p.position === 1 ? <span className="bet-chip-crown">🏆</span> : null}
                      <span className="bet-chip-character"><Character pid={p.id} /></span>
                      <span className="bet-chip-name">{p.name}</span>
                      <span className="bet-chip-points">{p.points}</span>
                      {c ? <span className="bet-chip-amount">▸ {secret ? '??' : (c.points || 0)}</span> : null}
                    </span>
                  )
                })}
              </div>}

              <div className="duel">
                {fighter(sorted[0], sorted[1], 'left')}
                <div className="vs-badge">VS</div>
                {fighter(sorted[1], sorted[0], 'right')}
              </div>

              {/* Last-chance countdown for players who haven't bet yet */}
              {amPlayer && !myBet && betsLockAt && !betsLocked && (
                <div className="lock-countdown">
                  <span className="lock-count-num">{lockSecondsLeft}</span>
                  <span className="lock-count-label">Last chance to bet!</span>
                </div>
              )}

              {amPlayer && !myBet && betsLocked && (
                <div className="lock-closed-note">
                  {contestants.includes(playerId) ? '🔒 Betting closed' : '🔒 Betting closed — you sat this one out'}
                </div>
              )}

              {amPlayer && bettingOpen && !myBet && !betsLocked && (
                <ChipBetForm
                  selectedName={selectedOption !== null ? options[selectedOption] : null}
                  currentPoints={playerPoints[playerId] !== undefined ? playerPoints[playerId] : 0}
                  maxBet={gameState?.maxBet}
                  onSubmit={(points) => {
                    placeBet(selectedOption, points)
                    setSelectedOption(null)
                  }}
                />
              )}

              {myBet && (
                <div className="bet-locked">
                  ✓ You bet <b>{myBet.points}</b> on <b>{options[myBet.choice]}</b> — locked in!
                </div>
              )}

              {/* The stipend lands when betting opens, so the VERSES screen
                  stays quiet about it */}
              {bettingOpen && (gameState?.stipend || 0) > 0 ? (
                <div className="bounty-line">💵 Stipend: everyone was dealt <b>{gameState.stipend}</b> Points</div>
              ) : null}

              {/* Status line for everyone who isn't facing the big countdown */}
              {betsLockAt && !betsLocked && (!amPlayer || !!myBet) && (
                <div className="lock-status">🔒 Betting closes in {lockSecondsLeft}s</div>
              )}
              {betsLocked && (!amPlayer || !!myBet) && (
                <div className="lock-status locked">🔒 Bets are locked</div>
              )}

              {/* Host: introduce the matchup, open betting, lock it, then
                  judge the challenge */}
              {isHost && !bettingOpen && (
                <div className="host-lock">
                  <button className="mega-btn" onClick={openBetting}>
                    🎲 OPEN BETTING ★
                  </button>
                </div>
              )}

              {isHost && bettingOpen && !betsLockAt && (
                <div className="host-lock">
                  <button className="mega-btn lock-btn" onClick={lockBets}>
                    🔒 LOCK BETS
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

              {isHost && (
                <button
                  onClick={handleCancelClick}
                  className={`cancel-btn ${cancelConfirmationActive ? 'danger' : ''}`}
                  disabled={hasResolutionSelected}
                >
                  {cancelConfirmationActive ? 'Confirm cancel?' : 'Cancel Challenge'}
                </button>
              )}
            </div>
          )
        })()}

        {/* ---- Resolved: results, until the host moves on ---- */}
        {!finished && result && (
          <div className="challenge-area">
            <div className="round-strip">Result</div>
            <div className="category-title winner-title">
              {playerNames[result.winnerPlayerId] || 'Winner'} WINS!
            </div>
            {/* How the win came about, in the duel screen's words: which
                side won, what bets on it paid, and the winner's bounty */}
            {(() => {
              const won = odds[result.correctChoice] || 1
              const lost = odds[1 - result.correctChoice] || 1
              const role = won === lost ? 'Even' : (won > lost ? 'Underdog' : 'Favorite')
              return (
                <div className="winner-sub">
                  <span className="ws-role">{role}</span>
                  <span className="ws-stat"><b>{won}×</b> payout</span>
                  {result.bountyAmount > 0 && (
                    <span className="ws-stat bounty"><b>+{result.bountyAmount}</b> Bounty</span>
                  )}
                </div>
              )
            })()}

            {/* What this challenge did for you (players only, not the TV or
                an emcee host) */}
            {amPlayer && (() => {
              const mine = result.results.find(r => r.playerId === playerId)
              // The bounty already shows under the winner title; it gets its
              // own line only for a challenge winner who didn't bet
              const bounty = playerId === result.winnerPlayerId && result.bountyAmount > 0
                ? result.bountyAmount
                : 0
              const line = (cls, words, amount) => (
                <div className={`my-result ${cls}`}>
                  {words}
                  {amount ? <> <span className="my-result-amount">{amount}</span></> : null}
                </div>
              )
              if (mine && mine.correct) return line('won', 'You won your Bet!', mine.pointsChange)
              if (mine) return line('lost', 'You lost your Bet.', mine.pointsChange)
              if (bounty) return line('won', 'You won the Bounty! 💰', `+${bounty}`)
              // A contestant who didn't bet on themselves still played
              if (contestants.includes(playerId)) {
                return playerId === result.winnerPlayerId
                  ? line('won', 'You won the Challenge!')
                  : line('lost', 'You lost the Challenge.')
              }
              return line('out', 'You sat this one out.')
            })()}

            <StandingsTable standings={standings} stats={gameState?.stats} roundResults={result} />

            {/* Next scheduled challenge goes via the pre-challenge odds screen;
                an exhausted schedule ends the night with the Winner screen */}
            {isHost && (
              openChallenges.length > 0 ? (
                <button onClick={dismissResult} className="btn btn-primary next-challenge-btn">
                  NEXT CHALLENGE ★
                </button>
              ) : (
                <button onClick={finishGame} className="btn btn-primary next-challenge-btn">
                  FINISH GAME ★
                </button>
              )
            )}
          </div>
        )}

        {error && <div className="error-message">{error}</div>}

        {/* ---- Standings, open below the fold: game state, not reference
             material (results and the finale show it in the stage) ---- */}
        {!finished && !result && (
          <div className="standings-section">
            <StandingsTable standings={standings} stats={gameState?.stats} />
          </div>
        )}

        {/* ---- Collapsed game info ---- */}
        <details className="game-details">
          <summary>Game info & Skillsets</summary>
          <SettingsPanel
            gameState={gameState}
            challengesPlayed={challengesPlayed}
            categories={categories}
          />
          {categories && categories.length > 0 && (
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
          )}
        </details>

        {isHost && (
          <div className="host-links">
            <a
              className="show-schedule-link"
              href={`/matchmaker?game=${gameId}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              🎲 Saved Schedule
            </a>
            <a
              className="show-schedule-link"
              href={`/tv/${gameId}`}
              target="_blank"
              rel="noopener noreferrer"
            >
              📺 TV screen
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

// The one leaderboard: challenge W-L, bet W-L, total bet, score —
// and, when roundResults is given (the Results screen), a Round ± column
// leading the numbers. Same table, same visual language, everywhere.
// A column header with a one-letter form for phone widths
function ColLabel({ full, short }) {
  return (
    <>
      <span className="col-full">{full}</span>
      <span className="col-short" title={full}>{short}</span>
    </>
  )
}

// Leaderboard, in orderStandings order with its positions (shared only when
// every tiebreak is level). With roundResults (the Result screen) it also
// shows this round's point change and how many places each player moved
// because of it: the earlier positions are reconstructed from the result
// (lib/standings), so no history is needed.
function StandingsTable({ standings, stats, roundResults }) {
  const before = roundResults ? positionsBefore(standings, stats, roundResults) : null

  return (
    <table className="night-summary">
      <thead>
        <tr>
          <th></th>
          <th><ColLabel full="Challenges" short="C" /></th>
          <th><ColLabel full="Bets" short="B" /></th>
          <th><ColLabel full="Total Bet" short="T" /></th>
          {roundResults && <th><ColLabel full="±" short="±" /></th>}
          <th><ColLabel full="Points" short="P" /></th>
        </tr>
      </thead>
      <tbody>
        {standings.map((p) => {
          const s = statsFor(stats, p.id)
          const pos = p.position
          const moved = before ? before.get(p.id) - pos : 0 // places climbed
          let roundCell = null
          if (roundResults) {
            const { delta, active } = roundChange(roundResults, p.id)
            const cls = !active ? 'none' : delta > 0 ? 'gain' : delta < 0 ? 'loss' : 'even'
            roundCell = (
              <td className={`sum-delta ${cls}`}>
                {active ? (delta > 0 ? `+${delta}` : `${delta}`) : '–'}
              </td>
            )
          }
          return (
            <tr key={p.id} className={p.isMe ? 'me' : ''}>
              <td className="sum-name">
                <span className="sum-place">
                  <span className="sum-position">{pos === 1 ? '🏆' : `#${pos}`}</span>
                  {moved !== 0 && (
                    <span className={`sum-move ${moved > 0 ? 'up' : 'down'}`}>
                      {moved > 0 ? '▲' : '▼'}{Math.abs(moved)}
                    </span>
                  )}
                </span>
                {' '}<Character pid={p.id} /> {p.name}
              </td>
              <td>{s.challengeWins}–{s.challengeLosses}</td>
              <td>{s.betWins}–{s.betLosses}</td>
              <td>{s.totalBet}</td>
              {roundCell}
              <td className="sum-score">{p.points}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}

// Additive chip betting: chips stack (5 then 10 = 15), clamped at the max
function ChipBetForm({ selectedName, currentPoints, maxBet, onSubmit }) {
  const [bet, setBet] = useState(0)

  // Players can never bet more than their balance (optionally clamped by the
  // game's maximum bet size)
  let betLimit = currentPoints
  if (maxBet !== null && maxBet !== undefined) {
    betLimit = Math.min(betLimit, maxBet)
  }

  const addChip = (value) => setBet(b => Math.min(betLimit, b + value))

  const canPlace = selectedName !== null && bet > 0 && bet <= betLimit

  const ctaLabel = selectedName === null
    ? 'PICK A SIDE'
    : bet === 0
      ? 'ADD POINTS'
      : `BET ${bet} ON ${selectedName.toUpperCase()} ★`

  return (
    <div className="chip-bet">
      <div className="chip-row">
        {[5, 10, 25, 50].map(v => (
          <button
            key={v}
            className="chip"
            disabled={bet >= betLimit}
            onClick={() => addChip(v)}
          >
            +{v}
          </button>
        ))}
        <button className="chip all" disabled={betLimit === 0} onClick={() => setBet(betLimit)}>ALL</button>
        <button className="chip clear" disabled={bet === 0} onClick={() => setBet(0)}>✕</button>
      </div>

      <button
        className="place-bet"
        disabled={!canPlace}
        onClick={() => { onSubmit(bet); setBet(0) }}
      >
        {ctaLabel}
      </button>
    </div>
  )
}

// Winner form (host picks the winner)
function WinnerForm({ onSubmit, options, onSelectionChange }) {
  const [correctChoice, setCorrectChoice] = useState('')

  const handleSubmit = (e) => {
    e.preventDefault()
    if (correctChoice !== '') {
      onSubmit(parseInt(correctChoice))
    }
  }

  const handleOptionClick = (option) => {
    const newChoice = correctChoice === option ? '' : option
    setCorrectChoice(newChoice)
    if (onSelectionChange) {
      onSelectionChange(newChoice !== '')
    }
  }

  return (
    <form onSubmit={handleSubmit} className="resolution-form">
      <div className="resolution-options">
        <button
          type="button"
          className={`resolve-pick ${correctChoice === '0' ? 'picked' : ''}`}
          onClick={() => handleOptionClick('0')}
        >
          {options[0]}
        </button>
        <button
          type="button"
          className={`resolve-pick ${correctChoice === '1' ? 'picked' : ''}`}
          onClick={() => handleOptionClick('1')}
        >
          {options[1]}
        </button>
      </div>
      <button type="submit" className="place-bet resolve" disabled={correctChoice === ''}>
        CONFIRM THE WINNER
      </button>
    </form>
  )
}

export default GameBoard
