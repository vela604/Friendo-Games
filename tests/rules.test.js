import test from 'node:test';
import assert from 'node:assert/strict';
import { SimDb } from './rules-sim.js';
import { judgeGuess } from '../js/games/number-guess/referee.js';

const C = 'rooms/ABC123';
const NOW = 5000;
const H = { uid: 'H' }, A = { uid: 'A' }, B = { uid: 'B' }, X = { uid: 'X' };
const settings = { digits: 4, mode: 'common', difficulty: 'easy', repeats: true };
const ok = r => assert.equal(r.ok, true, r.why);
const denied = r => assert.equal(r.ok, false, 'this write should have been denied');

// Same writes as js/core/room.js
const join = (db, who, name) => db.update(who, {
  [`${C}/players/${who.uid}/name`]: name, [`${C}/players/${who.uid}/joinedAt`]: NOW, [`${C}/players/${who.uid}/online`]: true
}, NOW);

function lobby(mode = 'common') {
  const db = new SimDb();
  ok(db.set(H, `${C}/meta`, { hostId: 'H', gameId: 'number-guess', status: 'lobby', createdAt: NOW }, NOW));
  ok(db.set(H, `${C}/settings`, { ...settings, mode }, NOW));
  ok(join(db, H, 'Host'));
  ok(join(db, A, 'Ana'));
  ok(join(db, B, 'Bo'));
  return db;
}

// Same writes as startRound() in js/games/number-guess/host.js
function start(db, secret = '4821') {
  const u = {
    'secrets/ABC123': secret, [`${C}/guesses`]: null, [`${C}/progress`]: null, [`${C}/reveal`]: null,
    [`${C}/meta/status`]: 'playing', [`${C}/meta/startedAt`]: NOW
  };
  for (const id of ['H', 'A', 'B']) {
    u[`${C}/players/${id}/attempts`] = 0; u[`${C}/players/${id}/solved`] = false; u[`${C}/players/${id}/solvedAt`] = null;
  }
  ok(db.update(H, u, NOW));
}
const guess = (db, who, pid, value, at = NOW) => db.set(who, `${C}/guesses/${who.uid}/${pid}`, { value, at }, NOW);
const verdict = (db, uid, pid, value, attempts = 0) => {
  const v = judgeGuess({ secret: '4821', settings, uid, pid, value, attempts, alreadySolved: false, now: NOW });
  return db.update(H, Object.fromEntries(Object.entries(v.updates).map(([k, x]) => [`${C}/${k}`, x])), NOW);
};

test('create room and join in the lobby', () => {
  const db = lobby();
  assert.equal(db.get(`${C}/players/A/name`), 'Ana');
});

test('nobody else can take over a room or its meta', () => {
  const db = lobby();
  denied(db.set(A, `${C}/meta`, { hostId: 'A', gameId: 'number-guess', status: 'lobby', createdAt: NOW }, NOW));
  denied(db.set(A, `${C}/meta/status`, 'playing', NOW));
  denied(db.set(A, `${C}/settings/digits`, 3, NOW));
  denied(db.set(A, `${C}/reveal`, '0000', NOW));
});

test('a player cannot edit scores or other players', () => {
  const db = lobby();
  denied(db.set(A, `${C}/players/A/solved`, true, NOW));
  denied(db.set(A, `${C}/players/A/attempts`, 1, NOW));
  denied(db.set(A, `${C}/players/B/name`, 'Hacked', NOW));
  denied(db.set(A, `${C}/players/B`, null, NOW));
  denied(db.set(A, `${C}/kicked/B`, true, NOW));
});

test('only the host can read the secret, and it is never in the room', () => {
  const db = lobby();
  start(db);
  assert.equal(db.canRead(H, 'secrets/ABC123'), true);
  assert.equal(db.canRead(A, 'secrets/ABC123'), false);
  denied(db.set(A, 'secrets/ABC123', '1111', NOW));
  assert.equal(db.canRead(A, `${C}/reveal`), true); // empty until the round ends
  assert.equal(db.get(`${C}/reveal`), null);
});

test('existing players can rename in the lobby', () => {
  const db = lobby();
  ok(db.update(A, { [`${C}/players/A/name`]: 'Ana2' }, NOW));
  denied(db.update(A, { [`${C}/players/A/name`]: '' }, NOW));
  denied(db.update(A, { [`${C}/players/A/name`]: 'x'.repeat(21) }, NOW));
});

test('nobody can join after the game started, and kicked players stay out', () => {
  const db = lobby();
  ok(db.update(H, { [`${C}/kicked/B`]: true, [`${C}/players/B`]: null }, NOW));
  denied(join(db, B, 'Bo again'));
  start(db);
  denied(join(db, X, 'Late'));
  denied(db.update(B, { [`${C}/players/B/online`]: true }, NOW)); // removed players cannot come back through presence
});

