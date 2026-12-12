import React from 'react'
import { useGame } from '../../contexts/GameContext'
import Character from '../Character'

// Dynamic's pot, once the market is open: one bar split where the money
// is, each fighter over their end of it, the whole pot over the halfway
// mark. It takes over from the fighter cards after the picks (decided
// 2026-12-12): a card is a thing to tap, and from here on nobody picks —
// the money moving is the show. `sides` and `pot` come from the batched
// market, so the seam slides in steps and no movement can be pinned on a
// face. The number inside each end is what that side pays (`prices`, net):
// the split shows where the money is, so the Points on each side are not
// spelled out. No FAVORITE/UNDERDOG tags either — those name the opening
// line, and the market has taken over from it. `myChoice` rings the
// viewer's own side in gold, as the picked card was; the TV has no side,
// so there both fighters wear the ring.
function PotArena({ challenge, sides, pot, prices, myChoice = null, tv = false }) {
  const { playerSkillsets } = useGame()

  const options = challenge.options || []
  const odds = challenge.odds || [1, 1]
  const contestants = challenge.contestants || []
  const category = challenge.category

  // Lower odds on the left, as on the fighter cards
  const [left, right] = [0, 1]
    .map(idx => ({ idx, name: options[idx], odds: odds[idx] || 1 }))
    .sort((a, b) => a.odds - b.odds)

  const skillFor = (idx) => {
    const pid = contestants[idx]
    return (category && pid && playerSkillsets?.[pid]?.[category]) || null
  }

  // Both names sit against their outer edge, under their character: the
  // Skill rank goes on the inside of each
  const who = (f, side) => {
    const skill = skillFor(f.idx)
    const rank = skill
      ? <span className="arena-skill" title={`Skill #${skill} in ${category}`}>#{skill}</span>
      : null
    return (
      <div className={`arena-who ${side}${tv || myChoice === f.idx ? ' mine' : ''}`}>
        <span className="arena-character"><Character pid={contestants[f.idx] || f.name} /></span>
        <span className="arena-name">
          {side === 'right' ? <>{rank}{rank ? ' ' : null}{f.name}</> : <>{f.name}{rank ? ' ' : null}{rank}</>}
        </span>
      </div>
    )
  }

  const share = pot > 0 ? (100 * sides[left.idx]) / pot : 50

  return (
    <div className={`pot-arena${tv ? ' tv' : ''}`}>
      <div className="arena-heads">
        {who(left, 'left')}
        {/* Keyed by value, like the two prices below: a batch tick
            remounts the number so its bump runs — anonymous heat */}
        <span className="arena-total" key={pot} aria-label={`Pot ${pot}`}>{pot}</span>
        {who(right, 'right')}
      </div>
      <div className="arena-bar" role="img" aria-label={`${sides[left.idx]} on ${left.name}, paying ${prices[left.idx]} times; ${sides[right.idx]} on ${right.name}, paying ${prices[right.idx]} times`}>
        <i className="arena-mid" />
        <div className="arena-seg left" style={{ width: `${share}%` }}>
          <span className="arena-seg-num" key={prices[left.idx]}>{prices[left.idx]}×</span>
        </div>
        <div className="arena-seg right">
          <span className="arena-seg-num" key={prices[right.idx]}>{prices[right.idx]}×</span>
        </div>
      </div>
    </div>
  )
}

export default PotArena
