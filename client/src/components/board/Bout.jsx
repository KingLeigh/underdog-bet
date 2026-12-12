import React from 'react'
import { useGame } from '../../contexts/GameContext'
import Character from '../Character'

// The bout: the two contestants face to face, once Bets are locked and the
// Challenge is being played. Lower opening odds on the left, like every
// other pairing in the app. It says who is fighting and, on the TV, what
// each side pays — never who backed whom: a contestant who can see their
// backers can take a dive (decided 2026-12-12).
//
// `mine` rings one side in gold (the side my Points are on, or me).
// `onPick` turns the two fighters into the Host's winner buttons, with
// `picked` the one tapped. Drawn in em: the font-size follows the screen,
// so the same bout serves a phone and the TV (see .bout in GameBoard.css).
function Bout({ challenge, prices = null, tv = false, mine = null, onPick = null, picked = null }) {
  const { playerSkillsets } = useGame()

  const options = challenge.options || []
  const odds = challenge.odds || [1, 1]
  const contestants = challenge.contestants || []
  const category = challenge.category

  const sorted = [
    { name: options[0], odds: odds[0] || 1, idx: 0 },
    { name: options[1], odds: odds[1] || 1, idx: 1 }
  ].sort((a, b) => a.odds - b.odds)

  const side = (f, other, where) => {
    const pid = contestants[f.idx]
    const skill = (category && pid && playerSkillsets?.[pid]?.[category]) || null
    const role = f.odds === other.odds ? 'Even' : (f.odds < other.odds ? 'Favorite' : 'Underdog')
    const cls = [
      'bout-side', where,
      mine === f.idx ? 'mine' : '',
      picked === f.idx ? 'picked' : '',
      picked !== null && picked !== f.idx ? 'unpicked' : ''
    ].filter(Boolean).join(' ')
    const body = (
      <>
        <span className="bout-char"><Character pid={pid || f.name} /></span>
        <span className="bout-name">
          {f.name}
          {skill ? <span className="bout-rank" title={`Skill #${skill} in ${category}`}> #{skill}</span> : null}
        </span>
        {tv && (
          <span className="bout-role">
            {role}<b>{prices ? prices[f.idx] : f.odds}×</b>
          </span>
        )}
      </>
    )
    return onPick
      ? <button type="button" className={cls} aria-pressed={picked === f.idx} onClick={() => onPick(f.idx)}>{body}</button>
      : <div className={cls}>{body}</div>
  }

  return (
    <div className={`bout${tv ? ' tv' : ''}${onPick ? ' pick' : ''}`}>
      {side(sorted[0], sorted[1], 'left')}
      <div className="bout-vs" aria-hidden="true">VS</div>
      {side(sorted[1], sorted[0], 'right')}
    </div>
  )
}

export default Bout
