// End-to-end integration test: spawns the real server on a test port and
// drives a full game over Socket.IO — create, join, skillset, start, a
// challenge with odds and a bounty, resolution with exact point math,
// reconnection, cancellation, identity isolation, and error paths.
//
// The protocol is state, not events: every change broadcasts the whole game
// ('gameStateUpdate'), current challenge included, and every join answers
// with the same state ('gameJoined'). So these tests wait for a state that
// satisfies a predicate rather than for named events.
//
// This suite is deliberately written against the socket protocol, the app's
// real API: it should survive internal refactors unchanged and only need
// edits when the protocol itself deliberately changes.

const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { io } = require('socket.io-client');

const PORT = 4100 + Math.floor(Math.random() * 500);
const URL = `http://localhost:${PORT}`;

let serverProcess;
const sockets = [];

function connect() {
  const socket = io(URL, { forceNew: true });
  sockets.push(socket);
  return socket;
}

function once(socket, event, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`timeout waiting for '${event}'`)), timeoutMs);
    socket.once(event, (payload) => {
      clearTimeout(timer);
      resolve(payload);
    });
  });
}

// Resolve with the first broadcast game state that satisfies `pred`
function waitState(socket, pred, timeoutMs = 5000) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      socket.off('gameStateUpdate', h);
      reject(new Error('timeout waiting for a matching game state'));
    }, timeoutMs);
    const h = (gs) => {
      if (!pred(gs)) return;
      clearTimeout(timer);
      socket.off('gameStateUpdate', h);
      resolve(gs);
    };
    socket.on('gameStateUpdate', h);
  });
}

const isLive = (gs) => !!gs.challenge && !gs.challenge.result;
const isResolved = (gs) => !!gs.challenge && !!gs.challenge.result;

// Every game needs 2+ Categories (it runs from a Matchmaker schedule)
// freeBet: 0 keeps the point assertions below exact (no per-challenge deal)
const CATEGORIES = { categories: ['Trivia', 'Cardio'], challengesPerCategory: [2, 2], freeBet: 0 };

// Each player saves a Skillset, the host saves a schedule of
// [highId, lowId, category] Challenges, then starts the game. Resolves
// with the first 'playing' state `watcher` sees.
async function saveSkillsetsAndStart(host, gameId, players, pairs, watcher) {
  const ready = waitState(host, gs => players.every(([, id]) => gs.playerSkillsets[id]));
  players.forEach(([socket], i) => socket.emit('gameAction', { gameId, action: 'saveSkillset',
    payload: { skillset: i % 2 ? { Trivia: 2, Cardio: 1 } : { Trivia: 1, Cardio: 2 } } }));
  const { playerSkillsets: skills } = await ready;
  const saved = waitState(host, gs => Array.isArray(gs.schedule) && gs.schedule.length === pairs.length);
  host.emit('gameAction', { gameId, action: 'saveSchedule', payload: { schedule: pairs.map(([highId, lowId, category]) => {
    const highSkill = skills[highId][category];
    const lowSkill = skills[lowId][category];
    return { category, highId, lowId, highSkill, lowSkill, gap: lowSkill - highSkill };
  }), scheduleFor: players.map(([, id]) => id) } });
  await saved;
  const playing = waitState(watcher, gs => gs.status === 'playing');
  host.emit('gameAction', { gameId, action: 'startGame', payload: {} });
  return playing;
}

function sleep(ms) {
  return new Promise(r => setTimeout(r, ms));
}

before(async () => {
  serverProcess = spawn(process.execPath, [path.join(__dirname, '..', 'index.js')], {
    // DATABASE_URL is blanked so the test server never persists its games
    // into a real database (dotenv does not override existing env vars)
    // RAISE_NOTICE_MS: Dynamic's 10-second notice between the last pick
    // and raising, cut to a blink so the suite does not sit through it
    // HOST_CLOSE_MS: the Host's 10-second close, likewise
    env: { ...process.env, PORT: String(PORT), DATABASE_URL: '', RAISE_NOTICE_MS: '100', HOST_CLOSE_MS: '300' },
    stdio: ['ignore', 'pipe', 'pipe']
  });

  await new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('server did not start')), 10000);
    serverProcess.stdout.on('data', (chunk) => {
      if (chunk.toString().includes('Server running')) {
        clearTimeout(timer);
        resolve();
      }
    });
    serverProcess.on('exit', (code) => reject(new Error(`server exited early (${code})`)));
  });
});

after(() => {
  for (const s of sockets) s.disconnect();
  if (serverProcess) serverProcess.kill();
});