test('a player can guess only while playing, as themselves', () => {
  const db = lobby();
  denied(guess(db, A, 'p1', '1234')); // lobby
  start(db);
  ok(guess(db, A, 'p1', '1234'));
  denied(guess(db, A, 'p1', '5678')); // cannot change a guess
  denied(db.set(A, `${C}/guesses/B/p9`, { value: '1234', at: NOW }, NOW)); // not as someone else
  denied(guess(db, X, 'p2', '1234')); // not in the room
});

test('guess shape is checked: digits only, right length, no extra fields', () => {
  const db = lobby();
  start(db);
  denied(guess(db, A, 'p1', '123')); // too short
  denied(guess(db, A, 'p2', '12345'));
  denied(guess(db, A, 'p3', 'abcd'));
  denied(db.set(A, `${C}/guesses/A/p4`, { value: '1234', at: NOW, extra: 1 }, NOW));
  denied(db.set(A, `${C}/guesses/A/p5`, { value: '1234' }, NOW)); // no time
});

test('a player cannot write their own feedback', () => {
  const db = lobby();
  start(db);
  ok(guess(db, A, 'p1', '4821'));
  denied(db.set(A, `${C}/guesses/A/p1/result`, { green: 4, yellow: 0, marks: 'gggg' }, NOW));
  denied(db.set(A, `${C}/progress/A/p1`, { green: 4, yellow: 0 }, NOW));
});

test('the host writes feedback, attempts and progress for a guess', () => {
  const db = lobby();
  start(db);
  ok(guess(db, A, 'p1', '4172'));
  ok(verdict(db, 'A', 'p1', '4172'));
  assert.deepEqual(db.get(`${C}/guesses/A/p1/result`), { green: 1, yellow: 2, marks: 'gyxy' });
  assert.equal(db.get(`${C}/players/A/attempts`), 1);
  assert.deepEqual(db.get(`${C}/progress/A/p1`), { green: 1, yellow: 2 });
});

test('the guess time must be the real server time', () => {
  const db = lobby();
  start(db);
  denied(guess(db, A, 'p1', '1234', 1)); // a fake early time could win a tie
  ok(guess(db, A, 'p2', '1234', NOW));
});

test('a player who already solved cannot keep sending guesses', () => {
  const db = lobby();
  start(db);
  ok(guess(db, A, 'p1', '4821'));
  ok(verdict(db, 'A', 'p1', '4821'));
  assert.equal(db.get(`${C}/players/A/solved`), true);
  denied(guess(db, A, 'p2', '1111'));
});

test('Common mode: players read everyone\'s guesses. Private mode: only their own', () => {
  const common = lobby('common');
  start(common);
  ok(guess(common, B, 'q1', '1234'));
  assert.equal(common.canRead(A, `${C}/guesses`), true);
  assert.equal(common.canRead(A, `${C}/guesses/B`), true);

  const priv = lobby('private');
  start(priv);
  ok(guess(priv, B, 'q1', '1234'));
  assert.equal(priv.canRead(A, `${C}/guesses`), false);
  assert.equal(priv.canRead(A, `${C}/guesses/B`), false);
  assert.equal(priv.canRead(B, `${C}/guesses/B`), true);
  assert.equal(priv.canRead(H, `${C}/guesses`), true);
  assert.equal(priv.canRead(A, `${C}/progress`), true); // counts only
  assert.equal(priv.canRead(X, `${C}/progress`), false); // outsiders see nothing
});

test('presence: a player can only change their own online flag', () => {
  const db = lobby();
  ok(db.set(A, `${C}/players/A/online`, false, NOW));
  denied(db.set(A, `${C}/players/B/online`, false, NOW));
  denied(db.set(A, `${C}/players/A/online`, 'yes', NOW));
});

test('end round, play again and change settings are host only', () => {
  const db = lobby();
  start(db);
  denied(db.update(A, { [`${C}/meta/status`]: 'finished', [`${C}/reveal`]: '4821' }, NOW));
  ok(db.update(H, { [`${C}/meta/status`]: 'finished', [`${C}/reveal`]: '4821' }, NOW));
  assert.equal(db.canRead(A, `${C}/reveal`), true);
  denied(guess(db, A, 'late', '1234')); // round is over
  ok(db.update(H, { [`${C}/meta/status`]: 'lobby', [`${C}/reveal`]: null, 'secrets/ABC123': null }, NOW));
  start(db, '9999'); // play again
  assert.equal(db.get(`${C}/players/A/attempts`), 0);
});

