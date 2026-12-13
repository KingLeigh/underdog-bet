import React from 'react'
import { formatCounts } from '../lib/matchmakerSafety'

// Schedule-safety meter: a verdict pip per Player count for the current
// Category configuration (see useScheduleSafety, which the setup form runs
// so the same verdicts can hold CREATE GAME back).
function ScheduleSafetyMeter({ cats, safety }) {
  if (cats.length === 0) return null

  if (cats.length === 1) {
    return (
      <div className="safety-meter">
        <div className="cg-help warn">Add at least 2 Categories to build a schedule.</div>
      </div>
    )
  }

  const { counts, verdicts, safeCounts, checking, blocked } = safety
  const summary = safeCounts.length > 0
    ? `Safe for ${formatCounts(safeCounts)} Players`
    : checking
      ? 'Checking Player counts…'
      : 'No safe Player count — add Categories or Challenges'

  return (
    <div className="safety-meter">
      <div className="cg-stepper-label">Schedule safety by Player count</div>
      <div className="safety-pips">
        {counts.map(n => (
          <span key={n} className={`pip ${verdicts[n] || 'pending'}`} title={
            verdicts[n] === 'safe' ? 'A full schedule is nearly always possible'
              : verdicts[n] === 'risky' ? 'The schedule sometimes fails with unlucky Skillsets'
                : verdicts[n] === 'unsafe' ? 'The schedule often fails — add Categories or Challenges'
                  : 'Checking…'
          }>
            {n}
          </span>
        ))}
      </div>
      <div className={`safety-summary${blocked ? ' blocked' : ''}`}>{summary}</div>
    </div>
  )
}

export default ScheduleSafetyMeter
