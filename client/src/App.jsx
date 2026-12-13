import React, { useState, useEffect } from 'react'
import { BrowserRouter as Router, Routes, Route, Navigate, useLocation, useSearchParams } from 'react-router-dom'
import io from 'socket.io-client'
import Home from './components/Home'
import CreateGame from './components/CreateGame'
import GameBoard from './components/GameBoard'
import Matchmaker from './components/Matchmaker'
import GameManager from './components/GameManager'
import { GameProvider } from './contexts/GameContext'
import './App.css'

// Socket connection - use relative URL in production, absolute in development
const getSocketUrl = () => {
  if (import.meta.env.PROD) {
    // In production, connect to the same domain
    return window.location.origin;
  } else {
    // In development, use the environment variable or default
    return import.meta.env.VITE_SERVER_URL || 'http://localhost:3001';
  }
};

const socket = io(getSocketUrl())

// The Matchmaker used to be a page of its own at /matchmaker?game=CODE,
// with no seat in the game. It is now a screen of the Host's seat, so an
// old link lands on the game's invite card, where the Host's name puts
// them back in that seat.
function OldMatchmakerLink() {
  const [params] = useSearchParams()
  const code = (params.get('game') || '').toUpperCase()
  return <Navigate to={code ? `/?game=${code}` : '/'} replace />
}

// A new page starts at its top: the router keeps the scroll position
// across its own navigation, so saving a schedule at the foot of that
// page used to land the Host half-way down the lobby, START THE GAME
// out of sight above.
function ScrollToTop() {
  const { pathname } = useLocation()
  useEffect(() => {
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' })
  }, [pathname])
  return null
}

function App() {
  const [isConnected, setIsConnected] = useState(false)

  useEffect(() => {
    socket.on('connect', () => {
      setIsConnected(true)
    })

    socket.on('disconnect', () => {
      setIsConnected(false)
    })

    return () => {
      socket.off('connect')
      socket.off('disconnect')
    }
  }, [])

  return (
    <GameProvider socket={socket}>
      <Router>
        <ScrollToTop />
        <div className="App">
          <main>
            <Routes>
              <Route path="/" element={<Home />} />
              <Route path="/create-game" element={<CreateGame />} />
              <Route path="/matchmaker" element={<OldMatchmakerLink />} />
              <Route path="/gamemanager" element={<GameManager />} />
              <Route path="/game/:gameId" element={<GameBoard />} />
              <Route path="/game/:gameId/player/:playerId" element={<GameBoard />} />
              <Route path="/game/:gameId/player/:playerId/matchmaker" element={<Matchmaker />} />
              <Route path="/tv/:gameId" element={<GameBoard spectator />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </Router>
    </GameProvider>
  )
}

export default App
