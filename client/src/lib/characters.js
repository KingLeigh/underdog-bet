// Player characters. Each entry has an id (what the server stores, per game, in
// game.playerCharacters) and an emoji. Add `"image": "/characters/<id>.png"` to
// an entry in characters.json (file under client/public) and every screen
// shows the image in its place: see components/Character.jsx.
import LIST from './characters.json'

export const CHARACTERS = LIST

const BY_ID = new Map(LIST.map(a => [a.id, a]))

export const characterById = (id) => BY_ID.get(id) || null

// A player's character: their pick, or for a game from before picking existed,
// a stable one derived from the player ID
export function characterFor(pid, playerCharacters) {
  const picked = playerCharacters && characterById(playerCharacters[pid])
  if (picked) return picked
  let h = 0
  for (const c of String(pid)) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return LIST[h % LIST.length]
}
