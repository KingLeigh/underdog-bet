import React from 'react'
import './SettingsPanel.css'

function SettingsPanel({ gameState, challengesPlayed, categories }) {
  return (
    <div className="game-info-panel standard-panel">
      <h2>Settings</h2>
      <table className="game-info-table">
        <tbody>
          <tr>
            <td className="info-label">Betting</td>
            <td className="info-value">
              {gameState?.bettingMode === 'dynamic' ? 'Dynamic' : 'Classic'}
            </td>
          </tr>
          <tr>
            <td className="info-label">Starting Points</td>
            <td className="info-value">{gameState?.startingPoints || 100} Points</td>
          </tr>
          <tr>
            <td className="info-label">Free Bet</td>
            <td className="info-value">
              {(gameState?.freeBet || 0) > 0
                ? `${gameState.freeBet} Points dealt each Challenge`
                : 'None'}
            </td>
          </tr>
          {gameState?.bettingMode === 'dynamic' ? (
            <tr>
              <td className="info-label">House Bet</td>
              <td className="info-value">{gameState?.houseBet || 0} Points per Player seeds each pot</td>
            </tr>
          ) : (
            <tr>
              <td className="info-label">Max Bet</td>
              <td className="info-value">
                {gameState?.maxBet ? `${gameState.maxBet} Points` : 'No limit'}
              </td>
            </tr>
          )}
          <tr>
            <td className="info-label">Bounty Type</td>
            <td className="info-value">
              {gameState?.bounty === 'Seed' ? 'House seed' : (gameState?.bounty || 'None')}
              {gameState?.bounty === 'Seed' && (
                <span className="bounty-detail"> ({gameState?.houseBet || 0} × Players)</span>
              )}
              {gameState?.bounty === 'Fixed' && gameState?.bountyAmount && (
                <span className="bounty-detail"> ({gameState.bountyAmount} Points)</span>
              )}
            </td>
          </tr>
          <tr>
            <td className="info-label">Challenges Played</td>
            <td className="info-value">
              {/* each Challenge counts once per contestant */}
              {challengesPlayed ? Math.floor(Object.values(challengesPlayed).reduce((sum, count) => sum + count, 0) / 2) : 0}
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

export default SettingsPanel
