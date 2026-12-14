// What the rule tests share: a game to play, an io to play it on, and a
// way to run a clock out without waiting for it.
//
// The games are built by the same functions the socket handlers use
// (normaliseSettings, newGameState, seatPlayer), so a fixture has the shape
// of a real game by construction: a field added to a real game is in every
// test's game the same day, and a test can never pass against a game the
// server would not have made.

const { processGameAction } = require('../lib/gameActions');
const { normaliseSettings, newGameState, seatPlayer } = require('../lib/sockets');

// Fake io capturing what is emitted as [event, payload, target] triples
function fakeIo(events = []) {
  return {
    to: (target) => ({
      emit: (event, payload) => events.push([event, payload, target])
    }),
    in: () => ({ socketsLeave: () => {} })
  };
}

// A 3-player game already under way: p1 (Bob) hosts and plays, with p2
// (Alice) and p3 (Carol), all on 100 Points, Categories A and B.
// `config` is what the Setup screen would send (it goes through the real
// normaliser); a Classic game with no Free Bet unless it says otherwise, so
// Points only move when a test moves them. `overrides` then replace whole
// fields of the finished game, for states no Setup screen leads to.
function makeGame(overrides = {}, config = {}) {
  const game = newGameState({
    id: 'TEST01',
    hostId: 'p1',
    hostName: 'Bob',
    settings: normaliseSettings({ freeBet: 0, ...config }),
    categories: ['A', 'B'],
    challengesPerCategory: [2, 2]
  });
  seatPlayer(game, 'p2', 'Alice');
  seatPlayer(game, 'p3', 'Carol');
  return { ...game, status: 'playing', ...overrides };
}

// A clock has run out. Tests do not wait for it: the deadline the Challenge
// is on is expired by hand, and the next action to arrive (here one the
// gate refuses, from nobody) settles it, as the server's own timer would.
function runOutTheClock(io, game) {
  const challenge = game.challenge;
  if (challenge.phase === 'ante') challenge.anteLockAt = Date.now() - 1;
  else challenge.betsLockAt = Date.now() - 1;
  processGameAction(io, game, 'openBetting', {}, 'nobody');
}

module.exports = { fakeIo, makeGame, runOutTheClock };
