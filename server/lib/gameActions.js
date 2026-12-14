// Game rules: processing of gameAction events (start, Challenges, Skillsets).
//
// Every action mutates (or replaces) the game object; the caller then sends
// the whole game to everyone in it. The current challenge lives inside the
// game as `game.challenge` — null between challenges, otherwise:
//   { id, number, category, challenge, options, contestants, odds, phase,
//     bets: { playerId: { choice, points } }, bounty, betsLockAt,
//     raisingOpenedAt, result }
// `phase` is the challenge's place in its mode's flow (lib/flow.js):
//   'verses'   — the matchup on show while the host introduces it; no bets
//   'betting'  — fixed mode: the host opened betting (openBetting)
//   'ante'     — dynamic mode: openBetting entered the blind ante instead;
//                every bet is the forced Free Bet, contestants are
//                auto-anted on themselves, and the tote stays dark
//   'raising'  — dynamic mode: every player has anted (or the ante deadline
//                settled the stragglers); the tote is open, bets are
//                raise-only on the side already taken
//   'locking'  — lockBets started the countdown; bets close at betsLockAt
//                (clock-derived: no server timer to rehydrate on restart)
//   'resolved' — the host confirmed a winner; `result` is set and stays on
//                screen until dismissResult
// Which actions are legal in which phase is the ACTIONS table in
// lib/flow.js, enforced once at the top of processGameAction.
// `bounty` is what the winner would collect right now (kept current as bets
// arrive, so clients never redo the math). Clients render this state as-is;
// bet secrecy (picks, contestants' amounts) is presentation.

const { playerRegistry, gameSessions } = require('./store');
const persistence = require('./persistence');
const characters = require('./characters');
const { actionAllowed } = require('./flow');
const ledger = require('./ledger');
const pool = require('./pool');

function newChallenge(game, fields) {
  const challenge = {
    id: Date.now(), seed: null, ...fields, phase: 'verses', bets: {},
    escrow: {}, bounty: 0, betsLockAt: null, anteLockAt: null,
    raisingOpenedAt: null, result: null
  };
  challenge.bounty = calculateBountyAmount(game, challenge) || 0;
  return challenge;
}

// Dynamic (pari-mutuel) mode: one pot, prices from the crowd's money
function isDynamic(game) {
  return game.bettingMode === 'dynamic';
}

// Dynamic clocks (timings settled 2026-12-11): picking gets 60 seconds
// or everyone-in; raising opens on a 30-second clock that each raise
// extends to at least 15 quiet seconds (chasing the timer at 10 felt too
// tight); the host's CLOSE BETTING clamps whatever remains to 10.
// Everyone-in does not open raising on the spot (changed 2026-12-12): the
// last pick pulls the pick clock in to a 10-second notice, so the whole
// room sees "Raising begins in 10s" and nobody is caught mid-sip. The
// environment may shorten the notice — that is for the integration suite,
// which cannot sit through ten real seconds per Challenge.
const PICK_CLOCK_MS = 60000;
const RAISE_NOTICE_MS = Number(process.env.RAISE_NOTICE_MS) || 10000;
const RAISE_MIN_MS = 30000;
const RAISE_QUIET_MS = 15000;
// (The environment may shorten the Host's close too, for the same suite.)
const HOST_CLOSE_MS = Number(process.env.HOST_CLOSE_MS) || 10000;

// Dynamic: the market reveals — raising opens on its clock. Nothing fires
// server-side when it passes: the deadline gates placeBet at action time
// and every client derives "locked" from it, exactly as fixed mode's lock.
// raisingOpenedAt stamps the reveal itself: every screen plays the opening
// beat off it (the pot shows the seed alone, then the Picks land as the
// first batch), together, and a reload mid-raise does not replay it.
function openRaising(game, challenge) {
  const now = Date.now();
  challenge.phase = 'raising';
  challenge.raisingOpenedAt = now;
  challenge.betsLockAt = now + RAISE_MIN_MS;
  console.log(`Game ${game.id}: raising open on challenge ${challenge.number}, closes ${new Date(challenge.betsLockAt).toISOString()}`);
}

// Dynamic: every player has a bet in — the blind ante is complete. No
// player action flips the phase: the last pick only pulls the pick clock
// in to the 10-second notice (never out), and the clock opens raising as
// it always does (the server timer, or the lazy settlement below).
function maybeAdvanceAnte(io, game) {
  const challenge = game.challenge;
  if (challenge.phase !== 'ante') return;
  if (!game.players.every(pid => challenge.bets[pid])) return;
  const noticeAt = Date.now() + RAISE_NOTICE_MS;
  if (!challenge.anteLockAt || challenge.anteLockAt > noticeAt) {
    challenge.anteLockAt = noticeAt;
    armAnteTimer(io, game);
  }
}

// The side unattended money goes on: the Favorite by the odds the
// Challenge opened on (the first side when they are even)
function favoriteOf(challenge) {
  const odds = challenge.odds || [1, 1];
  return odds[0] <= odds[1] ? 0 : 1;
}

