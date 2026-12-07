import React from 'react'

// The top of every live-Challenge screen: round strip, the Challenge's
// name (or its Category when it has no custom name), and the Bounty as a
// headline — money is never a badge (see CLAUDE.md, Center Stage).
// Under a Dynamic House bounty `bountyPair` carries both live prizes,
// ordered to match the fighter cards: Challenge info, not card info.
function ChallengeHeader({ label, challenge, bountyPair = null }) {
  const bounty = challenge.bounty > 0 ? challenge.bounty : null
  return (
    <>
      <div className="round-strip">{label}</div>
      <div className="category-title">{challenge.name || challenge.category || 'Who Wins?'}</div>
      {challenge.name && challenge.category ? (
        <div className="category-sub">{challenge.category}</div>
      ) : null}
      {bountyPair ? (
        <div className="bounty-banner">💰 Bounty {bountyPair[0]} / {bountyPair[1]}</div>
      ) : bounty ? (
        <div className="bounty-banner">💰 {bounty} Point Bounty</div>
      ) : null}
    </>
  )
}

export default ChallengeHeader
