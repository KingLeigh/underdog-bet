import React, { useState } from 'react'

// Additive chip betting: chips stack (5 then 10 = 15), clamped at the max
function ChipBetForm({ selectedName, currentPoints, maxBet, onSubmit }) {
  const [bet, setBet] = useState(0)

  // Players can never bet more than their balance (optionally clamped by the
  // game's maximum bet size)
  let betLimit = currentPoints
  if (maxBet !== null && maxBet !== undefined) {
    betLimit = Math.min(betLimit, maxBet)
  }

  const addChip = (value) => setBet(b => Math.min(betLimit, b + value))

  const canPlace = selectedName !== null && bet > 0 && bet <= betLimit

  const ctaLabel = selectedName === null
    ? 'PICK A SIDE'
    : bet === 0
      ? 'ADD POINTS'
      : `BET ${bet} ON ${selectedName.toUpperCase()} ★`

  return (
    <div className="chip-bet">
      <div className="chip-row">
        {[5, 10, 25, 50].map(v => (
          <button
            key={v}
            className="chip"
            disabled={bet >= betLimit}
            onClick={() => addChip(v)}
          >
            +{v}
          </button>
        ))}
        <button className="chip all" disabled={betLimit === 0} onClick={() => setBet(betLimit)}>ALL</button>
        <button className="chip clear" disabled={bet === 0} onClick={() => setBet(0)}>✕</button>
      </div>

      <button
        className="place-bet"
        disabled={!canPlace}
        onClick={() => { onSubmit(bet); setBet(0) }}
      >
        {ctaLabel}
      </button>
    </div>
  )
}

export default ChipBetForm
