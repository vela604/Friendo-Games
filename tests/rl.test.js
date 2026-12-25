import test from 'node:test';
import assert from 'node:assert/strict';
import { playEpisode, ACTIONS, weightDelta } from '../js/rl/number-guess.js';
import { validateGuess } from '../js/games/number-guess/logic.js';

const easy = { digits: 4, difficulty: 'easy', repeats: true, mode: 'common' };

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
    assert.match(k, /^4-easy-r-t[0-3]-(deduce|refine|explore)$/);
    assert.ok(v >= -50 && v <= 50);
  }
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