// Classic: the least and the most a Player may bet. The Free Bet is the
// floor (it was dealt to be played), the balance and any Max Bet the
// ceiling; a Player who cannot cover the Free Bet, or a Max Bet set under
// it, bets what they can. A ceiling of 0 means no Bet is possible.
function classicBetRange(game, playerID) {
  const balance = game.playerPoints[playerID] || 0;
  const ceiling = game.maxBet !== null && game.maxBet !== undefined
    ? Math.min(balance, game.maxBet)
    : balance;
  return { floor: Math.max(1, Math.min(game.freeBet || 0, ceiling)), ceiling };
}

// Classic: when betting closes with Players still out, their Free Bet goes
// on the Favorite, exactly as Dynamic's pick clock does it (decided
// 2026-12-13; until then a Player who did nothing simply kept the Free
// Bet, which paid +10 a Challenge for sitting out). A contestant can only
// back themselves, so that is where theirs goes. In a game with no Free
// Bet there is nothing to place, and sitting out stays possible.
// Returns whether anything was placed. Idempotent, and guarded like
// settleExpiredAnte: it is the clock catching up, run by the lock timer
// below and, as the backstop for a lost timer, at the top of
// processGameAction.
function settleClosedBetting(game) {
  const challenge = game.challenge;
  if (isDynamic(game) || !challenge || challenge.phase !== 'locking') return false;
  if (!challenge.betsLockAt || Date.now() < challenge.betsLockAt) return false;
  const freeBet = game.freeBet || 0;
  if (freeBet <= 0) return false;
  const favorite = favoriteOf(challenge);
  let placed = false;
  for (const pid of game.players) {
    if (challenge.bets[pid]) continue;
    const { floor, ceiling } = classicBetRange(game, pid);
    if (ceiling <= 0) continue;
    const own = challenge.contestants.indexOf(pid);
    challenge.bets[pid] = { choice: own >= 0 ? own : favorite, points: floor };
    placed = true;
  }
  if (placed) {
    challenge.bounty = calculateBountyAmount(game, challenge) || 0;
    console.log(`Game ${game.id}: betting closed on challenge ${challenge.number} - stragglers put on the Favorite`);
  }
  return placed;
}

// Classic's lock clock: armed when the Host closes betting, and re-armed
// at boot for a restored game caught mid-countdown. Everything said of
// the ante timer below holds here: it settles and broadcasts itself, a
// stale firing is a no-op, and it never holds the process open.
const lockTimers = new Map(); // gameId -> timeout handle
function armLockTimer(io, game) {
  const challenge = game.challenge;
  if (isDynamic(game) || !challenge || challenge.phase !== 'locking' || !challenge.betsLockAt) return;
  clearTimeout(lockTimers.get(game.id));
  const t = setTimeout(() => {
    lockTimers.delete(game.id);
    try {
      const live = gameSessions.get(game.id);
      if (live && settleClosedBetting(live)) {
        io.to(live.id).emit('gameStateUpdate', live);
        persistence.saveGame(live.id);
      }
    } catch (err) {
      console.error(`Game ${game.id}: lock clock threw -`, err);
    }
  }, Math.max(0, challenge.betsLockAt - Date.now()) + 150);
  if (t.unref) t.unref();
  lockTimers.set(game.id, t);
}

// Dynamic: when the ante deadline passes, stragglers are settled and the
// market reveals. The server owns this clock (armAnteTimer below, decided
// 2026-12-09 — clients' countdowns are cosmetic, as in any quiz app); the
// lazy path here is the backstop for a lost timer: it runs at the top of
// processGameAction, before the ACTIONS gate, so the first action to arrive
// after expiry (allowed or refused, a raise tap or the host's lock) lands on
// a settled market. Stragglers are auto-anted on the opening-line Favorite
// (decided 2026-12-09, was a random side — unattended money belongs on the
// "right side" of the fence; contestants were anted on themselves when the
// ante opened — the Points were dealt this Challenge, and sitting out by
// not tapping is the leader loophole the ante exists to close), and the
// phase flips to raising.
function settleExpiredAnte(game) {
  const challenge = game.challenge;
  if (!isDynamic(game) || !challenge || challenge.phase !== 'ante') return;
  if (!challenge.anteLockAt || Date.now() < challenge.anteLockAt) return;
  const freeBet = game.freeBet || 0;
  const favorite = favoriteOf(challenge);
  for (const pid of game.players) {
    if (!challenge.bets[pid]) {
      challenge.bets[pid] = { choice: favorite, points: freeBet };
    }
  }
  openRaising(game, challenge);
}

