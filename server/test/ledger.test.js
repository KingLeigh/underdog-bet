// The ledger's escrow mechanics, tested directly: fixed-odds mode never
// escrows, so nothing else exercises these paths until pari-mutuel does.
const test = require('node:test');
const assert = require('node:assert');

const ledger = require('../lib/ledger');

function makeGame() {
  return {
    players: ['p1', 'p2', 'p3'],
    playerPoints: { p1: 100, p2: 100, p3: 100 },
    challenge: { escrow: {} }
  };
}

test('escrow moves a stake out of the balance and back, conserving the total', () => {
  const game = makeGame();
  const before = ledger.totalPoints(game);

  assert.ok(ledger.escrowStake(game, game.challenge, 'p1', 30));
  assert.equal(game.playerPoints.p1, 70);
  assert.equal(game.challenge.escrow.p1, 30);
  assert.equal(ledger.totalPoints(game), before, 'escrow is not a win or loss');

  assert.equal(ledger.refundEscrow(game, game.challenge, 'p1'), 30);
  assert.equal(game.playerPoints.p1, 100);
  assert.equal(game.challenge.escrow.p1, undefined);
  assert.equal(ledger.totalPoints(game), before);
});

test('escrow stacks per player and is refused beyond the balance', () => {
  const game = makeGame();
  assert.ok(ledger.escrowStake(game, game.challenge, 'p1', 60));
  assert.ok(ledger.escrowStake(game, game.challenge, 'p1', 40), 'a raise stacks');
  assert.equal(game.challenge.escrow.p1, 100);
  assert.equal(game.playerPoints.p1, 0);

  assert.ok(!ledger.escrowStake(game, game.challenge, 'p1', 1), 'nothing left to stake');
  assert.ok(!ledger.escrowStake(game, game.challenge, 'p2', 101), 'over the balance');
  assert.ok(!ledger.escrowStake(game, game.challenge, 'p2', 0), 'zero is not a stake');
  assert.equal(game.playerPoints.p2, 100, 'a refused stake moves nothing');
  assert.equal(game.challenge.escrow.p2, undefined);
});

test('releaseEscrow returns every stake (the cancelled-Challenge path)', () => {
  const game = makeGame();
  const before = ledger.totalPoints(game);
  ledger.escrowStake(game, game.challenge, 'p1', 25);
  ledger.escrowStake(game, game.challenge, 'p2', 50);

  ledger.releaseEscrow(game, game.challenge);
  assert.deepEqual(game.playerPoints, { p1: 100, p2: 100, p3: 100 });
  assert.deepEqual(game.challenge.escrow, {});
  assert.equal(ledger.totalPoints(game), before);

  // Empty or missing escrow is a quiet no-op (every abort path calls this)
  ledger.releaseEscrow(game, game.challenge);
  ledger.releaseEscrow(game, null);
  assert.equal(ledger.totalPoints(game), before);
});

test('deal, payout and forfeit are the only ops that change the total', () => {
  const game = makeGame();
  ledger.deal(game, 10);
  assert.equal(ledger.totalPoints(game), 330, 'the Free Bet injects per player');
  ledger.payout(game, 'p2', 20);
  assert.equal(ledger.totalPoints(game), 350);
  ledger.forfeit(game, 'p3', 15);
  assert.equal(ledger.totalPoints(game), 335);
  assert.deepEqual(game.playerPoints, { p1: 110, p2: 130, p3: 95 });
});
