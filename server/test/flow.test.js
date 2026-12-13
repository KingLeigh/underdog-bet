// The flow table, tested as a matrix: every action in the ACTIONS table is
// fired in every reachable challenge phase of every betting mode (and
// between challenges) by the host, a non-host player, and a stranger. Any
// combination the table forbids must leave the game exactly unchanged —
// this is what permanently closes the "accidentally legal transition" class
// of bug that implicit guards allowed (confirmWinner from the VERSES screen
// was never decided, just possible). The combinations the table allows are
// then asserted to do their defined thing, and the ledger's conservation
// invariant is checked across legal transitions.
//
// One carve-out to "forbidden is an exact no-op": dynamic mode's expired
// ante deadline settles at the top of processGameAction, BEFORE the gate —
// settlement is the clock catching up, not part of the incoming action. The
// matrix stays exact because the builders' clocks (the open's 60s pick
// deadline, raising's 30s close) are never expired while it runs; the
// settle has its own tests below.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { processGameAction } = require('../lib/gameActions');
const { ACTIONS, FLOWS, actionAllowed, challengePhase } = require('../lib/flow');
const { totalPoints } = require('../lib/ledger');

const PHASES = [null, 'verses', 'betting', 'ante', 'raising', 'locking', 'resolved'];
// The phases a game of each mode can actually be in (fixed never antes,
// dynamic never enters plain 'betting')
const REACHABLE = {
  fixed: [null, 'verses', 'betting', 'locking', 'resolved'],
  dynamic: [null, 'verses', 'ante', 'raising', 'locking', 'resolved']
};
const ACTORS = ['p1', 'p3', 'p9']; // host, non-host player, stranger

// Fake io: direct emits are irrelevant here
const io = {
  to: () => ({ emit: () => {} }),
  in: () => ({ socketsLeave: () => {} })
};

// A canonical valid payload per action, so a refusal in the matrix can only
// come from the gate, never from a malformed payload. placeBet's 10 is both
// a legal fixed bet and exactly the dynamic Free Bet (the ante).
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
  dismissResult: {},
  setCharacter: { character: 'no-such-character' },
  saveSkillset: { skillset: { A: 1, B: 2 } }
};

// A playing 3-player game (p1 hosts; p1 vs p2 are Challenge #1's
// contestants) with a two-Challenge schedule, driven into the requested
// phase through the real actions of the requested mode. Challenge #2 stays
// unplayed so startChallenge/abandonChallenge always have a target.
// Dynamic games deal a Free Bet of 10 (the ante must exist) with a House
// Bet of 5; fixed games keep the quiet no-injection config so conservation
// is checkable action by action.
function gameInPhase(phase, mode = 'fixed', overrides = {}) {
  const dynamic = mode === 'dynamic';
  const game = {
    id: 'FLOW01',
    host: 'p1',
    players: ['p1', 'p2', 'p3'],
    status: 'playing',
    bettingMode: mode,
    startingPoints: 100,
    freeBet: dynamic ? 10 : 0,
    maxBet: null,
    bounty: dynamic ? 'House' : 'None',
    bountyAmount: null,
    houseBet: dynamic ? 5 : null,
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
  // openBetting enters the mode's first betting phase: 'betting' in fixed,
  // 'ante' in dynamic (where the contestants p1/p2 are auto-anted)
  processGameAction(io, game, 'openBetting', {}, 'p1');
  if (phase === 'betting' || phase === 'ante') return game;
  if (dynamic) {
    // The last ante (the bystander p3) starts the notice; the clock then
    // opens the market
    processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
    runOutThePickClock(game);
  }
  if (phase === 'raising') return game;
  processGameAction(io, game, 'lockBets', {}, 'p1');
  if (phase === 'locking') return game;
  processGameAction(io, game, 'confirmWinner', { correctChoice: 0 }, 'p1');
  return game; // 'resolved'
}

// Dynamic: the last pick starts the 10-second notice, and the clock then
// opens raising. Tests do not wait for it: the notice is expired by hand
// and the next action to arrive (here one the gate refuses) settles it.
function runOutThePickClock(game) {
  game.challenge.anteLockAt = Date.now() - 1;
  processGameAction(io, game, 'openBetting', {}, 'nobody');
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
    placeBet:         { status: 'playing', phases: { fixed: ['betting', 'locking'], dynamic: ['ante', 'raising', 'locking'] } },
    lockBets:         { status: 'playing', host: true, phases: { fixed: ['betting'], dynamic: ['raising'] } },
    confirmWinner:    { status: 'playing', host: true, phases: { fixed: ['verses', 'betting', 'locking'], dynamic: ['verses', 'ante', 'raising', 'locking'] } },
    cancelChallenge:  { status: 'playing', host: true, phases: { fixed: ['verses', 'betting', 'locking'], dynamic: ['verses', 'ante', 'raising', 'locking'] } },
    dismissResult:    { status: 'playing', host: true, phases: ['resolved'] },
    setCharacter:     {},
    saveSkillset:     { status: 'waiting' }
  });
});

