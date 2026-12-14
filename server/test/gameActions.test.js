// Unit tests for the game rules in lib/gameActions.js.
//
// These tests pin down the betting/bounty/Skillset rules — the part of the
// server where a silent regression corrupts scores. They are written
// against observable game state (the whole game, current challenge included,
// is what every client receives), so they should only fail when a rule
// changes.

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const { processGameAction, scheduleProblem, armAnteTimer, armLockTimer } = require('../lib/gameActions');
const { playerRegistry, gameSessions } = require('../lib/store');
const { fakeIo, makeGame, runOutTheClock } = require('./helpers');

// ---- Test helpers -----------------------------------------------------------

// The bet a player has placed on the current challenge, if any
function betOf(game, pid) {
  return game.challenge ? game.challenge.bets[pid] : undefined;
}

// Save a schedule as the Matchmaker would: each Challenge carries the
// Players' current Skills in its Category
function withSkills(game, m) {
  const s = game.playerSkillsets;
  if (!m || !s[m.highId] || !s[m.lowId]) return m;
  const highSkill = s[m.highId][m.category];
  const lowSkill = s[m.lowId][m.category];
  return { ...m, highSkill, lowSkill, gap: lowSkill - highSkill };
}
function saveSchedule(game, payload, by) {
  const schedule = Array.isArray(payload && payload.schedule)
    ? payload.schedule.map(m => withSkills(game, m))
    : payload && payload.schedule;
  return processGameAction(io, game, 'saveSchedule', { ...payload, schedule }, by);
}

// Start a p1-vs-p2 Challenge as the host: appends a scheduled challenge
// and runs it, with the underdog at odds2 (default even). Betting is opened
// too (past the VERSES screen), unless open: false asks for the VERSES state.
function propose(io, game, opts = {}) {
  const { player1 = 'p1', player2 = 'p2', odds2 = 1, category = 'A', host = game.host, open = true } = opts;
  game.schedule = game.schedule || [];
  const number = game.schedule.length + 1;
  game.schedule.push({
    number, category, name: '', highId: player1, lowId: player2,
    highSkill: 1, lowSkill: 2, gap: 1, played: false, skipped: false
  });
  const after = processGameAction(io, game, 'startChallenge', { number, dogOdds: odds2 }, host);
  if (open) processGameAction(io, after, 'openBetting', {}, host);
  return after;
}

// A waiting game where every player has a Skillset and the first two are
// on a saved one-Challenge schedule: ready for the host to start
function readyLobby(overrides = {}) {
  const game = makeGame({ status: 'waiting', ...overrides });
  // Alternating Skillsets, so every neighbouring pair differs in A
  game.players.forEach((pid, i) => { game.playerSkillsets[pid] = i % 2 ? { A: 2, B: 1 } : { A: 1, B: 2 }; });
  // One Challenge per neighbouring pair, so every ready player is in one;
  // the one with Skill #1 in A is the Favorite
  const schedule = game.players.slice(1).map((pid, i) => {
    const [highId, lowId] = i % 2 ? [pid, game.players[i]] : [game.players[i], pid];
    return { category: 'A', highId, lowId };
  });
  if (schedule.length > 0) {
    saveSchedule(game, { schedule, scheduleFor: game.players }, game.host);
  }
  return game;
}

let events;
let io;

beforeEach(() => {
  events = [];
  io = fakeIo(events);
  playerRegistry.clear();
});

// ---- startGame --------------------------------------------------------------

test('startGame requires at least two players', () => {
  const game = readyLobby({ players: ['p1'], playerPoints: { p1: 100 } });
  const result = processGameAction(io, game, 'startGame', {}, 'p1');
  assert.equal(result.status, 'waiting');
});

test('startGame with two or more ready players and a schedule starts the game', () => {
  const game = readyLobby();
  const result = processGameAction(io, game, 'startGame', {}, 'p1');
  assert.equal(result.status, 'playing');
  assert.ok(result.gameStartedAt);
});

test('startGame is host-only', () => {
  const game = readyLobby();
  const result = processGameAction(io, game, 'startGame', {}, 'p2');
  assert.equal(result.status, 'waiting');
});

test('startGame drops players who have not saved a Skillset', () => {
  const game = makeGame({
    status: 'waiting',
    categories: ['A', 'B'],
    playerSkillsets: { p1: { A: 1, B: 2 }, p2: { A: 2, B: 1 } } // p3 has no Skillset
  });
  saveSchedule(game, { schedule: [
    { category: 'A', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 2, gap: 1 }
  ], scheduleFor: ['p1', 'p2'] }, 'p1');
  const result = processGameAction(io, game, 'startGame', {}, 'p1');

  assert.equal(result.status, 'playing');
  assert.deepEqual(result.players, ['p1', 'p2']);
  assert.equal(result.playerPoints.p3, undefined);
  assert.equal(result.playerNames.p3, undefined);
  assert.equal(result.skillsetsComplete, true, 'all remaining players are ready');
});

test('a playing Host with no Skillset is not thrown out of their own game', () => {
  const game = makeGame({
    status: 'waiting',
    playerSkillsets: { p2: { A: 1, B: 2 }, p3: { A: 2, B: 1 } } // p1, the Host, never ranked
  });
  saveSchedule(game, { schedule: [{ category: 'A', highId: 'p2', lowId: 'p3' }],
    scheduleFor: ['p2', 'p3'] }, 'p1');
  const result = processGameAction(io, game, 'startGame', {}, 'p1');

  assert.equal(result.status, 'playing');
  assert.equal(result.host, 'p1', 'still the Host');
  assert.deepEqual(result.players, ['p2', 'p3'], 'off the roster: Host only');
  assert.equal(result.playerNames.p1, 'Bob', 'name kept');
  assert.equal(result.playerPoints.p1, undefined, 'no Points: not a Player');
  assert.equal(events.filter(([event]) => event === 'removedFromGame').length, 0,
    'nobody is told they were removed');
  // ...and they can run the show
  processGameAction(io, result, 'startChallenge', { number: 1 }, 'p1');
  assert.ok(result.challenge, 'the Host starts a Challenge');
});

test('a saved schedule derives each gap from the Skills, never from the sender', () => {
  const game = makeGame({
    status: 'waiting',
    playerSkillsets: { p1: { A: 1, B: 2 }, p2: { A: 2, B: 1 }, p3: { A: 2, B: 1 } }
  });
  processGameAction(io, game, 'saveSchedule', { schedule: [
    { category: 'A', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 2, gap: 'abc' },
    { category: 'A', highId: 'p1', lowId: 'p3', highSkill: 1, lowSkill: 2, gap: 7 }
  ], scheduleFor: ['p1', 'p2', 'p3'] }, 'p1');
  assert.deepEqual(game.schedule.map(m => m.gap), [1, 1]);
});

test('startGame refuses when fewer than 2 players have Skillsets', () => {
  const game = makeGame({
    status: 'waiting',
    categories: ['A', 'B'],
    playerSkillsets: { p1: { A: 1, B: 2 } } // only the host is ready
  });
  const result = processGameAction(io, game, 'startGame', {}, 'p1');

  assert.equal(result.status, 'waiting');
  assert.deepEqual(result.players, ['p1', 'p2', 'p3'], 'nobody is dropped on a refused start');
});

// ---- emcee (non-player) host ------------------------------------------------

test('an emcee host can start a game of two real players', () => {
  const game = readyLobby({
    host: 'h1', // not in players
    players: ['p2', 'p3'],
    playerPoints: { p2: 100, p3: 100 },
    playerNames: { h1: 'Emma', p2: 'Alice', p3: 'Carol' }
  });
  const result = processGameAction(io, game, 'startGame', {}, 'h1');
  assert.equal(result.status, 'playing');
});

test('an emcee host cannot place a bet', () => {
  const game = makeGame({
    host: 'h1',
    players: ['p2', 'p3'],
    playerPoints: { p2: 100, p3: 100 },
    playerNames: { h1: 'Emma', p2: 'Alice', p3: 'Carol' }
  });
  propose(io, game, { player1: 'p2', player2: 'p3' });

  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'h1');
  assert.equal(betOf(game, 'h1'), undefined, 'host has no balance to bet');
});

// ---- removePlayer (host kick) -----------------------------------------------

test('the host can remove a player from a waiting game', () => {
  const game = makeGame({ status: 'waiting' });
  playerRegistry.set('p3', { socketID: 'sock3', playerName: 'Carol', gameId: 'TEST01', lastSeen: 0 });

  processGameAction(io, game, 'removePlayer', { playerId: 'p3' }, 'p1');

  assert.deepEqual(game.players, ['p1', 'p2']);
  assert.equal(game.playerPoints.p3, undefined);
  assert.equal(game.playerNames.p3, undefined);
  assert.equal(playerRegistry.get('p3').gameId, null, 'kicked player is detached from the game');

  // The kicked player's socket is notified directly
  const notice = events.find(([event, , target]) => event === 'removedFromGame' && target === 'sock3');
  assert.ok(notice, 'removedFromGame sent to the kicked socket');
});

