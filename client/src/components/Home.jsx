import React, { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useGame } from '../contexts/GameContext'
import CharacterPicker, { takenBy, freeCharacter } from './CharacterPicker'
import PlayerCard from './PlayerCard'
import { characterById } from '../lib/characters'
import './Home.css'

function Home() {
  const [gameId, setGameId] = useState('')
  const [playerName, setPlayerName] = useState('')
  const [codeError, setCodeError] = useState('')
  // Most people arrive by an invite link: the code box stays out of the
  // way until someone asks to join
  const [joinOpen, setJoinOpen] = useState(false)
  const [character, setCharacter] = useState(null)
  const [taken, setTaken] = useState(new Map())
  const [inviteGame, setInviteGame] = useState(null)

  const navigate = useNavigate()
  const [searchParams] = useSearchParams()
  const { joinGame, currentGame, playerId, gameState, error, clearError } = useGame()
  const hasGameParam = searchParams.get('game')

  const handleJoinGame = (e) => {
    e.preventDefault()
    if (!playerName.trim()) {
      setJoinError('Type your name to join')
      return
    }
    if (gameId.trim()) {
      // A returning player keeps their existing character: don't send one
      joinGame(gameId.trim().toUpperCase(), playerName.trim(), rejoining ? null : character)
    }
  }

  // Step one of joining: check the code exists, then show the invite card
  const handleCodeSubmit = async (e) => {
    e.preventDefault()
    if (!joinOpen) {
      setJoinOpen(true)
      return
    }
    const code = gameId.trim().toUpperCase()
    if (!code) {
      setCodeError('Enter the game code')
      return
    }
    try {
      const res = await fetch(`/api/games/${code}`)
      if (!res.ok) {
        setCodeError(`No game found with code ${code}`)
        return
      }
      setCodeError('')
      navigate(`/?game=${code}`)
    } catch {
      setCodeError('Could not reach the game server')
    }
  }

  // Once joined, go to this player's own URL: it rejoins them on any
  // refresh, lobby and game alike
  useEffect(() => {
    if (currentGame && gameState && playerId) {
      navigate(`/game/${currentGame}/player/${playerId}`)
    }
  }, [currentGame, gameState, playerId, navigate])

  // A refused join (the game has started or finished) shows on the invite
  // card; anything else from the server is dropped here
  const [joinError, setJoinError] = useState('')
  useEffect(() => {
    if (error) {
      if (hasGameParam) setJoinError(error)
      clearError()
    }
  }, [error, clearError, hasGameParam])

  // Parse query parameter to pre-populate game ID
  useEffect(() => {
    const gameParam = searchParams.get('game')
    if (gameParam) {
      setGameId(gameParam.toUpperCase())
    }
  }, [searchParams])

  // The invite card: see which characters this game's players already hold,
  // and start on a random free one
  useEffect(() => {
    if (!hasGameParam) return
    let cancelled = false
    fetch(`/api/games/${hasGameParam.toUpperCase()}`)
      .then(res => (res.ok ? res.json() : null))
      .then(game => {
        if (cancelled) return
        setInviteGame(game)
        const t = takenBy(game)
        setTaken(t)
        setCharacter(prev => (prev && !t.has(prev) ? prev : freeCharacter(t)))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [hasGameParam])

  // The server matches a joiner to an existing player by name (trimmed, cut
  // to 20 characters, case-insensitive), ignoring their character pick.
  // Mirror that match here so a returning player sees it as they type.
  const nameMatchKey = (name) =>
    Array.from(String(name || '').trim()).slice(0, 20).join('').trim().toLowerCase()
  const typedKey = nameMatchKey(playerName)
  const matchedId = typedKey && inviteGame
    ? Object.keys(inviteGame.playerNames || {}).find(
        pid => nameMatchKey(inviteGame.playerNames[pid]) === typedKey
      )
    : undefined
  const matchedName = matchedId ? inviteGame.playerNames[matchedId] : null
  const matchedIsHost = !!matchedId && matchedId === inviteGame.host &&
    !(inviteGame.players || []).includes(matchedId)
  // Once the game has started only returning players can connect, so the
  // invite card asks for a name alone — no character picker
  const gameStarted = !!inviteGame && inviteGame.status !== 'waiting'
  const gameFinished = inviteGame?.status === 'finished'
  const rejoining = gameStarted || !!matchedId
  // The card shows who you'll be: a returning Player's own Character once
  // their name matches, otherwise the one picked below (none to show while
  // a running game is still waiting for a name it knows)
  const cardCharacter = characterById(
    matchedId ? inviteGame.playerCharacters?.[matchedId] : (gameStarted ? null : character)
  )

  return (
    <div className="home">
      <div className={`home-hero${hasGameParam ? ' compact' : ''}`}>
        <div className="round-strip">A Gambling Party Game</div>
        <h1 className="home-title">UNDERDOGS</h1>
      </div>

      {hasGameParam ? (
        <div className="join-card">
          <div className="invite-line">
            {gameStarted ? <>Rejoin game <b>{gameId}</b></> : <>You're invited to game <b>{gameId}</b></>}
          </div>
          {gameStarted && (
            <p className="join-note">
              {gameFinished ? 'This game has finished' : 'This game is in progress'} —
              type the name you joined with to rejoin.
            </p>
          )}
          <form onSubmit={handleJoinGame} className="join-form">
            <PlayerCard
              character={cardCharacter}
              name={playerName}
              onNameChange={(name) => { setPlayerName(name); setJoinError('') }}
              autoFocus
            />
            {!gameStarted && !matchedId && (
              <CharacterPicker value={character} onChange={setCharacter} taken={taken} />
            )}
            {matchedId && (
              <p className="welcome-back">
                Welcome back, <b>{matchedName}</b> — you'll rejoin as{' '}
                {matchedIsHost ? 'the Host' : 'your existing character'}.
              </p>
            )}
            <button type="submit" className="mega-btn">
              {rejoining ? 'REJOIN THE GAME' : 'JOIN THE GAME'}
            </button>
            {joinError && <div className="code-error">{joinError}</div>}
          </form>
        </div>
      ) : (
        <>
          <button className="mega-btn host-btn" onClick={() => navigate('/create-game')}>
            HOST A NEW GAME
          </button>

          <form onSubmit={handleCodeSubmit} className="join-form join-existing">
            <button type="submit" className="mega-btn violet">JOIN EXISTING GAME</button>
            {joinOpen && (
              <input
                type="text"
                placeholder="GAME CODE"
                aria-label="Game code"
                value={gameId}
                onChange={(e) => { setGameId(e.target.value.toUpperCase()); setCodeError('') }}
                className="stage-input code-input"
                // New codes are four characters; a game made before
                // 2026-12-11 still has six
                maxLength="6"
                autoCapitalize="characters"
                autoComplete="off"
                autoFocus
              />
            )}
            {codeError && <div className="code-error">{codeError}</div>}
          </form>
        </>
      )}
    </div>
  )
}

export default Home
