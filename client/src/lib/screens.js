// Every screen of a game, by name, and what the frame around it shows.
//
// The name is what the footer prints (so a screen can be pointed at: "the
// Raise screen on the TV"), and this table is the one place that says
// whether a screen carries the leaderboard. To change where the
// leaderboard appears, change a row here — not a condition in a component.
//
// standings:
//   'all'   — phones and the TV
//   'phone' — phones and laptops only (the TV cannot scroll, so a
//             leaderboard under a full stage is below its fold)
//   'none'  — nobody
//
// Most screens get the leaderboard from the frame, under the stage
// (GameBoard). Result and Podium place it themselves, inside the stage,
// but ask this table whether to.
export const SCREENS = {
  'Lobby':          { standings: 'none' },
  'Next Challenge': { standings: 'all' },
  'Drum Roll':      { standings: 'none' },  // the podium is next: let it land
  'Verses':         { standings: 'all' },
  'Pick':           { standings: 'all' },   // Dynamic: pick a winner
  'Raise':          { standings: 'phone' }, // Dynamic: the pot fills the TV
  'Betting':        { standings: 'all' },   // Classic
  'Playing':        { standings: 'none' },  // the fight is the only thing on
  'Result':         { standings: 'phone' },
  'Last Result':    { standings: 'none' },  // who won the night is the podium's to reveal
  'Podium':         { standings: 'phone' }
}

// Which screen a game state puts on the stage. `inProgress` is the client's
// own clock saying Bets have locked (GameBoard); `openCount` is how many
// Challenges are still to run.
export function screenName({ status, challenge, dynamic, inProgress, openCount }) {
  if (status === 'waiting') return 'Lobby'
  if (status === 'finished') return 'Podium'
  if (!challenge) return openCount > 0 ? 'Next Challenge' : 'Drum Roll'
  if (challenge.phase === 'verses') return 'Verses'
  if (challenge.phase === 'resolved') return openCount > 0 ? 'Result' : 'Last Result'
  if (inProgress) return 'Playing'
  if (!dynamic) return 'Betting'
  return challenge.phase === 'ante' ? 'Pick' : 'Raise'
}

// Whether this screen shows the leaderboard to this viewer
export function showsStandings(name, tv) {
  const rule = (SCREENS[name] || {}).standings
  return rule === 'all' || (rule === 'phone' && !tv)
}
