import test from 'node:test';
import assert from 'node:assert/strict';
import { buildResults, formatTime } from '../js/games/number-guess/results.js';

test('formatTime shows minutes and seconds', () => {
  assert.equal(formatTime(83000), '1:23');
  assert.equal(formatTime(5000), '0:05');
  assert.equal(formatTime(null), '–');
  assert.equal(formatTime(-1), '–');
});

test('solvers are ranked by guesses then time, and the rest come last', () => {
  const players = {
    a: { name: 'Ana', solved: true, attempts: 5, solvedAt: 130000 },
    b: { name: 'Bo', solved: true, attempts: 3, solvedAt: 200000 },
    c: { name: 'Cy', solved: false, attempts: 7 },
    d: { name: 'Di', solved: true, attempts: 3, solvedAt: 150000 },
    e: { name: 'Eli', solved: false, attempts: 0 },
    gone: { online: false } // removed player (no name)
  };
  const rows = buildResults(players, 100000);
  assert.deepEqual(rows.map(r => r.name), ['Di', 'Bo', 'Ana', 'Cy', 'Eli']);
  assert.deepEqual(rows.map(r => r.rank), [1, 2, 3, null, null]);
  assert.deepEqual(rows.map(r => r.time), [50000, 100000, 30000, null, null]);
});

test('equal score and time share a rank', () => {
  const players = {
    a: { name: 'A', solved: true, attempts: 4, solvedAt: 5000 },
    b: { name: 'B', solved: true, attempts: 4, solvedAt: 5000 }
  };
  assert.deepEqual(buildResults(players, 1000).map(r => r.rank), [1, 1]);
});

test('works with no players or no start time', () => {
  assert.deepEqual(buildResults({}, 1), []);
  assert.equal(buildResults({ a: { name: 'A', solved: true, attempts: 1, solvedAt: 5 } }, undefined)[0].time, null);
});
