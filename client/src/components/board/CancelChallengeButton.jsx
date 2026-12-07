import React, { useEffect, useState } from 'react'
import { useGame } from '../../contexts/GameContext'

// The host's Cancel Challenge button: two taps to confirm, and the armed
// state disarms itself after 5 seconds (or whenever the button is disabled,
// e.g. while a winner is selected).
function CancelChallengeButton({ disabled = false }) {
  const { cancelChallenge } = useGame()
  const [armed, setArmed] = useState(false)

  useEffect(() => {
    if (!armed) return
    const timeout = setTimeout(() => setArmed(false), 5000)
    return () => clearTimeout(timeout)
  }, [armed])

  useEffect(() => {
    if (disabled) setArmed(false)
  }, [disabled])

  const handleClick = () => {
    if (armed) {
      cancelChallenge()
      setArmed(false)
    } else {
      setArmed(true)
    }
  }

  return (
    <button
      onClick={handleClick}
      className={`cancel-btn ${armed ? 'danger' : ''}`}
      disabled={disabled}
    >
      {armed ? 'Confirm cancel?' : 'Cancel Challenge'}
    </button>
  )
}

export default CancelChallengeButton
