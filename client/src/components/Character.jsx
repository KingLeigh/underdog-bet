import React from 'react'
import { useGame } from '../contexts/GameContext'
import { characterFor } from '../lib/characters'
import './Character.css'

// One character, drawn as its image when it has one, else its emoji. Sized by
// the surrounding font-size (an image is 1em square), so each screen sizes
// characters the way it sizes text.
//
// Pass `character` (an entry from lib/characters) directly, or `pid` to look the
// player up in the current game (or in `playerCharacters` where a page has no
// game of its own, like the Matchmaker).
function Character({ pid, character, playerCharacters }) {
  const { gameState } = useGame()
  const a = character || characterFor(pid, playerCharacters || gameState?.playerCharacters)
  return a.image
    ? <img className="character-glyph character-img" src={a.image} alt="" draggable="false" />
    : <span className="character-glyph" aria-hidden="true">{a.emoji}</span>
}

export default Character