test('an action name the table does not list is refused, whoever sends it', () => {
  // Default-deny: the table is the whole list. That includes names that
  // exist on every object's prototype, which a bare ACTIONS[name] lookup
  // would have found a "spec" for.
  const unknown = ['noSuchAction', '', 'PlaceBet', 'constructor', 'toString', 'hasOwnProperty', '__proto__'];
  for (const mode of Object.keys(REACHABLE)) {
    for (const phase of REACHABLE[mode]) {
      for (const actor of ACTORS) {
        for (const action of unknown) {
          const game = gameInPhase(phase, mode);
          assert.equal(actionAllowed(game, action, actor), false,
            `${mode}: '${action}' by ${actor} during ${phase ?? 'between challenges'} is refused`);
          const before = structuredClone(game);
          const out = processGameAction(io, game, action, { choice: 0, points: 10, correctChoice: 0 }, actor);
          assert.deepEqual(out, before, `'${action}' changes nothing`);
        }
      }
    }
  }
  // The same in the lobby, where the roster and settings actions live
  const lobby = gameInPhase(null, 'fixed', { status: 'waiting' });
  assert.equal(actionAllowed(lobby, 'noSuchAction', 'p1'), false);
});

test('the two actions any Player may send are rows like the rest', () => {
  // They used to pass the gate by having no row. setCharacter is open in
  // every status and phase; saveSkillset is lobby only.
  for (const mode of Object.keys(REACHABLE)) {
    for (const phase of REACHABLE[mode]) {
      const game = gameInPhase(phase, mode);
      assert.equal(actionAllowed(game, 'setCharacter', 'p3'), true);
      assert.equal(actionAllowed(game, 'saveSkillset', 'p3'), false, 'no Skillset changes once the game is playing');
    }
  }
  const lobby = gameInPhase(null, 'fixed', { status: 'waiting' });
  assert.equal(actionAllowed(lobby, 'setCharacter', 'p3'), true);
  assert.equal(actionAllowed(lobby, 'saveSkillset', 'p3'), true);
});

test('every mode flow starts on verses and ends resolved', () => {
  for (const [mode, phases] of Object.entries(FLOWS)) {
    assert.equal(phases[0], 'verses', `${mode} opens on the VERSES screen`);
    assert.equal(phases[phases.length - 1], 'resolved', `${mode} ends resolved`);
    for (const phase of phases) {
      assert.ok(PHASES.includes(phase), `${mode} phase ${phase} is known`);
    }
    assert.deepEqual([null, ...phases].sort(), [...REACHABLE[mode]].sort(),
      `${mode}'s reachable phases match its flow`);
  }
});

test('the builder actually reaches every reachable phase of both modes', () => {
  for (const [mode, phases] of Object.entries(REACHABLE)) {
    for (const phase of phases) {
      assert.equal(challengePhase(gameInPhase(phase, mode)), phase,
        `gameInPhase('${phase}', '${mode}') lands on ${phase}`);
    }
  }
});

// ---- Forbidden combinations are exact no-ops --------------------------------

