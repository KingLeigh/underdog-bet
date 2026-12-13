import React from 'react'

// The marquee: the Challenge's name on a tilted title card, with its
// Category and Bounty as the quiet line inside it. It sits right over the
// fight (the fighter cards, the pot, the bout) on every phone screen whose
// headline is a call rather than the name: a Player's betting screens, the
// Challenge in progress, and the Host's "Next Challenge" (chosen from
// mock-ups 2026-12-12; before that the name was a quiet line under the
// call, which read as the call's subtitle).
//
// The Bounty here is context, not news: the same prize most of the night,
// so it is one gold number in the quiet line (the result screen is where a
// Bounty is loud).
function ChallengePlate({ name, category, bounty = null }) {
  const title = name || category || 'Who Wins?'
  const kind = name && category ? category : null
  return (
    <div className="challenge-plate">
      <span className="plate-name">{title}</span>
      {(kind || bounty) && (
        <span className="plate-meta">
          {kind}
          {kind && bounty ? ' · ' : ''}
          {bounty ? <><b>{bounty}</b> Bounty</> : null}
        </span>
      )}
    </div>
  )
}

export default ChallengePlate
