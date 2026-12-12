// The server's clock. Every deadline in game state (the pick clock, the
// bet lock) is a server timestamp, so every countdown and every "is it
// closed yet?" must be read against the server's time, not the phone's.
// A phone 90 seconds fast used to see the pick clock already expired and
// could never pick; a Host 5 minutes slow waited 5 minutes for the
// "Who won?" form (found in the 2026-12-11 pre-launch pass).
//
// The phone asks once per connection ('timeSync', answered with the
// server's Date.now()) and keeps the difference. Half the round trip is
// taken as the one-way delay — on a living-room network that is a few
// milliseconds of error against clocks that count in seconds.

let offset = 0
const listeners = new Set()

// The time on the server, right now, as best this device knows
export function serverNow() {
  return Date.now() + offset
}

// How far this device's clock is from the server's (ms; + means behind)
export function clockOffset() {
  return offset
}

// Countdowns that were set up against the old offset re-arm on a sync
export function onClockSync(fn) {
  listeners.add(fn)
  return () => listeners.delete(fn)
}

export function setClockOffset(ms) {
  offset = ms
  for (const fn of listeners) fn()
}

// Ask the server the time. Safe to call on every (re)connection.
export function syncClock(socket) {
  if (!socket) return
  const sentAt = Date.now()
  socket.emit('timeSync', (serverTime) => {
    if (!Number.isFinite(serverTime)) return
    const now = Date.now()
    setClockOffset(Math.round(serverTime + (now - sentAt) / 2 - now))
  })
}
