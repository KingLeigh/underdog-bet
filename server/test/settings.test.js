// The createGame settings normaliser (normaliseSettings in lib/sockets.js):
// one pure function between whatever arrives on the socket and the numbers
// a game runs on. Two idioms live in it on purpose, and these tests hold
// each setting to its own: Points, Max Bet and the Bounty amount FALL BACK
// when out of range; the Free Bet and the House Bet CLAMP into range.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { normaliseSettings } = require('../lib/sockets');

// Everything that is not a number, as the socket could deliver it
const NOT_NUMBERS = [undefined, null, NaN, Infinity, -Infinity, '10', '', 'abc', true, [], {}];

test('an empty config is a Classic game on the defaults', () => {
  assert.deepEqual(normaliseSettings({}), {
    bettingMode: 'fixed',
    startingPoints: 100,
    freeBet: 10,
    maxBet: null,
    bounty: 'None',
    bountyAmount: null,
    houseBet: null
  });
});

test('the settings come out in the order game state carries them', () => {
  const order = ['bettingMode', 'startingPoints', 'freeBet', 'maxBet', 'bounty', 'bountyAmount', 'houseBet'];
  assert.deepEqual(Object.keys(normaliseSettings({})), order);
  assert.deepEqual(Object.keys(normaliseSettings({ bettingMode: 'dynamic' })), order);
});

test('the normaliser never changes the config it is given', () => {
  const config = { bettingMode: 'dynamic', startingPoints: '100', freeBet: 5000, maxBet: 50, bounty: 'Fixed', bountyAmount: 25, houseBet: 99 };
  const before = structuredClone(config);
  normaliseSettings(config);
  assert.deepEqual(config, before);
});

test('Points: a whole number from 1 to 100000, else the default 100', () => {
  const points = v => normaliseSettings({ startingPoints: v }).startingPoints;
  for (const ok of [1, 2, 100, 250, 99999, 100000]) assert.equal(points(ok), ok);
  // Out of range falls back: it is not pulled to the nearest end
  for (const out of [0, -1, -50, 100001, 1e9]) assert.equal(points(out), 100, `${out} falls back`);
  // A fraction is not rounded: it falls back too
  for (const part of [0.5, 1.5, 99.9]) assert.equal(points(part), 100, `${part} falls back`);
  // A string would concatenate into balances ("100" + 10 = "10010")
  for (const junk of NOT_NUMBERS) assert.equal(points(junk), 100, `${String(junk)} falls back`);
});

test('Max Bet: a whole number from 1 to 100000, else no limit', () => {
  const maxBet = v => normaliseSettings({ maxBet: v }).maxBet;
  for (const ok of [1, 30, 50, 100000]) assert.equal(maxBet(ok), ok);
  for (const out of [0, -5, 100001, 2.5]) assert.equal(maxBet(out), null, `${out} means no limit`);
  for (const junk of NOT_NUMBERS) assert.equal(maxBet(junk), null, `${String(junk)} means no limit`);
});

test('Free Bet: any number is rounded down and clamped to 0-1000; anything else is 10', () => {
  const freeBet = v => normaliseSettings({ freeBet: v }).freeBet;
  for (const ok of [0, 1, 10, 999, 1000]) assert.equal(freeBet(ok), ok);
  // Out of range is pulled to the nearest end: it does not fall back
  assert.equal(freeBet(1001), 1000);
  assert.equal(freeBet(5000), 1000);
  assert.equal(freeBet(-1), 0);
  assert.equal(freeBet(-50), 0);
  // A fraction is rounded down, not refused
  assert.equal(freeBet(12.9), 12);
  assert.equal(freeBet(0.99), 0);
  assert.equal(freeBet(-0.5), 0);
  assert.equal(freeBet(1000.5), 1000);
  for (const junk of NOT_NUMBERS) assert.equal(freeBet(junk), 10, `${String(junk)} takes the default`);
});