test('removePlayer recomputes skillsetsComplete for the remaining players', () => {
  const game = makeGame({
    status: 'waiting',
    categories: ['A', 'B'],
    playerSkillsets: { p1: { A: 1, B: 2 }, p2: { A: 2, B: 1 } },
    skillsetsComplete: false
  });

  processGameAction(io, game, 'removePlayer', { playerId: 'p3' }, 'p1');
  assert.equal(game.skillsetsComplete, true);

  // ...and stays false while anyone left has still to save one
  const waiting = makeGame({ status: 'waiting', playerSkillsets: { p1: { A: 1, B: 2 } } });
  processGameAction(io, waiting, 'removePlayer', { playerId: 'p3' }, 'p1');
  assert.equal(waiting.skillsetsComplete, false, 'p2 has not saved a Skillset');
});

test('removePlayer is host-only, waiting-only, and cannot remove the host', () => {
  const playing = makeGame(); // status 'playing'
  processGameAction(io, playing, 'removePlayer', { playerId: 'p3' }, 'p1');
  assert.deepEqual(playing.players, ['p1', 'p2', 'p3'], 'no kicks after the game starts');

  const game = makeGame({ status: 'waiting' });
  processGameAction(io, game, 'removePlayer', { playerId: 'p3' }, 'p2'); // not host
  assert.deepEqual(game.players, ['p1', 'p2', 'p3']);

  processGameAction(io, game, 'removePlayer', { playerId: 'p1' }, 'p1'); // host removing self
  assert.deepEqual(game.players, ['p1', 'p2', 'p3']);
});

// ---- placeBet -------------------------------------------------------------

test('placeBet records the bet on the challenge', () => {
  const game = makeGame();
  propose(io, game);

  processGameAction(io, game, 'placeBet', { choice: 0, points: 30 }, 'p3');
  assert.deepEqual(betOf(game, 'p3'), { choice: 0, points: 30 });

  // Junk choices are refused
  processGameAction(io, game, 'placeBet', { choice: 2, points: 10 }, 'p2');
  processGameAction(io, game, 'placeBet', { choice: 1, points: '10' }, 'p2');
  assert.equal(betOf(game, 'p2'), undefined);
});

test('placeBet rejects non-positive bets and bets above the balance', () => {
  const game = makeGame();
  propose(io, game);

  processGameAction(io, game, 'placeBet', { choice: 0, points: 0 }, 'p3');
  processGameAction(io, game, 'placeBet', { choice: 0, points: -5 }, 'p3');
  // p3 has 100 points: a bet can never exceed the balance
  processGameAction(io, game, 'placeBet', { choice: 0, points: 101 }, 'p3');
  // Whole points only
  processGameAction(io, game, 'placeBet', { choice: 0, points: 2.5 }, 'p3');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 0.001 }, 'p3');

  assert.equal(betOf(game, 'p3'), undefined);

  processGameAction(io, game, 'placeBet', { choice: 0, points: 100 }, 'p3');
  assert.equal(betOf(game, 'p3').points, 100);
});

test('a player at the floor can bet their whole balance, but no more', () => {
  const game = makeGame({ playerPoints: { p1: 100, p2: 100, p3: 10 } });
  propose(io, game);

  processGameAction(io, game, 'placeBet', { choice: 0, points: 11 }, 'p3');
  assert.equal(betOf(game, 'p3'), undefined);

  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.equal(betOf(game, 'p3').points, 10);
});

test('the game-level maxBet caps every bet', () => {
  const game = makeGame({ maxBet: 30 });
  propose(io, game);

  processGameAction(io, game, 'placeBet', { choice: 0, points: 31 }, 'p3');
  assert.equal(betOf(game, 'p3'), undefined);

  processGameAction(io, game, 'placeBet', { choice: 0, points: 30 }, 'p3');
  assert.equal(betOf(game, 'p3').points, 30);
});

test('a contestant may only bet on themselves', () => {
  const game = makeGame();
  propose(io, game); // contestants p1 (choice 0) and p2 (choice 1)

  // p1 betting on p2 is rejected
  processGameAction(io, game, 'placeBet', { choice: 1, points: 10 }, 'p1');
  assert.equal(betOf(game, 'p1'), undefined);

  // p1 betting on themselves is accepted
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p1');
  assert.equal(betOf(game, 'p1').choice, 0);

  // p3 is not in the challenge and may bet on either side
  processGameAction(io, game, 'placeBet', { choice: 1, points: 10 }, 'p3');
  assert.equal(betOf(game, 'p3').choice, 1);
});

test('placeBet is ignored when no challenge is live', () => {
  const game = makeGame();
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.equal(game.challenge, null);

  // ...including once the challenge is resolved
  propose(io, game);
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.equal(betOf(game, 'p3'), undefined);
});

// ---- confirmWinner -----------------------------------------------------------

test('resolution pays winners points × odds (rounded up) and losers lose their stake', () => {
  const game = makeGame();
  propose(io, game, { odds2: 2.5 });

  processGameAction(io, game, 'placeBet', { choice: 0, points: 30 }, 'p1'); // on self, loses
  processGameAction(io, game, 'placeBet', { choice: 1, points: 20 }, 'p2'); // on self, wins at 2.5x
  processGameAction(io, game, 'placeBet', { choice: 1, points: 15 }, 'p3'); // bystander, wins at 2.5x

  processGameAction(io, game, 'confirmWinner', { correctChoice: 1 }, 'p1');

  assert.equal(game.playerPoints.p1, 100 - 30);
  assert.equal(game.playerPoints.p2, 100 + Math.ceil(20 * 2.5)); // +50
  assert.equal(game.playerPoints.p3, 100 + Math.ceil(15 * 2.5)); // +38, the half rounds up

  const emitted = game.challenge.result;
  assert.equal(emitted.winnerPlayerId, 'p2');
  const p3Result = emitted.results.find(r => r.playerId === 'p3');
  assert.equal(p3Result.correct, true);
  assert.equal(p3Result.isWinner, false); // a correct bystander is not the challenge winner
});

test('resolution is host-only and requires an active challenge', () => {
  const game = makeGame();
  propose(io, game);
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');

  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p2'); // not host
  assert.equal(game.playerPoints.p3, 100);
  assert.equal(game.challenge.result, null);

  processGameAction(io, game, 'confirmWinner', { correctChoice: 2 }, 'p1'); // junk choice
  assert.equal(game.challenge.result, null);

  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  assert.equal(game.playerPoints.p3, 110);

  // A second resolve of the same challenge does nothing
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  assert.equal(game.playerPoints.p3, 110);
});

test('challenge counts increment only for contestants, not bystander bettors', () => {
  const game = makeGame();
  propose(io, game);
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p1');
  processGameAction(io, game, 'placeBet', { choice: 1, points: 10 }, 'p3');
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');

  assert.equal(game.challengesPlayed.p1, 1);
  assert.equal(game.challengesPlayed.p3, undefined);
});

test('the result stays in game state until the host dismisses it', () => {
  const game = makeGame();
  propose(io, game);
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');

  // A phone that slept through the resolution wakes to this same state
  assert.equal(game.challenge.result.correctChoice, 0);
  assert.equal(game.challenge.result.winnerPlayerId, 'p1');
  assert.deepEqual(game.challenge.bets.p3, { choice: 0, points: 10 }, 'bets kept with the result');

  processGameAction(io, game, 'dismissResult', {}, 'p2'); // not host
  assert.ok(game.challenge);
  processGameAction(io, game, 'dismissResult', {}, 'p1');
  assert.equal(game.challenge, null, 'between challenges');
});

// ---- Losses and the Free Bet --------------------------------------------

test('a lost bet costs the full stake', () => {
  const game = makeGame();
  propose(io, game);

  processGameAction(io, game, 'placeBet', { choice: 0, points: 30 }, 'p3');
  processGameAction(io, game, 'confirmWinner', { correctChoice: 1 }, 'p1');

  assert.equal(game.playerPoints.p3, 70, 'full stake lost');
  const emitted = game.challenge.result;
  assert.deepEqual(emitted.results.find(r => r.playerId === 'p3'), {
    playerId: 'p3', playerName: 'Carol', choice: 0, points: 30, odds: 1,
    correct: false, pointsAwarded: 0, pointsChange: '-30', isWinner: false
  }, 'the whole record of a losing Bet, as the Result screen reads it');
});

test('an all-in loss busts the player to zero, and without a free bet they cannot bet again', () => {
  const game = makeGame({ playerPoints: { p1: 100, p2: 100, p3: 40 } });
  propose(io, game);
  processGameAction(io, game, 'placeBet', { choice: 0, points: 40 }, 'p3');
  processGameAction(io, game, 'confirmWinner', { correctChoice: 1 }, 'p1');

  assert.equal(game.playerPoints.p3, 0, 'busted to zero');

  // Next challenge: the busted player cannot place any bet
  processGameAction(io, game, 'dismissResult', {}, 'p1');
  propose(io, game);
  processGameAction(io, game, 'placeBet', { choice: 0, points: 1 }, 'p3');
  assert.equal(betOf(game, 'p3'), undefined);
});