// The server's ante clock: armed when openBetting sets the deadline, and
// re-armed at boot for any restored game caught mid-countdown. When it
// fires it settles and broadcasts itself — no tap needed, which is what
// killed the REVEAL THE MARKET button. settleExpiredAnte's own guards
// (mode, phase, a live unexpired deadline) make a stale timer a no-op:
// cancelled challenges, naturally-completed antes and re-presses are all
// safe. Timers are unref'd so they never hold a shutting-down process
// (or the test runner) open; a timer lost to a restart is covered by the
// lazy settlement above.
const anteTimers = new Map(); // gameId -> timeout handle
function armAnteTimer(io, game) {
  const challenge = game.challenge;
  if (!isDynamic(game) || !challenge || challenge.phase !== 'ante' || !challenge.anteLockAt) return;
  clearTimeout(anteTimers.get(game.id));
  // +150ms: fire just past the deadline so settle's own clock check passes
  const t = setTimeout(() => {
    anteTimers.delete(game.id);
    // Speak only when this firing is what opened the market: if everyone
    // was already in, the room heard about it then (a second, identical
    // broadcast a minute later is noise). Guarded like a socket handler —
    // a throw in a timer would exit the process.
    try {
      const live = gameSessions.get(game.id);
      if (!live || !live.challenge || live.challenge.phase !== 'ante') return;
      settleExpiredAnte(live);
      if (live.challenge.phase === 'raising') {
        io.to(live.id).emit('gameStateUpdate', live);
        persistence.saveGame(live.id);
      }
    } catch (err) {
      console.error(`Game ${game.id}: pick clock threw -`, err);
    }
  }, Math.max(0, challenge.anteLockAt - Date.now()) + 150);
  if (t.unref) t.unref();
  anteTimers.set(game.id, t);
}

// Off the roster and the standings: everything a seat at the table holds.
// The name stays, so whoever leaves can still be told apart from a stranger.
function leaveRoster(game, playerId) {
  game.players = game.players.filter(id => id !== playerId);
  delete game.playerPoints[playerId];
  delete game.playerSkillsets[playerId];
  if (game.playerCharacters) delete game.playerCharacters[playerId];
  if (game.challengesPlayed) delete game.challengesPlayed[playerId];
}

// Remove a player from a game entirely (host kick, or dropped at game start
// for not saving a Skillset). Notifies the removed player and detaches
// them from the game so a later join with the same name starts fresh.
function removePlayerFromGame(io, game, playerId, reason) {
  leaveRoster(game, playerId);
  delete game.playerNames[playerId];

  if (game.challenge) {
    // Any stake they had in flight comes back before the balance leaves
    // with them (a no-op in fixed mode, which never escrows)
    ledger.refundEscrow(game, game.challenge, playerId);
    delete game.challenge.bets[playerId];
  }

  const playerData = playerRegistry.get(playerId);
  if (playerData) {
    if (playerData.socketID) {
      io.to(playerData.socketID).emit('removedFromGame', { gameId: game.id, reason });
      io.in(playerData.socketID).socketsLeave(game.id);
    }
    playerData.gameId = null;
  }
}

// Turn a playing Host into a Host-only emcee: off the roster and the
// standings, name and seat at the controls kept. Exactly the state
// createGame builds for hostPlays: false.
function benchHost(game) {
  leaveRoster(game, game.host);
}

// Recompute whether every (remaining) player has saved a Skillset
function recomputeSkillsetsComplete(game) {
  game.skillsetsComplete = game.players.length > 0 &&
    game.players.every(pid => game.playerSkillsets[pid]);
}

// Bounty calculation
function calculateBountyAmount(game, challenge) {
  // Dynamic: not configurable — the Bounty is always flat and always the
  // total House seed (House Bet × Players), known before any bet lands
  if (isDynamic(game)) {
    return (game.houseBet || 0) * (game.players || []).length;
  }

  const bountyConfig = game.bounty || 'None';

  if (bountyConfig === 'None') {
    return null;
  }

  if (bountyConfig === 'Fixed') {
    return game.bountyAmount || 0;
  }

  // For Min/Max/Average, we need to look at all bets placed on the challenge
  const allBets = Object.values(challenge.bets).map(bet => bet.points);

  if (allBets.length === 0) {
    return 0;
  }

  switch (bountyConfig) {
    // No longer offered at Setup (2026-12-11): kept for games saved with it
    case 'Min':
      return Math.min(...allBets);
    case 'Max':
      return Math.max(...allBets);
    case 'Average':
      return Math.floor(allBets.reduce((sum, bet) => sum + bet, 0) / allBets.length);
    default:
      return null;
  }
}

const round2 = x => Math.round(x * 100) / 100;

// The Underdog's odds for a scheduled Challenge. Classic: the Host's choice
// when sent (0.5 steps, 1x-10x), else derived from the Skill gap (1 + 0.5
// per Skill, capped at 4x). Dynamic: the opening line IS the Skills ratio,
// lowSkill / highSkill (decided 2026-12-09) — any 2dp value from 1x to 10x,
// so #3 v #4 opens at 1.33, not on a Classic half-step. Unsent or junk
// falls back to the ratio off the schedule.
function openingDogOdds(game, m, requested) {
  const inRange = Number.isFinite(requested) && requested >= 1 && requested <= 10;
  if (isDynamic(game)) {
    if (inRange) return round2(requested);
    const ratio = m.lowSkill / Math.max(1, m.highSkill);
    return Number.isFinite(ratio) ? Math.min(10, Math.max(1, round2(ratio))) : 2;
  }
  if (inRange && Number.isInteger(requested * 2)) return requested;
  return Math.min(4, 1 + 0.5 * Math.max(1, Number.isFinite(m.gap) ? m.gap : 1));
}

// No night runs this long; the bound only stops a hand-built request from
// parking an enormous schedule in memory.
const MAX_SCHEDULE = 500;

