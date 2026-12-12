import React, { createContext, useContext, useReducer, useEffect, useRef } from 'react'
import { syncClock } from '../lib/clock'

// The client is a thin renderer of server state. The server sends the whole
// game (current challenge included) on every change and on every join, so
// all this context keeps is who we are and the latest copy of the game;
// every screen derives what it shows from that. A refresh, a reconnect or
// a phone waking from sleep is just "ask for the state again".

const GameContext = createContext()

const initialState = {
  currentGame: null,
  playerId: null,
  gameState: null,
  error: null
}

function gameReducer(state, action) {
  switch (action.type) {
    case 'SET_SESSION':
      // Game/player identity recovered from the URL on reconnect
      return { ...state, currentGame: action.payload.gameId, playerId: action.payload.playerId }

    case 'GAME_STATE': {
      const { gameState, playerId } = action.payload
      return {
        ...state,
        gameState,
        currentGame: gameState.id,
        playerId: playerId || state.playerId
      }
    }

    case 'GAME_NOT_FOUND':
      return { ...state, currentGame: null, gameState: null, playerId: null }

    case 'SET_ERROR':
      return { ...state, error: action.payload }

    case 'CLEAR_ERROR':
      return { ...state, error: null }

    default:
      return state
  }
}

export function GameProvider({ children, socket }) {
  const [state, dispatch] = useReducer(gameReducer, initialState)

  // Keep a ref to the latest state so socket handlers (registered once)
  // never read stale values.
  const stateRef = useRef(state)
  stateRef.current = state

  useEffect(() => {
    if (!socket) return

    // Ask the server for a fresh copy of this page's game: rejoin as the
    // player in the URL (or in memory), or watch it from the TV screen.
    // Returns false when this page isn't in a game.
    const resync = () => {
      const path = window.location.pathname
      const gameMatch = path.match(/\/game\/([^\/]+)\/player\/([^\/]+)/)
      const tvMatch = path.match(/^\/tv\/([^\/]+)/)

      if (gameMatch) {
        const [, gameId, playerId] = gameMatch
        dispatch({ type: 'SET_SESSION', payload: { gameId, playerId } })
        socket.emit('rejoinGame', { gameId, playerID: playerId })
      } else if (tvMatch) {
        socket.emit('watchGame', { gameId: tvMatch[1] })
      } else if (stateRef.current.currentGame && stateRef.current.playerId) {
        socket.emit('rejoinGame', {
          gameId: stateRef.current.currentGame,
          playerID: stateRef.current.playerId
        })
      } else {
        return false
      }
      return true
    }

    // Every (re)connection — a refresh, a network blip, a phone waking —
    // rejoins and resyncs. The clock goes first: the server answers in
    // order, so this device knows the server's time before the game state
    // (and its deadlines) arrives.
    const handleConnect = () => {
      syncClock(socket)
      resync()
    }

    // A locked phone suspends the page, and its socket can look connected
    // while actually dead, missing everything the host did meanwhile. When
    // the page comes back after more than a moment away, resync; if no
    // answer arrives quickly, the socket is dead — force a reconnect (whose
    // connect handler rejoins).
    let hiddenAt = null
    let lastJoinedAt = 0
    let watchdog = null
    const handleVisibility = () => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      const away = hiddenAt ? Date.now() - hiddenAt : 0
      hiddenAt = null
      if (away < 3000 || !socket.connected) return // reconnect logic covers a dropped socket
      const askedAt = Date.now()
      syncClock(socket)
      if (!resync()) return
      clearTimeout(watchdog)
      watchdog = setTimeout(() => {
        if (lastJoinedAt < askedAt) {
          socket.disconnect()
          socket.connect()
        }
      }, 3000)
    }

    const handleGameCreated = ({ playerID, ...gameState }) => {
      dispatch({ type: 'GAME_STATE', payload: { gameState, playerId: playerID } })
    }

    // This Player's link is open on another screen too, and that screen
    // joined last, so the server stopped hearing this one. The screen in
    // use wins: rejoin here, then send the refused action once more.
    let pendingAction = null
    const handleReplaced = (action) => {
      pendingAction = action
      if (!resync()) pendingAction = null
    }

    const handleGameJoined = ({ gameState, playerID }) => {
      lastJoinedAt = Date.now()
      dispatch({ type: 'GAME_STATE', payload: { gameState, playerId: playerID } })
      if (pendingAction) {
        socket.emit('gameAction', pendingAction)
        pendingAction = null
      }
    }

    const handleGameStateUpdate = (gameState) => {
      dispatch({ type: 'GAME_STATE', payload: { gameState } })
    }

    const handleRemovedFromGame = ({ reason }) => {
      dispatch({ type: 'GAME_NOT_FOUND' })
      if (reason) {
        window.alert(reason)
      }
      window.location.href = '/'
    }

    const handleError = ({ message }) => {
      console.error('Server error:', message)

      // If the error indicates the game was not found, clear the stored game and redirect
      if (message === 'Game not found' || message === 'Player not found in game') {
        dispatch({ type: 'GAME_NOT_FOUND' })
        window.location.href = '/'
        return
      }

      dispatch({ type: 'SET_ERROR', payload: message })
    }

    socket.on('connect', handleConnect)
    socket.on('gameCreated', handleGameCreated)
    socket.on('gameJoined', handleGameJoined)
    socket.on('gameStateUpdate', handleGameStateUpdate)
    socket.on('removedFromGame', handleRemovedFromGame)
    socket.on('error', handleError)
    socket.on('replaced', handleReplaced)
    document.addEventListener('visibilitychange', handleVisibility)

    // The socket may have connected before these handlers were registered
    // (its 'connect' already fired): ask for the state now
    if (socket.connected) handleConnect()

    return () => {
      document.removeEventListener('visibilitychange', handleVisibility)
      clearTimeout(watchdog)
      socket.off('connect', handleConnect)
      socket.off('gameCreated', handleGameCreated)
      socket.off('gameJoined', handleGameJoined)
      socket.off('gameStateUpdate', handleGameStateUpdate)
      socket.off('removedFromGame', handleRemovedFromGame)
      socket.off('error', handleError)
      socket.off('replaced', handleReplaced)
    }
  }, [socket])

  const createGame = (gameConfig) => {
    if (socket) {
      socket.emit('createGame', gameConfig)
    }
  }

  const joinGame = (gameId, playerName, character) => {
    if (socket) {
      socket.emit('joinGame', { gameId, playerName, character })
    }
  }

  const rejoinGame = (gameId, playerId) => {
    const targetGameId = gameId || state.currentGame
    const targetPlayerId = playerId || state.playerId

    if (targetGameId && targetPlayerId && socket) {
      socket.emit('rejoinGame', {
        gameId: targetGameId,
        playerID: targetPlayerId
      })
    }
  }

  const sendGameAction = (action, payload) => {
    if (socket && state.currentGame) {
      socket.emit('gameAction', {
        gameId: state.currentGame,
        action,
        payload
      })
    }
  }

  // Betting and Challenge actions
  // A tap says which Challenge it was made on, and (Dynamic only: Classic
  // sends no label) whether it was the PICK or a RAISE — they are the same
  // message underneath, and
  // without the label a pick that lands just after the pick clock would
  // count as a raise, and a tap replayed after a reconnect could land on
  // the next Challenge.
  const placeBet = (choice, points, raise) => {
    sendGameAction('placeBet', { choice, points, raise, challengeId: state.gameState?.challenge?.id })
  }

  const confirmWinner = (correctChoice) => {
    sendGameAction('confirmWinner', { correctChoice })
  }

  const cancelChallenge = () => {
    sendGameAction('cancelChallenge', {})
  }

  // Open betting on the VERSES screen (host): the challenge is introduced
  // first; bets only flow once the host says so
  const openBetting = () => {
    sendGameAction('openBetting', {})
  }

  const lockBets = () => {
    sendGameAction('lockBets', {})
  }

  // Leave the Result screen (host): the game goes back to between challenges
  const dismissResult = () => {
    sendGameAction('dismissResult', {})
  }

  const startChallenge = (number, dogOdds) => {
    const payload = {}
    if (Number.isFinite(number)) payload.number = number
    if (Number.isFinite(dogOdds)) payload.dogOdds = dogOdds
    sendGameAction('startChallenge', payload)
  }

  const finishGame = () => {
    sendGameAction('finishGame', {})
  }

  const abandonChallenge = (number) => {
    sendGameAction('abandonChallenge', Number.isFinite(number) ? { number } : {})
  }

  const saveSkillset = (skillset) => {
    sendGameAction('saveSkillset', { skillset })
  }

  const removePlayer = (playerId) => {
    sendGameAction('removePlayer', { playerId })
  }

  const clearError = () => {
    dispatch({ type: 'CLEAR_ERROR' })
  }

  // Everything screens read is derived from the one game state
  const gs = state.gameState
  const value = {
    ...state,
    isHost: !!state.playerId && gs?.host === state.playerId,
    players: gs?.players || [],
    playerPoints: gs?.playerPoints || {},
    playerNames: gs?.playerNames || {},
    challengesPlayed: gs?.challengesPlayed || {},
    categories: gs?.categories || [],
    challengesPerCategory: gs?.challengesPerCategory || [],
    playerSkillsets: gs?.playerSkillsets || {},
    skillsetsComplete: !!gs?.skillsetsComplete,
    socket,
    createGame,
    joinGame,
    rejoinGame,
    sendGameAction,
    placeBet,
    confirmWinner,
    cancelChallenge,
    openBetting,
    lockBets,
    dismissResult,
    startChallenge,
    finishGame,
    abandonChallenge,
    saveSkillset,
    removePlayer,
    clearError
  }

  return (
    <GameContext.Provider value={value}>
      {children}
    </GameContext.Provider>
  )
}

export function useGame() {
  const context = useContext(GameContext)
  if (!context) {
    throw new Error('useGame must be used within a GameProvider')
  }
  return context
}