test('the free bet is dealt when the host opens betting, not on the VERSES screen', () => {
  const game = makeGame({ freeBet: 10 });
  propose(io, game, { open: false });

  assert.deepEqual(game.playerPoints, { p1: 100, p2: 100, p3: 100 },
    'the VERSES screen is pre-deal');

  processGameAction(io, game, 'openBetting', {}, 'p1');
  assert.deepEqual(game.playerPoints, { p1: 110, p2: 110, p3: 110 },
    'everyone is dealt the free bet, contestants included');
});

test('a cancelled challenge hands its free bet back, and deals it again when it restarts', () => {
  const game = makeGame({ freeBet: 10 });
  propose(io, game);
  assert.equal(game.playerPoints.p1, 110);

  processGameAction(io, game, 'cancelChallenge', {}, 'p1');
  assert.deepEqual(game.playerPoints, { p1: 100, p2: 100, p3: 100 },
    'a cancelled challenge never happened: its deal goes back');
  processGameAction(io, game, 'startChallenge', { number: 1 }, 'p1');
  processGameAction(io, game, 'openBetting', {}, 'p1');

  assert.ok(game.challenge, 'the challenge restarted');
  assert.deepEqual(game.playerPoints, { p1: 110, p2: 110, p3: 110 },
    'one free bet for the challenge, however many times it opened');
});

test('the free bet puts a busted player back in the game', () => {
  const game = makeGame({ freeBet: 10, playerPoints: { p1: 100, p2: 100, p3: 0 } });
  propose(io, game);

  assert.equal(game.playerPoints.p3, 10, 'dealt back in');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.deepEqual(betOf(game, 'p3'), { choice: 0, points: 10 });
});

// ---- openBetting (the VERSES screen) ----------------------------------------

test('a new challenge starts on the VERSES screen: no bets until the host opens betting', () => {
  const game = makeGame();
  propose(io, game, { open: false });

  assert.equal(game.challenge.phase, 'verses', 'VERSES: betting closed');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.equal(betOf(game, 'p3'), undefined, 'no bets on the VERSES screen');

  processGameAction(io, game, 'openBetting', {}, 'p1');
  assert.equal(game.challenge.phase, 'betting');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.deepEqual(betOf(game, 'p3'), { choice: 0, points: 10 });
});

test('openBetting is host-only, needs a live challenge, and never reruns', () => {
  const game = makeGame();
  propose(io, game, { open: false });
  processGameAction(io, game, 'openBetting', {}, 'p2');
  assert.equal(game.challenge.phase, 'verses', 'a player cannot open betting');

  const idle = makeGame({ freeBet: 10 });
  processGameAction(io, idle, 'openBetting', {}, 'p1');
  assert.equal(idle.challenge, null, 'no challenge to open');
  assert.equal(idle.playerPoints.p1, 100, 'no free bet without a challenge');

  // Opening twice is a no-op (and could never double-pay the free bet)
  const paid = makeGame({ freeBet: 10 });
  propose(io, paid);
  processGameAction(io, paid, 'openBetting', {}, 'p1');
  assert.equal(paid.playerPoints.p1, 110, 'free bet dealt exactly once');
});

test('lockBets does nothing while the VERSES screen is up', () => {
  const game = makeGame();
  propose(io, game, { open: false });
  processGameAction(io, game, 'lockBets', {}, 'p1');
  assert.equal(game.challenge.betsLockAt, null, 'nothing to lock before betting opens');
});

test('a challenge cancelled on the VERSES screen never pays the free bet; the restart pays once', () => {
  const game = makeGame({ freeBet: 10 });
  propose(io, game, { open: false });
  processGameAction(io, game, 'cancelChallenge', {}, 'p1');
  assert.equal(game.challenge, null);
  assert.deepEqual(game.playerPoints, { p1: 100, p2: 100, p3: 100 },
    'a challenge cancelled before betting opened paid nothing');

  processGameAction(io, game, 'startChallenge', { number: 1 }, 'p1');
  processGameAction(io, game, 'openBetting', {}, 'p1');
  assert.deepEqual(game.playerPoints, { p1: 110, p2: 110, p3: 110 },
    'the restarted challenge pays the free bet exactly once');
});

test('the host can resolve a challenge straight off the VERSES screen (betting skipped, no free bet)', () => {
  // Not reachable from the UI (Who won? appears only after a lock), but the
  // server allows it: a challenge with no bets is already legal, and a
  // round whose betting never opened pays no free bet — like an abandoned one
  const game = makeGame({ freeBet: 10, bounty: 'Fixed', bountyAmount: 20 });
  propose(io, game, { open: false });
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');

  assert.equal(game.challenge.result.winnerPlayerId, 'p1');
  assert.deepEqual(game.playerPoints, { p1: 120, p2: 100, p3: 100 },
    'bounty paid, no bets, no free bet');
});

test('abandonChallenge is refused while a VERSES challenge is up (cancel it instead)', () => {
  const game = makeGame();
  propose(io, game, { open: false });
  processGameAction(io, game, 'abandonChallenge', { number: 1 }, 'p1');
  assert.ok(game.challenge, 'the live challenge survives');
  assert.ok(!game.schedule[0].skipped, 'nothing was marked skipped');
});

// ---- bounty rules -----------------------------------------------------------

function resolveWithBounty(bountyConfig, bets, opts = {}) {
  const game = makeGame({ bounty: bountyConfig, ...opts });
  propose(io, game);
  for (const [pid, choice, points] of bets) {
    processGameAction(io, game, 'placeBet', { choice, points }, pid);
  }
  processGameAction(io, game, 'confirmWinner', { correctChoice: 1 }, 'p1');
  return { game, emitted: game.challenge.result };
}

test('bounty None awards nothing extra', () => {
  const { game, emitted } = resolveWithBounty('None', [['p2', 1, 20], ['p3', 1, 10]]);
  assert.equal(emitted.bountyAmount, 0);
  assert.equal(game.playerPoints.p2, 120); // only the winnings
});

test('bounty Max awards the largest bet to the challenge winner', () => {
  const { game, emitted } = resolveWithBounty('Max', [['p1', 0, 30], ['p2', 1, 20]]);
  assert.equal(emitted.bountyAmount, 30);
  // p2 wins 20 at 1x plus the 30 bounty
  assert.equal(game.playerPoints.p2, 100 + 20 + 30);
});

test('bounty Min awards the smallest bet', () => {
  const { emitted } = resolveWithBounty('Min', [['p1', 0, 30], ['p2', 1, 20], ['p3', 0, 5]]);
  assert.equal(emitted.bountyAmount, 5);
});

test('bounty Average awards the floored mean of all bets', () => {
  const { emitted } = resolveWithBounty('Average', [['p1', 0, 30], ['p2', 1, 20], ['p3', 0, 11]]);
  assert.equal(emitted.bountyAmount, Math.floor((30 + 20 + 11) / 3)); // 20
});

test('bounty Fixed awards the configured amount', () => {
  const { game, emitted } = resolveWithBounty('Fixed', [['p2', 1, 20]], { bountyAmount: 25 });
  assert.equal(emitted.bountyAmount, 25);
  assert.equal(game.playerPoints.p2, 100 + 20 + 25);
});

test('the challenge carries the current bounty as bets arrive', () => {
  const game = makeGame({ bounty: 'Max' });
  propose(io, game);
  assert.equal(game.challenge.bounty, 0, 'no bets yet');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 15 }, 'p1');
  assert.equal(game.challenge.bounty, 15);
  processGameAction(io, game, 'placeBet', { choice: 1, points: 40 }, 'p3');
  assert.equal(game.challenge.bounty, 40, 'tracks the largest bet');
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  assert.equal(game.challenge.result.bountyAmount, game.challenge.bounty, 'the preview is what gets paid');

  const fixed = makeGame({ bounty: 'Fixed', bountyAmount: 25 });
  propose(io, fixed);
  assert.equal(fixed.challenge.bounty, 25, 'a fixed bounty is known up front');
});

// ---- cancelChallenge ------------------------------------------------------------

test('cancelChallenge nullifies all bets without touching points', () => {
  const game = makeGame();
  propose(io, game);
  processGameAction(io, game, 'placeBet', { choice: 0, points: 40 }, 'p3');

  processGameAction(io, game, 'cancelChallenge', {}, 'p1');

  assert.equal(game.playerPoints.p3, 100);
  assert.equal(game.challenge, null);
});

test('cancelChallenge is host-only', () => {
  const game = makeGame();
  propose(io, game);
  processGameAction(io, game, 'cancelChallenge', {}, 'p2');
  assert.ok(game.challenge);
});

// ---- matchmaking schedule ---------------------------------------------------

// A waiting game with 2 categories where p1 and p2 are ready (p3 is not)
function makeScheduledGame() {
  const game = makeGame({
    status: 'waiting',
    categories: ['A', 'B'],
    playerSkillsets: { p1: { A: 1, B: 2 }, p2: { A: 2, B: 1 } }
  });
  saveSchedule(game, { schedule: [
    { category: 'A', name: '  Stop the timer blind  ', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 2, gap: 1 },
    { category: 'B', highId: 'p2', lowId: 'p1', highSkill: 1, lowSkill: 2, gap: 1 }
  ], scheduleFor: ['p1', 'p2'] }, 'p1');
  return game;
}

