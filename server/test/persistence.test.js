// Tests for the persistence layer (lib/persistence.js).
//
// The SQL contract runs against pg-mem (an in-memory Postgres emulator), so
// these tests exercise the real statements — table creation, upsert, event
// insert, restore-on-boot — without needing a database on the machine.

const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const { newDb } = require('pg-mem');

const persistence = require('../lib/persistence');
const {
  gameSessions,
  playerRegistry,
  restoreGame,
  getOrCreatePlayerID
} = require('../lib/store');

function sampleGame(id) {
  return {
    id,
    host: 'p1',
    players: ['p1', 'p2'],
    status: 'playing',
    startingPoints: 100,
    freeBet: 10,
    maxBet: null,
    bounty: 'None',
    bountyAmount: null,
    playerPoints: { p1: 80, p2: 120 },
    playerNames: { p1: 'Bob', p2: 'Alice' },
    categories: ['A'],
    challengesPerCategory: [2],
    playerSkillsets: { p1: { A: 1 }, p2: { A: 1 } },
    skillsetsComplete: true,
    challenge: null
  };
}

beforeEach(async () => {
  await persistence.close();
  gameSessions.clear();
  playerRegistry.clear();
});

// ---- restoreGame (pure, no database) ---------------------------------------

test('restoreGame rebuilds maps, registry, and keeps new player IDs clear', () => {
  restoreGame({ game: sampleGame('G1') });

  assert.ok(gameSessions.has('G1'));
  assert.equal(gameSessions.get('G1').challenge, null);

  // Registry rebuilt from playerNames: rejoin-by-name reconnects, not duplicates
  const rejoined = getOrCreatePlayerID({ id: 'sock-a' }, 'alice', 'G1');
  assert.equal(rejoined, 'p2');

  // A genuinely new player never collides with a restored ID
  const fresh = getOrCreatePlayerID({ id: 'sock-b' }, 'Zed', 'G1');
  assert.ok(!['p1', 'p2'].includes(fresh));
});

// ---- full round trip through (emulated) Postgres ----------------------------

test('a saved game and its live challenge survive a restart', async () => {
  const db = newDb();
  const { Pool } = db.adapters.createPg();

  await persistence.init({ pool: new Pool() });

  // A live game with a challenge open and one bet
  gameSessions.set('G2', {
    ...sampleGame('G2'),
    challenge: {
      id: 1, number: null, category: 'A', name: '',
      options: ['Bob', 'Alice'], contestants: ['p1', 'p2'], odds: [1, 2],
      bets: { p1: { choice: 0, points: 25 } }, betsLockAt: null, result: null
    }
  });

  await persistence.saveGame('G2');
  await persistence.logEvent('G2', 'bet', { playerID: 'p1', points: 25 });

  // "Restart": wipe memory, reconnect to the same database
  gameSessions.clear();
  playerRegistry.clear();
  await persistence.close();
  await persistence.init({ pool: new Pool() });

  const restored = gameSessions.get('G2');
  assert.ok(restored, 'game restored on boot');
  assert.equal(restored.playerPoints.p2, 120);
  assert.deepEqual(restored.challenge.bets.p1, { choice: 0, points: 25 });
  assert.equal(playerRegistry.get('p1').playerName, 'Bob');

  // Saving again updates in place (upsert, not duplicate)
  restored.playerPoints.p2 = 150;
  await persistence.saveGame('G2');
  const check = new Pool();
  const { rows } = await check.query('SELECT state FROM games');
  assert.equal(rows.length, 1);
  const state = typeof rows[0].state === 'string' ? JSON.parse(rows[0].state) : rows[0].state;
  assert.equal(state.game.playerPoints.p2, 150);

  const events = await check.query('SELECT type FROM events');
  assert.deepEqual(events.rows.map(r => r.type), ['bet']);

  await persistence.close();
});

test('a deleted game stays gone after a restart, but its events remain', async () => {
  const db = newDb();
  const { Pool } = db.adapters.createPg();

  await persistence.init({ pool: new Pool() });
  gameSessions.set('G3', sampleGame('G3'));
  await persistence.saveGame('G3');
  await persistence.logEvent('G3', 'gameCreated', {});

  await persistence.deleteGame('G3');

  gameSessions.clear();
  await persistence.close();
  await persistence.init({ pool: new Pool() });
  assert.equal(gameSessions.has('G3'), false, 'deleted game not restored');

  const check = new Pool();
  const events = await check.query("SELECT count(*) AS n FROM events WHERE game_id = 'G3'");
  assert.equal(Number(events.rows[0].n), 1, 'history kept');
  await persistence.close();
});

// ---- write ordering ---------------------------------------------------------
//
// A stand-in pool whose snapshot upserts take as long as the test says, one
// latency per write in call order — so a slow early write can be made to
// finish after a fast later one, the race a real multi-connection pool allows.

const sleep = ms => new Promise(r => setTimeout(r, ms));

