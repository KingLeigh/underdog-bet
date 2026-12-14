// The phone and the server agree.
//
// A handful of rules are written twice, once on each side of the socket:
// the server's copy moves the Points, the client's copy tells a Player what
// is about to happen. Each pair carries a "keep the two in step" comment,
// and until this file nothing but that comment held them together. These
// tests run both copies on the same inputs, so changing one side without
// the other fails here, by name, instead of on a phone on game night.
//
// Nothing below says what the right answer is (each side's own tests do
// that); only that there is one answer.

const { test, before } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { processGameAction } = require('../lib/gameActions');
const { FLOWS } = require('../lib/flow');
const serverPool = require('../lib/pool');
const persistence = require('../lib/persistence');
const { fakeIo, makeGame, runOutTheClock } = require('./helpers');

// The client's modules are ESM; this suite is CommonJS
const client = {};
before(async () => {
  const lib = (name) => import(pathToFileURL(path.join(__dirname, '../../client/src/lib', name)).href);
  [client.pool, client.odds, client.standings, client.schedule, client.screens] = await Promise.all(
    ['pool.js', 'odds.js', 'standings.js', 'schedule.js', 'screens.js'].map(lib));
});

const io = fakeIo();

// A small repeatable random source: the same games every run
function rng(seed) {
  let s = seed;
  return () => {
    s = (s * 1664525 + 1013904223) % 4294967296;
    return s / 4294967296;
  };
}

// ---- The pot ----------------------------------------------------------------

test('both copies split every seed the same way', () => {
  for (let total = 0; total <= 240; total++) {
    for (const line of [1, 1.25, 1.33, 1.5, 1.67, 2, 2.5, 3, 4, 7.25, 10]) {
      assert.deepEqual(client.pool.splitSeed(total, line), serverPool.splitSeed(total, line),
        `a seed of ${total} at ${line}x`);
    }
  }
});

test('both copies price every market the same way', () => {
  const next = rng(7);
  for (let i = 0; i < 300; i++) {
    const bets = {};
    const players = 2 + Math.floor(next() * 10);
    for (let p = 0; p < players; p++) {
      bets[`p${p}`] = { choice: next() < 0.6 ? 0 : 1, points: 1 + Math.floor(next() * 200) };
    }
    const challenge = { seed: serverPool.splitSeed(players * (1 + Math.floor(next() * 20)), 1 + next() * 9), bets };
    const ours = serverPool.poolMath(challenge);
    const theirs = client.pool.poolMath(challenge);
    assert.deepEqual(client.pool.sideTotals(challenge), serverPool.sideTotals(challenge));
    assert.deepEqual(theirs.sides, ours.sides);
    assert.equal(theirs.pot, ours.pot);
    assert.deepEqual(theirs.multipliers, ours.multipliers, 'the prices on the tote');
    for (const { choice, points } of Object.values(bets)) {
      assert.equal(theirs.payout(points, choice), ours.payout(points, choice), 'the ticket the slip promises');
    }
  }
});

test('Dynamic: the payout the phone shows is the payout the server makes', () => {
  // A whole market through the real rules: 5 Players pick, some raise, the
  // Underdog wins. The client prices the Challenge as it stood at the close.
  const game = makeGame({}, { bettingMode: 'dynamic', freeBet: 10, houseBet: 5 });
  for (const [pid, name] of [['p4', 'Dan'], ['p5', 'Eve']]) {
    game.players.push(pid);
    game.playerPoints[pid] = 100;
    game.playerNames[pid] = name;
  }
  game.schedule = [{ number: 1, category: 'A', name: '', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 2, gap: 1, played: false, skipped: false }];
  processGameAction(io, game, 'startChallenge', { number: 1, dogOdds: 2.5 }, 'p1');
  processGameAction(io, game, 'openBetting', {}, 'p1');
  processGameAction(io, game, 'placeBet', { choice: 1, points: 10 }, 'p3');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p4');
  processGameAction(io, game, 'placeBet', { choice: 1, points: 10 }, 'p5');
  runOutTheClock(io, game);
  for (let i = 0; i < 3; i++) processGameAction(io, game, 'placeBet', { choice: 1, points: 10 }, 'p3');
  processGameAction(io, game, 'placeBet', { choice: 0, points: 10 }, 'p4');

  const promised = client.pool.poolMath(structuredClone(game.challenge));
  const stakes = structuredClone(game.challenge.bets);
  processGameAction(io, game, 'confirmWinner', { correctChoice: 1 }, 'p1');

  const winners = game.challenge.result.results.filter(r => r.correct);
  assert.ok(winners.length >= 2, 'more than one winning ticket to compare');
  for (const r of winners) {
    const stake = stakes[r.playerId].points;
    assert.equal(r.pointsAwarded, promised.payout(stake, 1) - stake, `${r.playerName}'s winnings`);
  }
});

