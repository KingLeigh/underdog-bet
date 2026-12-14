import React from 'react'
import { useGame } from '../../contexts/GameContext'
import Character from '../Character'

// The bout: the two contestants face to face, once Bets are locked and the
// Challenge is being played. Lower opening odds on the left, like every
// other pairing in the app. It says who is fighting and, on the TV, what
// each side pays — never who backed whom: a contestant who can see their
// backers can take a dive (decided 2026-12-12).
//
// Who is the Favorite is read off the prices the betting closed on, not
// the opening line: in Dynamic the room's money can flip the market, and
// "FAVORITE 2.3×" beside "UNDERDOG 0.8×" is simply wrong. The sides do not
// swap, though: a fighter stays where the room has seen them all along.
//
// A name is sized to fit its half of the bout (--len, see .bout-name): it
// is never cut short. The TV has the width for the Skill rank beside the
// name; a phone puts it on its own line underneath, so the name gets the
// whole half to itself.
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

  // Both names take the size the longer one needs
  const nameLen = Math.max(1, ...sorted.map(f => String(f.name || '').length))

  const side = (f, other, where) => {
    const pid = contestants[f.idx]
    const skill = (category && pid && playerSkillsets?.[pid]?.[category]) || null
    const pays = prices ? prices[f.idx] : f.odds
    const otherPays = prices ? prices[other.idx] : other.odds
    const role = pays === otherPays ? 'Even' : (pays < otherPays ? 'Favorite' : 'Underdog')
    const cls = [
      'bout-side', where,
      mine === f.idx ? 'mine' : '',
      picked === f.idx ? 'picked' : '',
      picked !== null && picked !== f.idx ? 'unpicked' : ''
    ].filter(Boolean).join(' ')
    const body = (
      <>
        <span className="bout-char"><Character pid={pid || f.name} /></span>
        <span className="bout-name" style={{ '--len': nameLen }}>
          {f.name}
          {tv && skill ? <span className="bout-rank" title={`Skill #${skill} in ${category}`}> #{skill}</span> : null}
        </span>
        {!tv && skill ? <span className="bout-rank below" title={`Skill #${skill} in ${category}`}>#{skill}</span> : null}
        {tv && (
          <span className="bout-role">
            {role}<b>{pays}×</b>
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