test('full game flow over the socket protocol', { timeout: 30000 }, async () => {
  const host = connect();
  const alice = connect();

  // 1. Host creates a game with categories and a Max bounty
  host.emit('createGame', {
    playerName: 'Bob',
    startingPoints: 100,
    freeBet: 0,
    maxBet: null,
    bounty: 'Max',
    bountyAmount: null,
    categories: ['Trivia', 'Cardio'],
    challengesPerCategory: [1, 1]
  });
  const created = await once(host, 'gameCreated');
  assert.ok(created.id, 'game has an id');
  assert.equal(created.host, created.playerID, 'creator is host');
  assert.equal(created.playerPoints[created.playerID], 100, 'host starting points');
  assert.equal(created.challenge, null, 'no challenge yet');
  const gameId = created.id;
  const hostId = created.playerID;

  // 2. Second player joins
  alice.emit('joinGame', { gameId, playerName: 'Alice' });
  const joined = await once(alice, 'gameJoined');
  assert.equal(joined.gameState.players.length, 2, 'two players after join');
  assert.equal(joined.isHost, false, 'joiner is not host');
  const aliceId = joined.playerID;

  // 3. Both submit skillset
  const skillsetsDone = waitState(host, gs => gs.skillsetsComplete);
  host.emit('gameAction', { gameId, action: 'saveSkillset', payload: { skillset: { Trivia: 1, Cardio: 2 } } });
  alice.emit('gameAction', { gameId, action: 'saveSkillset', payload: { skillset: { Trivia: 2, Cardio: 1 } } });
  await skillsetsDone;

  // 4. Host saves the schedule (mandatory) and starts the game
  host.emit('gameAction', { gameId, action: 'saveSchedule', payload: { schedule: [
    { category: 'Trivia', highId: hostId, lowId: aliceId, highSkill: 1, lowSkill: 2, gap: 1 },
    { category: 'Trivia', highId: hostId, lowId: aliceId, highSkill: 1, lowSkill: 2, gap: 1 }
  ], scheduleFor: [hostId, aliceId] } });
  const playing = waitState(alice, gs => gs.status === 'playing');
  host.emit('gameAction', { gameId, action: 'startGame', payload: {} });
  await playing;

  // 5. Host starts scheduled Challenge 1: Bob vs Alice at 1x / 2x
  const proposed = waitState(alice, isLive);
  host.emit('gameAction', { gameId, action: 'startChallenge', payload: { number: 1, dogOdds: 2 } });
  const challenge = (await proposed).challenge;
  assert.deepEqual(challenge.options, ['Bob', 'Alice'], 'display names derived from IDs');
  assert.deepEqual(challenge.contestants, [hostId, aliceId], 'challenge carries contestant IDs');
  assert.deepEqual(challenge.odds, [1, 2]);
  assert.equal(challenge.phase, 'verses', 'a new challenge starts on the VERSES screen');

  // The VERSES screen precedes betting: the host opens it
  const bettingOpen1 = waitState(alice, gs => gs.challenge && gs.challenge.phase === 'betting');
  host.emit('gameAction', { gameId, action: 'openBetting', payload: {} });
  await bettingOpen1;

  // 6. Self-bet rule: Bob (a contestant) betting on Alice is rejected
  host.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 1, points: 10 } });
  const afterIllegal = await waitState(alice, () => true);
  assert.equal(afterIllegal.challenge.bets[hostId], undefined, 'contestant cannot bet against themselves');

  // Both bet legally; every client sees the bets in state (the client
  // decides what to show)
  const bothBet = waitState(alice, gs => Object.keys(gs.challenge.bets).length === 2);
  host.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 0, points: 30 } }); // Bob on himself
  alice.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 1, points: 20 } }); // Alice on herself
  const everyoneIn = await bothBet;
  assert.deepEqual(everyoneIn.challenge.bets[hostId], { choice: 0, points: 30 });
  // Classic: the last Bet in closes betting on the spot, no Host button
  assert.equal(everyoneIn.challenge.phase, 'locking', 'everyone in closes the betting');
  assert.ok(everyoneIn.challenge.betsLockAt <= Date.now(), 'closed now, with no countdown');

  // 7. Host resolves: Alice (choice 1) wins.
  //    Alice bet 20 at 2x -> +40; Bob bet 30, wrong -> -30.
  //    Bounty Max = max(30, 20) = 30 -> Alice gets +30 more.
  const resolved = waitState(alice, isResolved);
  host.emit('gameAction', { gameId, action: 'confirmWinner', payload: { correctChoice: 1 } });
  const afterResolve = await resolved;
  const result = afterResolve.challenge.result;
  assert.equal(result.winnerPlayerId, aliceId, 'challenge winner identified by ID');
  assert.equal(result.bountyAmount, 30, 'Max bounty is the largest bet');
  assert.equal(result.results.find(r => r.playerId === aliceId).pointsChange, '+40');
  assert.equal(result.results.find(r => r.playerId === hostId).pointsChange, '-30');

  // 8. Final points, in the same state and via REST: Alice 170, Bob 70
  assert.equal(afterResolve.playerPoints[aliceId], 170);
  const points = await fetch(`${URL}/api/games/${gameId}/points`).then(r => r.json());
  assert.equal(points.playerPoints[aliceId], 170);
  assert.equal(points.playerPoints[hostId], 70);

  // 9. The host dismisses the result, then a second challenge: alice bets,
  //    disconnects mid-challenge, rejoins → her bet is in the state she gets
  const between = waitState(alice, gs => gs.challenge === null);
  host.emit('gameAction', { gameId, action: 'dismissResult', payload: {} });
  await between;
  const proposed2 = waitState(alice, isLive);
  host.emit('gameAction', { gameId, action: 'startChallenge', payload: { number: 2, dogOdds: 1 } });
  await proposed2;
  const bettingOpen2 = waitState(alice, gs => gs.challenge && gs.challenge.phase === 'betting');
  host.emit('gameAction', { gameId, action: 'openBetting', payload: {} });
  await bettingOpen2;
  const aliceBet = waitState(host, gs => !!gs.challenge.bets[aliceId]);
  alice.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 1, points: 10 } });
  await aliceBet;
  alice.disconnect();

  const alice2 = connect();
  await once(alice2, 'connect');
  alice2.emit('rejoinGame', { gameId, playerID: aliceId });
  const rejoined = await once(alice2, 'gameJoined');
  assert.equal(rejoined.wasReconnection, true);
  assert.equal(rejoined.playerID, aliceId);
  assert.deepEqual(rejoined.gameState.challenge.bets[aliceId], { choice: 1, points: 10 }, 'own bet survives the rejoin');

  const cancelled = waitState(alice2, gs => gs.challenge === null);
  host.emit('gameAction', { gameId, action: 'cancelChallenge', payload: {} });
  const afterCancel = await cancelled;
  assert.equal(afterCancel.playerPoints[aliceId], 170, 'points unchanged by the cancelled challenge');

  // 10. Identity isolation: creating a different game with the name "alice"
  //     must NOT hijack game 1's Alice (and display names are capitalized).
  const mallory = connect();
  mallory.emit('createGame', { playerName: 'alice', ...CATEGORIES });
  const g2 = await once(mallory, 'gameCreated');
  assert.notEqual(g2.playerID, aliceId, 'same name in another game gets a new identity');
  assert.equal(g2.playerNames[g2.playerID], 'Alice', 'display names get a capital first letter');

  // 11. Same-game name reconnection is case-insensitive: joining game 1 as
  //     "ALICE" from a fresh socket returns her original ID.
  alice2.disconnect();
  const alice3 = connect();
  await once(alice3, 'connect');
  alice3.emit('joinGame', { gameId, playerName: 'ALICE' });
  const rejoinByName = await once(alice3, 'gameJoined');
  assert.equal(rejoinByName.playerID, aliceId, 'case-insensitive name rejoin keeps the ID');
  assert.equal(rejoinByName.wasReconnection, true);
  assert.equal(rejoinByName.gameState.playerNames[aliceId], 'Alice', 'display name keeps first-join form');

  // 12. Error paths
  // A game without 2 Categories is refused
  const noCats = connect();
  const err0 = once(noCats, 'error');
  noCats.emit('createGame', { playerName: 'Nina', categories: ['Trivia'], challengesPerCategory: [3] });
  assert.match((await err0).message, /at least 2 Categories/);

  const err = once(alice3, 'error');
  alice3.emit('joinGame', { gameId: 'ZZZZZZ', playerName: 'Ghost' });
  const e = await err;
  // (This one is protocol, not copy: the client acts on these exact words)
  assert.equal(e.message, 'Game not found');

  // Joining a started game as a new player is refused
  const stranger = connect();
  const err2 = once(stranger, 'error');
  stranger.emit('joinGame', { gameId, playerName: 'Latecomer' });
  const e2 = await err2;
  assert.match(e2.message, /Latecomer/, 'the refusal names the name that matched nobody');

  // ...and that refusal is not sticky: the same phone, typing the right
  // name next, gets its seat back (a typo used to lock the socket out
  // until the page was reloaded)
  stranger.emit('joinGame', { gameId, playerName: 'alice' });
  const afterTypo = await once(stranger, 'gameJoined');
  assert.equal(afterTypo.playerID, aliceId, 'the right name after a wrong one rejoins the seat');
  assert.equal(afterTypo.wasReconnection, true);
});

