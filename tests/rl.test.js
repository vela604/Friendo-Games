import test from 'node:test';
import assert from 'node:assert/strict';
import { playEpisode, ACTIONS, weightDelta, stateKey, candidateBucket, consistentWith } from '../js/rl/number-guess.js';
import { validateGuess } from '../js/games/number-guess/logic.js';

const easy = { digits: 4, difficulty: 'easy', repeats: true, mode: 'common' };
const seeded = seed => () => {
  seed = (seed * 1664525 + 1013904223) >>> 0;
  return seed / 4294967296;
};

test('agent plays legal guesses and solves easy 4 digit games', () => {
  const weights = {};
  let solved = 0, total = 0;
  for (let i = 0; i < 30; i++) {
    const r = playEpisode({ settings: easy, weights, learn: true, epsilon: 0.2 });
    for (const h of r.history) {
      assert.equal(validateGuess(h.guess, easy), '');
      assert.ok(ACTIONS.includes(h.action));
    }
    if (r.solved) solved++;
    total += r.guesses;
  }
  assert.ok(solved >= 27, `solved ${solved}/30`);
  assert.ok(total / 30 < 8, `average ${total / 30} guesses`);
  assert.ok(Object.keys(weights).length > 0);
});

test('learning changes Q values and they merge as deltas', () => {
  const weights = {};
  const before = { ...weights };
  for (let i = 0; i < 40; i++) playEpisode({ settings: easy, weights, learn: true, epsilon: 0.5 });
  const delta = weightDelta(before, weights);
  assert.ok(Object.values(delta).some(v => v > 0));
  for (const [k, v] of Object.entries(weights)) {
    assert.match(k, /^4-easy-r-g\d+-y\d+-c\d+-t[0-3]-(deduce|refine|explore)$/);
    assert.ok(v >= -50 && v <= 50);
  }
});

test('state key carries clues and keeps one Q table per digit length', () => {
  const five = stateKey({ digits: 5, difficulty: 'easy', repeats: true }, 1, { green: 2, yellow: 3, candidates: 7 });
  const six = stateKey({ digits: 6, difficulty: 'easy', repeats: true }, 1, { green: 2, yellow: 3, candidates: 7 });
  assert.equal(five, '5-easy-r-g2-y3-c3-t1');
  assert.equal(six, '6-easy-r-g2-y3-c3-t1');
  assert.notEqual(candidateBucket(0), candidateBucket(5));
  assert.ok(candidateBucket(500000) > candidateBucket(20));
  assert.equal(stateKey({ digits: 5, difficulty: 'easy', repeats: true }, 9, { green: 9, yellow: 9, candidates: 0 }),
    '5-easy-r-g4-y4-c0-t3');
});

test('large games deduce with real candidate filtering', () => {
  const settings = { digits: 6, difficulty: 'easy', repeats: true, mode: 'common' };
  const rng = seeded(12345);
  const weights = {};
  for (let i = 0; i < 150; i++) playEpisode({ settings, weights, learn: true, epsilon: 0.1, rng });
  assert.ok(Object.keys(weights).every(k => k.startsWith('6-')));
  let solved = 0;
  for (let i = 0; i < 20; i++) {
    const r = playEpisode({ settings, weights, learn: false, epsilon: 0, rng });
    if (r.solved) solved++;
    for (let j = 0; j < r.history.length; j++) {
      const h = r.history[j];
      if (h.action !== 'deduce') continue;
      assert.ok(consistentWith(h.guess, r.history.slice(0, j), settings.difficulty), 'deduce guess fits all clues');
    }
  }
  assert.ok(solved >= 4, `solved ${solved}/20`);
});

test('no repeats and hard difficulty stay legal', () => {
  const hard = { digits: 4, difficulty: 'hard', repeats: false, mode: 'private' };
  for (let i = 0; i < 5; i++) {
    const r = playEpisode({ settings: hard, weights: {}, learn: false, epsilon: 0.3 });
    assert.equal(r.history.length, r.guesses);
    for (const h of r.history) {
      assert.equal(validateGuess(h.guess, hard), '');
      assert.equal(h.result.marks, undefined); // hard shows counts only
    }
  }
});
