import React, { useState, useEffect } from 'react'
import { useNavigate, useSearchParams } from 'react-router-dom'
import { useGame } from '../contexts/GameContext'
import ScheduleSafetyMeter from './ScheduleSafetyMeter'
import useScheduleSafety from '../hooks/useScheduleSafety'
import CharacterPicker, { freeCharacter } from './CharacterPicker'
import PlayerCard from './PlayerCard'
import { characterById } from '../lib/characters'
import './CreateGame.css'

// Chunky -/+ control used for all the numeric game settings.
// onStep receives a delta and the owner applies it functionally, so rapid
// clicks can never collapse into a single step.
function Stepper({ label, value, display, step, min, max, onStep }) {
  return (
    <div className="cg-stepper">
      <div className="cg-stepper-label">{label}</div>
      <div className="odds-stepper big">
        <button type="button" onClick={() => onStep(-step)} disabled={value <= min}>−</button>
        <span>{display !== undefined ? display : value}</span>
        <button type="button" onClick={() => onStep(step)} disabled={value >= max}>+</button>
      </div>
    </div>
  )
}

const clamp = (v, min, max) => Math.min(max, Math.max(min, v))

function CreateGame() {
  const [searchParams] = useSearchParams()
  const [createPlayerName, setCreatePlayerName] = useState('')
  const [hostPlays, setHostPlays] = useState(false) // host-only by default
  const [character, setCharacter] = useState(() => freeCharacter(new Map()))
  const [categories, setCategories] = useState('')
  const [challengeCounts, setChallengeCounts] = useState({}) // category name -> count
  const [startingPoints, setStartingPoints] = useState(100)
  const [freeBet, setFreeBet] = useState(10)
  const [maxBet, setMaxBet] = useState(0) // 0 = no limit
  const [bounty, setBounty] = useState('None')
  const [bountyAmount, setBountyAmount] = useState(25)
  const [bettingMode, setBettingMode] = useState('fixed')
  const [houseBet, setHouseBet] = useState(5) // Dynamic: the per-player seed
  const dynamic = bettingMode === 'dynamic'

  // Dynamic reshapes the config around it: the Free Bet is the mandatory
  // stake per pick (so it can't be None), Max Bet dies (the market
  // self-caps), and the Bounty is not configurable (the server makes it
  // the total House seed)
  const pickMode = (mode) => {
    setBettingMode(mode)
    if (mode === 'dynamic') {
      setFreeBet(f => Math.max(5, f))
    }
  }
  const [isPreFilled, setIsPreFilled] = useState(false)

  const navigate = useNavigate()
  const { createGame, currentGame, playerId, gameState, error, clearError } = useGame()

  // Parse URL parameters and pre-fill the category fields (Challenge List flow)
  useEffect(() => {
    const categoriesParam = searchParams.get('categories')
    const countsParam = searchParams.get('counts')

    if (categoriesParam && countsParam) {
      setCategories(categoriesParam)
      const names = categoriesParam.split(',').map(c => c.trim())
      const counts = countsParam.split(',').map(c => parseInt(c.trim()))
      const map = {}
      names.forEach((name, i) => { map[name] = counts[i] || 1 })
      setChallengeCounts(map)
      setIsPreFilled(true)
    } else {
      setIsPreFilled(false)
    }
  }, [searchParams])

  const catList = categories.split(',').map(c => c.trim()).filter(c => c.length > 0)
  const countFor = (name) => challengeCounts[name] || 1
  const cats = catList.map(name => ({ name, count: countFor(name) }))
  // CREATE GAME waits for a safe Player count: see readSafety
  const safety = useScheduleSafety(cats)
  const stepCount = (name, delta) =>
    setChallengeCounts(prev => ({ ...prev, [name]: clamp((prev[name] || 1) + delta, 1, 9) }))

  // Validation: category names must be unique
  const validateUniqueCategories = () => {
    const duplicates = []
    const seen = new Set()

    catList.forEach(category => {
      if (seen.has(category.toLowerCase())) {
        duplicates.push(category)
      } else {
        seen.add(category.toLowerCase())
      }
    })

    return { isValid: duplicates.length === 0, duplicates }
  }

  const handleCreateGame = (e) => {
    e.preventDefault()

    // Every game runs from a Matchmaker schedule: 2+ unique Categories
    // and a config the schedule can actually be built for (Enter in the
    // Categories box submits the form, so the button's own lock is not enough)
    if (catList.length < 2 || !validateUniqueCategories().isValid || !safety.canCreate) {
      return
    }

    createGame({
      playerName: hostPlays ? createPlayerName : 'Host',
      hostPlays: hostPlays,
      character: hostPlays ? character : undefined,
      categories: catList,
      challengesPerCategory: catList.map(name => countFor(name)),
      startingPoints: startingPoints,
      freeBet: freeBet,
      maxBet: dynamic || maxBet === 0 ? null : maxBet,
      bounty: dynamic ? undefined : bounty,
      bountyAmount: !dynamic && bounty === 'Fixed' ? bountyAmount : null,
      bettingMode: bettingMode,
      houseBet: dynamic ? houseBet : undefined
    })
  }

  // Auto-navigate when the game is created
  useEffect(() => {
    if (currentGame && gameState && playerId) {
      navigate(`/game/${currentGame}/player/${playerId}`)
    }
  }, [currentGame, gameState, playerId, navigate])

  useEffect(() => {
    if (error) {
      clearError()
    }
  }, [error, clearError])

  const dupes = validateUniqueCategories()

  return (
    <div className="create-game">
      <form className="create-content" onSubmit={handleCreateGame}>
        <div className="round-strip">New Game</div>
        <h1 className="create-title">Game Setup</h1>

        <section className="cg-section">
          <div className="cg-label">You are</div>
          <div className="cat-pills">
            <button type="button" className={`cat-pill ${!hostPlays ? 'on' : ''}`} onClick={() => setHostPlays(false)}>
              Host only
            </button>
            <button type="button" className={`cat-pill ${hostPlays ? 'on' : ''}`} onClick={() => setHostPlays(true)}>
              Player
            </button>
          </div>
          {hostPlays && (
            <>
              <PlayerCard
                character={characterById(character)}
                name={createPlayerName}
                onNameChange={setCreatePlayerName}
              />
              <CharacterPicker value={character} onChange={setCharacter} />
            </>
          )}
        </section>

        <section className="cg-section">
          <div className="cg-label">Betting</div>
          <div className="cat-pills">
            <button type="button" className={`cat-pill ${!dynamic ? 'on' : ''}`} onClick={() => pickMode('fixed')}>
              Classic
            </button>
            <button type="button" className={`cat-pill ${dynamic ? 'on' : ''}`} onClick={() => pickMode('dynamic')}>
              Dynamic
            </button>
          </div>
          <div className="cg-help">
            {dynamic
              ? 'Players can raise their Bet multiple times. The odds are dynamic, based on the Bets placed.'
              : 'The Host sets each Challenge’s odds and the house pays the winners with new money. Players can only bet once.'}
          </div>
        </section>

        <section className="cg-section">
          <div className="cg-label">Points</div>
          <div className="cg-steppers">
            <Stepper
              label="Starting Points"
              value={startingPoints}
              step={25}
              min={25}
              max={1000}
              onStep={(d) => setStartingPoints(s => clamp(s + d, 25, 1000))}
            />
            <Stepper
              label="Free Bet"
              value={freeBet}
              display={freeBet === 0 ? 'None' : freeBet}
              step={5}
              min={dynamic ? 5 : 0}
              max={100}
              onStep={(d) => setFreeBet(s => clamp(s + d, dynamic ? 5 : 0, 100))}
            />
            {!dynamic && (
              <Stepper
                label="Max Bet"
                value={maxBet}
                display={maxBet === 0 ? 'No limit' : maxBet}
                step={10}
                min={0}
                max={1000}
                onStep={(d) => setMaxBet(m => clamp(m + d, 0, 1000))}
              />
            )}
            {dynamic && (
              <Stepper
                label="Seed Bet (per Player)"
                value={houseBet}
                step={1}
                min={1}
                max={20}
                onStep={(d) => setHouseBet(h => clamp(h + d, 1, 20))}
              />
            )}
          </div>
        </section>

        <section className="cg-section">
          <div className="cg-label">Bounty for Challenge winners</div>
          {dynamic ? (
            // Not configurable in Dynamic: every winner's Bounty is the
            // total House seed (Seed Bet × Players), set by the server
            <div className="cg-help">
              Every Challenge winner gets the house&rsquo;s whole seed as their Bounty: Seed Bet × Players.
            </div>
          ) : (
            <div className="cat-pills bounty-pills">
              {['None', 'Fixed', 'Average', 'Max'].map(option => (
                <button
                  type="button"
                  key={option}
                  className={`cat-pill ${bounty === option ? 'on' : ''}`}
                  onClick={() => setBounty(option)}
                >
                  {option}
                </button>
              ))}
            </div>
          )}
          {!dynamic && bounty === 'Fixed' && (
            <div className="cg-steppers">
              <Stepper
                label="Bounty amount"
                value={bountyAmount}
                step={5}
                min={5}
                max={500}
                onStep={(d) => setBountyAmount(a => clamp(a + d, 5, 500))}
              />
            </div>
          )}
        </section>

        <section className="cg-section">
          <div className="cg-label">Categories</div>
          <input
            type="text"
            value={categories}
            onChange={(e) => setCategories(e.target.value)}
            placeholder="Speed, Luck, Trivia…"
            className="stage-input cg-text"
            disabled={isPreFilled}
          />
          {!dupes.isValid && (
            <div className="error-message">
              Duplicate Categories: {dupes.duplicates.join(', ')} — names must be unique.
            </div>
          )}

          {catList.length > 0 && dupes.isValid && (
            <>
              <div className="cg-label">Challenges per Category</div>
              <div className="cat-count-chips">
                {catList.map(name => (
                  <div key={name} className="cat-count-chip">
                    <span className="ccc-name">{name}</span>
                    <div className="odds-stepper tiny">
                      <button
                        type="button"
                        onClick={() => stepCount(name, -1)}
                        disabled={isPreFilled || countFor(name) <= 1}
                      >−</button>
                      <span>{countFor(name)}</span>
                      <button
                        type="button"
                        onClick={() => stepCount(name, 1)}
                        disabled={isPreFilled || countFor(name) >= 9}
                      >+</button>
                    </div>
                  </div>
                ))}
              </div>
            </>
          )}

          {dupes.isValid && catList.length > 0 && (
            <ScheduleSafetyMeter cats={cats} safety={safety} />
          )}
        </section>

        <button
          type="submit"
          className="mega-btn create-btn"
          disabled={!dupes.isValid || catList.length < 2 || !safety.canCreate}
        >
          CREATE GAME
        </button>
        <button type="button" className="back-link" onClick={() => navigate('/')}>
          ← Back to home
        </button>

        {error && <div className="error-message">{error}</div>}
      </form>
    </div>
  )
}

export default CreateGame
