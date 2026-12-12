// REST API endpoints.

const { gameSessions, getPlayerPoints, deleteGame } = require('./store');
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

  // Delete a game entirely (game manager). Connected players are told and
  // kicked; the events history stays in the database.
  app.delete('/api/games/:id', (req, res) => {
    const gameId = req.params.id;
    if (!gameSessions.has(gameId)) {
      return res.status(404).json({ error: 'Game not found' });
    }
    if (io) {
      io.to(gameId).emit('removedFromGame', { gameId, reason: 'This game was deleted by the Host.' });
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
