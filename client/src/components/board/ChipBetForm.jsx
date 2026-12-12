import React, { useState } from 'react'
import BetSlip from './BetSlip'
import { classicToWin } from '../../lib/odds'

// Additive chip betting: chips stack (5 then 10 = 15), clamped at the max.
// selectedOdds (the picked side's payout) drives the live "to win".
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

  // The form IS the bet slip, still being filled in: the stake and what it
  // would win are the slip's own two numbers (updating as chips stack),
  // the chips and the BET button sit inside it, and placing the bet leaves
  // the same slip on screen without them.
  return (
    <BetSlip
      className="chip-bet"
      stake={bet}
      side={selectedName}
      toWin={selectedOdds && bet > 0 ? classicToWin(bet, selectedOdds) : 0}
      price={selectedOdds}
      // The player's actual room to move, not their accounting: the floor
      // is the Free Bet, the ceiling is balance (and any Max Bet cap)
      foot={<>{minBet > 0 ? <>Min <b>{minBet}</b> · </> : null}Max <b>{betLimit}</b></>}
    >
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
        <button className="chip clear" disabled={bet <= minBet} onClick={() => setBet(minBet)} aria-label="Back to the minimum">✕</button>
      </div>

      <button
        className="mega-btn"
        disabled={!canPlace}
        onClick={() => { onSubmit(bet); setBet(0) }}
      >
        {bet === 0 ? 'ADD POINTS' : `BET ${bet}`}
      </button>
    </BetSlip>
  )
}

export default ChipBetForm
