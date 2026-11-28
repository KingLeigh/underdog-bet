import React from 'react'
import './RulesPanel.css'

function RulesPanel({ gameState, playerWagerCount, categories }) {
  return (
    <div className="game-info-panel standard-panel">
      <h2>Settings</h2>
      <table className="game-info-table">
        <tbody>
          <tr>
            <td className="info-label">Starting Points</td>
            <td className="info-value">{gameState?.startingPoints || 100} Points</td>
          </tr>
          <tr>
            <td className="info-label">Safety Net</td>
            <td className="info-value">
              {(gameState?.minBalance || 0) > 0
                ? `${gameState.minBalance} Points (losses stop here)`
                : 'None (Players can bust)'}
            </td>
          </tr>
          <tr>
            <td className="info-label">Max Bet</td>
            <td className="info-value">
              {gameState?.maxBetSize ? `${gameState.maxBetSize} Points` : 'No limit'}
            </td>
          </tr>
          <tr>
            <td className="info-label">Bounty Type</td>
            <td className="info-value">
              {gameState?.bounty || 'None'}
              {gameState?.bounty === 'Fixed' && gameState?.bountyAmount && (
                <span className="bounty-detail"> ({gameState.bountyAmount} Points)</span>
              )}
            </td>
          </tr>
          <tr>
            <td className="info-label">Challenges Played</td>
            <td className="info-value">
              {/* each Challenge counts once per contestant */}
              {playerWagerCount ? Math.floor(Object.values(playerWagerCount).reduce((sum, count) => sum + count, 0) / 2) : 0}
            </td>
          </tr>
          {categories && categories.length > 0 && (
            <tr>
              <td className="info-label">Categories</td>
              <td className="info-value">
                {categories.join(', ')}
              </td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  )
}

export default RulesPanel