test('settings are validated (digits range, repeats rule)', () => {
  const db = lobby();
  denied(db.set(H, `${C}/settings/digits`, 2, NOW));
  denied(db.set(H, `${C}/settings/digits`, 13, NOW));
  denied(db.set(H, `${C}/settings/mode`, 'chaos', NOW));
  ok(db.update(H, { [`${C}/settings/digits`]: 12 }, NOW));
  denied(db.update(H, { [`${C}/settings/repeats`]: false }, NOW)); // 12 digits need repeats
  ok(db.update(H, { [`${C}/settings/repeats`]: false, [`${C}/settings/digits`]: 10 }, NOW));
});

// RL AI page: shared model, totals, history, sessions and the leaderboard
const R = 'rl/number-guess';
const totals = auth => ({
  episodes: 10, guesses: 42, solved: 9, sessions: 1, updatedAt: NOW,
  byDifficulty: { easy: 10, medium: 0, hard: 0 }
});
const historyPoint = auth => ({
  episodes: 10, guesses: 42, solved: 9, avgGuesses: 4.2, solveRate: 0.9, epsilon: 0.5, user: 'Ana', at: NOW
});
const sessionRow = uid => ({ uid, name: 'Ana', episodes: 10, guesses: 42, solved: 9, avgGuesses: 4.2, durationMs: 3200, speed: 3.12, at: NOW });
const contrib = { name: 'Ana', episodes: 10, guesses: 42, solved: 9, sessions: 1, bestGuesses: 4, lastTrainedAt: NOW };

test('RL data is readable and writable only after login', () => {
  const db = new SimDb();
  const anon = null;
  assert.equal(db.canRead(anon, `${R}/totals`), false);
  denied(db.set(anon, `${R}/totals`, totals(), NOW));
  ok(db.set(A, `${R}/totals`, totals(), NOW));
  assert.equal(db.canRead(A, `${R}/totals`), true);
  assert.equal(db.canRead(A, `${R}/model/q`), true);
});

test('RL model Q values and totals are checked', () => {
  const db = new SimDb();
  ok(db.set(A, `${R}/model`, { q: { '4-easy-r-t0-deduce': 2.5 }, updates: 1 }, NOW));
  ok(db.set(A, `${R}/model/q/4-easy-r-t0-refine`, -1.25, NOW));
  denied(db.set(A, `${R}/model/q/4-easy-r-t0-explore`, 60, NOW)); // out of range
  denied(db.set(A, `${R}/model/updates`, -1, NOW));
  denied(db.set(A, `${R}/totals/episodes`, -5, NOW));
  denied(db.set(A, `${R}/totals/byDifficulty/easy`, 'ten', NOW));
  denied(db.set(A, `${R}/totals/hacked`, 1, NOW));
});

test('RL history and sessions are validated', () => {
  const db = new SimDb();
  ok(db.set(A, `${R}/history/h1`, historyPoint(), NOW));
  denied(db.set(A, `${R}/history/h1`, historyPoint(), NOW)); // history is append only
  denied(db.set(A, `${R}/history/h2`, { ...historyPoint(), solveRate: 2 }, NOW));
  denied(db.set(A, `${R}/history/h3`, { ...historyPoint(), user: 'x'.repeat(21) }, NOW));
  ok(db.set(A, `${R}/sessions/s1`, sessionRow('A'), NOW));
  ok(db.set(A, `${R}/sessions/s1`, { ...sessionRow('A'), episodes: 20 }, NOW)); // own session can update
  denied(db.set(B, `${R}/sessions/s1`, sessionRow('B'), NOW)); // cannot touch another session
  denied(db.set(A, `${R}/sessions/s2`, sessionRow('B'), NOW)); // cannot write as someone else
  denied(db.set(A, `${R}/sessions/s3`, { ...sessionRow('A'), durationMs: -1 }, NOW));
  denied(db.set(A, `${R}/sessions/s4`, { ...sessionRow('A'), speed: 'fast' }, NOW));
});

test('each player can write only their own leaderboard row', () => {
  const db = new SimDb();
  ok(db.set(A, `${R}/contrib/A`, contrib, NOW));
  ok(db.set(A, `${R}/contrib/A`, { ...contrib, episodes: 25 }, NOW));
  denied(db.set(B, `${R}/contrib/A`, contrib, NOW));
  denied(db.set(A, `${R}/contrib/A`, { ...contrib, name: '' }, NOW));
  denied(db.set(A, `${R}/contrib/A`, { ...contrib, episodes: -1 }, NOW));
  denied(db.set(A, `${R}/contrib/A`, { ...contrib, extra: true }, NOW));
});