test('saveSchedule stores the schedule with its roster snapshot', () => {
  const game = makeScheduledGame();
  assert.equal(game.schedule.length, 2);
  assert.deepEqual(game.scheduleFor, ['p1', 'p2']);
  assert.equal(game.schedule[0].number, 1);
  assert.ok(game.schedule.every(m => !m.played && !m.skipped));
  assert.equal(game.schedule[0].name, 'Stop the timer blind', 'challenge name trimmed and stored');
  assert.equal(game.schedule[1].name, '', 'missing name is empty');

  const long = makeScheduledGame();
  saveSchedule(long, { schedule: [
    { category: 'A', name: 'x'.repeat(200), highId: 'p1', lowId: 'p2' }
  ], scheduleFor: ['p1', 'p2'] }, 'p1');
  assert.equal(long.schedule[0].name.length, 80, 'a name is cut to what the marquee can hold');
});

test('saveSchedule is host-only and rejects contestants who are not ready', () => {
  const game = makeGame({
    status: 'waiting',
    categories: ['A', 'B'],
    playerSkillsets: { p1: { A: 1, B: 2 }, p2: { A: 2, B: 1 } }
  });
  const m = [{ category: 'A', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 2, gap: 1 }];
  saveSchedule(game, { schedule: m }, 'p2');
  assert.equal(game.schedule, undefined, 'non-host cannot save');

  saveSchedule(game, { schedule: [
    { category: 'A', highId: 'p1', lowId: 'p3', highSkill: 1, lowSkill: 2, gap: 1 } // p3 is not ready
  ], scheduleFor: ['p1', 'p2'] }, 'p1');
  assert.equal(game.schedule, undefined, 'a contestant who is not ready is rejected');
});

test('saveSchedule refuses a schedule built for a different ready roster', () => {
  // The host's Matchmaker page loaded with p1 and p2 ready; p3 saved a
  // Skillset before the host pressed save. The schedule leaves p3 out, so
  // it must not be recorded as covering everyone who is ready.
  const game = makeGame({
    status: 'waiting',
    categories: ['A', 'B'],
    playerSkillsets: { p1: { A: 1, B: 2 }, p2: { A: 2, B: 1 }, p3: { A: 1, B: 2 } }
  });
  const payload = { schedule: [
    { category: 'A', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 2, gap: 1 }
  ], scheduleFor: ['p1', 'p2'] };
  assert.match(scheduleProblem(game, payload), /ready Players changed/);
  saveSchedule(game, payload, 'p1');
  assert.equal(game.schedule, undefined, 'stale schedule refused');
  assert.equal(processGameAction(io, game, 'startGame', {}, 'p1').status, 'waiting');

  // Without a roster at all it is refused too
  assert.match(scheduleProblem(game, { schedule: payload.schedule }), /ready Players changed/);

  // Built for today's roster but still leaving p3 out: refused
  assert.match(scheduleProblem(game, { ...payload, scheduleFor: ['p3', 'p2', 'p1'] }), /every ready Player/i);

  // Built for today's roster, with p3 in a Challenge: accepted
  assert.equal(scheduleProblem(game, { schedule: [
    ...payload.schedule,
    { category: 'A', highId: 'p3', lowId: 'p2', highSkill: 1, lowSkill: 2, gap: 1 }
  ], scheduleFor: ['p3', 'p2', 'p1'] }), null);

  // Once the game has started, no schedule can be saved
  assert.match(scheduleProblem({ ...game, status: 'playing' }, payload), /already started/);
});

test('saveSchedule refuses Skills that no longer match the Skillsets', () => {
  // The host's Matchmaker page loaded, then p1 changed their Skillset:
  // the page's Challenge in A now has the Underdog as the Favorite
  const game = makeGame({
    status: 'waiting',
    categories: ['A', 'B', 'C'],
    playerSkillsets: { p1: { A: 1, B: 2, C: 3 }, p2: { A: 2, B: 3, C: 1 } }
  });
  processGameAction(io, game, 'saveSkillset', { skillset: { A: 3, B: 2, C: 1 } }, 'p1');
  const scheduleFor = ['p1', 'p2'];
  const built = { category: 'A', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 2, gap: 1 };
  assert.match(scheduleProblem(game, { schedule: [built], scheduleFor }), /Skillset changed/);

  // Level Skills: neither Player is the Favorite
  assert.match(scheduleProblem(game, { schedule: [
    { category: 'C', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 1, gap: 0 }
  ], scheduleFor }), /Skillset changed/);

  // Built from today's Skillsets: accepted
  assert.equal(scheduleProblem(game, { schedule: [
    { category: 'B', highId: 'p1', lowId: 'p2', highSkill: 2, lowSkill: 3, gap: 1 }
  ], scheduleFor }), null);
});

test('startGame requires challenges, and a stale roster re-blocks it', () => {
  // No challenges saved: blocked
  const bare = makeGame({
    status: 'waiting',
    categories: ['A', 'B'],
    playerSkillsets: { p1: { A: 1, B: 2 }, p2: { A: 2, B: 1 } }
  });
  assert.equal(processGameAction(io, bare, 'startGame', {}, 'p1').status, 'waiting');

  // Fresh schedule: starts
  const fresh = makeScheduledGame();
  assert.equal(processGameAction(io, fresh, 'startGame', {}, 'p1').status, 'playing');

  // p3 saves a Skillset after the save: stale, blocked until a re-save
  const stale = makeScheduledGame();
  processGameAction(io, stale, 'saveSkillset', { skillset: { A: 2, B: 1 } }, 'p3');
  assert.equal(processGameAction(io, stale, 'startGame', {}, 'p1').status, 'waiting');
  saveSchedule(stale, { schedule: [
    { category: 'A', highId: 'p1', lowId: 'p3', highSkill: 1, lowSkill: 2, gap: 1 },
    { category: 'B', highId: 'p2', lowId: 'p1', highSkill: 1, lowSkill: 2, gap: 1 }
  ], scheduleFor: ['p1', 'p2', 'p3'] }, 'p1');
  assert.equal(processGameAction(io, stale, 'startGame', {}, 'p1').status, 'playing');
});

test('startGame refuses a schedule that leaves a ready player out', () => {
  // A schedule recorded for the full roster but missing p3 (as a save from
  // before the coverage check could leave behind) must not start the game
  const game = makeGame({
    status: 'waiting',
    categories: ['A', 'B'],
    playerSkillsets: { p1: { A: 1, B: 2 }, p2: { A: 2, B: 1 }, p3: { A: 1, B: 2 } },
    schedule: [{ number: 1, category: 'A', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 2, gap: 1, played: false, skipped: false }],
    scheduleFor: ['p1', 'p2', 'p3']
  });
  assert.equal(processGameAction(io, game, 'startGame', {}, 'p1').status, 'waiting');
});

test('startChallenge proposes the scheduled challenge with gap-derived odds', () => {
  const game = makeScheduledGame();
  Object.assign(game, processGameAction(io, game, 'startGame', {}, 'p1'));

  processGameAction(io, game, 'startChallenge', {}, 'p2');
  assert.equal(game.challenge, null, 'host-only');

  processGameAction(io, game, 'startChallenge', {}, 'p1');
  const challenge = game.challenge;
  assert.equal(challenge.result, null);
  assert.equal(challenge.number, 1);
  assert.deepEqual(challenge.contestants, ['p1', 'p2']);
  assert.equal(challenge.category, 'A');
  assert.deepEqual(challenge.odds, [1, 1.5], 'gap 1 -> 1.5x underdog');
  assert.deepEqual(challenge.options, ['Bob', 'Alice']);
  assert.equal(challenge.name, 'Stop the timer blind', 'challenge name travels with the challenge');

  // The host's own odds override the gap default; junk odds fall back to it
  processGameAction(io, game, 'cancelChallenge', {}, 'p1');
  processGameAction(io, game, 'startChallenge', { dogOdds: 3.5 }, 'p1');
  assert.deepEqual(game.challenge.odds, [1, 3.5], 'host-set odds win');
  processGameAction(io, game, 'cancelChallenge', {}, 'p1');
  processGameAction(io, game, 'startChallenge', { dogOdds: 0.25 }, 'p1');
  assert.deepEqual(game.challenge.odds, [1, 1.5], 'invalid odds fall back to gap');

  // A second startChallenge while the challenge is live is a no-op
  processGameAction(io, game, 'startChallenge', {}, 'p1');
  assert.equal(game.challenge.category, 'A');
  assert.ok(!game.schedule[0].played);
});

