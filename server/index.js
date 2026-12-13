require('dotenv').config();

const express = require('express');
const http = require('http');
const socketIo = require('socket.io');
const cors = require('cors');
const helmet = require('helmet');
const path = require('path');

const { registerRoutes } = require('./lib/routes');
const { registerSocketHandlers } = require('./lib/sockets');
const persistence = require('./lib/persistence');

const app = express();
const server = http.createServer(app);

// Configure CORS based on environment
const corsOptions = {
  origin: process.env.NODE_ENV === 'production'
    ? false // Same-origin only in production (client is served from this server)
    : process.env.CLIENT_URL || "http://localhost:5173",
  methods: ["GET", "POST"]
};

const io = socketIo(server, {
  cors: corsOptions
});

// Middleware
app.use(helmet());
app.use(cors(corsOptions));
app.use(express.json());

// Serve static files from the React build in production
if (process.env.NODE_ENV === 'production') {
  app.use(express.static(path.join(__dirname, '../client/dist')));
}

registerRoutes(app, io);
registerSocketHandlers(io);

// Serve React app for any non-API routes in production
if (process.env.NODE_ENV === 'production') {
  app.get('*', (req, res) => {
    res.sendFile(path.join(__dirname, '../client/dist/index.html'));
  });
}

const PORT = process.env.PORT || 3001;

// Connect to the database (when configured) and restore saved games before
// accepting connections. A failed init is loud but not fatal: the party can
// still run in-memory.
persistence
  .init()
  .catch(err => {
    console.error('Persistence init failed — continuing IN-MEMORY ONLY:', err.message);
  })
  .finally(() => {
    // A restored game caught mid-countdown gets its server clock back
    // (a past-due deadline settles and broadcasts immediately): Dynamic's
    // pick clock, Classic's lock
    const { gameSessions } = require('./lib/store');
    const { armAnteTimer, armLockTimer } = require('./lib/gameActions');
    for (const game of gameSessions.values()) {
      armAnteTimer(io, game);
      armLockTimer(io, game);
    }
    server.listen(PORT, () => {
      console.log(`Server running on port ${PORT}`);
    });
  });

// Heroku restarts the dyno with SIGTERM on every deploy (and about once a
// day), then waits 30 seconds. Snapshot writes are fire-and-forget, so
// without this the process died with the last action's write still in
// flight and the game came back one tap behind. Stop taking taps (the
// phones reconnect to the next process by themselves), finish the queued
// writes (snapshots and the event log both), then go. A hard crash can
// still lose that last write; what it restores is always one whole
// earlier moment.
let stopping = false;
process.on('SIGTERM', () => {
  if (stopping) return;
  stopping = true;
  console.log('SIGTERM: saving games before exit');
  // Never outstay the grace period on a database that has stopped answering
  setTimeout(() => process.exit(0), 5000).unref();
  // First, so no tap is shown to the room after the last save has been cut
  io.close();
  persistence.close()
    .catch(err => console.error('Flush on exit failed:', err.message))
    .finally(() => process.exit(0));
});
