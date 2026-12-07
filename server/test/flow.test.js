// The flow table, tested as a matrix: every action in the ACTIONS table is
// fired in every challenge phase (and between challenges) by the host, a
// non-host player, and a stranger. Any combination the table forbids must
// leave the game exactly unchanged — this is what permanently closes the
// "accidentally legal transition" class of bug that implicit guards allowed
// (confirmWinner from the VERSES screen was never decided, just possible).
// The combinations the table allows are then asserted to do their defined
// thing, and the ledger's conservation invariant is checked across every
// legal transition.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { processGameAction } = require('../lib/gameActions');
const { ACTIONS, FLOWS, actionAllowed, challengePhase } = require('../lib/flow');
const { totalPoints } = require('../lib/ledger');

const PHASES = [null, 'verses', 'betting', 'locking', 'resolved'];
const ACTORS = ['p1', 'p3', 'p9']; // host, non-host player, stranger

// Fake io: direct emits are irrelevant here
const io = {
  to: () => ({ emit: () => {} }),
  in: () => ({ socketsLeave: () => {} })
};

// A canonical valid payload per action, so a refusal in the matrix can only
// come from the gate, never from a malformed payload
const PAYLOADS = {
  startGame: {},
  removePlayer: { playerId: 'p3' },
  saveSchedule: { schedule: [], scheduleFor: [] },
  startChallenge: { number: 2 },
  abandonChallenge: { number: 2 },
  finishGame: {},
  openBetting: {},
  placeBet: { choice: 0, points: 10 },
  lockBets: {},
  confirmWinner: { correctChoice: 0 },
  cancelChallenge: {},
  dismissResult: {}
};

// A playing 3-player game (p1 hosts) with a two-Challenge schedule, driven
// into the requested phase through the real actions. Challenge #2 stays
// unplayed so startChallenge/abandonChallenge always have a target.
function gameInPhase(phase, overrides = {}) {
  const game = {
    id: 'FLOW01',
    host: 'p1',
    players: ['p1', 'p2', 'p3'],
    status: 'playing',
    startingPoints: 100,
    freeBet: 0,
    maxBet: null,
    bounty: 'None',
    bountyAmount: null,
    playerPoints: { p1: 100, p2: 100, p3: 100 },
    playerNames: { p1: 'Bob', p2: 'Alice', p3: 'Carol' },
    categories: ['A', 'B'],
    challengesPerCategory: [2, 2],
    playerSkillsets: {},
    skillsetsComplete: false,
    challenge: null,
    schedule: [
      { number: 1, category: 'A', name: '', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 2, gap: 1, played: false, skipped: false },
      { number: 2, category: 'B', name: '', highId: 'p2', lowId: 'p1', highSkill: 1, lowSkill: 2, gap: 1, played: false, skipped: false }
    ],
    ...overrides
  };
  if (phase === null) return game;
  processGameAction(io, game, 'startChallenge', { number: 1, dogOdds: 2 }, 'p1');
  if (phase === 'verses') return game;
  processGameAction(io, game, 'openBetting', {}, 'p1');
  if (phase === 'betting') return game;
  processGameAction(io, game, 'lockBets', {}, 'p1');
  if (phase === 'locking') return game;
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  return game; // 'resolved'
}

// ---- The table itself is pinned -------------------------------------------
// Changing an action's legality is a design decision: it must show up here
// as a deliberate edit, never ride in with other changes.

test('the ACTIONS table says exactly this', () => {
  assert.deepEqual(ACTIONS, {
    startGame:        { status: 'waiting', host: true },
    removePlayer:     { status: 'waiting', host: true },
    saveSchedule:     { status: 'waiting', host: true },
    startChallenge:   { status: 'playing', host: true, phases: [null, 'resolved'] },
    abandonChallenge: { status: 'playing', host: true, phases: [null, 'resolved'] },
    finishGame:       { status: 'playing', host: true, phases: [null, 'resolved'] },
    openBetting:      { status: 'playing', host: true, phases: ['verses'] },
    placeBet:         { status: 'playing', phases: ['betting', 'locking'] },
    lockBets:         { status: 'playing', host: true, phases: ['betting'] },
    confirmWinner:    { status: 'playing', host: true, phases: ['verses', 'betting', 'locking'] },
    cancelChallenge:  { status: 'playing', host: true, phases: ['verses', 'betting', 'locking'] },
    dismissResult:    { status: 'playing', host: true, phases: ['resolved'] }
  });
});

test('every mode flow starts on verses and ends resolved', () => {
  for (const [mode, phases] of Object.entries(FLOWS)) {
    assert.equal(phases[0], 'verses', `${mode} opens on the VERSES screen`);
    assert.equal(phases[phases.length - 1], 'resolved', `${mode} ends resolved`);
    for (const phase of phases) {
      assert.ok(PHASES.includes(phase), `${mode} phase ${phase} is known`);
    }
  }
});

// ---- Forbidden combinations are exact no-ops --------------------------------

