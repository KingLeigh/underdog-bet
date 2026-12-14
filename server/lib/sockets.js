// Socket.IO connection handling: joining, creating, reconnecting, and
// dispatching game actions.
//
// The protocol is state, not events: whenever a game changes, everyone in
// it receives the whole game ('gameStateUpdate'), current challenge included.
// Joining, rejoining and watching all answer with the same full state
// ('gameJoined', plus who you are), so a refreshed page or a phone waking
// from sleep is simply up to date — there is nothing to replay.

const {
  gameSessions,
  playerRegistry,
  generateGameId,
  getOrCreatePlayerID,
  getPlayerID,
  bindSocket,
  unbindSocket,
  displayName
} = require('./store');
const { processGameAction } = require('./gameActions');
const persistence = require('./persistence');
const characters = require('./characters');

// Whole-number game settings from the Setup screen. The steppers clamp on
// the phone, but the socket is open to anything: a string here would
// concatenate into balances ("100" + 10), a negative would start everyone
// in debt. Anything that isn't a whole number in range takes the fallback.
function wholeNumber(value, min, max, fallback) {
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}

const BOUNTIES = ['None', 'Fixed', 'Average', 'Max'];

// The other idiom, kept for the two settings that have always had it: any
// number is rounded down and pulled into range (a Free Bet of 5000 is 1000,
// not the default), and only something that isn't a number takes the fallback.
function clampedNumber(value, min, max, fallback) {
  return Number.isFinite(value) ? Math.max(min, Math.min(Math.floor(value), max)) : fallback;
}

// Every game setting createGame takes off the wire, made safe in one place.
// Pure: the config in, the settings out (in the order they sit in game
// state), or null for a betting mode that doesn't exist — the one setting
// that is refused rather than repaired.
//
//   startingPoints  whole, 1-100000, else 100
//   freeBet         clamped to 0-1000 (1-1000 in Dynamic), 10 if not a number
//   maxBet          whole, 1-100000, else null (no limit); always null in Dynamic
//   bounty          one of BOUNTIES, else 'None'; always 'Seed' in Dynamic
//   bountyAmount    whole, 0-100000, else 0 — but only for a 'Fixed' Bounty;
//                   null for every other
//   houseBet        Dynamic only: clamped to 1-20, 5 if not a number; else null
//
// Free Bet: Points dealt to every player as each Challenge's betting opens
// (0 = none). Losses are never clamped and a player can bust; the Free Bet
// puts them back in the game.
//
// Betting mode: 'fixed' (Host-set odds, the default) or 'dynamic' (one pot,
// pari-mutuel prices); keys into FLOWS (lib/flow.js). In Dynamic the Free
// Bet is the mandatory ante, so it must exist; the market self-caps so Max
// Bet doesn't apply; the Bounty is not configurable — every Challenge
// winner gets a flat prize equal to the total House seed (House Bet ×
// Players; decided 2026-12-09, replacing the Fixed/House choice), and the
// house's own pool ticket burns. The House Bet is the per-player seed
// behind the opening line.
function normaliseSettings(config) {
  const bettingMode = config.bettingMode === undefined ? 'fixed' : config.bettingMode;
  if (bettingMode !== 'fixed' && bettingMode !== 'dynamic') {
    return null;
  }
  const dynamic = bettingMode === 'dynamic';
  const bounty = dynamic ? 'Seed' : BOUNTIES.includes(config.bounty) ? config.bounty : 'None';
  return {
    bettingMode,
    startingPoints: wholeNumber(config.startingPoints, 1, 100000, 100),
    freeBet: clampedNumber(config.freeBet, dynamic ? 1 : 0, 1000, 10),
    maxBet: dynamic ? null : wholeNumber(config.maxBet, 1, 100000, null),
    bounty,
    bountyAmount: bounty === 'Fixed' ? wholeNumber(config.bountyAmount, 0, 100000, 0) : null,
    houseBet: dynamic ? clampedNumber(config.houseBet, 1, 20, 5) : null
  };
}

// A game as createGame leaves it: in the lobby, the Host its only Player
// (or nobody, when the Host only runs the show). Pure, and the one place a
// game's shape is written down: the tests build their games through it, so
// a field added here reaches every fixture instead of drifting away from it.
function newGameState({ id, hostId, hostName, hostPlays = true, settings, categories, challengesPerCategory }) {
  return {
    id,
    host: hostId,
    players: hostPlays ? [hostId] : [],
    status: 'waiting',
    createdAt: new Date().toISOString(),
    ...settings,
    playerPoints: hostPlays ? { [hostId]: settings.startingPoints } : {},
    playerNames: {
      // The host always has a display name, player or not
      [hostId]: hostName
    },
    categories,
    challengesPerCategory,
    playerSkillsets: {},
    skillsetsComplete: false,
    playerCharacters: {},
    challenge: null
  };
}

