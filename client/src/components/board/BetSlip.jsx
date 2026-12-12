import React from 'react'

// A Player's bet as a ticket: what they have in and on whom, what it wins
// and at what price. It is game state, not a status line, so it is a
// thing on the screen with its own edges; in Dynamic the raise button
// lives inside it (`children`), because raising is something you do to
// this bet, and `foot` says what is left to raise with. In Classic the
// slip starts life as the form (ChipBetForm): chips and the BET button
// inside, the limits at its foot.
function BetSlip({ stake, side, toWin, price, foot = null, children = null, className = '' }) {
  return (
    <div className={`bet-slip ${className}`}>
      <div className="bet-slip-cols">
        <div className="bet-slip-col">
          <span className="bet-slip-label">Your Bet</span>
          {/* Keyed by value: a landed raise replays the pop */}
          <span className="bet-slip-num stake-tick" key={stake}>{stake}</span>
          <span className="bet-slip-what">on {side}</span>
        </div>
        <span className="bet-slip-arrow" aria-hidden="true">▸</span>
        <div className="bet-slip-col">
          <span className="bet-slip-label">To Win</span>
          <span className="bet-slip-num win">{toWin}</span>
          <span className="bet-slip-what">at {price}×</span>
        </div>
      </div>
      {children}
      {foot ? <div className="bet-slip-foot">{foot}</div> : null}
    </div>
  )
}

export default BetSlip
