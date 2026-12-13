import React from 'react'
import ChallengePlate from './ChallengePlate'

// The top of every live-Challenge screen: round strip, one headline, and
// the Challenge's name wherever the headline is not it.
//
// What the headline says depends on who is looking. A Player's phone
// passes `call` — what they do right now ("Pick Your Winner"), or the
// state when there is nothing to do ("Phones Down!") — and the
// Challenge's name moves to the marquee over the fight (ChallengePlate),
// with its Category and Bounty. The TV, the VERSES screen and a Host who
// only runs the show pass no call: for them the Challenge's name (or its
// Category, when it has no name) is the headline, because it is what the
// room is talking about, and the Category and Bounty are one quiet line
// under it.
//
// The Bounty is a gold number in a quiet line either way ("Trivia · 30"):
// it is the same prize for most of a night, so it is context, not news
// (the one deliberate exception to "money is a headline"; the result
// screen is where a Bounty is loud). With nothing else on the line it
// says what it is.
function ChallengeHeader({ label, challenge, call = null, spectator = false }) {
  const bounty = challenge.bounty > 0 ? challenge.bounty : null
  const name = challenge.name || challenge.category || 'Who Wins?'
  const category = challenge.name && challenge.category ? challenge.category : null
  if (call) {
    return (
      <>
        <div className="round-strip">{label}</div>
        <div className="category-title">{call}</div>
        <ChallengePlate name={challenge.name} category={challenge.category} bounty={bounty} />
      </>
    )
  }
  return (
    <>
      <div className="round-strip">{label}</div>
      <div className="category-title">{name}</div>
      {(category || bounty) && (
        <div className={`category-sub${spectator ? ' tv' : ''}`}>
          {category}
          {bounty ? (
            <>
              {category ? ' · ' : ''}
              <b className="sub-bounty" title={`${bounty} Point Bounty`}>{bounty}</b>
              {category ? '' : ' Point Bounty'}
            </>
          ) : null}
        </div>
      )}
    </>
  )
}

export default ChallengeHeader
