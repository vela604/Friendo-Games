import test from 'node:test';
import assert from 'node:assert/strict';
import { judgeGuess, isRoundOver } from '../js/games/number-guess/referee.js';

const settings = { digits: 4, mode: 'common', difficulty: 'easy', repeats: true };
const base = { secret: '4821', settings, uid: 'u1', pid: 'p1', attempts: 2, alreadySolved: false, now: 123 };

test('a wrong guess writes feedback, attempts and progress', () => {
  const r = judgeGuess({ ...base, value: '4172' });
  assert.deepEqual(r.updates, {
    'guesses/u1/p1/result': { green: 1, yellow: 2, marks: 'gyxy' },
    'players/u1/attempts': 3,
    'progress/u1/p1': { green: 1, yellow: 2 }
  });
  assert.equal(r.solved, false);
  assert.equal(r.attempts, 3);
});

test('the right guess also marks the player solved with the time', () => {
  const r = judgeGuess({ ...base, value: '4821' });
  assert.equal(r.solved, true);
  assert.equal(r.updates['players/u1/solved'], true);
  assert.equal(r.updates['players/u1/solvedAt'], 123);
});

test('hard mode result has only counts', () => {
  const r = judgeGuess({ ...base, settings: { ...settings, difficulty: 'hard' }, value: '4172' });
  assert.deepEqual(r.updates['guesses/u1/p1/result'], { green: 1, yellow: 2 });
});

test('guesses after solving, or invalid guesses, are removed', () => {
  assert.deepEqual(judgeGuess({ ...base, value: '4172', alreadySolved: true }), { updates: { 'guesses/u1/p1': null }, ignored: true });
  assert.deepEqual(judgeGuess({ ...base, value: '12' }), { updates: { 'guesses/u1/p1': null }, ignored: true });
  const noRepeat = judgeGuess({ ...base, settings: { ...settings, repeats: false }, value: '4481' });
  assert.equal(noRepeat.ignored, true);
});

test('isRoundOver: every named player must have solved', () => {
  const players = { a: { name: 'A' }, b: { name: 'B' }, c: {} };
  assert.equal(isRoundOver(players, new Set(['a'])), false);
  assert.equal(isRoundOver(players, new Set(['a', 'b'])), true);
  assert.equal(isRoundOver({}, new Set()), false);
});