test('challenges can run in any order; cancel leaves them startable', () => {
  const game = makeScheduledGame();
  Object.assign(game, processGameAction(io, game, 'startGame', {}, 'p1'));

  // Start challenge 2 out of order and resolve it: only #2 is marked played
  processGameAction(io, game, 'startChallenge', { number: 2 }, 'p1');
  assert.equal(game.challenge.category, 'B');
  const winner = game.challenge.contestants[0];
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  assert.deepEqual(game.schedule.map(m => !!m.played), [false, true]);
  // The played Challenge remembers who won it; the unplayed one has nobody
  assert.equal(game.schedule[1].winnerId, winner);
  assert.equal(game.schedule[0].winnerId, undefined);
  // startChallenge from the Result screen moves straight on

  // The earliest unresolved is now #1; cancelling leaves it startable
  processGameAction(io, game, 'startChallenge', {}, 'p1');
  assert.equal(game.challenge.category, 'A');
  processGameAction(io, game, 'cancelChallenge', {}, 'p1');
  assert.ok(!game.schedule[0].played, 'cancel never marks played');
  processGameAction(io, game, 'startChallenge', {}, 'p1');
  assert.equal(game.challenge.category, 'A');

  // A played challenge cannot start again
  processGameAction(io, game, 'cancelChallenge', {}, 'p1');
  processGameAction(io, game, 'startChallenge', { number: 2 }, 'p1');
  assert.equal(game.challenge, null, 'played challenge refused');

  // Exhausted: resolve the last one, nothing further proposes
  processGameAction(io, game, 'startChallenge', {}, 'p1');
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  const last = game.challenge;
  processGameAction(io, game, 'startChallenge', {}, 'p1');
  assert.equal(game.challenge, last, 'schedule exhausted: the last result stays up');
});

test('resolution accumulates night stats; finishGame ends an exhausted schedule', () => {
  // All three ready so p3 survives the start; p3 bets as a bystander on
  // Challenges 1 and 2, and their own Challenge 3 is abandoned
  const game = makeGame({
    status: 'waiting',
    categories: ['A', 'B'],
    playerSkillsets: { p1: { A: 1, B: 2 }, p2: { A: 2, B: 1 }, p3: { A: 1, B: 2 } }
  });
  saveSchedule(game, { schedule: [
    { category: 'A', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 2, gap: 1 },
    { category: 'B', highId: 'p2', lowId: 'p1', highSkill: 1, lowSkill: 2, gap: 1 },
    { category: 'A', highId: 'p3', lowId: 'p2', highSkill: 1, lowSkill: 2, gap: 1 }
  ], scheduleFor: ['p1', 'p2', 'p3'] }, 'p1');
  Object.assign(game, processGameAction(io, game, 'startGame', {}, 'p1'));

  // Finishing early is refused mid-schedule
  assert.equal(processGameAction(io, game, 'finishGame', {}, 'p1').status, 'playing');

  // Challenge 1: p3 bets 10 on p1 (choice 0) and wins; p1 wins as contestant
  processGameAction(io, game, 'startChallenge', {}, 'p1');
  processGameAction(io, game, 'openBetting', {}, 'p1');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');

  // Challenge 2: p3 bets 20 on p2's side (choice 0: contestants [p2, p1]) and loses
  processGameAction(io, game, 'startChallenge', {}, 'p1');
  processGameAction(io, game, 'openBetting', {}, 'p1');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 20 }, 'p3');
  processGameAction(io, game, 'confirmWinner', { correctChoice: 1 }, 'p1');

  assert.deepEqual(game.stats.p3, { challengeWins: 0, challengeLosses: 0, betWins: 1, betLosses: 1, totalBet: 30 });
  assert.equal(game.stats.p1.challengeWins, 2, 'p1 won both challenges');
  assert.equal(game.stats.p2.challengeLosses, 2);

  // p3's own Challenge is abandoned, which exhausts the schedule
  assert.equal(processGameAction(io, game, 'finishGame', {}, 'p1').status, 'playing');
  processGameAction(io, game, 'abandonChallenge', { number: 3 }, 'p1');

  // Schedule exhausted: non-host refused, host finishes
  assert.equal(processGameAction(io, game, 'finishGame', {}, 'p2').status, 'playing');
  const done = processGameAction(io, game, 'finishGame', {}, 'p1');
  assert.equal(done.status, 'finished');
  assert.ok(done.finishedAt);
});

test('finishGame is refused when the game has no schedule', () => {
  const game = makeGame(); // playing, challenges never saved
  assert.equal(processGameAction(io, game, 'finishGame', {}, 'p1').status, 'playing');
});

test('abandonChallenge marks a challenge skipped without touching points', () => {
  const game = makeScheduledGame();
  Object.assign(game, processGameAction(io, game, 'startGame', {}, 'p1'));

  processGameAction(io, game, 'abandonChallenge', { number: 2 }, 'p2');
  assert.ok(!game.schedule[1].skipped, 'host-only');

  processGameAction(io, game, 'abandonChallenge', { number: 2 }, 'p1');
  assert.ok(game.schedule[1].skipped, 'skipped by number');
  assert.deepEqual(game.playerPoints, { p1: 100, p2: 100 }, 'nobody pays');
  assert.equal(game.stats, undefined, 'no stats recorded');
  processGameAction(io, game, 'startChallenge', { number: 2 }, 'p1');
  assert.equal(game.challenge, null, 'skipped challenge cannot start');

  // Not while a challenge is live — that path is cancelChallenge
  processGameAction(io, game, 'startChallenge', {}, 'p1');
  processGameAction(io, game, 'abandonChallenge', {}, 'p1');
  assert.ok(!game.schedule[0].skipped, 'refused mid-challenge');
  processGameAction(io, game, 'cancelChallenge', {}, 'p1');

  // Skipping the last open challenge exhausts the schedule; further skips no-op
  processGameAction(io, game, 'abandonChallenge', {}, 'p1');
  assert.ok(game.schedule[0].skipped);
  processGameAction(io, game, 'abandonChallenge', {}, 'p1');
  assert.deepEqual(game.schedule.map(m => m.skipped), [true, true]);
});

test('startChallenge refuses, without skipping, when a contestant is missing', () => {
  // Unreachable through real play (nothing removes a player mid-game; a
  // locked phone never leaves the roster) — but if it ever happens, the
  // schedule must not silently rearrange itself.
  const game = makeScheduledGame();
  Object.assign(game, processGameAction(io, game, 'startGame', {}, 'p1'));
  game.players = game.players.filter(pid => pid !== 'p2'); // force the impossible

  processGameAction(io, game, 'startChallenge', {}, 'p1');
  assert.equal(game.challenge, null, 'no challenge without both contestants');
  assert.ok(game.schedule.every(m => !m.played && !m.skipped), 'nothing marked');
});

test('a Challenge that has been played cannot be abandoned afterwards', () => {
  const game = makeScheduledGame();
  Object.assign(game, processGameAction(io, game, 'startGame', {}, 'p1'));
  processGameAction(io, game, 'startChallenge', { number: 1 }, 'p1');
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  processGameAction(io, game, 'dismissResult', {}, 'p1');

  processGameAction(io, game, 'abandonChallenge', { number: 1 }, 'p1');
  assert.ok(game.schedule[0].played && !game.schedule[0].skipped, 'the result stands');
  assert.ok(!game.schedule[1].skipped, 'and nothing else is skipped in its place');
});

// ---- the Underdog's odds ----------------------------------------------------

// The odds a scheduled Challenge opens on when the Host sends `dogOdds`
// (or nothing), for a Favorite ranked #high against an Underdog ranked #low
function oddsFor(config, highSkill, lowSkill, dogOdds) {
  const game = makeGame({}, config);
  game.schedule = [{ number: 1, category: 'A', name: '', highId: 'p1', lowId: 'p2',
    highSkill, lowSkill, gap: lowSkill - highSkill, played: false, skipped: false }];
  processGameAction(io, game, 'startChallenge', dogOdds === undefined ? { number: 1 } : { number: 1, dogOdds }, 'p1');
  return game.challenge.odds[1];
}

test('Classic: left to itself, the Underdog gets half a point of odds per Skill of gap, up to 4x', () => {
  const classic = {};
  assert.equal(oddsFor(classic, 1, 2), 1.5);
  assert.equal(oddsFor(classic, 1, 3), 2);
  assert.equal(oddsFor(classic, 2, 5), 2.5);
  assert.equal(oddsFor(classic, 1, 7), 4);
  assert.equal(oddsFor(classic, 1, 12), 4, 'however wide the gap');
});

test('Classic: the Host may set any half-step from 1x to 10x, and nothing else', () => {
  const classic = {};
  for (const sent of [1, 1.5, 4.5, 10]) {
    assert.equal(oddsFor(classic, 1, 2, sent), sent, `${sent}x stands`);
  }
  for (const sent of [0.5, 10.5, 11, 2.25, -2, NaN, Infinity, '3']) {
    assert.equal(oddsFor(classic, 1, 2, sent), 1.5, `${sent} falls back to the Skill gap`);
  }
});

