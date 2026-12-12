import React from 'react'

// The top of every live-Challenge screen: round strip, one headline, one
// quiet line.
//
// What the headline says depends on who is looking. A Player's phone
// passes `call` — what they do right now ("Pick Your Winner"), or the
// state when there is nothing to do ("Bets Are Locked") — and the
// Challenge's name steps down to the quiet line under it. The TV, the
// VERSES screen and a Host who only runs the show pass no call: for them
// the Challenge's name (or its Category, when it has no name) is the
// headline, because it is what the room is talking about.
//
// The Bounty closes the quiet line as a gold number ("Trivia · 30"): it
// is the same prize for most of a night, so it is context, not news (the
// one deliberate exception to "money is a headline"; the result screen is
// where a Bounty is loud). With nothing else on the line it says what it
// is.
function ChallengeHeader({ label, challenge, call = null, spectator = false }) {
  const bounty = challenge.bounty > 0 ? challenge.bounty : null
  const name = challenge.name || challenge.category || 'Who Wins?'
  const category = challenge.name && challenge.category ? challenge.category : null
  const words = [call ? name : null, category].filter(Boolean)
  return (
    <>
      <div className="round-strip">{label}</div>
      <div className="category-title">{call || name}</div>
      {(words.length > 0 || bounty) && (
        <div className={`category-sub${spectator ? ' tv' : ''}`}>
          {words.join(' · ')}
          {bounty ? (
            <>
              {words.length > 0 ? ' · ' : ''}
              <b className="sub-bounty" title={`${bounty} Point Bounty`}>{bounty}</b>
              {words.length === 0 ? ' Point Bounty' : ''}
            </>
          ) : null}
        </div>
      )}
    </>
  )
}

export default ChallengeHeader
