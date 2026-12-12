import React, { useState } from 'react'
import { classicToWin } from '../../lib/odds'

// Additive chip betting: chips stack (5 then 10 = 15), clamped at the max.
// selectedOdds (the picked side's payout) drives the live win preview.
// The Free Bet is the implicit minimum: the form opens pre-loaded with it
// and ✕ clears back to it, never below (clamped when the balance or the
// Max Bet is smaller).
function ChipBetForm({ selectedName, selectedOdds, currentPoints, maxBet, freeBet = 0, onSubmit }) {
  // Players can never bet more than their balance (optionally clamped by the
  // game's maximum bet size)
  let betLimit = currentPoints
  if (maxBet !== null && maxBet !== undefined) {
    betLimit = Math.min(betLimit, maxBet)
  }

  const minBet = Math.min(freeBet, betLimit)
  const [bet, setBet] = useState(minBet)

  const addChip = (value) => setBet(b => Math.min(betLimit, b + value))

  const canPlace = selectedName !== null && bet > 0 && bet <= betLimit

  const ctaLabel = selectedName === null
    ? 'PICK A SIDE'
    : bet === 0
      ? `ADD POINTS TO BET ON ${selectedName.toUpperCase()}`
      : `BET ${bet} ON ${selectedName.toUpperCase()}`

  // What this bet pays if it lands, at the picked side's price — the same
  // numbers the position line shows once the bet is placed
  const winPreview = selectedName !== null && selectedOdds && bet > 0
    ? classicToWin(bet, selectedOdds)
    : null

  return (
    <div className="chip-bet">
      {/* The player's actual room to move, not their accounting: the floor
          is the Free Bet, the ceiling is balance (and any Max Bet cap) */}
      <div className="bet-budget">
        {minBet > 0 ? <>Min Bet <b>{minBet}</b> · </> : null}
        Max Bet <b>{betLimit}</b>
      </div>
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
        <button className="chip clear" disabled={bet <= minBet} onClick={() => setBet(minBet)}>✕</button>
      </div>

      <button
        className="place-bet"
        disabled={!canPlace}
        onClick={() => { onSubmit(bet); setBet(0) }}
      >
        {ctaLabel}
      </button>

      {/* Under the button it completes the sentence:
          "BET 35 ON ALICE … at 2.5×, to win 87" */}
      {winPreview !== null && (
        <div className="bet-preview">
          at {selectedOdds}×, to win <b>{winPreview}</b>
        </div>
      )}
    </div>
  )
}

export default ChipBetForm
