import React, { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useGame } from '../contexts/GameContext'
import CharacterPicker, { takenBy, freeCharacter } from './CharacterPicker'
import './Home.css'

function Home() {
  const [gameId, setGameId] = useState('')
  const [playerName, setPlayerName] = useState('')
  const [codeError, setCodeError] = useState('')
  const [character, setCharacter] = useState(null)
  const [taken, setTaken] = useState(new Map())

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
      joinGame(gameId.trim().toUpperCase(), playerName.trim(), character)
    }
  }

  // Step one of joining: check the code exists, then show the invite card
  const handleCodeSubmit = async (e) => {
    e.preventDefault()
    const code = gameId.trim().toUpperCase()
    if (!code) return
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
        const t = takenBy(game)
        setTaken(t)
        setCharacter(prev => (prev && !t.has(prev) ? prev : freeCharacter(t)))
      })
      .catch(() => {})
    return () => { cancelled = true }
  }, [hasGameParam])

  return (
    <div className="home">
      <div className="home-hero">
        <div className="round-strip">A Gambling Party Game</div>
        <h1 className="home-title">UNDERDOGS</h1>
      </div>

      {hasGameParam ? (
        <div className="join-card">
          <div className="invite-line">
            You're invited to game <b>{gameId}</b>
          </div>
          <form onSubmit={handleJoinGame} className="join-form">
            <input
              type="text"
              placeholder="Your name"
              value={playerName}
              onChange={(e) => { setPlayerName(e.target.value); setJoinError('') }}
              className="stage-input"
              maxLength={20}
              required
              autoFocus
            />
            <CharacterPicker value={character} onChange={setCharacter} taken={taken} />
            <button type="submit" className="mega-btn">JOIN THE GAME ★</button>
            {joinError && <div className="code-error">{joinError}</div>}
          </form>
        </div>
      ) : (
        <>
          <button className="mega-btn host-btn" onClick={() => navigate('/create-game')}>
            HOST A NEW GAME ★
          </button>

          <div className="home-divider">or join one</div>

          <form onSubmit={handleCodeSubmit} className="join-form">
            <input
              type="text"
              placeholder="GAME CODE"
              value={gameId}
              onChange={(e) => { setGameId(e.target.value.toUpperCase()); setCodeError('') }}
              className="stage-input code-input"
              maxLength="6"
              required
            />
            <button type="submit" className="mega-btn violet">JOIN EXISTING GAME</button>
            {codeError && <div className="code-error">{codeError}</div>}
          </form>
        </>
      )}
    </div>
  )
}

export default Home
