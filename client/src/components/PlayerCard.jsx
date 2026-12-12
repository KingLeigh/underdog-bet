import React from 'react'
import Character from './Character'
import './Character.css'

// The star of the join screen and of Setup's "Player" side: who you are
// tonight, drawn the way the stage will draw you — your Character big,
// your name in display type — on a card cut from the same cloth as the
// fighter cards. The name on the card IS the field: you type straight onto
// it, so what you see while joining is what the room sees all night.
//
// `character` is an entry from lib/characters, or null when there is none
// to show (rejoining a running game before the name matches anyone).
function PlayerCard({ character, name, onNameChange, autoFocus = false }) {
  // Twenty characters of display type don't fit a phone at full size
  const length = Array.from(name).length
  const fit = length > 15 ? ' long' : length > 10 ? ' mid' : ''
  return (
    <div className="player-card">
      {character && (
        // Keyed, so each new pick lands with its own pop
        <div className="player-card-character" key={character.id}>
          <Character character={character} />
        </div>
      )}
      <input
        type="text"
        className={`player-card-name${fit}`}
        value={name}
        onChange={(e) => onNameChange(e.target.value)}
        placeholder="Your name"
        aria-label="Your name"
        maxLength={20}
        autoComplete="off"
        autoCapitalize="words"
        enterKeyHint="done"
        required
        autoFocus={autoFocus}
      />
    </div>
  )
}

export default PlayerCard
