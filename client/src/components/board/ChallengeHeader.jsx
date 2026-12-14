import React from 'react'
import ChallengePlate from './ChallengePlate'

// The top of every live-Challenge screen: round strip, one headline, and
// the marquee.
//
// The headline is always a call: what whoever is looking does right now
// ("Pick Your Winner"), or the state of play when there is nothing to do
// ("Phones Down!", "Now Playing"). The Challenge's name is never the
// headline: it lives on the marquee over the fight (ChallengePlate), with
// its Category and Bounty, on every screen and every device (rule set
// 2026-12-13; before that the TV, VERSES and a Host-only seat had no call,
// so the name was their headline and those screens had no marquee).
//
// The calls, in one voice: Title Case, small words lower ("Run the Game!",
// "Bet on Yourself"), "…" for a wait, "!" only for a shout.
function ChallengeHeader({ label, challenge, call, spectator = false }) {
  const bounty = challenge.bounty > 0 ? challenge.bounty : null
  return (
    <>
      {/* Who sees the count is lib/screens.js's call (not a Player, mid-Challenge) */}
      {label && <div className="round-strip">{label}</div>}
      <div className="category-title">{call}</div>
      <ChallengePlate name={challenge.name} category={challenge.category} bounty={bounty} tv={spectator} />
    </>
  )
}

export default ChallengeHeader