test('Dynamic: the opening line is held to 1x-10x, sent or read off the Skills', () => {
  const dynamic = { bettingMode: 'dynamic', freeBet: 10 };
  assert.equal(oddsFor(dynamic, 1, 2, 10), 10);
  for (const sent of [10.01, 11, 0.99, NaN, '4']) {
    assert.equal(oddsFor(dynamic, 1, 2, sent), 2, `${sent} falls back to the Skills ratio`);
  }
  assert.equal(oddsFor(dynamic, 1, 4), 4);
  assert.equal(oddsFor(dynamic, 2, 5), 2.5);
  assert.equal(oddsFor(dynamic, 1, 15), 10, 'the widest gap still opens at 10x');
});

test('saveSchedule refuses an empty schedule, and one too long to be a night', () => {
  const game = makeGame({
    status: 'waiting',
    playerSkillsets: { p1: { A: 1, B: 2 }, p2: { A: 2, B: 1 } }
  });
  const one = { category: 'A', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 2 };
  const scheduleFor = ['p1', 'p2'];
  assert.match(scheduleProblem(game, { schedule: [], scheduleFor }), /empty/);
  assert.match(scheduleProblem(game, { scheduleFor }), /empty/);
  assert.match(scheduleProblem(game, null), /empty/);
  assert.equal(scheduleProblem(game, { schedule: Array(500).fill(one), scheduleFor }), null);
  assert.match(scheduleProblem(game, { schedule: Array(501).fill(one), scheduleFor }), /at most 500/);
});

// ---- lockBets ---------------------------------------------------------------

test('lockBets sets a ~10s deadline on the challenge', () => {
  const game = makeGame();
  propose(io, game);

  const before = Date.now();
  processGameAction(io, game, 'lockBets', {}, 'p1');

  const lockAt = game.challenge.betsLockAt;
  assert.ok(lockAt >= before + 9000 && lockAt <= Date.now() + 10000);
});

test('lockBets is host-only and does not restart a running countdown', () => {
  const game = makeGame();
  propose(io, game);

  processGameAction(io, game, 'lockBets', {}, 'p2');
  assert.equal(game.challenge.betsLockAt, null);

  processGameAction(io, game, 'lockBets', {}, 'p1');
  const first = game.challenge.betsLockAt;
  processGameAction(io, game, 'lockBets', {}, 'p1');
  assert.equal(game.challenge.betsLockAt, first, 'second lock is a no-op');
});

test('bets are accepted during the countdown and rejected after the deadline', () => {
  const game = makeGame();
  propose(io, game);
  processGameAction(io, game, 'lockBets', {}, 'p1');

  // Countdown running: bet goes through
  processGameAction(io, game, 'placeBet', { choice: 0, points: 20 }, 'p3');
  assert.equal(betOf(game, 'p3').points, 20);

  // Deadline passed: no new bets
  game.challenge.betsLockAt = Date.now() - 1;
  processGameAction(io, game, 'placeBet', { choice: 1, points: 50 }, 'p2');
  assert.equal(betOf(game, 'p2'), undefined);
});

// ---- Classic's own Bet rules (server-side since 2026-12-13) ---------------

test('Classic: one Bet per Challenge, and it stands', () => {
  const game = makeGame();
  propose(io, game);

  processGameAction(io, game, 'placeBet', { choice: 0, points: 30 }, 'p3');
  // Neither a bigger Bet nor the other side replaces it
  processGameAction(io, game, 'placeBet', { choice: 0, points: 60 }, 'p3');
  processGameAction(io, game, 'placeBet', { choice: 1, points: 30 }, 'p3');
  assert.deepEqual(betOf(game, 'p3'), { choice: 0, points: 30 });
});

test('Classic: the Free Bet is the least a Bet can be', () => {
  const game = makeGame({ freeBet: 10 });
  propose(io, game); // the Free Bet is dealt: everyone has 110

  processGameAction(io, game, 'placeBet', { choice: 0, points: 5 }, 'p3');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 9 }, 'p3');
  assert.equal(betOf(game, 'p3'), undefined);

  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.equal(betOf(game, 'p3').points, 10);
});

test('Classic: a Max Bet under the Free Bet, or a thin balance, lowers the minimum to what can be bet', () => {
  const capped = makeGame({ freeBet: 10, maxBet: 5 });
  propose(io, capped);
  processGameAction(io, capped, 'placeBet', { choice: 0, points: 4 }, 'p3');
  assert.equal(betOf(capped, 'p3'), undefined);
  processGameAction(io, capped, 'placeBet', { choice: 0, points: 5 }, 'p3');
  assert.equal(betOf(capped, 'p3').points, 5);

  // No Free Bet in this game, and p3 is down to 3 Points
  const thin = makeGame({ playerPoints: { p1: 100, p2: 100, p3: 3 } });
  propose(io, thin);
  processGameAction(io, thin, 'placeBet', { choice: 0, points: 3 }, 'p3');
  assert.equal(betOf(thin, 'p3').points, 3);
});

test('Classic: with no Free Bet, a single Point is a Bet', () => {
  const game = makeGame();
  propose(io, game);
  processGameAction(io, game, 'placeBet', { choice: 0, points: 1 }, 'p3');
  assert.equal(betOf(game, 'p3').points, 1);
});

test('a Free Bet of a single Point is still dealt', () => {
  const game = makeGame({ freeBet: 1 });
  propose(io, game);
  assert.deepEqual(game.playerPoints, { p1: 101, p2: 101, p3: 101 });
});

test('Classic: the last Bet in closes betting on the spot', () => {
  const game = makeGame();
  propose(io, game);

  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p1');
  processGameAction(io, game, 'placeBet', { choice: 1, points: 10 }, 'p2');
  assert.equal(game.challenge.phase, 'betting', 'still waiting on p3');
  assert.equal(game.challenge.betsLockAt, null);

  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.equal(game.challenge.phase, 'locking');
  assert.ok(game.challenge.betsLockAt <= Date.now(), 'closed now, no countdown');

  // The Host's button has nothing left to do, and the winner can be named
  processGameAction(io, game, 'lockBets', {}, 'p1');
  assert.ok(game.challenge.betsLockAt <= Date.now());
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  assert.equal(game.challenge.phase, 'resolved');
});

test('Classic: the last Bet in ends the Host\'s countdown early', () => {
  const game = makeGame();
  propose(io, game);
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p1');
  processGameAction(io, game, 'placeBet', { choice: 1, points: 10 }, 'p2');
  processGameAction(io, game, 'lockBets', {}, 'p1');
  assert.ok(game.challenge.betsLockAt > Date.now() + 5000, 'ten seconds on the clock');

  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.ok(game.challenge.betsLockAt <= Date.now());
});

test('Classic: a Host who only runs the show is not waited for', () => {
  // p1 hosts without playing: the two Players are everyone
  const game = makeGame({ players: ['p2', 'p3'], playerPoints: { p2: 100, p3: 100 } });
  propose(io, game, { player1: 'p2', player2: 'p3' });

  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p2');
  assert.equal(game.challenge.phase, 'betting');
  processGameAction(io, game, 'placeBet', { choice: 1, points: 10 }, 'p3');
  assert.equal(game.challenge.phase, 'locking');
});

test('Classic: a Player who has not bet when betting closes goes on the Favorite with their Free Bet', () => {
  const game = makeGame({ freeBet: 10 });
  propose(io, game, { odds2: 2 }); // p1 the Favorite (choice 0), p2 the Underdog
  processGameAction(io, game, 'placeBet', { choice: 1, points: 30 }, 'p2');
  processGameAction(io, game, 'lockBets', {}, 'p1');
  assert.equal(betOf(game, 'p3'), undefined, 'nothing is placed while the countdown runs');

  runOutTheClock(io, game);
  assert.deepEqual(betOf(game, 'p3'), { choice: 0, points: 10 }, 'the bystander is on the Favorite');
  assert.deepEqual(betOf(game, 'p1'), { choice: 0, points: 10 }, 'a contestant is on themselves');
  assert.deepEqual(betOf(game, 'p2'), { choice: 1, points: 30 }, 'a Bet already placed is left alone');

  // ...and it is a real Bet: the Underdog wins, so both lose their 10
  processGameAction(io, game, 'confirmWinner', { correctChoice: 1 }, 'p1');
  assert.equal(game.playerPoints.p3, 100);
  assert.equal(game.playerPoints.p1, 100);
  assert.equal(game.playerPoints.p2, 110 + 60);
});

test('Classic: an Underdog contestant who has not bet is put on themselves, not the Favorite', () => {
  const game = makeGame({ freeBet: 10 });
  propose(io, game, { odds2: 3 });
  processGameAction(io, game, 'lockBets', {}, 'p1');
  runOutTheClock(io, game);
  assert.deepEqual(betOf(game, 'p2'), { choice: 1, points: 10 });
});

test('Classic: with no Free Bet there is nothing to place, and sitting out stands', () => {
  const game = makeGame(); // freeBet 0
  propose(io, game);
  processGameAction(io, game, 'lockBets', {}, 'p1');
  runOutTheClock(io, game);
  assert.deepEqual(game.challenge.bets, {});
});

