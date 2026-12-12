// The game flow, as data: which phases a Challenge moves through, and which
// actions are legal in which phase. processGameAction enforces this table
// before any action-specific logic runs, so an action/phase pair not listed
// here is a no-op by construction — a new phase or mode forces a decision
// about every action, instead of inheriting whatever the old guards happened
// to allow.

// The phase sequence per betting mode. A Challenge always starts on the
// VERSES screen and ends resolved; what happens in between is the mode's.
const FLOWS = {
  fixed: ['verses', 'betting', 'locking', 'resolved'],
  dynamic: ['verses', 'ante', 'raising', 'locking', 'resolved'],
};

// Per action: the game status it needs, whether it is host-only, and the
// Challenge phases it is legal in (null = between Challenges, when
// game.challenge is null). A flat phases array applies in every betting
// mode; a { fixed, dynamic } object keys the legality by game.bettingMode.
// A key left out is not checked: setCharacter's empty row means any game
// status and any phase (the action itself checks the sender is a Player).
// A name with no row at all is refused — the table is the whole list of
// actions, so a new one has to be decided here before it can do anything.
//
// Decisions this table records on purpose:
// - confirmWinner is legal from 'verses': the host can resolve a Challenge
//   whose betting never opened (treated like an abandoned one, bets empty).
//   In dynamic it is likewise legal mid-ante and mid-raising: the market
//   resolves with whatever bets it holds.
// - 'resolved' counts as between Challenges for the host's show-advancing
//   moves: the Result screen is a scoreboard, not a lock. startChallenge
//   from it replaces the result (the host moves straight on),
//   abandonChallenge can skip a different Challenge behind it, and
//   finishGame ends the night off it (the Result screen's own button).
const ACTIONS = {
  startGame:        { status: 'waiting', host: true },
  removePlayer:     { status: 'waiting', host: true },
  saveSchedule:     { status: 'waiting', host: true },
  startChallenge:   { status: 'playing', host: true,  phases: [null, 'resolved'] },
  abandonChallenge: { status: 'playing', host: true,  phases: [null, 'resolved'] },
  finishGame:       { status: 'playing', host: true,  phases: [null, 'resolved'] },
  openBetting:      { status: 'playing', host: true,  phases: ['verses'] },
  placeBet:         { status: 'playing',              phases: { fixed: ['betting', 'locking'], dynamic: ['ante', 'raising', 'locking'] } },
  lockBets:         { status: 'playing', host: true,  phases: { fixed: ['betting'], dynamic: ['raising'] } },
  confirmWinner:    { status: 'playing', host: true,  phases: { fixed: ['verses', 'betting', 'locking'], dynamic: ['verses', 'ante', 'raising', 'locking'] } },
  cancelChallenge:  { status: 'playing', host: true,  phases: { fixed: ['verses', 'betting', 'locking'], dynamic: ['verses', 'ante', 'raising', 'locking'] } },
  dismissResult:    { status: 'playing', host: true,  phases: ['resolved'] },
  setCharacter:     {},
  saveSkillset:     { status: 'waiting' },
};

// The Challenge phase the game is in, or null between Challenges
function challengePhase(game) {
  return game.challenge ? game.challenge.phase : null;
}

// Whether the table allows this action right now. Business-logic checks
// (bet sizes, the lock deadline, schedule freshness) stay in the action.
function actionAllowed(game, action, playerID) {
  // Own rows only: 'constructor' or 'toString' must not find a spec on
  // the prototype and slip through as an action with no conditions
  const spec = Object.prototype.hasOwnProperty.call(ACTIONS, action) ? ACTIONS[action] : null;
  if (!spec) {
    return false;
  }
  if (spec.status && game.status !== spec.status) {
    return false;
  }
  if (spec.host && game.host !== playerID) {
    return false;
  }
  if (spec.phases) {
    const phases = Array.isArray(spec.phases)
      ? spec.phases
      : spec.phases[game.bettingMode || 'fixed'];
    if (!phases.includes(challengePhase(game))) {
      return false;
    }
  }
  return true;
}

module.exports = { FLOWS, ACTIONS, challengePhase, actionAllowed };
