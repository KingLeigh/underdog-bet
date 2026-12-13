import React from 'react'

// Confetti is plain CSS: each piece is one <i> with its own start, speed,
// size and colour (see .confetti in GameBoard.css). The numbers come from a
// seeded generator, so the fall is worked out once and every screen in the
// room shows the same one. It falls over the night's podium, and over a
// Player's own phone when they win a Challenge.
const PIECES = (() => {
  let seed = 7
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647
  const colours = ['#fde047', '#f472b6', '#8b5cf6', '#22d3ee', '#6ee7b7', '#ffffff', '#fb7185']
  return Array.from({ length: 90 }, () => {
    const t = 4 + rnd() * 5
    return {
      '--x': `${(rnd() * 100).toFixed(1)}vw`,
      '--w': `${Math.round(10 + rnd() * 14)}px`,
      '--c': colours[Math.floor(rnd() * colours.length)],
      '--t': `${t.toFixed(2)}s`,
      '--d': `${(-rnd() * t).toFixed(2)}s`
    }
  })
})()

function Confetti() {
  return (
    <div className="confetti" aria-hidden="true">
      {PIECES.map((style, i) => <i key={i} style={style} />)}
    </div>
  )
}

export default Confetti
