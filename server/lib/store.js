// In-memory game state: the synchronous source of truth, written through
// to Postgres by persistence.js when DATABASE_URL is set. Each game object
// carries everything about the game, its current challenge included
// (game.challenge — see gameActions.js).

const gameSessions = new Map(); // gameId -> game state
const playerRegistry = new Map(); // playerID -> { socketID, playerName, gameId, lastSeen }
// Reverse index of playerRegistry's socketIDs, so resolving the player
// behind a socket event is a lookup, not a scan. Written only through
// bindSocket/unbindSocket; reads are checked against the registry.
const socketPlayers = new Map(); // socketID -> playerID

let nextPlayerID = 1;

function generatePlayerID() {
  return `p${nextPlayerID++}`;
}

// Game codes are four characters, read aloud across a room and typed on a
// phone: no 0/O, 1/I/L to mix up. ~920,000 of them; one in use is skipped.
const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
function generateGameId() {
  for (;;) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)];
    }
    if (!gameSessions.has(code)) return code;
  }
}

// Names are cut to 20 characters (emoji count as one): longer ones wrap
// across the standings and the TV. The name inputs stop there too.
const MAX_NAME = 20;
function cleanName(name) {
  // Only text is a name (an object here used to throw inside String())
  return Array.from(typeof name === 'string' ? name.trim() : '').slice(0, MAX_NAME).join('').trim();
}

// Case-insensitive key used for matching player names on reconnection
function nameKey(name) {
  return cleanName(name).toLowerCase();
}

// Display form of a player name: trimmed, cut to MAX_NAME, first letter
// upper-cased
function displayName(name) {
  const trimmed = cleanName(name);
  return trimmed ? trimmed.charAt(0).toUpperCase() + trimmed.slice(1) : trimmed;
}

// Point a player at their current socket (a join, a rejoin, a new player).
// The player's previous socket stops resolving to them, and any other
// player still pointing at this socket is unbound from it.
function bindSocket(playerID, socketID) {
  const data = playerRegistry.get(playerID);
  if (!data) return;
  if (data.socketID && data.socketID !== socketID) socketPlayers.delete(data.socketID);
  const prev = socketPlayers.get(socketID);
  if (prev && prev !== playerID && playerRegistry.get(prev)?.socketID === socketID) {
    playerRegistry.get(prev).socketID = null;
  }
  data.socketID = socketID;
  data.lastSeen = Date.now();
  socketPlayers.set(socketID, playerID);
}

// A socket went away: unbind it, returning the player it belonged to (if
// it was still that player's current socket)
function unbindSocket(socketID) {
  const playerID = getPlayerID({ id: socketID });
  socketPlayers.delete(socketID);
  if (playerID) playerRegistry.get(playerID).socketID = null;
  return playerID;
}

// Get or create player ID for a socket. When joining a specific game, a
// matching player name (case-insensitive) reconnects that player — but only
// within that game, so the same name in another game never hijacks someone
// else's identity.
function getOrCreatePlayerID(socket, playerName, gameId = null) {
  // Joining a game, the name decides who this is: a name already in that
  // game reconnects that player, whoever this socket was a moment ago.
  // (This has to come before the socket's own identity. A mistyped name on
  // the rejoin card binds the socket to a throwaway player, and that
  // throwaway used to answer for every retry: the right name was refused
  // until the page was reloaded.)
  if (gameId) {
    for (const [playerID, playerData] of playerRegistry.entries()) {
      if (nameKey(playerData.playerName) === nameKey(playerName) && playerData.gameId === gameId) {
        bindSocket(playerID, socket.id);
        return playerID;
      }
    }
  }

  // Otherwise a socket that already is somebody stays that somebody
  const existing = getPlayerID(socket);
  if (existing) {
    playerRegistry.get(existing).lastSeen = Date.now();
    return existing;
  }

  // Create new player (the display name keeps the first joiner's casing)
  const playerID = generatePlayerID();
  playerRegistry.set(playerID, {
    socketID: null,
    playerName: displayName(playerName),
    gameId: null,
    lastSeen: Date.now()
  });
  bindSocket(playerID, socket.id);
  return playerID;
}

// Get player ID for a socket
function getPlayerID(socket) {
  const playerID = socketPlayers.get(socket.id);
  return playerID && playerRegistry.get(playerID)?.socketID === socket.id ? playerID : null;
}

// Point management. Bets are validated against the balance when placed,
// so balances never go negative through bets.
function addPoints(game, playerId, points) {
  if (game.playerPoints[playerId] !== undefined) {
    game.playerPoints[playerId] += points;
    return true;
  }
  return false;
}

function getPlayerPoints(game, playerId) {
  return game.playerPoints[playerId] || 0;
}

// Keep the player-ID counter ahead of any restored ID so new players
// never collide with ones loaded from the database
function ensurePlayerCounterAbove(playerID) {
  const n = Number(String(playerID).replace(/^p/, ''));
  if (Number.isFinite(n) && n >= nextPlayerID) {
    nextPlayerID = n + 1;
  }
}

// Restore a persisted { game } snapshot into memory. Registry entries are
// rebuilt from the game's own player names (socketIDs are dead after a
// restart anyway) so rejoin-by-name keeps working.
function restoreGame(snapshot) {
  const game = snapshot && snapshot.game;
  if (!game || !game.id) return false;

  gameSessions.set(game.id, game);

  for (const [pid, name] of Object.entries(game.playerNames || {})) {
    ensurePlayerCounterAbove(pid);
    if (!playerRegistry.has(pid)) {
      playerRegistry.set(pid, {
        socketID: null,
        playerName: name,
        gameId: game.id,
        lastSeen: Date.now()
      });
    }
  }
  return true;
}

// Remove a game and everything tied to it from memory (the manager's
// Delete button). The database row is removed separately by persistence.
function deleteGame(gameId) {
  if (!gameSessions.has(gameId)) return false;
  gameSessions.delete(gameId);
  for (const [playerID, playerData] of playerRegistry.entries()) {
    if (playerData.gameId === gameId) {
      if (playerData.socketID) socketPlayers.delete(playerData.socketID);
      playerRegistry.delete(playerID);
    }
  }
  return true;
}

// Note: there is deliberately no abandoned-game cleanup. Games live in
// memory until the server restarts, so hosts can create games well in
// advance. Revisit expiry/TTL when the database layer lands (see TODO.md).

module.exports = {
  gameSessions,
  playerRegistry,
  generateGameId,
  getOrCreatePlayerID,
  getPlayerID,
  bindSocket,
  unbindSocket,
  displayName,
  addPoints,
  getPlayerPoints,
  restoreGame,
  deleteGame
};
