import React, { useState } from 'react'

// Winner form (host picks the winner)
function WinnerForm({ onSubmit, options, onSelectionChange }) {
  const [correctChoice, setCorrectChoice] = useState('')

  const handleSubmit = (e) => {
    e.preventDefault()
    if (correctChoice !== '') {
      onSubmit(parseInt(correctChoice))
    }
  }

  const handleOptionClick = (option) => {
    const newChoice = correctChoice === option ? '' : option
    setCorrectChoice(newChoice)
    if (onSelectionChange) {
      onSelectionChange(newChoice !== '')
    }
  }

  return (
    <form onSubmit={handleSubmit} className="resolution-form">
      <div className="resolution-options">
        <button
          type="button"
          className={`resolve-pick ${correctChoice === '0' ? 'picked' : ''}`}
          onClick={() => handleOptionClick('0')}
        >
          {options[0]}
        </button>
        <button
          type="button"
          className={`resolve-pick ${correctChoice === '1' ? 'picked' : ''}`}
          onClick={() => handleOptionClick('1')}
        >
          {options[1]}
        </button>
      </div>
      <button type="submit" className="place-bet resolve" disabled={correctChoice === ''}>
        CONFIRM THE WINNER
      </button>
    </form>
  )
}

export default WinnerForm
