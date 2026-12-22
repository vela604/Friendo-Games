// Decides what the host writes for one guess. No Firebase in here, so it can be tested.
import { checkGuess } from './logic.js';

// Returns {updates, ignored?, solved?, attempts?}. Paths in updates are relative to rooms/{code}.
// now: the time to store as solvedAt (the host passes the Firebase server timestamp)
export function judgeGuess({ secret, settings, uid, pid, value, attempts, alreadySolved, now = Date.now() }) {
  const base = `guesses/${uid}/${pid}`;
  const verdict = alreadySolved ? { error: 'already solved' } : checkGuess(secret, value, settings);
  if (verdict.error) return { updates: { [base]: null }, ignored: true }; // extra or invalid guess: remove it
  const { result, solved } = verdict;
  const updates = {
    [`${base}/result`]: result,
    [`players/${uid}/attempts`]: attempts + 1,
    [`progress/${uid}/${pid}`]: { green: result.green, yellow: result.yellow }
  };
  if (solved) {
    updates[`players/${uid}/solved`] = true;
    updates[`players/${uid}/solvedAt`] = now;
  }
  return { updates, solved, attempts: attempts + 1 };
}

// The round ends when every player in the room has solved the secret
export function isRoundOver(players, solved) {
  const ids = Object.keys(players).filter(id => players[id]?.name);
  return ids.length > 0 && ids.every(id => solved.has(id));
}
