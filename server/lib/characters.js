// Player characters: each player in a game has one, and no two players share
// one while there are enough to go round. The list itself lives with the
// client, which draws them (client/src/lib/characters.json); the server only
// hands out and checks IDs.

const CHARACTER_IDS = require('../../client/src/lib/characters.json').map(a => a.id);

// Characters held by the game's other players
function takenCharacters(game, playerID) {
  const characters = game.playerCharacters || {};
  return new Set(game.players.filter(pid => pid !== playerID && characters[pid]).map(pid => characters[pid]));
}

// The character a player ends up with: the one they asked for if it's free,
// else the one they already have, else a random free one (a random one
// outright once a game has more players than characters)
function assignCharacter(game, playerID, requested) {
  const taken = takenCharacters(game, playerID);
  if (CHARACTER_IDS.includes(requested) && !taken.has(requested)) return requested;
  const current = game.playerCharacters && game.playerCharacters[playerID];
  if (current && !taken.has(current)) return current;
  const free = CHARACTER_IDS.filter(id => !taken.has(id));
  const pool = free.length > 0 ? free : CHARACTER_IDS;
  return pool[Math.floor(Math.random() * pool.length)];
}

function setCharacter(game, playerID, requested) {
  if (!game.playerCharacters) game.playerCharacters = {};
  game.playerCharacters[playerID] = assignCharacter(game, playerID, requested);
}

module.exports = { CHARACTER_IDS, takenCharacters, assignCharacter, setCharacter };
