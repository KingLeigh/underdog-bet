import React from 'react'
import Character from './Character'
import { CHARACTERS } from '../lib/characters'
import './Character.css'

// Grid of every character. `taken` maps a character id to the name of the player
// holding it; those can't be picked.
function CharacterPicker({ value, onChange, taken = new Map(), label = 'Pick your character' }) {
  return (
    <div className="character-picker-wrap">
      {label && <div className="character-picker-label">{label}</div>}
      <div className="character-picker" role="radiogroup" aria-label={label || 'Character'}>
        {CHARACTERS.map(a => {
          const holder = taken.get(a.id)
          return (
            <button
              key={a.id}
              type="button"
              role="radio"
              aria-checked={value === a.id}
              aria-label={holder ? `${a.id} (chosen by ${holder})` : a.id}
              title={holder ? `Chosen by ${holder}` : undefined}
              className={`character-option ${value === a.id ? 'picked' : ''}`}
              disabled={!!holder}
              onClick={() => onChange(a.id)}
            >
              <Character character={a} />
            </button>
          )
        })}
      </div>
    </div>
  )
}

// Characters held by a game's players other than `self`, as CharacterPicker's
// `taken` map
export function takenBy(game, self) {
  const taken = new Map()
  if (!game) return taken
  for (const pid of game.players || []) {
    const id = game.playerCharacters && game.playerCharacters[pid]
    if (pid !== self && id) taken.set(id, game.playerNames[pid] || 'another Player')
  }
  return taken
}

// A random character nobody holds yet (null if all are held)
export function freeCharacter(taken) {
  const free = CHARACTERS.filter(a => !taken.has(a.id))
  return free.length ? free[Math.floor(Math.random() * free.length)].id : null
}

export default CharacterPicker