test('Classic: the forced Bet respects a Max Bet under the Free Bet, and moves an Average Bounty', () => {
  const game = makeGame({ freeBet: 10, maxBet: 5, bounty: 'Average' });
  propose(io, game);
  processGameAction(io, game, 'lockBets', {}, 'p1');
  runOutTheClock(io, game);
  assert.equal(betOf(game, 'p3').points, 5);
  assert.equal(game.challenge.bounty, 5, 'the Bounty is recounted with the forced Bets in');
});

test('Classic: nobody is forced while betting is open, or before the countdown ends', () => {
  const game = makeGame({ freeBet: 10 });
  propose(io, game);
  processGameAction(io, game, 'openBetting', {}, 'nobody'); // any action at all
  assert.deepEqual(game.challenge.bets, {}, 'betting open, no clock: nothing placed');
  processGameAction(io, game, 'lockBets', {}, 'p1');
  processGameAction(io, game, 'openBetting', {}, 'nobody');
  assert.deepEqual(game.challenge.bets, {}, 'ten seconds still on the clock');
});

test('Classic: the server\'s lock clock places the forced Bets and tells the room by itself', async () => {
  const game = makeGame({ freeBet: 10 });
  propose(io, game, { odds2: 2 });
  gameSessions.set(game.id, game);
  processGameAction(io, game, 'lockBets', {}, 'p1');
  game.challenge.betsLockAt = Date.now() + 40;
  armLockTimer(io, game);
  await new Promise(r => setTimeout(r, 500)); // deadline 40ms + 150ms arm buffer
  assert.deepEqual(betOf(game, 'p3'), { choice: 0, points: 10 });
  const [event, state, target] = events.at(-1);
  assert.equal(event, 'gameStateUpdate', 'the timer broadcast the settled state itself');
  assert.equal(target, game.id);
  assert.deepEqual(state.challenge.bets.p3, { choice: 0, points: 10 });
  gameSessions.delete(game.id);
});

test('Classic: a cancelled Challenge leaves the lock clock nothing to do', async () => {
  const game = makeGame({ freeBet: 10 });
  propose(io, game);
  gameSessions.set(game.id, game);
  processGameAction(io, game, 'lockBets', {}, 'p1');
  game.challenge.betsLockAt = Date.now() + 40;
  armLockTimer(io, game);
  processGameAction(io, game, 'cancelChallenge', {}, 'p1');
  const before = events.length;
  await new Promise(r => setTimeout(r, 400));
  assert.equal(game.challenge, null);
  assert.equal(events.length, before, 'no broadcast from a stale timer');
  assert.deepEqual(game.playerPoints, { p1: 100, p2: 100, p3: 100 }, 'the Free Bet went back, nothing was staked');
  gameSessions.delete(game.id);
});

// ---- saveSkillset ---------------------------------------------------------

test('skillset must be a complete permutation of 1..N', () => {
  const game = makeGame({ status: 'waiting', categories: ['A', 'B', 'C'] });

  // Incomplete
  processGameAction(io, game, 'saveSkillset', { skillset: { A: 1, B: 2 } }, 'p1');
  assert.equal(game.playerSkillsets.p1, undefined);

  // Duplicate skills
  processGameAction(io, game, 'saveSkillset', { skillset: { A: 1, B: 1, C: 2 } }, 'p1');
  assert.equal(game.playerSkillsets.p1, undefined);

  // Out of range
  processGameAction(io, game, 'saveSkillset', { skillset: { A: 1, B: 2, C: 4 } }, 'p1');
  assert.equal(game.playerSkillsets.p1, undefined);

  // Names that aren't the game's Categories
  processGameAction(io, game, 'saveSkillset', { skillset: { A: 1, B: 2, X: 3 } }, 'p1');
  assert.equal(game.playerSkillsets.p1, undefined);

  // Valid
  processGameAction(io, game, 'saveSkillset', { skillset: { A: 2, B: 1, C: 3 } }, 'p1');
  assert.deepEqual(game.playerSkillsets.p1, { A: 2, B: 1, C: 3 });
});

test('a Skillset can only be saved in the lobby', () => {
  const game = makeGame({ status: 'playing', categories: ['A', 'B'], playerSkillsets: { p1: { A: 1, B: 2 } } });
  processGameAction(io, game, 'saveSkillset', { skillset: { A: 2, B: 1 } }, 'p1');
  assert.deepEqual(game.playerSkillsets.p1, { A: 1, B: 2 }, 'unchanged mid-game');
});

test('changing a saved Skillset clears the saved schedule; re-saving the same one keeps it', () => {
  const game = makeScheduledGame();
  processGameAction(io, game, 'saveSkillset', { skillset: { A: 1, B: 2 } }, 'p1'); // same as before
  assert.equal(game.schedule.length, 2, 'same Skillset: schedule kept');

  processGameAction(io, game, 'saveSkillset', { skillset: { A: 2, B: 1 } }, 'p1'); // changed
  assert.equal(game.schedule, null, 'changed Skillset: schedule cleared');
  assert.deepEqual(game.scheduleFor, []);
  assert.equal(processGameAction(io, game, 'startGame', {}, 'p1').status, 'waiting');
});

test('skillsetsComplete flips only when every player has submitted', () => {
  const game = makeGame({ status: 'waiting' });

  processGameAction(io, game, 'saveSkillset', { skillset: { A: 1, B: 2 } }, 'p1');
  processGameAction(io, game, 'saveSkillset', { skillset: { A: 2, B: 1 } }, 'p2');
  assert.equal(game.skillsetsComplete, false);

  processGameAction(io, game, 'saveSkillset', { skillset: { A: 1, B: 2 } }, 'p3');
  assert.equal(game.skillsetsComplete, true);
});

// ---- Dynamic mode: the opening line becomes the seed ------------------------

test('dynamic startChallenge seeds the pot by the opening line', () => {
  const game = makeGame({ bettingMode: 'dynamic', houseBet: 5, freeBet: 10 });
  propose(io, game, { odds2: 4, open: false });
  // 3 players × House Bet 5 = 15, split 4:1 → 12/3
  assert.deepEqual(game.challenge.seed, [12, 3]);
  assert.deepEqual(game.challenge.odds, [1, 4], 'the line number itself still rides along');
  assert.equal(game.challenge.bounty, 15, 'the flat seed-sized Bounty is known up front');
});

test('fixed startChallenge carries no seed', () => {
  const game = makeGame();
  propose(io, game, { odds2: 4, open: false });
  assert.equal(game.challenge.seed, null);
});

test('the ante timer settles the room and broadcasts, no action needed', async () => {
  // The server owns the ante clock: once the deadline passes, the timer
  // settles the stragglers and broadcasts by itself — the REVEAL button
  // is gone and no tap is required.
  const game = makeGame({ bettingMode: 'dynamic', houseBet: 5, freeBet: 10 });
  propose(io, game, { odds2: 4 }); // ante open; p3 never taps
  gameSessions.set(game.id, game);
  game.challenge.anteLockAt = Date.now() + 40;
  armAnteTimer(io, game);
  assert.equal(game.challenge.phase, 'ante', 'still dark while the clock runs');
  await new Promise(r => setTimeout(r, 500)); // deadline 40ms + 150ms arm buffer
  assert.equal(game.challenge.phase, 'raising', 'the server clock revealed the market');
  assert.deepEqual(game.challenge.bets.p3, { choice: 0, points: 10 }, 'straggler auto-anted on the Favorite');
  const [event, state, target] = events.at(-1);
  assert.equal(event, 'gameStateUpdate', 'the timer broadcast the settled state itself');
  assert.equal(target, game.id);
  assert.equal(state.challenge.phase, 'raising');
  gameSessions.delete(game.id);
});

// ---- Dynamic mode: resolution against the pot -------------------------------
// Fixtures are the design spec's worked numbers (TODO.md's Dynamic bullet):
// 8 players, House Bet 5 (seed 40 split 32/8 at a 4x line), antes of 10,
// six bystanders on the favorite, the dog forced onto themselves.

function eightPlayerDynamic(overrides = {}) {
  const players = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
  const game = makeGame({
    bettingMode: 'dynamic', houseBet: 5, freeBet: 10,
    players,
    playerPoints: Object.fromEntries(players.map(p => [p, 100])),
    playerNames: Object.fromEntries(players.map((p, i) => [p, `P${i + 1}`])),
    ...overrides
  });
  // p1 (favorite) vs p2 (dog) at a 4x line; openBetting deals the Free Bet
  // and auto-antes both contestants, then the six bystanders ante the favorite
  propose(io, game, { odds2: 4 });
  for (const p of ['p3', 'p4', 'p5', 'p6', 'p7', 'p8']) {
    processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, p);
  }
  runOutTheClock(io, game);
  return game;
}