test('every action × phase × actor the table forbids leaves the game unchanged', () => {
  for (const action of Object.keys(ACTIONS)) {
    for (const phase of PHASES) {
      for (const actor of ACTORS) {
        const game = gameInPhase(phase);
        if (actionAllowed(game, action, actor)) continue; // legal: asserted below
        const before = structuredClone(game);
        const out = processGameAction(io, game, action, PAYLOADS[action], actor);
        assert.deepEqual(out, before,
          `${action} by ${actor} during ${phase ?? 'between challenges'} must be a no-op`);
        assert.deepEqual(game, before,
          `${action} by ${actor} during ${phase ?? 'between challenges'} must not mutate the game`);
      }
    }
  }
});

// ---- Allowed combinations do their defined thing ----------------------------

test('each legal transition moves to its defined phase', () => {
  const cases = [
    { action: 'startChallenge', from: null, check: g => assert.equal(challengePhase(g), 'verses') },
    { action: 'startChallenge', from: 'resolved', check: g => assert.equal(challengePhase(g), 'verses') },
    { action: 'openBetting', from: 'verses', check: g => assert.equal(challengePhase(g), 'betting') },
    { action: 'lockBets', from: 'betting', check: g => {
      assert.equal(challengePhase(g), 'locking');
      assert.ok(g.challenge.betsLockAt > Date.now(), 'the countdown deadline is set');
    } },
    { action: 'confirmWinner', from: 'verses', check: g => assert.equal(challengePhase(g), 'resolved') },
    { action: 'confirmWinner', from: 'betting', check: g => assert.equal(challengePhase(g), 'resolved') },
    { action: 'confirmWinner', from: 'locking', check: g => {
      assert.equal(challengePhase(g), 'resolved');
      assert.ok(g.challenge.result, 'the result is on the challenge');
    } },
    { action: 'cancelChallenge', from: 'verses', check: g => assert.equal(g.challenge, null) },
    { action: 'cancelChallenge', from: 'betting', check: g => assert.equal(g.challenge, null) },
    { action: 'cancelChallenge', from: 'locking', check: g => assert.equal(g.challenge, null) },
    { action: 'dismissResult', from: 'resolved', check: g => assert.equal(g.challenge, null) },
    { action: 'abandonChallenge', from: null, check: g => assert.ok(g.schedule[1].skipped) },
    { action: 'abandonChallenge', from: 'resolved', check: g => assert.ok(g.schedule[1].skipped) }
  ];
  for (const { action, from, check } of cases) {
    const game = gameInPhase(from);
    assert.ok(actionAllowed(game, action, 'p1'), `${action} from ${from ?? 'between'} is legal for the host`);
    processGameAction(io, game, action, PAYLOADS[action], 'p1');
    check(game);
  }
});

test('placeBet is accepted during betting and locking (before the deadline), nowhere else', () => {
  for (const phase of ['betting', 'locking']) {
    const game = gameInPhase(phase);
    processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
    assert.deepEqual(game.challenge.bets.p3, { choice: 0, points: 10 }, `a bet lands during ${phase}`);
  }
  // Past the deadline the phase still allows it, the clock refuses it
  const game = gameInPhase('locking');
  game.challenge.betsLockAt = Date.now() - 1;
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.equal(game.challenge.bets.p3, undefined, 'the lock deadline still holds inside the phase');
});

test('finishGame ends the night from between challenges or off the Result screen', () => {
  // Between challenges, schedule exhausted
  const between = gameInPhase(null);
  between.schedule.forEach(m => { m.played = true; });
  assert.equal(processGameAction(io, between, 'finishGame', {}, 'p1').status, 'finished');

  // Straight off the Result screen (its own FINISH GAME button)
  const resolved = gameInPhase('resolved');
  resolved.schedule.forEach(m => { m.played = true; });
  assert.equal(processGameAction(io, resolved, 'finishGame', {}, 'p1').status, 'finished');
});

// ---- Conservation across every legal transition ------------------------------

test('Points are conserved by every legal action except the defined injections', () => {
  // With no Free Bet and no Bounty, no even-odds bets placed, every legal
  // action must leave the total untouched
  for (const action of Object.keys(ACTIONS)) {
    for (const phase of PHASES) {
      const game = gameInPhase(phase);
      if (!actionAllowed(game, action, 'p1')) continue;
      const before = totalPoints(game);
      processGameAction(io, game, action, PAYLOADS[action], 'p1');
      assert.equal(totalPoints(game), before,
        `${action} during ${phase ?? 'between challenges'} must conserve Points`);
    }
  }

  // The defined injections, visible in the total: the Free Bet at
  // openBetting, and a Bounty at confirmWinner
  const dealt = gameInPhase('verses', { freeBet: 10 });
  const beforeDeal = totalPoints(dealt);
  processGameAction(io, dealt, 'openBetting', {}, 'p1');
  assert.equal(totalPoints(dealt), beforeDeal + 10 * dealt.players.length, 'the Free Bet injects per player');

  const bountied = gameInPhase('locking', { bounty: 'Fixed', bountyAmount: 20 });
  const beforeBounty = totalPoints(bountied);
  processGameAction(io, bountied, 'confirmWinner', { correctChoice: 0 }, 'p1');
  assert.equal(totalPoints(bountied), beforeBounty + 20, 'the Bounty injects once, to the winner');
});