// ---- Classic odds -----------------------------------------------------------

test('Classic: "to win" on the bet slip is what a winning Bet is paid', () => {
  for (const dogOdds of [1, 1.5, 2, 2.5, 3.5, 4, 7.5, 10]) {
    for (const stake of [1, 3, 7, 10, 25, 33, 99]) {
      const game = makeGame();
      game.schedule = [{ number: 1, category: 'A', name: '', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 2, gap: 1, played: false, skipped: false }];
      processGameAction(io, game, 'startChallenge', { number: 1, dogOdds }, 'p1');
      processGameAction(io, game, 'openBetting', {}, 'p1');
      processGameAction(io, game, 'placeBet', { choice: 1, points: stake }, 'p3');
      const slip = client.odds.classicToWin(stake, game.challenge.odds[1]);
      processGameAction(io, game, 'confirmWinner', { correctChoice: 1 }, 'p1');
      const paid = game.challenge.result.results.find(r => r.playerId === 'p3').pointsAwarded;
      assert.equal(slip, paid, `${stake} at ${dogOdds}x`);
      assert.equal(game.playerPoints.p3, 100 + slip);
    }
  }
});

// ---- The leaderboard --------------------------------------------------------

test('the winner the server records is the winner the podium shows', (t) => {
  // finishGame writes the final standings to the event log, ordered by the
  // server's own copy of the tiebreak; the podium orders them with the
  // client's. Level Points, split by Challenges won, then Bets won, then
  // total Bet: every rung of the tiebreak decides somebody's place.
  const logged = [];
  t.mock.method(persistence, 'logEvent', (gameId, type, payload) => logged.push([type, payload]));

  const next = rng(11);
  for (let i = 0; i < 60; i++) {
    const ids = ['p1', 'p2', 'p3', 'p4', 'p5', 'p6'];
    const game = makeGame({
      players: ids,
      playerNames: Object.fromEntries(ids.map((id, n) => [id, `Player ${n}`])),
      // Few distinct values, so ties at every rung are common
      playerPoints: Object.fromEntries(ids.map(id => [id, 100 + 10 * Math.floor(next() * 2)])),
      stats: Object.fromEntries(ids.map(id => [id, {
        challengeWins: Math.floor(next() * 2), challengeLosses: 0,
        betWins: Math.floor(next() * 2), betLosses: 0,
        totalBet: 10 * Math.floor(next() * 3)
      }])),
      schedule: [{ number: 1, played: true, skipped: false }]
    });
    logged.length = 0;
    const done = processGameAction(io, game, 'finishGame', {}, 'p1');
    assert.equal(done.status, 'finished');
    const record = logged.find(([type]) => type === 'gameFinished')[1].standings;

    const podium = client.standings.orderStandings(
      ids.map(id => ({ id, name: game.playerNames[id], points: game.playerPoints[id] })), game.stats);
    // Players level on everything share a place on the podium, so compare
    // place by place rather than name by name
    const placeOf = Object.fromEntries(podium.map(p => [p.id, p.position]));
    const recordedPlaces = record.map(r => placeOf[r.playerId]);
    assert.deepEqual(recordedPlaces, [...recordedPlaces].sort((a, b) => a - b),
      'the record runs from first place to last, as the podium ranks them');
    assert.equal(placeOf[record[0].playerId], 1, 'the recorded winner stands first on the podium');
  }
});