test('the Bounty: a known kind or None, and an amount only when Fixed', () => {
  // The kinds the server accepts today, each kept as sent
  for (const kind of ['None', 'Fixed', 'Average', 'Max']) {
    assert.equal(normaliseSettings({ bounty: kind }).bounty, kind);
  }
  // Anything else is None: wrong case, Dynamic's own word, junk
  for (const junk of ['fixed', 'Seed', 'House', 'Bogus', '', 0, null, undefined, ['Fixed']]) {
    assert.equal(normaliseSettings({ bounty: junk }).bounty, 'None', `${String(junk)} is None`);
  }

  // The amount: a whole number from 0 to 100000 (0 is allowed here), else 0
  const amount = v => normaliseSettings({ bounty: 'Fixed', bountyAmount: v }).bountyAmount;
  for (const ok of [0, 1, 25, 100000]) assert.equal(amount(ok), ok);
  for (const out of [-1, 100001, 2.5]) assert.equal(amount(out), 0, `${out} pays nothing`);
  for (const junk of NOT_NUMBERS) assert.equal(amount(junk), 0, `${String(junk)} pays nothing`);

  // Every other kind carries no amount, whatever was sent with it
  for (const kind of ['None', 'Average', 'Max', 'Bogus']) {
    assert.equal(normaliseSettings({ bounty: kind, bountyAmount: 25 }).bountyAmount, null);
  }
});

test('the House Bet exists only in Dynamic', () => {
  for (const sent of [undefined, 5, 20, 999, 'abc']) {
    assert.equal(normaliseSettings({ houseBet: sent }).houseBet, null);
    assert.equal(normaliseSettings({ bettingMode: 'fixed', houseBet: sent }).houseBet, null);
  }
});

test('Dynamic: the House Bet is rounded down and clamped to 1-20; anything else is 5', () => {
  const houseBet = v => normaliseSettings({ bettingMode: 'dynamic', houseBet: v }).houseBet;
  for (const ok of [1, 5, 10, 20]) assert.equal(houseBet(ok), ok);
  assert.equal(houseBet(21), 20);
  assert.equal(houseBet(999), 20);
  assert.equal(houseBet(0), 1);
  assert.equal(houseBet(-3), 1);
  assert.equal(houseBet(7.9), 7);
  assert.equal(houseBet(0.5), 1);
  for (const junk of NOT_NUMBERS) assert.equal(houseBet(junk), 5, `${String(junk)} takes the default`);
});

test('Dynamic: the Free Bet must exist, Max Bet dies, the Bounty is the seed', () => {
  const dynamic = config => normaliseSettings({ bettingMode: 'dynamic', ...config });

  // The Free Bet is the stake of a pick: clamped to 1-1000, never 0
  assert.equal(dynamic({ freeBet: 0 }).freeBet, 1);
  assert.equal(dynamic({ freeBet: -50 }).freeBet, 1);
  assert.equal(dynamic({ freeBet: 0.99 }).freeBet, 1);
  assert.equal(dynamic({ freeBet: 1 }).freeBet, 1);
  assert.equal(dynamic({ freeBet: 12.9 }).freeBet, 12);
  assert.equal(dynamic({ freeBet: 5000 }).freeBet, 1000);
  for (const junk of NOT_NUMBERS) assert.equal(dynamic({ freeBet: junk }).freeBet, 10);

  // The market self-caps: no Max Bet, whatever was sent
  assert.equal(dynamic({ maxBet: 50 }).maxBet, null);

  // The Bounty is not configurable: a crafted config changes nothing
  for (const kind of [undefined, 'None', 'Fixed', 'Average', 'Max', 'Bogus']) {
    const s = dynamic({ bounty: kind, bountyAmount: 25 });
    assert.equal(s.bounty, 'Seed');
    assert.equal(s.bountyAmount, null);
  }

  // Points are the same setting in both modes
  assert.equal(dynamic({ startingPoints: 250 }).startingPoints, 250);
  assert.equal(dynamic({ startingPoints: -50 }).startingPoints, 100);

  assert.deepEqual(dynamic({ freeBet: 0, maxBet: 50, bounty: 'Average', bountyAmount: 25, houseBet: 999 }), {
    bettingMode: 'dynamic',
    startingPoints: 100,
    freeBet: 1,
    maxBet: null,
    bounty: 'Seed',
    bountyAmount: null,
    houseBet: 20
  });
});

test('a betting mode that does not exist is refused, not repaired', () => {
  // The one setting with no fallback: createGame answers with an error
  for (const junk of ['parimutuel', 'Dynamic', 'FIXED', '', null, 0, false, {}]) {
    assert.equal(normaliseSettings({ bettingMode: junk, startingPoints: 100 }), null, `${String(junk)} is refused`);
  }
  // Only a mode left out altogether means Classic
  assert.equal(normaliseSettings({ bettingMode: undefined }).bettingMode, 'fixed');
  assert.equal(normaliseSettings({ bettingMode: 'fixed' }).bettingMode, 'fixed');
  assert.equal(normaliseSettings({ bettingMode: 'dynamic' }).bettingMode, 'dynamic');
});