test('dynamic resolution, the consensus favorite wins: +2 a backer, Bounty 40', () => {
  const game = eightPlayerDynamic();
  assert.equal(game.challenge.phase, 'raising', 'all antes in');
  assert.deepEqual(game.challenge.seed, [32, 8]);

  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  const r = game.challenge.result;
  // Balances: everyone started 100 and was dealt 10. Favorite backers net
  // +2 each (ceil(10*120/102) - 10; payouts round UP, winners made whole);
  // the winner adds the flat seed-sized Bounty of 40 (8 players x House
  // Bet 5; the house's own pool ticket burns); the dog forfeits their ante.
  assert.equal(game.playerPoints.p1, 152, 'winner: 110 + 2 bet + 40 Bounty');
  assert.equal(game.playerPoints.p3, 112, 'a backer nets +2');
  assert.equal(game.playerPoints.p2, 100, 'the dog loses the ante');
  assert.equal(r.bountyAmount, 40);
  assert.equal(r.multiplier, 1.18, 'the winning side settled at 120/102');
  assert.equal(r.results.find(x => x.playerId === 'p3').odds, 1.18, 'a winning ticket carries the price it settled at');
  assert.equal(r.results.find(x => x.playerId === 'p2').odds, 6.67, 'and so does a losing one');
  assert.deepEqual(r.pool, { sides: [102, 18], pot: 120 });
  // Net injection: 7 x +2 bets - 10 dog ante + 40 Bounty = 44 (the house
  // ticket burned; the flat 40 minted instead, plus a rounding Point per
  // winner from the ceil)
  const total = Object.values(game.playerPoints).reduce((a, b) => a + b, 0);
  assert.equal(total, 8 * 110 + 44);
});

test('dynamic resolution, the doubted dog upsets: self-ante +57, Bounty 40', () => {
  const game = eightPlayerDynamic();
  processGameAction(io, game, 'confirmWinner', { correctChoice: 1 }, 'p1');
  const r = game.challenge.result;
  assert.equal(game.playerPoints.p2, 207, 'the dog: 110 + 57 bet + 40 Bounty');
  assert.equal(game.playerPoints.p1, 100, 'the favorite loses the ante');
  assert.equal(game.playerPoints.p3, 100, 'a backer loses the ante');
  assert.equal(r.bountyAmount, 40, 'the same flat Bounty on an upset');
  assert.equal(r.multiplier, 6.67);
});

test('dynamic ignores any bounty config: the seed is the Bounty', () => {
  // A crafted createGame can't change it: whatever bounty/bountyAmount a
  // game carries, Dynamic pays House Bet x Players, nothing else
  const game = eightPlayerDynamic({ bounty: 'Fixed', bountyAmount: 25 });
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  assert.equal(game.playerPoints.p1, 152, 'winner: 110 + 2 bet + 40 seed Bounty');
  assert.equal(game.challenge.result.bountyAmount, 40);
});

test('dynamic crowd-vs-line: the Bounty holds at the seed whoever wins', () => {
  // Seed 64/16 (House Bet 10 at 4x); the six bystanders all back the dog.
  // Under the old House bounty this was the variance case (138 vs 29);
  // the flat seed Bounty pays 80 on either outcome by design (2026-12-09).
  const build = () => {
    const players = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7', 'p8'];
    const game = makeGame({
      bettingMode: 'dynamic', houseBet: 10, freeBet: 10,
      players,
      playerPoints: Object.fromEntries(players.map(p => [p, 100])),
      playerNames: Object.fromEntries(players.map((p, i) => [p, `P${i + 1}`]))
    });
    propose(io, game, { odds2: 4 });
    for (const p of ['p3', 'p4', 'p5', 'p6', 'p7', 'p8']) {
      processGameAction(io, game, 'placeBet', { choice: 1, points: 10 }, p);
    }
    return game;
  };
  const favWins = build();
  assert.deepEqual(favWins.challenge.seed, [64, 16]);
  processGameAction(io, favWins, 'confirmWinner', { correctChoice: 0 }, 'p1');
  assert.equal(favWins.challenge.result.bountyAmount, 80);

  const dogWins = build();
  processGameAction(io, dogWins, 'confirmWinner', { correctChoice: 1 }, 'p1');
  assert.equal(dogWins.challenge.result.bountyAmount, 80);
});

test('dynamic resolved from VERSES: no bets, just the seed Bounty', () => {
  const game = makeGame({ bettingMode: 'dynamic', houseBet: 5, freeBet: 10 });
  propose(io, game, { odds2: 4, open: false });
  assert.deepEqual(game.challenge.seed, [12, 3]);
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  assert.equal(game.challenge.result.bountyAmount, 15);
  assert.equal(game.playerPoints.p1, 115, 'no deal happened; just the Bounty');
});

test('dynamic cancel takes back the Free Bet it dealt, and nothing else', () => {
  const game = eightPlayerDynamic();
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.equal(game.playerPoints.p3, 110, 'dealt at the open; the stake never left the balance');
  processGameAction(io, game, 'cancelChallenge', {}, 'p1');
  for (const pid of game.players) {
    assert.equal(game.playerPoints[pid], 100, 'back to where the Challenge found them');
  }
  assert.equal(game.challenge, null);
});

// The replay hole (found in the 2026-12-11 pre-launch pass): a Challenge
// opened and cancelled, then replayed after a Player went bust elsewhere,
// used to ante that Player a Free Bet they no longer held.
test('a replayed dynamic Challenge never stakes Points a Player does not hold', () => {
  const game = eightPlayerDynamic();          // #1 open, everyone dealt to 110
  processGameAction(io, game, 'cancelChallenge', {}, 'p1');

  // #2: p3 goes all-in on the Underdog and loses everything
  propose(io, game, { odds2: 4 });
  processGameAction(io, game, 'placeBet', { choice: 1, points: 10 }, 'p3');
  for (const p of ['p4', 'p5', 'p6', 'p7', 'p8']) {
    processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, p);
  }
  runOutTheClock(io, game);
  for (let i = 0; i < 10; i++) {
    processGameAction(io, game, 'placeBet', { choice: 1, points: 10 }, 'p3');
  }
  assert.equal(betOf(game, 'p3').points, 110, 'all-in');
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  assert.equal(game.playerPoints.p3, 0, 'bust');
  processGameAction(io, game, 'dismissResult', {}, 'p1');

  // #1 again: dealt again as it reopens, so the pick is covered
  processGameAction(io, game, 'startChallenge', { number: 1, dogOdds: 4 }, 'p1');
  processGameAction(io, game, 'openBetting', {}, 'p1');
  assert.equal(game.playerPoints.p3, 10, 'the reopened Challenge deals its Free Bet again');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  for (const [pid, bet] of Object.entries(game.challenge.bets)) {
    assert.ok(bet.points <= game.playerPoints[pid], `${pid}'s stake fits their balance`);
  }
});

test('a pick that lands after the pick clock is late, not a raise', () => {
  const game = eightPlayerDynamic();
  assert.equal(game.challenge.phase, 'raising');
  // p3 is already in at 10 on the Favorite. Their phone's PICK tap (the
  // same message as a raise, but marked as a pick) arrives now:
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10, raise: false }, 'p3');
  assert.equal(betOf(game, 'p3').points, 10, 'not doubled');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10, raise: true }, 'p3');
  assert.equal(betOf(game, 'p3').points, 20, 'a tap on RAISE raises');
});

test('a Bet tapped on another Challenge is refused', () => {
  const game = eightPlayerDynamic();
  const stale = game.challenge.id - 1;
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10, raise: true, challengeId: stale }, 'p3');
  assert.equal(betOf(game, 'p3').points, 10, 'a buffered tap from the last Challenge does not land here');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10, raise: true, challengeId: game.challenge.id }, 'p3');
  assert.equal(betOf(game, 'p3').points, 20);
});

test('the dynamic opening line is the Skills ratio, not a half-step', () => {
  const game = makeGame({ bettingMode: 'dynamic', houseBet: 3, freeBet: 10,
    players: ['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'],
    playerPoints: Object.fromEntries(['p1', 'p2', 'p3', 'p4', 'p5', 'p6', 'p7'].map(p => [p, 100])) });
  // #3 v #4: the Host's screen quotes 1.33 and sends it
  propose(io, game, { odds2: 1.33, open: false });
  assert.deepEqual(game.challenge.odds, [1, 1.33], 'the line the Host was shown is the line that opens');
  assert.deepEqual(game.challenge.seed, [12, 9], '21 split at 1.33 : 1');

  // Nothing sent: the server reads the ratio off the schedule itself
  processGameAction(io, game, 'cancelChallenge', {}, 'p1');
  game.schedule.push({ number: 2, category: 'A', name: '', highId: 'p1', lowId: 'p2',
    highSkill: 3, lowSkill: 5, gap: 2, played: false, skipped: false });
  processGameAction(io, game, 'startChallenge', { number: 2 }, 'p1');
  assert.deepEqual(game.challenge.odds, [1, 1.67]);
});

test('Classic still steps its odds in halves', () => {
  const game = makeGame();
  propose(io, game, { odds2: 1.33, open: false });
  assert.deepEqual(game.challenge.odds, [1, 1.5], 'off the stepper: the Skill gap decides');
});

test('Challenges Played counts both contestants, Bet or no Bet', () => {
  const game = makeGame();
  propose(io, game);                       // p1 v p2, nobody bets
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  assert.deepEqual(game.challengesPlayed, { p1: 1, p2: 1 });
});