// A night of Challenges through the real rules, between five Players with
// random Bets and random winners. Before each winner is named, `each` is
// handed the game as it stood and a function that names the winner.
function playANight(config, seed, each) {
  const next = rng(seed);
  const ids = ['p1', 'p2', 'p3', 'p4', 'p5'];
  const game = makeGame({
    players: ids,
    playerNames: Object.fromEntries(ids.map((id, n) => [id, `Player ${n}`])),
    playerPoints: Object.fromEntries(ids.map(id => [id, 100]))
  }, config);
  game.schedule = Array.from({ length: 12 }, (_, i) => {
    const highId = ids[i % 5];
    const lowId = ids[(i + 1 + (i % 3)) % 5];
    return { number: i + 1, category: 'A', name: '', highId, lowId, highSkill: 1, lowSkill: 2, gap: 1, played: false, skipped: false };
  });
  const dynamic = config.bettingMode === 'dynamic';
  for (const m of game.schedule) {
    if (game.challenge) processGameAction(io, game, 'dismissResult', {}, 'p1');
    processGameAction(io, game, 'startChallenge', { number: m.number, dogOdds: 1 + Math.floor(next() * 6) / 2 }, 'p1');
    processGameAction(io, game, 'openBetting', {}, 'p1');
    for (const pid of ids) {
      if (next() < 0.25) continue; // leaves it to the clock
      const own = game.challenge.contestants.indexOf(pid);
      const choice = own >= 0 ? own : (next() < 0.5 ? 0 : 1);
      const points = dynamic ? game.freeBet : 1 + Math.floor(next() * Math.max(1, game.playerPoints[pid]));
      processGameAction(io, game, 'placeBet', { choice, points }, pid);
    }
    if (dynamic) {
      runOutTheClock(io, game); // picks close, raising opens
      for (const pid of ids) {
        if (next() < 0.5) processGameAction(io, game, 'placeBet', { choice: game.challenge.bets[pid].choice, points: game.freeBet, raise: true }, pid);
      }
    }
    processGameAction(io, game, 'lockBets', {}, 'p1');
    runOutTheClock(io, game);
    each(game, () => processGameAction(io, game, 'confirmWinner', { correctChoice: next() < 0.5 ? 0 : 1 }, 'p1'));
  }
}

const NIGHTS = [
  ['Classic with a Fixed Bounty', { freeBet: 10, bounty: 'Fixed', bountyAmount: 15 }],
  ['Classic with a Max Bounty and no Free Bet', { freeBet: 0, bounty: 'Max' }],
  ['Dynamic', { bettingMode: 'dynamic', freeBet: 10, houseBet: 5 }]
];

test('the +/- the Result screen shows each Player is what their balance did', () => {
  for (const [name, config] of NIGHTS) {
    let compared = 0;
    playANight(config, 3, (game, nameTheWinner) => {
      const before = { ...game.playerPoints };
      nameTheWinner();
      const result = game.challenge.result;
      for (const pid of game.players) {
        const shown = client.standings.roundChange(result, pid);
        assert.equal(shown.delta, game.playerPoints[pid] - before[pid], `${name}: ${pid}, Challenge ${game.challenge.number}`);
        if (shown.delta !== 0) assert.equal(shown.active, true, 'a Player whose Points moved took part');
        compared++;
      }
    });
    assert.equal(compared, 60, `${name}: the whole night was compared`);
  }
});