// A new Player takes a seat in the lobby: on the roster, with the game's
// starting Points and a name
function seatPlayer(game, playerID, name) {
  game.players.push(playerID);
  game.playerPoints[playerID] = game.startingPoints || 100;
  game.playerNames[playerID] = name;
}

function registerSocketHandlers(io) {
  io.on('connection', (socket) => {
    // Every handler runs behind this guard. socket.io does not catch a
    // listener that throws, and an uncaught throw exits the process —
    // every game in memory gone because of one malformed packet (a bare
    // socket.emit('gameAction') was enough). A handler always receives an
    // object, and a throw costs only the packet that caused it.
    const on = (event, handler) => {
      socket.on(event, (data) => {
        try {
          handler(data && typeof data === 'object' ? data : {});
        } catch (err) {
          console.error(`Socket ${socket.id}: '${event}' threw and was dropped -`, err);
        }
      });
    };

    // The server's clock, for phones whose own is wrong: every deadline in
    // game state (anteLockAt, betsLockAt) is server time (see
    // client/src/lib/clock.js).
    socket.on('timeSync', (ack) => {
      if (typeof ack === 'function') ack(Date.now());
    });

    // Join a game session
    on('joinGame', (data) => {
      const { gameId, playerName, character } = data;

      if (gameSessions.has(gameId)) {
        const game = gameSessions.get(gameId);
        // A seat needs a name: it is how a Player is told apart, and how
        // they get back in. (Nameless joiners used to match each other
        // and share one seat.)
        if (!displayName(playerName)) {
          socket.emit('error', { message: 'Type your name to join' });
          return;
        }
        const playerID = getOrCreatePlayerID(socket, playerName, gameId);

        // Update player registry with game ID
        const playerData = playerRegistry.get(playerID);
        playerData.gameId = gameId;

        // A non-playing (emcee) host reconnecting by name: rejoin as host,
        // never add them as a player
        if (playerID === game.host && !game.players.includes(playerID)) {
          socket.join(gameId);
          socket.emit('gameJoined', { gameId, gameState: game, wasReconnection: true, playerID, isHost: true });
          socket.to(gameId).emit('gameStateUpdate', game);
          console.log(`Emcee host ${playerName} (${playerID}) rejoined game ${gameId}`);
          return;
        }

        // Check if this player is already in the game
        if (game.players.includes(playerID)) {
          // Player is rejoining - just update their socket ID
          socket.join(gameId);
          socket.emit('gameJoined', { gameId, gameState: game, wasReconnection: true, playerID, isHost: game.host === playerID });

          // Notify other players about the reconnection
          socket.to(gameId).emit('gameStateUpdate', game);
          console.log(`Player ${playerName} (${playerID}) rejoined game ${gameId}`);
        } else {
          // New player trying to join - check if game has already started.
          // Mid-game the only valid join is a returning player, so a name
          // that matches nobody is most likely a typo: say so.
          if (game.status !== 'waiting') {
            const who = displayName(playerName);
            socket.emit('error', { message: game.status === 'finished'
              ? 'That game has already finished'
              : who
                ? `No Player called “${who}” is in this game — type the name you joined with`
                : 'Cannot join game that has already started' });
            return;
          }

          // New player joining - add them to the game
          seatPlayer(game, playerID, displayName(playerName) || `Player${game.players.length + 1}`);
          characters.setCharacter(game, playerID, character);

          socket.join(gameId);
          socket.emit('gameJoined', { gameId, gameState: game, wasReconnection: false, playerID, isHost: game.host === playerID });

          // Send gameStateUpdate to OTHER players (not the new player) to ensure state consistency
          socket.to(gameId).emit('gameStateUpdate', game);
          console.log(`Player ${playerName || 'Unknown'} (${playerID}) joined game ${gameId}`);

          persistence.saveGame(gameId);
          persistence.logEvent(gameId, 'playerJoined', { playerID, name: game.playerNames[playerID] });
        }
      } else {
        socket.emit('error', { message: 'Game not found' });
      }
    });

    // Create a new game session
    on('createGame', (gameConfig) => {
      // Every game runs from a Matchmaker schedule, which needs 2+ distinct
      // Categories, each with at least one Challenge
      const categories = Array.isArray(gameConfig.categories)
        ? gameConfig.categories.map(c => (typeof c === 'string' ? c.trim() : '')).filter(Boolean)
        : [];
      const counts = Array.isArray(gameConfig.challengesPerCategory) ? gameConfig.challengesPerCategory : [];
      if (categories.length < 2 || new Set(categories).size !== categories.length ||
          counts.length !== categories.length ||
          !counts.every(n => Number.isInteger(n) && n >= 1)) {
        socket.emit('error', { message: 'A game needs at least 2 Categories, each with at least 1 Challenge' });
        return;
      }

      const gameId = generateGameId();
      const playerID = getOrCreatePlayerID(socket, gameConfig.playerName);

      // Update player registry with game ID
      const playerData = playerRegistry.get(playerID);
      playerData.gameId = gameId;

      // Emcee mode: hostPlays false creates a host who runs the game but is
      // not a player (no points, no betting, not on the leaderboard)
      const hostPlays = gameConfig.hostPlays !== false;
      const settings = normaliseSettings(gameConfig);
      if (!settings) {
        socket.emit('error', { message: 'Unknown betting mode' });
        return;
      }

      const gameState = newGameState({
        id: gameId,
        hostId: playerID,
        hostName: displayName(gameConfig.playerName) || `Player${playerID.slice(1)}`,
        hostPlays,
        settings,
        categories,
        challengesPerCategory: counts
      });
      if (hostPlays) characters.setCharacter(gameState, playerID, gameConfig.character);

      gameSessions.set(gameId, gameState);
      socket.join(gameId);
      socket.emit('gameCreated', { ...gameState, playerID });
      console.log(`Game ${gameId} created by ${gameConfig.playerName || 'Unknown'} (${playerID})`);

      persistence.saveGame(gameId);
      persistence.logEvent(gameId, 'gameCreated', { host: playerID, hostPlays, categories: gameState.categories });
    });

    // Handle game actions
    on('gameAction', (data) => {
      const { gameId, action, payload } = data;
      // An action is a name; anything else is noise
      if (typeof action !== 'string') return;
      const game = gameSessions.get(gameId);
      const playerID = getPlayerID(socket);

      if (!playerID) {
        // Usually this Player's link is open on another screen that joined
        // after this one: hand the action back so this screen can rejoin
        // and send it again (the screen in use wins)
        console.log(`Socket ${socket.id} is not bound to a player: ${action} handed back`);
        socket.emit('replaced', { gameId, action, payload });
        return;
      }

      // Players act in their game; the host may act without being a player
      // (emcee mode)
      if (game && (game.players.includes(playerID) || playerID === game.host)) {
        // Process the action and update game state
        const updatedState = processGameAction(io, game, action, payload, playerID);
        gameSessions.set(gameId, updatedState);

        // Broadcast updated state to all players in the game
        io.to(gameId).emit('gameStateUpdate', updatedState);

        // Write through to the database. Every action is logged generically;
        // confirmWinner also logs a richer challengeResolved event (with the
        // computed payouts) from inside gameActions.
        persistence.saveGame(gameId);
        if (action !== 'confirmWinner') {
          persistence.logEvent(gameId, action, { playerID, ...payload });
        }
      }
    });

    // Watch a game without a seat: the presentation (TV) screen. The socket
    // joins the game room, so it receives every broadcast the players do, but
    // it has no player identity — gameAction ignores it, choices stay hidden,
    // and it never appears in the roster.
    on('watchGame', (data) => {
      const gameId = data.gameId;
      const game = gameId && gameSessions.get(gameId);
      if (!game) {
        socket.emit('error', { message: 'Game not found' });
        return;
      }
      socket.join(gameId);
      socket.emit('gameJoined', {
        gameId,
        gameState: game,
        wasReconnection: false,
        playerID: null,
        isHost: false,
        spectator: true
      });
    });

    // Handle player reconnection using playerID
    on('rejoinGame', (data) => {
      const { gameId, playerID } = data;

      if (!gameId || !playerID) {
        socket.emit('error', { message: 'Missing gameId or playerID' });
        return;
      }

      const game = gameSessions.get(gameId);
      if (!game) {
        socket.emit('error', { message: 'Game not found' });
        return;
      }

      // Check if this playerID exists in the game (the host may rejoin
      // without being a player — emcee mode)
      if (!game.players.includes(playerID) && playerID !== game.host) {
        socket.emit('error', { message: 'Player not found in game' });
        return;
      }

      // Get player data from registry
      const playerData = playerRegistry.get(playerID);
      if (!playerData) {
        socket.emit('error', { message: 'Player not found in registry' });
        return;
      }

      // This socket is now the player's
      bindSocket(playerID, socket.id);

      // Join the game room
      socket.join(gameId);

      // Send game state to reconnecting player
      socket.emit('gameJoined', {
        gameId,
        gameState: game,
        wasReconnection: true,
        playerID,
        isHost: game.host === playerID
      });


      // Notify other players about the reconnection
      socket.to(gameId).emit('gameStateUpdate', game);
      console.log(`Player ${playerData.playerName} (${playerID}) reconnected to game ${gameId}`);
    });

    // Handle disconnection
    socket.on('disconnect', () => {
      // Mark the player disconnected but keep their data so they can
      // reconnect; games are never deleted on disconnect, even the host's
      const disconnectedPlayerID = unbindSocket(socket.id);
      if (!disconnectedPlayerID) {
        // Never registered, or the player already moved to a newer socket
        return;
      }
      const playerData = playerRegistry.get(disconnectedPlayerID);
      console.log(`Player ${playerData.playerName} (${disconnectedPlayerID}) disconnected`);
    });
  });
}

module.exports = { registerSocketHandlers, normaliseSettings, newGameState, seatPlayer };