function latencyPool(latencies) {
  const rows = new Map();
  const writes = [];
  return {
    rows,
    writes,
    async query(sql, params) {
      if (sql.includes('information_schema')) {
        return { rows: [{ table_name: 'games' }, { table_name: 'events' }] };
      }
      if (sql.includes('INSERT INTO games')) {
        const state = JSON.parse(params[1]);
        writes.push(state);
        await sleep(latencies[writes.length - 1] || 0);
        rows.set(params[0], state);
        return { rows: [] };
      }
      if (sql.includes('DELETE FROM games')) {
        rows.delete(params[0]);
        return { rows: [] };
      }
      return { rows: [] }; // SELECT state (nothing to restore), events
    },
    async end() {}
  };
}

test('a slow early save never lands on top of a newer one', async () => {
  // First write is slow, every later one instant
  const pool = latencyPool([80]);
  await persistence.init({ pool });
  const game = sampleGame('G4');
  gameSessions.set('G4', game);

  game.playerPoints.p1 = 1;
  const first = persistence.saveGame('G4');
  game.playerPoints.p1 = 2;
  const second = persistence.saveGame('G4');
  await Promise.all([first, second]);

  assert.equal(pool.rows.get('G4').game.playerPoints.p1, 2, 'the newest state wins');
  await persistence.close();
});

test('a burst of saves coalesces and the last state is what lands', async () => {
  const pool = latencyPool([30, 30]);
  await persistence.init({ pool });
  const game = sampleGame('G5');
  gameSessions.set('G5', game);

  const saves = [];
  for (let i = 1; i <= 6; i++) {
    game.playerPoints.p1 = i;
    saves.push(persistence.saveGame('G5'));
  }
  await Promise.all(saves);

  assert.equal(pool.writes.length, 2, 'six saves, two writes: the first, then the latest');
  assert.equal(pool.rows.get('G5').game.playerPoints.p1, 6);
  await persistence.close();
});

test('a delete waits for an in-flight save, so the game cannot come back', async () => {
  const pool = latencyPool([60]);
  await persistence.init({ pool });
  gameSessions.set('G6', sampleGame('G6'));

  const save = persistence.saveGame('G6');
  persistence.saveGame('G6'); // queued follow-up
  gameSessions.delete('G6'); // callers drop memory first (routes.js)
  await persistence.deleteGame('G6');
  await save;

  assert.equal(pool.rows.has('G6'), false, 'no snapshot row after the delete');
  assert.equal(pool.writes.length, 1, 'the queued follow-up skipped the deleted game');
  await persistence.close();
});

// ---- the shutdown flush ------------------------------------------------------
//
// close() is what SIGTERM runs (index.js). A stand-in pool that records the
// order things finish in, with event inserts as slow as the test says.

function shutdownPool({ snapshotMs = 0, eventMs = 0 } = {}) {
  const order = [];
  return {
    order,
    async query(sql, params) {
      if (sql.includes('information_schema')) {
        return { rows: [{ table_name: 'games' }, { table_name: 'events' }] };
      }
      if (sql.includes('INSERT INTO games')) {
        await sleep(snapshotMs);
        order.push(`snapshot ${params[0]}`);
      } else if (sql.includes('INSERT INTO events')) {
        await sleep(eventMs);
        order.push(`event ${params[1]}`);
      }
      return { rows: [] };
    },
    async end() {
      order.push('end');
    }
  };
}

test('shutdown waits for event-log writes still in flight', async () => {
  const pool = shutdownPool({ eventMs: 40 });
  await persistence.init({ pool });

  // Fire-and-forget, as every caller does: nobody awaits these
  persistence.logEvent('G7', 'challengeResolved', { winnerPlayerId: 'p1' });
  persistence.logEvent('G7', 'gameFinished', {});
  await persistence.close();

  assert.deepEqual(pool.order, ['event challengeResolved', 'event gameFinished', 'end'],
    'both events landed before the pool was closed');
});

test('shutdown flushes snapshots and events together, whichever is slower', async () => {
  for (const [snapshotMs, eventMs] of [[60, 10], [10, 60]]) {
    const pool = shutdownPool({ snapshotMs, eventMs });
    await persistence.init({ pool });
    gameSessions.set('G8', sampleGame('G8'));

    persistence.saveGame('G8');
    persistence.logEvent('G8', 'confirmWinner', {});
    await persistence.close();

    assert.equal(pool.order.length, 3);
    assert.deepEqual([...pool.order].sort(), ['end', 'event confirmWinner', 'snapshot G8']);
    assert.equal(pool.order[2], 'end', 'the pool closes last');
  }
});

test('an event-log write that fails does not hold up or break the shutdown', async () => {
  const pool = shutdownPool();
  const query = pool.query;
  pool.query = async (sql, params) => {
    if (sql.includes('INSERT INTO events') && params[1] === 'doomed') {
      await sleep(20);
      throw new Error('connection reset');
    }
    return query(sql, params);
  };
  await persistence.init({ pool });

  persistence.logEvent('G9', 'doomed', {});
  persistence.logEvent('G9', 'fine', {});
  await persistence.close(); // must not reject

  assert.deepEqual(pool.order, ['event fine', 'end']);
});

test('with no database configured, persistence is inert', async () => {
  const on = await persistence.init({ databaseUrl: null });
  assert.equal(on, false);
  assert.equal(persistence.isEnabled(), false);
  // Writes are harmless no-ops
  await persistence.saveGame('NOPE');
  await persistence.logEvent('NOPE', 'x', {});
});