test('the up and down arrows on the Result screen are measured from where Players really stood', () => {
  // The client keeps no history: it rebuilds the earlier leaderboard by
  // taking the result back out of today's Points and stats. Here the
  // earlier leaderboard is on hand, so the two can be laid side by side.
  for (const [name, config] of NIGHTS) {
    let spread = 0;
    playANight(config, 5, (game, nameTheWinner) => {
      const rows = () => game.players.map(id => ({ id, name: game.playerNames[id], points: game.playerPoints[id] }));
      const stood = Object.fromEntries(
        client.standings.orderStandings(rows(), structuredClone(game.stats)).map(p => [p.id, p.position]));
      nameTheWinner();
      const rebuilt = client.standings.positionsBefore(rows(), game.stats, game.challenge.result);
      assert.deepEqual(Object.fromEntries(rebuilt), stood, `${name}: before Challenge ${game.challenge.number}`);
      if (new Set(Object.values(stood)).size > 2) spread++;
    });
    assert.ok(spread >= 6, `${name}: most of the night had a leaderboard worth rebuilding`);
  }
});

// ---- The schedule -----------------------------------------------------------

test('the lobby calls a schedule fresh exactly when the server will start the game on it', () => {
  // p1 and p2 are ready and on the schedule; then, one at a time, the
  // things that can go stale under it
  const lobby = () => {
    const game = makeGame({ status: 'waiting',
      playerSkillsets: { p1: { A: 1, B: 2 }, p2: { A: 2, B: 1 } } });
    processGameAction(io, game, 'saveSchedule', {
      schedule: [{ category: 'A', highId: 'p1', lowId: 'p2', highSkill: 1, lowSkill: 2 }],
      scheduleFor: ['p1', 'p2']
    }, 'p1');
    return game;
  };
  const cases = {
    'as saved': () => {},
    'a third Player became ready': g => processGameAction(io, g, 'saveSkillset', { skillset: { A: 1, B: 2 } }, 'p3'),
    'a Player changed their Skillset': g => processGameAction(io, g, 'saveSkillset', { skillset: { A: 2, B: 1 } }, 'p1'),
    'a Player who was not ready was removed': g => processGameAction(io, g, 'removePlayer', { playerId: 'p3' }, 'p1'),
    'a scheduled Player was removed': g => processGameAction(io, g, 'removePlayer', { playerId: 'p2' }, 'p1'),
    'no schedule was ever saved': g => { g.schedule = null; g.scheduleFor = []; },
    'recorded for a roster it leaves someone out of': g => {
      g.playerSkillsets.p3 = { A: 1, B: 2 };
      g.scheduleFor = ['p1', 'p2', 'p3'];
    }
  };
  const seen = new Set();
  for (const [name, change] of Object.entries(cases)) {
    const game = lobby();
    change(game);
    const fresh = client.schedule.scheduleStatus(game) === 'fresh';
    const enough = client.schedule.readyPlayers(game).length >= 2;
    const started = processGameAction(io, structuredClone(game), 'startGame', {}, 'p1').status === 'playing';
    assert.equal(started, fresh && enough, name);
    seen.add(started);
  }
  assert.deepEqual([...seen].sort(), [false, true], 'the cases cover both a start and a refusal');
});

// ---- The phases -------------------------------------------------------------

test('every phase the server can put a Challenge in has a screen on the client', () => {
  // A phase added to a flow on the server must be given a screen: without
  // this, the client's last branch would quietly draw it as the Raise (or
  // Betting) screen.
  const known = { verses: 'Verses', betting: 'Betting', ante: 'Pick', raising: 'Raise', locking: null, resolved: 'Result' };
  for (const [mode, phases] of Object.entries(FLOWS)) {
    for (const phase of phases) {
      assert.ok(phase in known, `${mode}'s phase '${phase}' is one the client's screens were written for`);
      const name = client.screens.screenName({
        status: 'playing', challenge: { phase }, dynamic: mode === 'dynamic', inProgress: false, openCount: 1 });
      assert.ok(client.screens.SCREENS[name], `'${phase}' lands on a screen the frame knows (${name})`);
      if (known[phase]) assert.equal(name, known[phase]);
    }
  }
});
