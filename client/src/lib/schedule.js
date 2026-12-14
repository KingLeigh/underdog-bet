// The schedule of Challenges, read off the game state. The lobby and the
// Matchmaker both ask the same questions of it — who is ready, does the
// saved schedule still cover them, how far through it is the night — so
// the answers live here, once. (The server asks the first two again before
// it saves a schedule or starts a game: scheduleProblem and startGame in
// server/lib/gameActions.js are the authority; this is the screen's copy.)

// The Players a schedule is built for: on the roster, Skillset saved
export function readyPlayers(game) {
  const skillsets = game?.playerSkillsets || {}
  return (game?.players || []).filter(pid => skillsets[pid])
}

// 'none'  — no schedule saved
// 'fresh' — the saved schedule covers exactly today's ready Players
// 'stale' — saved for a different ready roster (someone became ready or
//           was removed since): it can't start the game
export function scheduleStatus(game) {
  const schedule = Array.isArray(game?.schedule) ? game.schedule : []
  if (schedule.length === 0) return 'none'
  const ready = readyPlayers(game).sort()
  const savedFor = [...(game.scheduleFor || [])].sort()
  const inSchedule = new Set(schedule.flatMap(m => [m.highId, m.lowId]))
  const fresh = ready.length === savedFor.length &&
    ready.every((pid, i) => pid === savedFor[i] && inSchedule.has(pid))
  return fresh ? 'fresh' : 'stale'
}

// How far through the schedule the night is. An abandoned Challenge is
// counted apart, so a skip never reads as played.
export function scheduleProgress(schedule) {
  const list = Array.isArray(schedule) ? schedule : []
  const next = list.find(m => !m.played && !m.skipped)
  return {
    total: list.length,
    played: list.filter(m => m.played).length,
    skipped: list.filter(m => m.skipped).length,
    nextNumber: next ? next.number : null
  }
}

// Whether two schedules are the same running order: the same pairing in
// the same Category under the same name, Challenge for Challenge. (The
// server trims a name as it saves it.)
export function sameSchedule(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
  const name = (m) => (typeof m.name === 'string' ? m.name.trim() : '')
  return a.every((m, i) =>
    m.category === b[i].category &&
    m.highId === b[i].highId &&
    m.lowId === b[i].lowId &&
    name(m) === name(b[i]))
}

// "Challenge 3 of 5": where the night is, counting only what is actually
// run. An abandoned Challenge leaves the count altogether, so the number
// never skips and the total is what the room will really see (a schedule
// slot's own number stays on the Matchmaker's schedule screen). `number`
// is the Challenge on stage; between Challenges it is the next one up.
export function challengeCount(schedule, number = null) {
  const list = Array.isArray(schedule) ? schedule : []
  const run = list.filter(m => !m.skipped)
  const done = run.filter(m => m.played && m.number !== number).length
  return { n: Math.min(done + 1, run.length), of: run.length }
}
