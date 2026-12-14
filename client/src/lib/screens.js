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
// count: who sees the "Challenge X of Y" strip over the headline
//   'all'   — everyone
//   'staff' — the TV and the Host only. During a Challenge a Player has a
//             pick or a raise to make and no use for the count; the room
//             reads it off the TV, and the Host paces the night by it
//   'none'  — nobody (the screen has its own strip, or none)
//
// Most screens get the leaderboard from the frame, under the stage
// (GameBoard). Result and Podium place it themselves, inside the stage,
// but ask this table whether to.
export const SCREENS = {
  'Lobby':          { standings: 'none',  count: 'none' },
  'Next Challenge': { standings: 'all',   count: 'all' },
  'Drum Roll':      { standings: 'none',  count: 'all' },   // the podium is next: let it land
  'Verses':         { standings: 'all',   count: 'staff' },
  'Pick':           { standings: 'all',   count: 'staff' }, // Dynamic: pick a winner
  'Raise':          { standings: 'phone', count: 'staff' }, // Dynamic: the pot fills the TV
  'Betting':        { standings: 'all',   count: 'staff' }, // Classic
  'Playing':        { standings: 'none',  count: 'staff' }, // the fight is the only thing on
  'Result':         { standings: 'phone', count: 'none' },
  'Last Result':    { standings: 'none',  count: 'none' },  // who won the night is the podium's to reveal
  'Podium':         { standings: 'phone', count: 'none' }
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

// Whether this screen shows the "Challenge X of Y" strip to this viewer
export function showsCount(name, tv, host) {
  const rule = (SCREENS[name] || {}).count
  return rule === 'all' || (rule === 'staff' && (tv || host))
}