// Why a schedule can't be saved into the game, or null. The Matchmaker is a
// live screen of the Host's game, so it redraws its schedule the moment the
// ready Players change; this is the backstop for the instant in between.
// payload.scheduleFor is the ready roster the schedule was drawn up for: if
// someone saved a Skillset (or was removed) since, the schedule would leave
// a ready player out, so it is refused rather than recorded as covering
// everyone.
function scheduleProblem(game, payload) {
  if (game.status !== 'waiting') {
    return 'The game has already started, so its schedule can no longer change';
  }
  const list = payload && Array.isArray(payload.schedule) ? payload.schedule : null;
  if (!list || list.length === 0) {
    return 'The schedule is empty';
  }
  if (list.length > MAX_SCHEDULE) {
    return `A schedule can hold at most ${MAX_SCHEDULE} Challenges`;
  }
  const ready = game.players.filter(pid => game.playerSkillsets[pid]).sort();
  const builtFor = Array.isArray(payload.scheduleFor) ? [...payload.scheduleFor].sort() : [];
  if (builtFor.length !== ready.length || builtFor.some((pid, i) => pid !== ready[i])) {
    return 'The ready Players changed since this schedule was drawn up';
  }
  const readySet = new Set(ready);
  const valid = list.every(m => m &&
    readySet.has(m.highId) && readySet.has(m.lowId) && m.highId !== m.lowId &&
    (game.categories || []).includes(m.category));
  if (!valid) {
    return 'Every Challenge must pair two ready Players in a game Category';
  }
  // The Skills on each Challenge must be today's: a Player who changed their
  // Skillset since may no longer be the Favorite
  const current = list.every(m =>
    game.playerSkillsets[m.highId][m.category] === m.highSkill &&
    game.playerSkillsets[m.lowId][m.category] === m.lowSkill &&
    m.highSkill < m.lowSkill);
  if (!current) {
    return 'A Skillset changed since this schedule was drawn up';
  }
  const inPlay = new Set(list.flatMap(m => [m.highId, m.lowId]));
  if (ready.some(pid => !inPlay.has(pid))) {
    return 'Every ready Player must be in at least one Challenge';
  }
  return null;
}