test('a finished game refuses new players', { timeout: 30000 }, async () => {
  const host = connect();
  const pat = connect();
  host.emit('createGame', { playerName: 'Host', startingPoints: 100, ...CATEGORIES });
  const created = await once(host, 'gameCreated');
  const gameId = created.id;
  const hostId = created.playerID;
  pat.emit('joinGame', { gameId, playerName: 'Pat' });
  const patId = (await once(pat, 'gameJoined')).playerID;

  await saveSkillsetsAndStart(host, gameId, [[host, hostId], [pat, patId]], [[hostId, patId, 'Trivia']], pat);
  const skipped = waitState(pat, gs => gs.schedule.every(m => m.skipped));
  host.emit('gameAction', { gameId, action: 'abandonChallenge', payload: { number: 1 } });
  await skipped;
  const finished = waitState(pat, gs => gs.status === 'finished');
  host.emit('gameAction', { gameId, action: 'finishGame', payload: {} });
  const done = await finished;

  const late = connect();
  const err = once(late, 'error');
  late.emit('joinGame', { gameId, playerName: 'Latecomer' });
  assert.match((await err).message, /finished/);
  const gs = await fetch(`${URL}/api/games/${gameId}`).then(r => r.json());
  assert.deepEqual(gs.players, done.players, 'the final standings are untouched');

  // A player of the game can still come back to see the result
  const pat2 = connect();
  pat2.emit('joinGame', { gameId, playerName: 'pat' });
  assert.equal((await once(pat2, 'gameJoined')).playerID, patId);
});

test('the schedule is the Host\u2019s to save, and the whole room hears it', { timeout: 30000 }, async () => {
  const host = connect();
  const pat = connect();
  host.emit('createGame', { playerName: 'Host', startingPoints: 100, ...CATEGORIES });
  const created = await once(host, 'gameCreated');
  const gameId = created.id;
  const hostId = created.playerID;
  pat.emit('joinGame', { gameId, playerName: 'Pat' });
  const patId = (await once(pat, 'gameJoined')).playerID;

  const ready = waitState(host, gs => gs.skillsetsComplete);
  host.emit('gameAction', { gameId, action: 'saveSkillset', payload: { skillset: { Trivia: 1, Cardio: 2 } } });
  pat.emit('gameAction', { gameId, action: 'saveSkillset', payload: { skillset: { Trivia: 2, Cardio: 1 } } });
  await ready;

  const payload = {
    schedule: [{ category: 'Trivia', name: 'Pub quiz', highId: hostId, lowId: patId, highSkill: 1, lowSkill: 2 }],
    scheduleFor: [hostId, patId]
  };

  // A Player's save is answered with the game as it stands: no schedule
  const refused = waitState(pat, () => true);
  pat.emit('gameAction', { gameId, action: 'saveSchedule', payload });
  assert.deepEqual((await refused).schedule || [], [], 'a Player cannot save a schedule');

  // The socket is the only way in: the old REST save is gone
  const rest = await fetch(`${URL}/api/games/${gameId}/schedule`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload)
  });
  assert.equal(rest.status, 404, 'no REST route saves a schedule');
  const untouched = await fetch(`${URL}/api/games/${gameId}`).then(r => r.json());
  assert.deepEqual(untouched.schedule || [], []);

  // The Host's save reaches every screen in the room, the lobby included
  const heard = waitState(pat, gs => Array.isArray(gs.schedule) && gs.schedule.length === 1);
  host.emit('gameAction', { gameId, action: 'saveSchedule', payload });
  const saved = await heard;
  assert.equal(saved.schedule[0].name, 'Pub quiz');
  assert.deepEqual([...saved.scheduleFor].sort(), [hostId, patId].sort());

  // A Skillset changing under a saved schedule drops it, for every screen
  // at once: the Matchmaker redraws from the same broadcast the lobby gets
  const dropped = waitState(host, gs => !gs.schedule || gs.schedule.length === 0);
  pat.emit('gameAction', { gameId, action: 'saveSkillset', payload: { skillset: { Trivia: 1, Cardio: 2 } } });
  await dropped;
});

