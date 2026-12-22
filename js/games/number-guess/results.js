// Builds the scoreboard rows. No Firebase or DOM in here, so it can be tested.
import { rankPlayers } from './logic.js';

// 83000 -> "1:23"
export function formatTime(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '–';
  const s = Math.round(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

// players: rooms/{code}/players. startedAt: rooms/{code}/meta/startedAt.
// Solvers are ranked (solved, fewest guesses, least time). Players who did not solve come last with rank null.
export function buildResults(players = {}, startedAt) {
  const list = Object.entries(players)
    .filter(([, p]) => p?.name)
    .map(([uid, p]) => ({ uid, name: p.name, solved: Boolean(p.solved), attempts: p.attempts ?? 0, solvedAt: p.solvedAt }));
  const solvers = rankPlayers(list.filter(p => p.solved)).map(p => ({
    ...p,
    time: Number.isFinite(p.solvedAt) && Number.isFinite(startedAt) ? p.solvedAt - startedAt : null
  }));
  const others = list.filter(p => !p.solved)
    .sort((a, b) => b.attempts - a.attempts || a.name.localeCompare(b.name))
    .map(p => ({ ...p, rank: null, time: null }));
  return [...solvers, ...others];
}
