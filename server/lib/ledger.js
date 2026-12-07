// The ledger: every movement of Points goes through these named ops, so the
// money story of a game is readable in one place. Two kinds of movement:
//
//   injections — deal (the Free Bet) and payout (winnings, the Bounty)
//     create Points; forfeit (a lost stake) destroys them. These are the
//     only ways the total in play changes.
//   escrow — a stake moved out of a balance into challenge.escrow while a
//     Challenge is in flight, and back out via refund/release. Escrow moves
//     never change the total, so any abort path that calls releaseEscrow is
//     money-correct by construction.
//
// Fixed-odds mode never escrows (a bet is only a recorded intention until
// confirmWinner moves the money), so its releaseEscrow calls are no-ops —
// but the abort paths are already correct for a mode that does escrow
// stakes, which pari-mutuel will.

const { addPoints } = require('./store');

// Deal `amount` to every player (the Free Bet)
function deal(game, amount) {
  for (const pid of game.players) {
    addPoints(game, pid, amount);
  }
}

// Pay winnings or a Bounty into one balance
function payout(game, pid, amount) {
  addPoints(game, pid, amount);
}

// Take a lost stake out of one balance
function forfeit(game, pid, amount) {
  addPoints(game, pid, -amount);
}

// Move part of a balance into the challenge's escrow (a staked bet).
// Refused rather than clamped when the balance is short: callers validate
// bet sizes, and a silent partial escrow would corrupt the pot.
function escrowStake(game, challenge, pid, amount) {
  if (amount <= 0 || amount > (game.playerPoints[pid] || 0)) {
    return false;
  }
  if (!challenge.escrow) challenge.escrow = {};
  addPoints(game, pid, -amount);
  challenge.escrow[pid] = (challenge.escrow[pid] || 0) + amount;
  return true;
}

// Return one player's escrowed stake to their balance
function refundEscrow(game, challenge, pid) {
  const held = challenge && challenge.escrow ? challenge.escrow[pid] || 0 : 0;
  if (held > 0) {
    addPoints(game, pid, held);
    delete challenge.escrow[pid];
  }
  return held;
}

// Return every escrowed stake (a cancelled or abandoned Challenge)
function releaseEscrow(game, challenge) {
  if (!challenge || !challenge.escrow) {
    return;
  }
  for (const pid of Object.keys(challenge.escrow)) {
    refundEscrow(game, challenge, pid);
  }
}

// Every Point in the game, balances and escrow together. Constant under
// escrow moves; changed only by deal, payout and forfeit — the conservation
// invariant the tests assert.
function totalPoints(game) {
  let total = 0;
  for (const points of Object.values(game.playerPoints)) {
    total += points;
  }
  if (game.challenge && game.challenge.escrow) {
    for (const held of Object.values(game.challenge.escrow)) {
      total += held;
    }
  }
  return total;
}

module.exports = { deal, payout, forfeit, escrowStake, refundEscrow, releaseEscrow, totalPoints };