test('a screen replaced by a newer one gets its action handed back', { timeout: 30000 }, async () => {
  // The same Player's link open on two screens: the newer one joined last,
  // so the server no longer hears the older one. Its action comes back as
  // 'replaced' (the client then rejoins and sends it again).
  const host = connect();
  host.emit('createGame', { playerName: 'Host', startingPoints: 100, ...CATEGORIES });
  const { id: gameId, playerID: hostId } = await once(host, 'gameCreated');
  const older = connect();
  older.emit('rejoinGame', { gameId, playerID: hostId });
  await once(older, 'gameJoined');
  const newer = connect();
  newer.emit('rejoinGame', { gameId, playerID: hostId });
  await once(newer, 'gameJoined');

  const handedBack = once(older, 'replaced');
  older.emit('gameAction', { gameId, action: 'setCharacter', payload: { character: 'owl' } });
  assert.deepEqual(await handedBack, { gameId, action: 'setCharacter', payload: { character: 'owl' } });

  // Rejoining makes it the Player's screen again: the resent action lands
  older.emit('rejoinGame', { gameId, playerID: hostId });
  await once(older, 'gameJoined');
  const changed = waitState(newer, gs => gs.playerCharacters[hostId] === 'owl');
  older.emit('gameAction', { gameId, action: 'setCharacter', payload: { character: 'owl' } });
  await changed;
});

test('spectator (TV screen) watches a game without a seat', { timeout: 30000 }, async () => {
  const host = connect();
  const pat = connect();

  host.emit('createGame', { playerName: 'Host', startingPoints: 100, ...CATEGORIES });
  const created = await once(host, 'gameCreated');
  const gameId = created.id;
  const hostId = created.playerID;
  pat.emit('joinGame', { gameId, playerName: 'Pat' });
  const patId = (await once(pat, 'gameJoined')).playerID;

  // Watching an unknown game is an error
  const lost = connect();
  const lostErr = once(lost, 'error');
  lost.emit('watchGame', { gameId: 'ZZZZZZ' });
  assert.equal((await lostErr).message, 'Game not found');

  // The TV joins: full game state, no identity, not added to the roster
  const tv = connect();
  tv.emit('watchGame', { gameId });
  const watched = await once(tv, 'gameJoined');
  assert.equal(watched.playerID, null, 'spectator has no player identity');
  assert.equal(watched.isHost, false);
  assert.equal(watched.spectator, true);
  assert.deepEqual(watched.gameState.players.sort(), [hostId, patId].sort());

  // It receives the game's broadcasts like everyone else
  const started = await saveSkillsetsAndStart(host, gameId, [[host, hostId], [pat, patId]], [[hostId, patId, 'Trivia']], tv);
  assert.equal(started.players.length, 2, 'the TV never joins the roster');

  const proposed = waitState(tv, isLive);
  host.emit('gameAction', { gameId, action: 'startChallenge', payload: { number: 1, dogOdds: 2 } });
  assert.deepEqual((await proposed).challenge.contestants, [hostId, patId]);
  const bettingOpen = waitState(tv, gs => gs.challenge && gs.challenge.phase === 'betting');
  host.emit('gameAction', { gameId, action: 'openBetting', payload: {} });
  await bettingOpen;

  // The TV cannot act: its bet attempt is ignored, Pat's lands
  tv.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 0, points: 10 } });
  const patBet = waitState(tv, gs => !!gs.challenge.bets[patId]);
  pat.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 1, points: 25 } });
  const withBet = await patBet;
  assert.deepEqual(Object.keys(withBet.challenge.bets), [patId], 'only the real bet is in state');

  // A TV joining mid-challenge gets the challenge and its bets in the join state
  const tv2 = connect();
  tv2.emit('watchGame', { gameId });
  const midJoin = await once(tv2, 'gameJoined');
  assert.ok(isLive(midJoin.gameState));
  assert.equal(midJoin.gameState.challenge.bets[patId].points, 25);

  const resolved = waitState(tv, isResolved);
  host.emit('gameAction', { gameId, action: 'confirmWinner', payload: { correctChoice: 1 } });
  assert.equal((await resolved).challenge.result.winnerPlayerId, patId);
});

