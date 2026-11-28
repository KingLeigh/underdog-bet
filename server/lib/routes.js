// REST API endpoints.

const { gameSessions, getPlayerPoints, deleteGame } = require('./store');
const { processGameAction } = require('./gameActions');
const persistence = require('./persistence');

function registerRoutes(app, io) {
  app.get('/api/games', (req, res) => {
    const games = Array.from(gameSessions.values()).map(game => ({
      id: game.id,
      status: game.status,
      playerCount: game.players.length,
      hostName: game.playerNames[game.host] || 'Unknown',
      challengeLive: !!(game.challenge && !game.challenge.result),
      createdAt: game.createdAt,
      playerPoints: game.playerPoints
    }));
    res.json(games);
  });

  // Save a matchmaker schedule into a waiting game. The Matchmaker tab is
  // fetch-based (no socket), so this is its write path; the lobby hears
  // about it through the gameStateUpdate broadcast.
  app.post('/api/games/:id/schedule', (req, res) => {
    const game = gameSessions.get(req.params.id);
    if (!game) {
      return res.status(404).json({ error: 'Game not found' });
    }
    const before = game.schedule;
    processGameAction(io, game, 'saveSchedule', { schedule: req.body && req.body.schedule }, game.host);
    if (game.schedule === before) {
      return res.status(400).json({ error: 'Schedule rejected: the game must be in the lobby, and every Challenge must pair two ready Players in a game Category' });
    }
    if (io) io.to(game.id).emit('gameStateUpdate', game);
    persistence.saveGame(game.id);
    persistence.logEvent(game.id, 'saveSchedule', { count: game.schedule.length });
    res.json({ ok: true, count: game.schedule.length });
  });

  // Delete a game entirely (game manager). Connected players are told and
  // kicked; the events history stays in the database.
  app.delete('/api/games/:id', (req, res) => {
    const gameId = req.params.id;
    if (!gameSessions.has(gameId)) {
      return res.status(404).json({ error: 'Game not found' });
    }
    if (io) {
      io.to(gameId).emit('removedFromGame', { gameId, reason: 'This game was deleted by the host.' });
      io.in(gameId).socketsLeave(gameId);
    }
    deleteGame(gameId);
    persistence.deleteGame(gameId);
    console.log(`Game ${gameId} deleted via game manager`);
    res.json({ ok: true });
  });

  app.get('/api/games/:id', (req, res) => {
    const game = gameSessions.get(req.params.id);
    if (game) {
      res.json(game);
    } else {
      res.status(404).json({ error: 'Game not found' });
    }
  });

  // Get points for a specific player in a game
  app.get('/api/games/:id/players/:playerId/points', (req, res) => {
    const game = gameSessions.get(req.params.id);
    if (game) {
      const playerId = req.params.playerId;
      const points = getPlayerPoints(game, playerId);
      res.json({ playerId, points, gameId: req.params.id });
    } else {
      res.status(404).json({ error: 'Game not found' });
    }
  });

  // Get all player points for a game
  app.get('/api/games/:id/points', (req, res) => {
    const game = gameSessions.get(req.params.id);
    if (game) {
      res.json({ gameId: req.params.id, playerPoints: game.playerPoints });
    } else {
      res.status(404).json({ error: 'Game not found' });
    }
  });
}

module.exports = { registerRoutes };
