// Characters are handed out once per game: lib/characters.js and the setCharacter
// action.

const { test } = require('node:test');
const assert = require('node:assert/strict');

const { CHARACTER_IDS, assignCharacter, setCharacter } = require('../lib/characters');
const { processGameAction } = require('../lib/gameActions');

const io = { to: () => ({ emit() {} }), in: () => ({ socketsLeave() {} }) };
const gameWith = (characters) => ({
  id: 'G', players: Object.keys(characters), playerCharacters: { ...characters },
  playerNames: {}, playerPoints: {}, playerSkillsets: {}
});

test('a free character is granted as asked', () => {
  const game = gameWith({ p1: 'lion' });
  game.players.push('p2');
  assert.equal(assignCharacter(game, 'p2', 'fox'), 'fox');
});

test('a taken or unknown character gets a free one instead', () => {
  const game = gameWith({ p1: 'lion' });
  game.players.push('p2');
  for (const asked of ['lion', 'not-an-character', undefined]) {
    const got = assignCharacter(game, 'p2', asked);
    assert.ok(CHARACTER_IDS.includes(got));
    assert.notEqual(got, 'lion');
  }
});

test('every player gets a different character while there are enough', () => {
  const game = gameWith({});
  for (let i = 0; i < CHARACTER_IDS.length; i++) {
    const pid = `p${i}`;
    game.players.push(pid);
    setCharacter(game, pid, 'lion'); // everyone asks for the same one
  }
  assert.equal(new Set(Object.values(game.playerCharacters)).size, CHARACTER_IDS.length);

  game.players.push('extra'); // one player too many: a repeat, not nothing
  setCharacter(game, 'extra');
  assert.ok(CHARACTER_IDS.includes(game.playerCharacters.extra));
});

test('setCharacter swaps to a free character and refuses a taken one', () => {
  const game = gameWith({ p1: 'lion', p2: 'fox' });
  processGameAction(io, game, 'setCharacter', { character: 'owl' }, 'p1');
  assert.equal(game.playerCharacters.p1, 'owl');
  processGameAction(io, game, 'setCharacter', { character: 'fox' }, 'p1');
  assert.equal(game.playerCharacters.p1, 'owl', 'fox is taken: p1 keeps owl');
  processGameAction(io, game, 'setCharacter', { character: 'lion' }, 'p2');
  assert.equal(game.playerCharacters.p2, 'lion', 'lion was freed by p1');
});

test('a removed player frees their character', () => {
  const game = gameWith({ p1: 'lion', p2: 'fox' });
  game.host = 'p1';
  game.status = 'waiting';
  processGameAction(io, game, 'removePlayer', { playerId: 'p2' }, 'p1');
  assert.equal(game.playerCharacters.p2, undefined);
  game.players.push('p3');
  assert.equal(assignCharacter(game, 'p3', 'fox'), 'fox');
});