// Process a gameAction and return the (possibly new) game state.
// The ACTIONS table (lib/flow.js) is enforced here, once, before any action
// runs: wrong status, wrong sender, or wrong challenge phase is a no-op by
// construction. The cases below hold only business logic.
function processGameAction(io, game, action, payload, playerID) {
  // Dynamic mode's ante deadline settles before the gate: the settle is the
  // clock catching up, not part of the incoming action (which may itself
  // still be refused — the settled state is broadcast and saved regardless)
  settleExpiredAnte(game);
  // ...and so does Classic's lock: Players still out when betting closed
  // are on the Favorite before anything else happens
  settleClosedBetting(game);
  if (!actionAllowed(game, action, playerID)) {
    return game;
  }
  switch (action) {
    case 'startGame': {
      // Every game runs from a saved Matchmaker schedule, which
      // must cover exactly the ready players. A stale schedule
      // (player removed, or newly ready since the save) blocks the start
      // until the host saves a fresh one. Starting drops any player who
      // hasn't saved a Skillset, so a half-signed-up player never blocks it.
      const ready = game.players.filter(pid => game.playerSkillsets[pid]).sort();
      if (ready.length < 2) {
        return game;
      }
      const savedFor = [...(game.scheduleFor || [])].sort();
      const inSchedule = new Set((game.schedule || []).flatMap(m => [m.highId, m.lowId]));
      const fresh = Array.isArray(game.schedule) && game.schedule.length > 0 &&
        ready.length === savedFor.length &&
        ready.every((pid, i) => pid === savedFor[i] && inSchedule.has(pid));
      if (!fresh) {
        console.log(`Game ${game.id}: start blocked - challenges missing or stale`);
        return game;
      }

      for (const pid of game.players.filter(p => !game.playerSkillsets[p])) {
        if (pid === game.host) {
          // The Host never loses their own game: a playing Host who didn't
          // save a Skillset steps back to Host only (no Points, no Bets,
          // still running the show) instead of being shown the door.
          console.log(`Game ${game.id}: Host ${game.playerNames[pid]} (${pid}) has no Skillset - continuing as Host only`);
          benchHost(game);
          continue;
        }
        console.log(`Game ${game.id}: dropping ${game.playerNames[pid]} (${pid}) at start - no Skillset saved`);
        removePlayerFromGame(io, game, pid, 'The game started without you because your Skillset wasn\'t saved');
      }
      recomputeSkillsetsComplete(game);

      return {
        ...game,
        status: 'playing',
        gameStartedAt: new Date().toISOString()
      };
    }

    case 'removePlayer': {
      // Host removes a player from a waiting game (no-shows, typo ghosts).
      // The host cannot remove themselves.
      const targetId = payload && payload.playerId;
      if (!targetId || targetId === game.host || !game.players.includes(targetId)) {
        return game;
      }

      console.log(`Game ${game.id}: host removed ${game.playerNames[targetId]} (${targetId})`);
      removePlayerFromGame(io, game, targetId, 'You were removed from the game by the Host');
      recomputeSkillsetsComplete(game);
      return game;
    }

    case 'placeBet': {
      // A player bets on the live challenge (the phase gate already keeps
      // this to the mode's betting phases)
      const challenge = game.challenge;
      const { choice, points, challengeId, raise } = payload || {};
      // A tap belongs to the Challenge it was made on. A phone that was
      // offline replays its buffered tap when it reconnects; by then the
      // show may have moved on, and a Bet meant for the last Challenge
      // must not land on this one. (Optional: scripts may omit it.)
      if (challengeId !== undefined && challengeId !== challenge.id) {
        return game;
      }
      // Whole points only: the betting chips never make a fraction
      if (!(choice === 0 || choice === 1) || !Number.isInteger(points)) {
        return game;
      }
      // No bets once the lock deadline has passed
      if (challenge.betsLockAt && Date.now() >= challenge.betsLockAt) {
        return game;
      }
      // A contestant may only bet on themselves
      if (challenge.contestants.includes(playerID) && challenge.contestants[choice] !== playerID) {
        return game;
      }

      if (isDynamic(game)) {
        const balance = game.playerPoints[playerID];
        // Only players hold Points (shuts out a non-playing emcee host)
        if (balance === undefined) {
          return game;
        }
        const existing = challenge.bets[playerID];
        if (challenge.phase === 'ante') {
          // The blind ante: exactly the Free Bet, exactly once. The deal
          // precedes the ante, so it always fits the balance.
          if (existing || points !== (game.freeBet || 0)) {
            return game;
          }
          challenge.bets[playerID] = { choice, points };
          maybeAdvanceAnte(io, game);
        } else {
          // Raising: one-press Free Bet increments, on the side already
          // taken, forever. Every raise is exactly one Free Bet (the ante
          // and the raise are the same button), except the last: a Player
          // with less than a Free Bet left may raise exactly what is left,
          // so nobody is stuck holding 9 Points they cannot play (decided
          // 2026-12-12; before that a sub-ante remainder was unstakeable,
          // which kept every stake on the Free Bet lattice). The only
          // other size rule is solvency — the cumulative stake can never
          // exceed the balance (stakes stay in balances until resolution;
          // no Max Bet in this mode, the market self-caps).
          if (!existing || choice !== existing.choice) {
            return game;
          }
          // The pick and the raise are the same message, so the phone says
          // which it meant. A pick (raise: false) that arrives after the
          // pick clock has already put this Player on the Favorite is late,
          // not a raise, and must not double their stake on the buzzer.
          if (raise === false) {
            return game;
          }
          const step = Math.min(game.freeBet || 0, balance - existing.points);
          if (step <= 0 || points !== step) {
            return game;
          }
          existing.points += points;
          // A landed raise buys quiet time: the close moves out to at
          // least 15 seconds from now (never closer — and never during
          // the host's 10-second 'locking' countdown, which is final)
          if (challenge.phase === 'raising') {
            challenge.betsLockAt = Math.max(challenge.betsLockAt || 0, Date.now() + RAISE_QUIET_MS);
          }
        }
        return game;
      }

      // Classic: one Bet per Challenge, and it stands. (Setup has always
      // said "Players can only bet once", and the phone takes the form
      // away once a Bet is in; until 2026-12-13 the server would still
      // have replaced it, side and all.)
      if (challenge.bets[playerID]) {
        return game;
      }
      // Never under the Free Bet (the form opens on it and never goes
      // below), never over the balance or the Max Bet. A non-playing
      // emcee host has no balance, so no Bet fits.
      const { floor, ceiling } = classicBetRange(game, playerID);
      if (points < floor || points > ceiling) {
        return game;
      }
      challenge.bets[playerID] = { choice, points };
      challenge.bounty = calculateBountyAmount(game, challenge) || 0;
      // Everyone is in: there is nothing left to wait for, so betting
      // closes on the spot and the stage goes to the Challenge (the Host
      // used to have to press the button, then sit through ten seconds
      // nobody could use). If the Host's countdown is already running,
      // the last Bet ends it early.
      if (game.players.every(pid => challenge.bets[pid])) {
        challenge.phase = 'locking';
        challenge.betsLockAt = Date.now();
        console.log(`Game ${game.id}: everyone has bet on challenge ${challenge.number} - betting closed`);
      }
      return game;
    }

    case 'finishGame': {
      // Host ends the night once the schedule has played out: the Winner
      // screen replaces the board for everyone.
      // Only once the whole schedule is played or skipped
      if (!Array.isArray(game.schedule) || game.schedule.length === 0 ||
          game.schedule.some(x => !x.played && !x.skipped)) {
        return game;
      }
      // Leaderboard order, as the client orders it (client/src/lib/standings.js):
      // points, then challenges won, bets won, total bet
      const keyOf = (pid) => {
        const s = (game.stats && game.stats[pid]) || {};
        return [game.playerPoints[pid] || 0, s.challengeWins || 0, s.betWins || 0, s.totalBet || 0];
      };
      const standings = [...game.players]
        .sort((a, b) => {
          const ka = keyOf(a), kb = keyOf(b);
          const i = ka.findIndex((v, j) => v !== kb[j]);
          return i < 0 ? 0 : kb[i] - ka[i];
        })
        .map(pid => ({ playerId: pid, name: game.playerNames[pid], points: game.playerPoints[pid] || 0 }));
      persistence.logEvent(game.id, 'gameFinished', { standings, stats: game.stats || {} });
      console.log(`Game ${game.id}: finished - winner ${standings[0] ? standings[0].name : 'nobody'}`);
      return {
        ...game,
        status: 'finished',
        finishedAt: new Date().toISOString()
      };
    }

    case 'saveSchedule': {
      // Persist a matchmaker schedule into the game (host, lobby only).
      // scheduleFor records which ready players the schedule covers, so a
      // later roster change makes it stale and re-blocks the start.
      const problem = scheduleProblem(game, payload);
      if (problem) {
        console.error(`Game ${game.id}: saveSchedule rejected - ${problem}`);
        return game;
      }
      const list = payload.schedule;
      const ready = game.players.filter(pid => game.playerSkillsets[pid]);
      game.schedule = list.map((m, i) => ({
        number: i + 1,
        category: m.category,
        // Optional host-typed challenge name, shown as the challenge title
        name: typeof m.name === 'string' ? m.name.trim().slice(0, 80) : '',
        highId: m.highId,
        lowId: m.lowId,
        highSkill: m.highSkill,
        lowSkill: m.lowSkill,
        // Derived, never taken from the sender: scheduleProblem has already
        // checked both Skills against the saved Skillsets, and a junk gap
        // here became NaN odds, a NaN seed and null balances
        gap: m.lowSkill - m.highSkill,
        played: false,
        skipped: false
      }));
      game.scheduleFor = [...ready].sort();
      console.log(`Game ${game.id}: ${game.schedule.length} challenges saved`);
      return game;
    }

    case 'startChallenge': {
      // Host starts a scheduled challenge as a challenge: by its number when
      // given (the host can run any unresolved challenge, in any order), else
      // the earliest unresolved one. Favorite is pegged at 1x; underdog
      // odds are the host's choice or derived from the Skill gap.
      const list = game.schedule || [];
      const unresolved = list.filter(x => !x.played && !x.skipped);
      if (unresolved.length === 0) {
        return game;
      }
      const m = payload && payload.number
        ? unresolved.find(x => x.number === payload.number)
        : unresolved[0];
      if (!m) {
        return game;
      }
      // Defensive only — mid-game roster removal has no path today. If it
      // ever happens, refuse loudly rather than silently skipping the
      // challenge: the host should see the problem, not a rearranged show.
      // (A locked or disconnected phone never leaves the roster at all.)
      if (!game.players.includes(m.highId) || !game.players.includes(m.lowId)) {
        console.error(`Game ${game.id}: challenge ${m.number} refers to a player no longer in the game - not proposing`);
        return game;
      }
      const options = [game.playerNames[m.highId], game.playerNames[m.lowId]];
      const dogOdds = openingDogOdds(game, m, payload && payload.dogOdds);
      // The challenge opens on the VERSES screen: contestants, labels and
      // payouts on show while the host introduces them. Bets (and the
      // Free Bet) wait for openBetting. In dynamic mode the same dogOdds
      // number becomes the opening line instead of a payout: the house's
      // seed (House Bet × players) splits across the sides by it, and the
      // market takes over from there.
      game.challenge = newChallenge(game, {
        number: m.number,
        category: m.category,
        name: m.name || '',
        options,
        contestants: [m.highId, m.lowId],
        odds: [1, dogOdds],
        seed: isDynamic(game) ? pool.splitSeed((game.houseBet || 0) * game.players.length, dogOdds) : null
      });
      console.log(`Game ${game.id}: challenge ${m.number}/${list.length} proposed - "${options[0]}" vs "${options[1]}" (${m.category}, ${dogOdds}x)`);
      return game;
    }

    case 'abandonChallenge': {
      // Host declares no challenge on an unresolved challenge (prop broke,
      // contestant indisposed, room moved on): it is marked skipped and
      // nobody's points are touched. Only between challenges — a live challenge
      // is voided with cancelChallenge instead.
      const all = game.schedule || [];
      const open = all.filter(x => !x.played && !x.skipped);
      const target = payload && payload.number
        ? open.find(x => x.number === payload.number)
        : open[0];
      if (!target) {
        return game;
      }
      target.skipped = true;
      console.log(`Game ${game.id}: challenge ${target.number}/${all.length} declared no challenge`);
      return game;
    }

    case 'openBetting': {
      // Host opens betting after the VERSES screen (contestants on stage,
      // rules explained). The Free Bet is dealt to every player as betting
      // opens, once per Challenge played (see cancelChallenge for a reopen).
      // The Result screen stays pre-deal (it shows only what the Challenge
      // itself did); the credit lands with the next betting screen.
      const challenge = game.challenge;
      challenge.phase = isDynamic(game) ? 'ante' : 'betting';
      const freeBet = game.freeBet || 0;
      if (!game.freeBetPaidFor) game.freeBetPaidFor = {};
      if (freeBet > 0 && challenge.number && !game.freeBetPaidFor[challenge.number]) {
        game.freeBetPaidFor[challenge.number] = true;
        ledger.deal(game, freeBet);
        console.log(`Game ${game.id}: free bet of ${freeBet} dealt to ${game.players.length} players`);
      }
      if (isDynamic(game)) {
        // Dynamic: contestants are anted on themselves the moment the ante
        // opens — their side and amount are both forced, so the tap would
        // decide nothing, and they're busy getting ready to compete.
        for (const idx of [0, 1]) {
          const cid = challenge.contestants[idx];
          if (game.players.includes(cid)) {
            challenge.bets[cid] = { choice: idx, points: freeBet };
          }
        }
        // The pick clock starts the moment betting opens: 60 seconds, or
        // 10 from the moment everyone is in, whichever comes first. No
        // host button (LOCK PICKS retired 2026-12-11) — the server timer
        // settles stragglers onto the Favorite and reveals the market by
        // itself.
        challenge.anteLockAt = Date.now() + PICK_CLOCK_MS;
        armAnteTimer(io, game);
        maybeAdvanceAnte(io, game);
        console.log(`Game ${game.id}: ante open on challenge ${challenge.number}`);
      } else {
        console.log(`Game ${game.id}: betting open on challenge ${challenge.number}`);
      }
      return game;
    }

    case 'lockBets': {
      // Host closes betting: a 10-second countdown starts, after which no
      // further bets are accepted (enforced in placeBet by the deadline).
      // In Dynamic the raising clock is already running, so the host's
      // close only ever shortens it — never hands time back.
      const challenge = game.challenge;
      challenge.phase = 'locking';
      const closeAt = Date.now() + HOST_CLOSE_MS;
      challenge.betsLockAt = isDynamic(game) && challenge.betsLockAt
        ? Math.min(challenge.betsLockAt, closeAt)
        : closeAt;
      // Classic: the server's clock puts whoever is still out on the
      // Favorite when the ten seconds are up
      armLockTimer(io, game);
      console.log(`Game ${game.id}: bets locking at ${new Date(challenge.betsLockAt).toISOString()}`);
      return game;
    }

    case 'cancelChallenge': {
      // Host cancels the live challenge - no points awarded or lost, and
      // any escrowed stakes come back (fixed mode never escrows)
      const cancelled = game.challenge;
      ledger.releaseEscrow(game, cancelled);
      // A cancelled Challenge never happened, so its Free Bet goes back
      // too, and is dealt again if the Challenge reopens: still exactly
      // one Free Bet per Challenge played (decided 2026-12-11; before that
      // the deal stayed out and the reopen skipped it).
      const freeBet = game.freeBet || 0;
      if (game.freeBetPaidFor && game.freeBetPaidFor[cancelled.number]) {
        ledger.recall(game, freeBet);
        delete game.freeBetPaidFor[cancelled.number];
        console.log(`Game ${game.id}: free bet of ${freeBet} handed back`);
      }
      game.challenge = null;
      console.log(`Game ${game.id}: challenge cancelled - all bets nullified`);
      return game;
    }

    case 'confirmWinner': {
      // Host names the winner: points move, and the result joins the
      // challenge in game state (the Result screen) until the host moves on
      const challenge = game.challenge;
      if (!payload || !(payload.correctChoice === 0 || payload.correctChoice === 1)) {
        return game;
      }
      const correctChoice = payload.correctChoice;
      if (!game.challengesPlayed) game.challengesPlayed = {};

      // The challenge winner is the contestant at the correct choice index
      const winnerPlayerId = challenge.contestants[correctChoice] || null;

      // Night-long stats, shown on the standings and Winner screens
      if (!game.stats) game.stats = {};
      const statFor = (pid) => {
        if (!game.stats[pid]) {
          game.stats[pid] = { challengeWins: 0, challengeLosses: 0, betWins: 0, betLosses: 0, totalBet: 0 };
        }
        return game.stats[pid];
      };
      for (const cid of challenge.contestants) {
        if (!game.players.includes(cid)) continue;
        if (cid === winnerPlayerId) statFor(cid).challengeWins++;
        else statFor(cid).challengeLosses++;
        // Counted for competing, whether or not they had a Bet on it
        game.challengesPlayed[cid] = (game.challengesPlayed[cid] || 0) + 1;
      }

      // Dynamic mode settles against the pot: the winning side splits
      // seed + stakes pro rata, integer-exact. A winner's balance delta is
      // their gross ticket minus the stake (which never left the balance);
      // the house's own winning ticket never mints (burns) — the Challenge
      // winner's prize is the flat seed-sized Bounty instead.
      const market = isDynamic(game) ? pool.poolMath(challenge) : null;

      const results = [];
      for (const [pid, { choice, points }] of Object.entries(challenge.bets)) {
        const isContestant = challenge.contestants.includes(pid);
        statFor(pid).totalBet += points;
        // The price this bet settled at: fixed odds, or the side's final
        // tote multiplier (display only — dynamic money never touches it)
        const odds = market
          ? Math.round(market.multipliers[choice] * 100) / 100
          : challenge.odds[choice];
        const base = { playerId: pid, playerName: game.playerNames[pid] || 'Unknown Player', choice, points, odds };

        if (choice === correctChoice) {
          // Correct: stake × odds in fixed mode, the pro-rata ticket in
          // dynamic — both rounded UP (2026-12-09: winners are made whole;
          // the house eats the dust as inflation), both a pure balance delta
          statFor(pid).betWins++;
          const pointsAwarded = market
            ? market.payout(points, correctChoice) - points
            : Math.ceil(points * challenge.odds[choice]);
          ledger.payout(game, pid, pointsAwarded);
          results.push({ ...base, correct: true, pointsAwarded, pointsChange: `+${pointsAwarded}`, isWinner: isContestant });
        } else {
          // Wrong: the full stake is lost (unaffected by odds). A bet can
          // never exceed the balance, so the min only guards zero.
          statFor(pid).betLosses++;
          const loss = Math.min(points, game.playerPoints[pid] || 0);
          ledger.forfeit(game, pid, loss);
          results.push({ ...base, correct: false, pointsAwarded: 0, pointsChange: `-${loss}`, isWinner: false });
        }
      }

      // The Bounty: seed-sized in Dynamic, configured in fixed. Worked out
      // here, once, from the bets as they finally stand — the same sum that
      // keeps challenge.bounty current, so the preview is what gets paid.
      const bounty = calculateBountyAmount(game, challenge) || 0;
      if (bounty > 0 && winnerPlayerId) {
        ledger.payout(game, winnerPlayerId, bounty);
      }

      challenge.phase = 'resolved';
      challenge.result = {
        correctChoice, winnerPlayerId, results, bountyAmount: bounty,
        ...(market ? {
          multiplier: Math.round(market.multipliers[correctChoice] * 100) / 100,
          pool: { sides: market.sides, pot: market.pot }
        } : {})
      };

      // A resolved scheduled challenge is marked played, with who won it
      // (the schedule screen ticks the winner). (A cancelled challenge
      // deliberately is not: it stays startable.)
      if (challenge.number && Array.isArray(game.schedule)) {
        const played = game.schedule.find(x => x.number === challenge.number);
        if (played) {
          played.played = true;
          played.winnerId = winnerPlayerId;
        }
      }

      console.log(`Game ${game.id}: challenge resolved, winner "${challenge.options[correctChoice]}"${bounty ? ` (bounty ${bounty})` : ''}`);

      // Permanent record: the challenge, every bet and payout, the bounty
      persistence.logEvent(game.id, 'challengeResolved', {
        category: challenge.category || '',
        name: challenge.name || '',
        challengeNumber: challenge.number || null,
        contestants: challenge.contestants,
        options: challenge.options,
        odds: challenge.odds,
        winnerPlayerId,
        winningOption: challenge.options[correctChoice],
        bountyAmount: bounty,
        results,
        ...(market ? {
          bettingMode: 'dynamic',
          seed: challenge.seed,
          multiplier: challenge.result.multiplier,
          pool: challenge.result.pool
        } : {})
      });
      return game;
    }

    case 'dismissResult':
      // Host moves on from the Result screen (Next Challenge): everyone
      // leaves the result together, and the host picks the next challenge
      game.challenge = null;
      return game;

    case 'setCharacter':
      // A player swaps character; one someone else holds is refused (they
      // keep theirs)
      if (game.players.includes(playerID)) {
        characters.setCharacter(game, playerID, payload && payload.character);
      }
      return game;

    case 'saveSkillset':
      // Player submits their Skillsets (lobby only, by the ACTIONS table:
      // once the game starts, the schedule's Skills are fixed)
      if (game.players.includes(playerID) &&
          payload && payload.skillset && typeof payload.skillset === 'object') {
        // Validate skillset
        const skillCount = game.categories.length;
        const submittedSkills = Object.values(payload.skillset);

        // Check every category has a place, keyed by the game's own names
        if (submittedSkills.length !== skillCount ||
            !game.categories.every(c => Object.prototype.hasOwnProperty.call(payload.skillset, c))) {
          return game;
        }

        // Check if skills are unique and valid (1 to skillCount)
        const validSkills = new Set(Array.from({length: skillCount}, (_, i) => i + 1));
        const submittedSkillsSet = new Set(submittedSkills);

        if (submittedSkillsSet.size !== skillCount ||
            !submittedSkills.every(skill => validSkills.has(skill))) {
          return game;
        }

        // A changed Skillset changes the Skill gaps the saved schedule was
        // built on, so that schedule can no longer run the game
        const before = game.playerSkillsets[playerID];
        const changed = before && game.categories.some(c => before[c] !== payload.skillset[c]);
        if (changed && game.schedule) {
          game.schedule = null;
          game.scheduleFor = [];
          console.log(`Game ${game.id}: ${game.playerNames[playerID]} changed their Skillset - saved schedule cleared`);
        }

        // Store the skillset (only the game's own Categories)
        game.playerSkillsets[playerID] = Object.fromEntries(
          game.categories.map(c => [c, payload.skillset[c]]));

        // Check if all players have saved a Skillset
        const allPlayersReady = game.players.every(pid => game.playerSkillsets[pid]);
        if (allPlayersReady) {
          game.skillsetsComplete = true;
          console.log(`Game ${game.id}: all players have saved a Skillset`);
        }
      }
      return game;

    default:
      return game;
  }
}

module.exports = { processGameAction, scheduleProblem, armAnteTimer, armLockTimer };