test('every action × phase × actor × mode the table forbids leaves the game unchanged', () => {
  for (const mode of Object.keys(REACHABLE)) {
    for (const action of Object.keys(ACTIONS)) {
      for (const phase of REACHABLE[mode]) {
        for (const actor of ACTORS) {
          const game = gameInPhase(phase, mode);
          if (actionAllowed(game, action, actor)) continue; // legal: asserted below
          const before = structuredClone(game);
          const out = processGameAction(io, game, action, PAYLOADS[action], actor);
          assert.deepEqual(out, before,
            `${mode}: ${action} by ${actor} during ${phase ?? 'between challenges'} must be a no-op`);
          assert.deepEqual(game, before,
            `${mode}: ${action} by ${actor} during ${phase ?? 'between challenges'} must not mutate the game`);
        }
      }
    }
  }
});

// ---- Allowed combinations do their defined thing ----------------------------

test('each legal transition moves to its defined phase (fixed)', () => {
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

test('each legal transition moves to its defined phase (dynamic)', () => {
  const cases = [
    { action: 'openBetting', from: 'verses', check: g => {
      assert.equal(challengePhase(g), 'ante');
      assert.ok(g.challenge.anteLockAt > Date.now(), 'the 60s pick clock starts at the open');
    } },
    { action: 'lockBets', from: 'raising', check: g => {
      assert.equal(challengePhase(g), 'locking');
      assert.ok(g.challenge.betsLockAt > Date.now());
      assert.ok(g.challenge.betsLockAt <= Date.now() + 10000,
        'the host close clamps the raising clock to 10s, never extends it');
    } },
    { action: 'confirmWinner', from: 'verses', check: g => assert.equal(challengePhase(g), 'resolved') },
    { action: 'confirmWinner', from: 'ante', check: g => assert.equal(challengePhase(g), 'resolved') },
    { action: 'confirmWinner', from: 'raising', check: g => assert.equal(challengePhase(g), 'resolved') },
    { action: 'cancelChallenge', from: 'ante', check: g => assert.equal(g.challenge, null) },
    { action: 'cancelChallenge', from: 'raising', check: g => assert.equal(g.challenge, null) }
  ];
  for (const { action, from, check } of cases) {
    const game = gameInPhase(from, 'dynamic');
    assert.ok(actionAllowed(game, action, 'p1'), `${action} from ${from} is legal for the dynamic host`);
    processGameAction(io, game, action, PAYLOADS[action], 'p1');
    check(game);
  }
});

test('dynamic: the ante opens with the contestants already in, and the last ante starts the 10-second notice', () => {
  const game = gameInPhase('ante', 'dynamic');
  // openBetting auto-anted both contestants on themselves, at the Free Bet
  assert.deepEqual(game.challenge.bets.p1, { choice: 0, points: 10 });
  assert.deepEqual(game.challenge.bets.p2, { choice: 1, points: 10 });
  assert.equal(game.challenge.bets.p3, undefined, 'the bystander still owes an ante');

  // A wrong-sized ante is refused; the exact Free Bet lands and flips the phase
  processGameAction(io, game, 'placeBet', { choice: 0, points: 25 }, 'p3');
  assert.equal(game.challenge.bets.p3, undefined, 'the ante is exactly the Free Bet');
  const pickClock = game.challenge.anteLockAt;
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.deepEqual(game.challenge.bets.p3, { choice: 0, points: 10 });
  // Everyone is in: raising does not open on the spot. The pick clock is
  // pulled in to a 10-second notice, and the clock opens the market.
  assert.equal(challengePhase(game), 'ante', 'the last ante starts the notice, not the raising');
  assert.ok(game.challenge.anteLockAt < pickClock, 'the pick clock is pulled in');
  assert.ok(game.challenge.anteLockAt > Date.now() + 8000 && game.challenge.anteLockAt <= Date.now() + 10000,
    'to 10 seconds from the last pick');
  runOutThePickClock(game);
  assert.equal(challengePhase(game), 'raising', 'the notice running out opens the market');
  assert.ok(game.challenge.betsLockAt > Date.now() + 20000, 'raising opens on its 30s clock');

  // A last pick in the pick clock's final seconds never pushes it out
  const late = gameInPhase('ante', 'dynamic');
  late.challenge.anteLockAt = Date.now() + 3000;
  const closing = late.challenge.anteLockAt;
  processGameAction(io, late, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.equal(late.challenge.anteLockAt, closing, 'the notice only ever shortens the wait');
});

test('dynamic: the raising clock — raises buy quiet time, the host close is final', () => {
  const game = gameInPhase('raising', 'dynamic');
  // Plenty of clock left: a raise does not shorten it
  const opened = game.challenge.betsLockAt;
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.equal(game.challenge.betsLockAt, opened, 'a raise never pulls the close nearer');
  // Clock nearly out: a raise extends it to 15 quiet seconds
  game.challenge.betsLockAt = Date.now() + 2000;
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.ok(game.challenge.betsLockAt > Date.now() + 13000, 'a late raise buys 15 quiet seconds');
  // The host's close clamps whatever remains; a raise during it extends nothing
  game.challenge.betsLockAt = Date.now() + 25000;
  processGameAction(io, game, 'lockBets', {}, 'p1');
  const closed = game.challenge.betsLockAt;
  assert.ok(closed <= Date.now() + 10000, 'CLOSE BETTING clamps to 10s');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.equal(game.challenge.betsLockAt, closed, 'the locking countdown is final');
});

test('dynamic: raises are one-press Free Bet increments, same side forever, and the last one is what is left', () => {
  const game = gameInPhase('raising', 'dynamic');
  // p3 anted 10 on side 0 with a balance of 110 (100 + the Free Bet)
  processGameAction(io, game, 'placeBet', { choice: 1, points: 10 }, 'p3');
  assert.equal(game.challenge.bets.p3.points, 10, 'switching sides is refused');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 25 }, 'p3');
  assert.equal(game.challenge.bets.p3.points, 10, 'a raise is exactly one Free Bet, nothing else');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.equal(game.challenge.bets.p3.points, 30, 'each press stacks one Free Bet');
  // Press down to the last full increment: 110 balance holds 11 antes
  for (let i = 0; i < 20; i++) {
    processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p3');
  }
  assert.equal(game.challenge.bets.p3.points, 110, 'presses stop at the balance');
  assert.equal(game.playerPoints.p3, 110, 'stakes never leave the balance before resolution');

  // The last raise is whatever is left: 5 + the dealt 10 = a 15 balance,
  // which holds the ante and then 5 more. Nobody is stuck with Points they
  // cannot play, and the last raise is exactly the remainder, no other size.
  const poor = gameInPhase('raising', 'dynamic', { playerPoints: { p1: 100, p2: 100, p3: 5 } });
  assert.equal(poor.challenge.bets.p3.points, 10);
  processGameAction(io, poor, 'placeBet', { choice: 0, points: 10 }, 'p3');
  assert.equal(poor.challenge.bets.p3.points, 10, 'a full Free Bet no longer fits');
  processGameAction(io, poor, 'placeBet', { choice: 0, points: 3 }, 'p3');
  assert.equal(poor.challenge.bets.p3.points, 10, 'nor does a part of the remainder');
  processGameAction(io, poor, 'placeBet', { choice: 0, points: 5 }, 'p3');
  assert.equal(poor.challenge.bets.p3.points, 15, 'the last 5 Points go in as one raise');
  processGameAction(io, poor, 'placeBet', { choice: 0, points: 5 }, 'p3');
  processGameAction(io, poor, 'placeBet', { choice: 0, points: 0 }, 'p3');
  assert.equal(poor.challenge.bets.p3.points, 15, 'all in: nothing more to raise');
});

// ---- The lazy ante settlement ----------------------------------------------

test('an expired ante deadline settles on the next action, whoever sends it', () => {
  // A legal follow-up: the host locks bets from a clock-flipped screen.
  // Settlement runs before the gate, so lockBets (illegal in 'ante') lands
  // on the settled 'raising' phase and proceeds.
  const game = gameInPhase('ante', 'dynamic');
  game.challenge.anteLockAt = Date.now() - 1; // the open's 60s clock, expired
  processGameAction(io, game, 'lockBets', {}, 'p1');
  assert.ok(game.challenge.bets.p3, 'the straggler was auto-anted');
  assert.equal(game.challenge.bets.p3.points, 10, 'at the Free Bet');
  assert.equal(game.challenge.bets.p3.choice, 0, 'on the opening-line Favorite');
  assert.equal(challengePhase(game), 'locking', 'and the host action then applied');

  // Even a refused action settles the clock (the settle is not the action's)
  const game2 = gameInPhase('ante', 'dynamic');
  game2.challenge.anteLockAt = Date.now() - 1;
  processGameAction(io, game2, 'openBetting', {}, 'p9'); // stranger: gate-refused
  assert.ok(game2.challenge.bets.p3, 'the straggler was still auto-anted');
  assert.equal(game2.challenge.bets.p3.choice, 0, 'on the Favorite here too');
  assert.equal(challengePhase(game2), 'raising');

  // An unexpired deadline settles nothing (the open set the 60s clock)
  const game3 = gameInPhase('ante', 'dynamic');
  processGameAction(io, game3, 'lockBets', {}, 'p1');
  assert.equal(challengePhase(game3), 'ante', 'before the deadline the ante holds');
  assert.equal(game3.challenge.bets.p3, undefined);
});

test('finishGame ends the night from between challenges or off the Result screen', () => {
  // Between challenges, schedule exhausted
  const between = gameInPhase(null);
  between.schedule.forEach(m => { m.played = true; });
  assert.equal(processGameAction(io, between, 'finishGame', {}, 'p1').status, 'finished');

  // Straight off the Result screen (its own REVEAL WINNERS button)
  const resolved = gameInPhase('resolved');
  resolved.schedule.forEach(m => { m.played = true; });
  assert.equal(processGameAction(io, resolved, 'finishGame', {}, 'p1').status, 'finished');
});

// ---- Conservation across every legal transition ------------------------------

test('Points are conserved by every legal fixed-mode action except the defined injections', () => {
  // With no Free Bet and no Bounty, no even-odds bets placed, every legal
  // action must leave the total untouched
  for (const action of Object.keys(ACTIONS)) {
    for (const phase of REACHABLE.fixed) {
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
  const dealt = gameInPhase('verses', 'fixed', { freeBet: 10 });
  const beforeDeal = totalPoints(dealt);
  processGameAction(io, dealt, 'openBetting', {}, 'p1');
  assert.equal(totalPoints(dealt), beforeDeal + 10 * dealt.players.length, 'the Free Bet injects per player');

  const bountied = gameInPhase('locking', 'fixed', { bounty: 'Fixed', bountyAmount: 20 });
  const beforeBounty = totalPoints(bountied);
  processGameAction(io, bountied, 'confirmWinner', { correctChoice: 0 }, 'p1');
  assert.equal(totalPoints(bountied), beforeBounty + 20, 'the Bounty injects once, to the winner');
});

test('Points are conserved by every legal dynamic action short of resolution', () => {
  // Antes and raises never move balances (no escrow), so only openBetting
  // (the Free Bet deal) and cancelChallenge (which hands that deal back)
  // may change the total before confirmWinner — whose
  // own exact injection (the pot's dust and the House ticket) is asserted
  // with the payout fixtures in gameActions.test.js.
  for (const action of Object.keys(ACTIONS)) {
    if (action === 'confirmWinner') continue;
    for (const phase of REACHABLE.dynamic) {
      const game = gameInPhase(phase, 'dynamic');
      if (!actionAllowed(game, action, 'p1')) continue;
      const before = totalPoints(game);
      processGameAction(io, game, action, PAYLOADS[action], 'p1');
      const dealt = action === 'openBetting' ? 10 * game.players.length
        : action === 'cancelChallenge' && phase !== 'verses' ? -10 * game.players.length
        : 0;
      assert.equal(totalPoints(game), before + dealt,
        `dynamic ${action} during ${phase ?? 'between challenges'} must conserve Points`);
    }
  }
});