test('a player who slept through a resolution wakes to the result', { timeout: 30000 }, async () => {
  const host = connect();
  const kim = connect();
  const lee = connect();

  host.emit('createGame', { playerName: 'Host', hostPlays: false, startingPoints: 100, ...CATEGORIES });
  const gameId = (await once(host, 'gameCreated')).id;
  kim.emit('joinGame', { gameId, playerName: 'Kim' });
  const kimId = (await once(kim, 'gameJoined')).playerID;
  lee.emit('joinGame', { gameId, playerName: 'Lee' });
  const leeId = (await once(lee, 'gameJoined')).playerID;
  await saveSkillsetsAndStart(host, gameId, [[kim, kimId], [lee, leeId]],
    [[kimId, leeId, 'Trivia'], [kimId, leeId, 'Trivia']], kim);

  // A challenge goes live; Kim bets
  const proposed = waitState(kim, isLive);
  host.emit('gameAction', { gameId, action: 'startChallenge', payload: { number: 1, dogOdds: 3 } });
  await proposed;
  const bettingOpen = waitState(kim, gs => gs.challenge && gs.challenge.phase === 'betting');
  host.emit('gameAction', { gameId, action: 'openBetting', payload: {} });
  await bettingOpen;
  const kimBet = waitState(kim, gs => !!gs.challenge.bets[kimId]);
  kim.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 0, points: 20 } });
  await kimBet;

  // Kim's phone locks (socket gone); the host resolves for Lee
  kim.disconnect();
  const resolved = waitState(lee, isResolved);
  host.emit('gameAction', { gameId, action: 'confirmWinner', payload: { correctChoice: 1 } });
  const live = (await resolved).challenge;

  // Kim wakes up and rejoins: the state she gets IS the result
  const kim2 = connect();
  kim2.emit('rejoinGame', { gameId, playerID: kimId });
  const wake = (await once(kim2, 'gameJoined')).gameState;
  assert.equal(wake.challenge.id, live.id, 'the same challenge');
  assert.equal(wake.challenge.result.winnerPlayerId, leeId);
  assert.deepEqual(wake.challenge.odds, [1, 3]);
  assert.equal(wake.challenge.result.results.find(r => r.playerId === kimId).pointsChange, '-20');
  assert.equal(wake.playerPoints[kimId], 80);

  // A TV opened now also lands on the result
  const tv = connect();
  tv.emit('watchGame', { gameId });
  assert.equal((await once(tv, 'gameJoined')).gameState.challenge.id, live.id);

  // Once the host moves on, a rejoin gets the next challenge, not the old result
  const next = waitState(lee, gs => isLive(gs) && gs.challenge.id !== live.id);
  host.emit('gameAction', { gameId, action: 'dismissResult', payload: {} });
  host.emit('gameAction', { gameId, action: 'startChallenge', payload: { number: 2, dogOdds: 2 } });
  await next;
  const kim3 = connect();
  kim3.emit('rejoinGame', { gameId, playerID: kimId });
  const later = (await once(kim3, 'gameJoined')).gameState;
  assert.ok(isLive(later));
  assert.deepEqual(later.challenge.odds, [1, 2]);

  // ...and after that challenge is cancelled, there is no challenge at all
  const cancelled = waitState(lee, gs => gs.challenge === null);
  host.emit('gameAction', { gameId, action: 'cancelChallenge', payload: {} });
  await cancelled;
  const kim4 = connect();
  kim4.emit('rejoinGame', { gameId, playerID: kimId });
  assert.equal((await once(kim4, 'gameJoined')).gameState.challenge, null);
});

test('emcee mode: a non-player host runs the game',{ timeout: 30000 }, async () => {
  const emma = connect();
  const dave = connect();
  const fran = connect();

  // 1. Emma hosts without playing
  emma.emit('createGame', { playerName: 'emma', hostPlays: false, ...CATEGORIES });
  const created = await once(emma, 'gameCreated');
  const gameId = created.id;
  const emmaId = created.playerID;
  assert.equal(created.host, emmaId, 'emma is the host');
  assert.deepEqual(created.players, [], 'host is not a player');
  assert.equal(created.playerNames[emmaId], 'Emma', 'host still has a display name');

  // 2. Two real players join
  dave.emit('joinGame', { gameId, playerName: 'dave' });
  const dj = await once(dave, 'gameJoined');
  const daveId = dj.playerID;
  fran.emit('joinGame', { gameId, playerName: 'fran' });
  const fj = await once(fran, 'gameJoined');
  const franId = fj.playerID;

  // 3. The emcee host can start the game (authorized without being a player)
  const started = await saveSkillsetsAndStart(emma, gameId, [[dave, daveId], [fran, franId]], [[daveId, franId, 'Trivia']], dave);
  assert.deepEqual(started.players.sort(), [daveId, franId].sort(), 'only the real players are in the game');

  // 4. The emcee proposes and resolves a challenge; her bet attempts are rejected
  const proposed = waitState(dave, isLive);
  emma.emit('gameAction', { gameId, action: 'startChallenge', payload: { number: 1, dogOdds: 2 } });
  await proposed;
  const bettingOpen = waitState(dave, gs => gs.challenge && gs.challenge.phase === 'betting');
  emma.emit('gameAction', { gameId, action: 'openBetting', payload: {} });
  await bettingOpen;

  emma.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 0, points: 10 } });
  const daveBet = waitState(dave, gs => !!gs.challenge.bets[daveId]);
  dave.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 0, points: 10 } });
  assert.equal((await daveBet).challenge.bets[emmaId], undefined, 'the emcee host cannot bet');

  const resolved = waitState(dave, isResolved);
  emma.emit('gameAction', { gameId, action: 'confirmWinner', payload: { correctChoice: 0 } });
  assert.equal((await resolved).challenge.result.winnerPlayerId, daveId);

  const points = await fetch(`${URL}/api/games/${gameId}/points`).then(r => r.json());
  assert.deepEqual(Object.keys(points.playerPoints).sort(), [daveId, franId].sort(),
    'the emcee host never appears in the points table');

  // 5. Emcee reconnection by name must not add her as a player
  emma.disconnect();
  const emma2 = connect();
  await once(emma2, 'connect');
  emma2.emit('joinGame', { gameId, playerName: 'EMMA' });
  const rejoined = await once(emma2, 'gameJoined');
  assert.equal(rejoined.playerID, emmaId, 'name rejoin keeps the host identity');
  assert.equal(rejoined.isHost, true);
  assert.equal(rejoined.gameState.players.length, 2, 'rejoining emcee is not added as a player');

  // 6. rejoinGame by ID also works for the emcee
  emma2.disconnect();
  const emma3 = connect();
  await once(emma3, 'connect');
  emma3.emit('rejoinGame', { gameId, playerID: emmaId });
  const rejoined2 = await once(emma3, 'gameJoined');
  assert.equal(rejoined2.isHost, true);
  assert.equal(rejoined2.gameState.players.length, 2);
});

