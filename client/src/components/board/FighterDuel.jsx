import React from 'react'
import { useGame } from '../../contexts/GameContext'
import Character from '../Character'

// The duel: both fighter cards with the VS badge, lower odds on the left.
// The FAVORITE/UNDERDOG tags live on the cards as part of the card (pills
// are labels on things, not information of their own). `interactive` says
// whether picking a side is possible right now (a player, betting open);
// otherwise the cards render as spectator views — the VERSES screen and
// the TV both pass false. In Dynamic mode `prices` carries net profit
// multipliers into the odds slot (the opening line during the ante, the
// live batched price once raising opens — net, 1dp, the app-wide
// convention); the FAVORITE/UNDERDOG tags and the card order stay with
// the opening line either way. `opening` says the price quoted is where
// the market opens ("opens at 3×") rather than what it pays; `pools`
// carries the Points bet on each side once the market is open.
function FighterDuel({ challenge, interactive = false, selectedOption = null, myBet = null, onPick = () => {}, prices = null, opening = false, pools = null }) {
  const { playerId, playerSkillsets } = useGame()

  const options = challenge.options || []
  const odds = challenge.odds || [1, 1]
  const contestants = challenge.contestants || []
  const category = challenge.category

  // Lower odds on the left
  const sorted = [
    { name: options[0], odds: odds[0] || 1, idx: 0 },
    { name: options[1], odds: odds[1] || 1, idx: 1 }
  ].sort((a, b) => a.odds - b.odds)

  // A contestant may only bet on themselves
  const isPlayerInChallenge = contestants.includes(playerId)
  const canBetOn = (idx) => !isPlayerInChallenge || contestants[idx] === playerId

  const tagFor = (f, other) =>
    f.odds === other.odds ? 'Even' : (f.odds < other.odds ? 'Favorite' : 'Underdog')

  const skillFor = (idx) => {
    if (!category || !playerSkillsets) return null
    const pid = contestants[idx]
    return (pid && playerSkillsets[pid]?.[category]) || null
  }

  const fighter = (f, other, side) => (
    <button
      key={side}
      className={[
        'fighter', side,
        selectedOption === f.idx || (myBet && myBet.choice === f.idx) ? 'picked' : '',
        !interactive ? 'spectator' : (!canBetOn(f.idx) || myBet ? 'locked' : '')
      ].join(' ')}
      onClick={() => { if (interactive && !myBet && canBetOn(f.idx)) onPick(f.idx) }}
    >
      <span className="fighter-head">
        <span className="character"><Character pid={contestants[f.idx] || f.name} /></span>
        <span className="fighter-name">
          {f.name}
          {skillFor(f.idx) ? (
            <span className="fighter-skill" title={`Skill #${skillFor(f.idx)} in ${category}`}> #{skillFor(f.idx)}</span>
          ) : null}
        </span>
      </span>
      <span className={`fighter-tag ${f.odds === other.odds ? 'even' : (f.odds < other.odds ? 'favorite' : 'underdog')}`}>
        {tagFor(f, other)}
      </span>
      <span className="fighter-odds">
        {opening ? <span className="odds-word">opens at</span> : null}
        {prices ? prices[f.idx] : f.odds}×
        {opening ? null : <span className="odds-word">payout</span>}
      </span>
      {pools ? (
        <span className="fighter-pool"><b>{pools[f.idx]}</b> bet</span>
      ) : null}
    </button>
  )

  return (
    <div className="duel">
      {fighter(sorted[0], sorted[1], 'left')}
      <div className="vs-badge">VS</div>
      {fighter(sorted[1], sorted[0], 'right')}
    </div>
  )
}

export default FighterDuel
