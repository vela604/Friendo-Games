// Shared RL storage in Firebase Realtime Database. Every player adds to the same model and totals.
//   rl/{gameId}/model/q          learned Q values (merged by transaction)
//   rl/{gameId}/totals           combined episodes, guesses, solved, sessions, byDifficulty
//   rl/{gameId}/history          snapshots of the combined totals for the charts
//   rl/{gameId}/sessions/{sid}   one record per training session
//   rl/{gameId}/contrib/{uid}    leaderboard row per player
import { db } from '../core/firebase.js';
import { ref, set, push, runTransaction, onValue, query, limitToLast } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';

const base = gameId => `rl/${gameId}`;
const clampQ = v => Math.max(-50, Math.min(50, Math.round(v * 10000) / 10000));

async function mergeModel(gameId, delta) {
  const keys = Object.keys(delta || {});
  if (!keys.length) return;
  await runTransaction(ref(db, `${base(gameId)}/model`), current => {
    const model = current && typeof current === 'object' ? current : {};
    const q = { ...(model.q || {}) };
    for (const key of keys) q[key] = clampQ((Number(q[key]) || 0) + delta[key]);
    return { q, updates: (Number(model.updates) || 0) + 1 };
  });
}

async function addTotals(gameId, batch) {
  const res = await runTransaction(ref(db, `${base(gameId)}/totals`), current => {
    const t = current && typeof current === 'object' ? current : {};
    const by = { easy: 0, medium: 0, hard: 0, ...(t.byDifficulty || {}) };
    by[batch.difficulty] = (by[batch.difficulty] || 0) + batch.episodes;
    return {
      episodes: (t.episodes || 0) + batch.episodes,
      guesses: (t.guesses || 0) + batch.guesses,
      solved: (t.solved || 0) + batch.solved,
      sessions: (t.sessions || 0) + (batch.newSession ? 1 : 0),
      updatedAt: Date.now(),
      byDifficulty: by
    };
  });
  return res.snapshot.val() || {};
}

async function addContribution(gameId, uid, name, batch) {
  await runTransaction(ref(db, `${base(gameId)}/contrib/${uid}`), current => {
    const c = current && typeof current === 'object' ? current : {};
    const oldBest = Number(c.bestGuesses) || 0;
    const bestGuesses = !batch.bestGuesses ? oldBest : (oldBest ? Math.min(oldBest, batch.bestGuesses) : batch.bestGuesses);
    return {
      name: String(name).slice(0, 20),
      episodes: (c.episodes || 0) + batch.episodes,
      guesses: (c.guesses || 0) + batch.guesses,
      solved: (c.solved || 0) + batch.solved,
      sessions: (c.sessions || 0) + (batch.newSession ? 1 : 0),
      bestGuesses,
      lastTrainedAt: Date.now()
    };
  });
}

export const newSessionKey = gameId => push(ref(db, `${base(gameId)}/sessions`)).key;

// Saves one batch: model delta, totals, leaderboard, session record and a history point
export async function saveBatch({ gameId, uid, name, session, batch, delta, epsilon }) {
  await mergeModel(gameId, delta);
  const totals = await addTotals(gameId, batch);
  await addContribution(gameId, uid, name, batch);
  const episodes = session.episodes || 0;
  await set(ref(db, `${base(gameId)}/sessions/${session.key}`), {
    uid,
    name: String(name).slice(0, 20),
    episodes,
    guesses: session.guesses || 0,
    solved: session.solved || 0,
    avgGuesses: episodes ? +(session.guesses / episodes).toFixed(3) : 0,
    durationMs: Math.max(0, Math.round(Number(session.durationMs) || 0)),
    speed: Math.max(0, +(Number(session.speed) || 0).toFixed(2)),
    at: Date.now()
  });
  const totalEpisodes = totals.episodes || 0;
  if (totalEpisodes > 0) {
    await push(ref(db, `${base(gameId)}/history`), {
      episodes: totalEpisodes,
      guesses: totals.guesses || 0,
      solved: totals.solved || 0,
      avgGuesses: +((totals.guesses || 0) / totalEpisodes).toFixed(3),
      solveRate: +((totals.solved || 0) / totalEpisodes).toFixed(3),
      epsilon: +Number(epsilon || 0).toFixed(3),
      user: String(name).slice(0, 20),
      at: Date.now()
    });
  }
}

// Live data for the page. handlers: {totals, q, contrib, history, sessions}
export function watchRL(gameId, handlers) {
  const stops = [];
  const sub = (key, last, handle) => {
    const node = ref(db, `${base(gameId)}/${key}`);
    const target = last ? query(node, limitToLast(last)) : node;
    stops.push(onValue(target,
      snap => handle(snap.val()),
      err => console.warn(`RL ${key}:`, err.message)));
  };
  sub('totals', 0, v => handlers.totals && handlers.totals(v || {}));
  sub('model/q', 0, v => handlers.q && handlers.q(v || {}));
  sub('contrib', 0, v => handlers.contrib && handlers.contrib(v || {}));
  sub('history', 40, v => handlers.history && handlers.history(Object.values(v || {}).sort((a, b) => a.at - b.at)));
  sub('sessions', 12, v => handlers.sessions && handlers.sessions(Object.values(v || {}).sort((a, b) => b.at - a.at)));
  return () => stops.forEach(stop => stop());
}