test('dynamic mode: createGame validates and reshapes the config', { timeout: 30000 }, async () => {
  // A Dynamic game: Max Bet dies, the Bounty is not configurable (always
  // 'Seed': the flat total-House-seed prize), the Free Bet (the stake per
  // pick) must exist, and the per-player House Bet appears
  const host = connect();
  host.emit('createGame', {
    playerName: 'Host', ...CATEGORIES,
    bettingMode: 'dynamic',
    freeBet: 0,          // floored to 1: the pick's stake can't be nothing
    maxBet: 50,          // ignored: the market self-caps
    bounty: 'Average',   // ignored: Dynamic's Bounty is the seed
    bountyAmount: 25,
    houseBet: 999        // clamped to 20
  });
  const g = await once(host, 'gameCreated');
  assert.equal(g.bettingMode, 'dynamic');
  assert.equal(g.freeBet, 1);
  assert.equal(g.maxBet, null);
  assert.equal(g.bounty, 'Seed');
  assert.equal(g.bountyAmount, null);
  assert.equal(g.houseBet, 20);

  // Defaults: no houseBet sent → 5; a crafted Fixed config is ignored too
  const host2 = connect();
  host2.emit('createGame', {
    playerName: 'Host', ...CATEGORIES,
    bettingMode: 'dynamic', freeBet: 10, bounty: 'Fixed', bountyAmount: 25
  });
  const g2 = await once(host2, 'gameCreated');
  assert.equal(g2.houseBet, 5);
  assert.equal(g2.bounty, 'Seed');
  assert.equal(g2.bountyAmount, null);

  // A fixed game is untouched by the new fields
  const host3 = connect();
  host3.emit('createGame', { playerName: 'Host', ...CATEGORIES, maxBet: 50 });
  const g3 = await once(host3, 'gameCreated');
  assert.equal(g3.bettingMode, 'fixed');
  assert.equal(g3.houseBet, null);
  assert.equal(g3.maxBet, 50);

  // A junk mode is refused outright, like a bad Categories config
  const host4 = connect();
  const err = once(host4, 'error');
  host4.emit('createGame', { playerName: 'Host', ...CATEGORIES, bettingMode: 'parimutuel' });
  assert.match((await err).message, /betting mode/i);
});

test('dynamic mode: a full market over the socket protocol', { timeout: 30000 }, async () => {
  // Bob (host, favorite) vs Alice, with Carol and Dana betting: ante,
  // auto-advance, a one-press raise, lock, and the pot settling with the
  // House ticket — exact balances all the way down.
  const host = connect();
  host.emit('createGame', {
    playerName: 'Bob', startingPoints: 100,
    categories: ['Trivia', 'Cardio'], challengesPerCategory: [1, 1],
    bettingMode: 'dynamic', freeBet: 10, houseBet: 5, bounty: 'House'
  });
  const created = await once(host, 'gameCreated');
  const gameId = created.id;
  const hostId = created.playerID;

  const others = [];
  for (const name of ['Alice', 'Carol', 'Dana']) {
    const s = connect();
    s.emit('joinGame', { gameId, playerName: name });
    others.push([s, (await once(s, 'gameJoined')).playerID]);
  }
  const [[alice, aliceId], [carol, carolId], [dana, danaId]] = others;

  await saveSkillsetsAndStart(host, gameId, [[host, hostId], ...others],
    [[hostId, aliceId, 'Trivia'], [danaId, carolId, 'Cardio']], host);

  // Challenge 1 at a 4× line: 4 players × House Bet 5 = 20, split 16/4
  const proposed = waitState(host, isLive);
  host.emit('gameAction', { gameId, action: 'startChallenge', payload: { number: 1, dogOdds: 4 } });
  const versus = (await proposed).challenge;
  assert.equal(versus.phase, 'verses');
  assert.deepEqual(versus.seed, [16, 4], 'the opening line split the seed');

  // openBetting enters the ante with both contestants already in
  const anteOpen = waitState(carol, gs => gs.challenge && gs.challenge.phase === 'ante');
  host.emit('gameAction', { gameId, action: 'openBetting', payload: {} });
  const ante = (await anteOpen).challenge;
  assert.deepEqual(ante.bets[hostId], { choice: 0, points: 10 }, 'the favorite is auto-anted on themselves');
  assert.deepEqual(ante.bets[aliceId], { choice: 1, points: 10 }, 'the dog is auto-anted on themselves');

  // Carol antes; the market stays dark (still 'ante')
  const carolIn = waitState(host, gs => !!gs.challenge.bets[carolId]);
  carol.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 0, points: 10 } });
  assert.equal((await carolIn).challenge.phase, 'ante', 'one ante still owed');

  // Dana's ante is the last. It does not open raising by itself: it pulls
  // the pick clock in to the notice (10 seconds in a real game), and the
  // server's own timer then reveals the tote with no further tap
  const noticed = waitState(host, gs => !!gs.challenge.bets[danaId]);
  const revealed = waitState(host, gs => gs.challenge.phase === 'raising');
  dana.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 0, points: 10 } });
  assert.equal((await noticed).challenge.phase, 'ante', 'the last pick starts the notice, not the raising');
  await revealed;

  // Carol presses once more: +1 Free Bet on her side, nothing else accepted
  const raised = waitState(host, gs => gs.challenge.bets[carolId].points === 20);
  carol.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 0, points: 25 } });
  carol.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 0, points: 10 } });
  await raised;

  // Lock, then the favorite wins. Sides [56, 14], pot 70, m = 1.25:
  // Bob +3 bet +20 Bounty, Carol +5, Dana +3, Alice −10 (payouts ceil:
  // 10*70/56 = 12.5 rounds up to 13).
  const locking = waitState(host, gs => gs.challenge.phase === 'locking');
  host.emit('gameAction', { gameId, action: 'lockBets', payload: {} });
  await locking;
  const resolved = waitState(host, isResolved);
  host.emit('gameAction', { gameId, action: 'confirmWinner', payload: { correctChoice: 0 } });
  const after = await resolved;
  assert.equal(after.challenge.result.bountyAmount, 20, 'the seed-sized Bounty pays the Challenge winner');
  assert.equal(after.challenge.result.multiplier, 1.25, 'the settled price rides in the result');
  assert.deepEqual(after.challenge.result.pool, { sides: [56, 14], pot: 70 });
  assert.equal(after.playerPoints[hostId], 133, 'Bob: 110 + 3 bet + 20 Bounty');
  assert.equal(after.playerPoints[carolId], 115, 'Carol: 110 + 5 on a doubled stake');
  assert.equal(after.playerPoints[danaId], 113, 'Dana: 110 + 3');
  assert.equal(after.playerPoints[aliceId], 100, 'Alice: the ante, gone');

  // Challenge 2: the 60-second pick clock starts at the open — a clock
  // deadline the server timer enforces, not a phase flip
  const between = waitState(host, gs => gs.challenge === null);
  host.emit('gameAction', { gameId, action: 'dismissResult', payload: {} });
  await between;
  const proposed2 = waitState(host, isLive);
  host.emit('gameAction', { gameId, action: 'startChallenge', payload: { number: 2, dogOdds: 4 } });
  await proposed2;
  const anteOpen2 = waitState(host, gs => gs.challenge && gs.challenge.phase === 'ante');
  host.emit('gameAction', { gameId, action: 'openBetting', payload: {} });
  const withDeadline = await anteOpen2;
  assert.equal(withDeadline.challenge.phase, 'ante', 'the deadline alone flips nothing');
  assert.ok(withDeadline.challenge.anteLockAt > Date.now(), 'the pick clock is running');

  // Cancelling a dynamic challenge moves no stakes (no escrow); the only
  // thing that goes back is the Free Bet its opening dealt
  const cancelled = waitState(host, gs => gs.challenge === null);
  host.emit('gameAction', { gameId, action: 'cancelChallenge', payload: {} });
  const final = await cancelled;
  assert.equal(final.playerPoints[carolId], 115, 'Carol holds her resolved winnings; the cancelled deal went back');
});

