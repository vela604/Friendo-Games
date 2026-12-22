import test from 'node:test';
import assert from 'node:assert/strict';
import { generateSecret, validateGuess, score, feedback, checkGuess, isSolved, rankPlayers } from '../js/games/number-guess/logic.js';

// A repeatable "random" source: returns the given numbers one by one
const seq = (...values) => { let i = 0; return () => values[i++ % values.length]; };

test('score: all green and all grey', () => {
  assert.equal(score('4821', '4821'), 'gggg');
  assert.equal(score('1234', '5678'), 'xxxx');
});

test('score: green and yellow mix', () => {
  assert.equal(score('4821', '4172'), 'gyxy');
  assert.equal(score('4821', '1248'), 'yyyy');
});

test('score: repeated digits match each secret digit only once', () => {
  assert.equal(score('1123', '1111'), 'ggxx'); // the secret has only two 1s
  assert.equal(score('1123', '2111'), 'ygyx');
  assert.equal(score('1000', '0011'), 'ygyx');
  assert.equal(score('5500', '5050'), 'gyyg');
  assert.equal(score('1122', '2211'), 'yyyy');
  assert.equal(score('9000', '0900'), 'yygg');
});

test('score: a leading zero is kept', () => {
  assert.equal(score('0472', '0427'), 'ggyy');
});

test('feedback: easy shows every box and the counts', () => {
  assert.deepEqual(feedback('4821', '4172', 'easy'), { green: 1, yellow: 2, marks: 'gyxy' });
});

test('feedback: medium shows only greens, yellow is a count', () => {
  assert.deepEqual(feedback('4821', '4172', 'medium'), { green: 1, yellow: 2, marks: 'g---' });
});

test('feedback: hard gives only two counts', () => {
  const r = feedback('4821', '4172', 'hard');
  assert.deepEqual(r, { green: 1, yellow: 2 });
  assert.equal('marks' in r, false);
});

test('isSolved and checkGuess', () => {
  const settings = { digits: 4, repeats: true, difficulty: 'hard' };
  assert.equal(isSolved({ green: 4, yellow: 0 }, 4), true);
  assert.equal(isSolved({ green: 3, yellow: 1 }, 4), false);
  assert.deepEqual(checkGuess('4821', '4821', settings), { result: { green: 4, yellow: 0 }, solved: true });
  assert.equal(checkGuess('4821', '4172', settings).solved, false);
  assert.ok(checkGuess('4821', '12', settings).error);
});

test('validateGuess', () => {
  const s = { digits: 4, repeats: false };
  assert.equal(validateGuess('4821', s), '');
  assert.equal(validateGuess('0123', s), '');
  assert.match(validateGuess('482', s), /exactly 4/);
  assert.match(validateGuess('48a1', s), /digits 0 to 9/);
  assert.match(validateGuess('4481', s), /different/);
  assert.equal(validateGuess('4481', { digits: 4, repeats: true }), '');
  assert.ok(validateGuess(4821, s));
});

test('generateSecret: right length and digits only, for 3 to 12', () => {
  for (let n = 3; n <= 12; n++) assert.match(generateSecret(n, true), new RegExp(`^[0-9]{${n}}$`));
});

test('generateSecret: no repeats means all different, up to 10 digits', () => {
  for (let i = 0; i < 200; i++) assert.equal(new Set(generateSecret(10, false)).size, 10);
  assert.throws(() => generateSecret(11, false));
});

test('generateSecret: a leading zero is possible and kept', () => {
  assert.equal(generateSecret(4, true, seq(0, 0.5, 0.3, 0.9)), '0539');
  assert.equal(generateSecret(3, true, () => 0), '000');
});

test('rankPlayers: solved, then fewest guesses, then least time, ties share a rank', () => {
  const ranked = rankPlayers([
    { uid: 'a', solved: false, attempts: 9 },
    { uid: 'b', solved: true, attempts: 6, solvedAt: 500 },
    { uid: 'c', solved: true, attempts: 4, solvedAt: 900 },
    { uid: 'd', solved: true, attempts: 4, solvedAt: 700 },
    { uid: 'e', solved: true, attempts: 4, solvedAt: 700 }
  ]);
  assert.deepEqual(ranked.map(p => p.uid), ['d', 'e', 'c', 'b', 'a']);
  assert.deepEqual(ranked.map(p => p.rank), [1, 1, 3, 4, 5]);
});