// Found in the 2026-12-11 pre-launch pass: any one of these packets used to
// throw inside a socket handler, which socket.io does not catch — the
// process exited and every game in memory went with it. The last thing this
// test does is play on, in a game created before the junk arrived.
test('no malformed packet can take the server down', { timeout: 30000 }, async () => {
  const host = connect();
  host.emit('createGame', { playerName: 'Bob', ...CATEGORIES });
  const created = await once(host, 'gameCreated');
  const gameId = created.id;

  const vandal = connect();
  const hostile = { toString: 1, valueOf: 1 }; // cannot be turned into text
  for (const event of ['createGame', 'joinGame', 'rejoinGame', 'gameAction', 'watchGame', 'timeSync']) {
    vandal.emit(event);
    vandal.emit(event, null);
    vandal.emit(event, 7);
    vandal.emit(event, 'junk');
  }
  vandal.emit('createGame', { playerName: hostile, ...CATEGORIES });
  vandal.emit('createGame', { playerName: 'V', categories: [hostile, 'B'], challengesPerCategory: [1, 1] });
  vandal.emit('joinGame', { gameId, playerName: hostile });
  vandal.emit('joinGame', { gameId });
  assert.match((await once(vandal, 'error')).message, /at least 2 Categories/,
    'junk is answered or ignored, never fatal');
  vandal.emit('gameAction', { gameId, action: hostile, payload: {} });
  // ...and the same from a seat at the table (the gate used to throw on it)
  host.emit('gameAction', { gameId, action: { toString: 'confirmWinner' }, payload: { correctChoice: 0 } });
  host.emit('gameAction', { gameId, action: null });
  host.emit('gameAction', { gameId, action: 'placeBet', payload: 'junk' });

  // Still here: a second Player joins the game that was already running
  const alice = connect();
  alice.emit('joinGame', { gameId, playerName: 'Alice' });
  const joined = await once(alice, 'gameJoined');
  assert.equal(joined.gameState.players.length, 2, 'the server is up and the game is intact');
  assert.equal(joined.gameState.playerNames[created.playerID], 'Bob');
});

test('createGame keeps only whole-number settings in range', { timeout: 30000 }, async () => {
  const create = async (config) => {
    const s = connect();
    s.emit('createGame', { playerName: 'Bob', ...CATEGORIES, ...config });
    return once(s, 'gameCreated');
  };
  // A string would concatenate into balances ("100" + 10 = "10010")
  const texty = await create({ startingPoints: '100', maxBet: 'abc', bounty: 'Fixed', bountyAmount: '25' });
  assert.equal(texty.startingPoints, 100);
  assert.equal(texty.playerPoints[texty.playerID], 100);
  assert.equal(texty.maxBet, null);
  assert.equal(texty.bountyAmount, 0, 'a Fixed Bounty with no usable amount pays nothing');

  const wild = await create({ startingPoints: -50, maxBet: -5, bounty: 'Bogus', bountyAmount: 2.5 });
  assert.equal(wild.startingPoints, 100);
  assert.equal(wild.maxBet, null);
  assert.equal(wild.bounty, 'None');
  assert.equal(wild.bountyAmount, null);

  const fine = await create({ startingPoints: 250, maxBet: 30, bounty: 'Fixed', bountyAmount: 25 });
  assert.equal(fine.playerPoints[fine.playerID], 250);
  assert.equal(fine.maxBet, 30);
  assert.equal(fine.bounty, 'Fixed');
  assert.equal(fine.bountyAmount, 25);
});

test('Classic: whoever is still out when the Host closes betting goes on the Favorite', { timeout: 30000 }, async () => {
  const host = connect();
  const pat = connect();
  const sam = connect();
  host.emit('createGame', { playerName: 'Host', startingPoints: 100, ...CATEGORIES, freeBet: 10 });
  const created = await once(host, 'gameCreated');
  const gameId = created.id;
  const hostId = created.playerID;
  pat.emit('joinGame', { gameId, playerName: 'Pat' });
  const patId = (await once(pat, 'gameJoined')).playerID;
  sam.emit('joinGame', { gameId, playerName: 'Sam' });
  const samId = (await once(sam, 'gameJoined')).playerID;

  // Host (Trivia #1) v Pat (Trivia #2); Sam watches the first Challenge
  await saveSkillsetsAndStart(host, gameId, [[host, hostId], [pat, patId], [sam, samId]],
    [[hostId, patId, 'Trivia'], [patId, samId, 'Cardio']], sam);
  const open = waitState(sam, gs => gs.challenge && gs.challenge.phase === 'betting');
  host.emit('gameAction', { gameId, action: 'startChallenge', payload: { number: 1, dogOdds: 2 } });
  host.emit('gameAction', { gameId, action: 'openBetting', payload: {} });
  await open;

  // Only the Host bets, then closes the betting. Nobody else lifts a finger:
  // the server's own clock places the rest and tells the room.
  const settled = waitState(sam, gs => gs.challenge && Object.keys(gs.challenge.bets).length === 3);
  host.emit('gameAction', { gameId, action: 'placeBet', payload: { choice: 0, points: 20 } });
  host.emit('gameAction', { gameId, action: 'lockBets', payload: {} });
  const { challenge } = await settled;
  assert.deepEqual(challenge.bets[hostId], { choice: 0, points: 20 }, 'a Bet already placed is left alone');
  assert.deepEqual(challenge.bets[samId], { choice: 0, points: 10 }, 'the bystander: Free Bet on the Favorite');
  assert.deepEqual(challenge.bets[patId], { choice: 1, points: 10 }, 'the contestant: Free Bet on themselves');
});

test('the Game Manager deletes one game and leaves every other game alone', { timeout: 30000 }, async () => {
  const api = (path, init) => fetch(`${URL}/api/games${path}`, init);
  const start = async (hostName, playerName) => {
    const host = connect();
    host.emit('createGame', { playerName: hostName, startingPoints: 100, ...CATEGORIES });
    const { id, playerID: hostId } = await once(host, 'gameCreated');
    const player = connect();
    player.emit('joinGame', { gameId: id, playerName });
    const playerId = (await once(player, 'gameJoined')).playerID;
    return { id, host, hostId, player, playerId };
  };
  const doomed = await start('Dora', 'Dan');
  const kept = await start('Kay', 'Ken');

  // The manager's list has both, as it will draw them
  const listed = await api('').then(r => r.json());
  const row = listed.find(g => g.id === doomed.id);
  assert.equal(row.status, 'waiting');
  assert.equal(row.playerCount, 2);
  assert.equal(row.hostName, 'Dora');
  assert.equal(row.challengeLive, false);
  assert.ok(listed.some(g => g.id === kept.id));

  // Deleting a game that is not there deletes nothing
  assert.equal((await api('/ZZZZZZ', { method: 'DELETE' })).status, 404);
  assert.equal((await api(`/${doomed.id}`)).status, 200);

  // Deleting one: everyone in it is told, and it is gone
  const told = [once(doomed.host, 'removedFromGame'), once(doomed.player, 'removedFromGame')];
  assert.equal((await api(`/${doomed.id}`, { method: 'DELETE' })).status, 200);
  for (const notice of await Promise.all(told)) assert.equal(notice.gameId, doomed.id);
  assert.equal((await api(`/${doomed.id}`)).status, 404);
  assert.ok(!(await api('').then(r => r.json())).some(g => g.id === doomed.id), 'off the list');
  const gone = connect();
  const err = once(gone, 'error');
  gone.emit('rejoinGame', { gameId: doomed.id, playerID: doomed.playerId });
  assert.equal((await err).message, 'Game not found');

  // The other game never noticed: its Players still have their seats, by
  // link and by name, and the game still takes their actions
  const back = connect();
  back.emit('rejoinGame', { gameId: kept.id, playerID: kept.playerId });
  const rejoined = await once(back, 'gameJoined');
  assert.equal(rejoined.playerID, kept.playerId);
  assert.equal(rejoined.gameState.players.length, 2);
  const byName = connect();
  byName.emit('joinGame', { gameId: kept.id, playerName: 'kay' });
  assert.equal((await once(byName, 'gameJoined')).playerID, kept.hostId, 'the Host is still known by name');
  const saved = waitState(back, gs => !!gs.playerSkillsets[kept.playerId]);
  back.emit('gameAction', { gameId: kept.id, action: 'saveSkillset', payload: { skillset: { Trivia: 1, Cardio: 2 } } });
  await saved;

  // One Player's Points, the way a script would ask
  const points = await api(`/${kept.id}/players/${kept.playerId}/points`).then(r => r.json());
  assert.equal(points.points, 100);
  assert.equal((await api(`/ZZZZZZ/players/${kept.playerId}/points`)).status, 404);
});

test('the server tells a phone the time', { timeout: 30000 }, async () => {
  const s = connect();
  await once(s, 'connect');
  const before = Date.now();
  const serverNow = await new Promise(resolve => s.emit('timeSync', resolve));
  assert.ok(Number.isInteger(serverNow));
  assert.ok(serverNow >= before - 5 && serverNow <= Date.now() + 5, 'the same machine: the same time');
});
