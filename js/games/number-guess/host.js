import { db } from '../../core/firebase.js';
import { ref, get, update, onValue, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { generateSecret } from './logic.js';
import { judgeGuess, isRoundOver } from './referee.js';

// Lobby: create the secret and open the round. The secret goes only to secrets/{code} (host-only).
export async function startRound({ code, settings, playerIds }) {
  const secret = generateSecret(settings.digits, settings.repeats);
  const updates = {
    [`secrets/${code}`]: secret,
    [`rooms/${code}/guesses`]: null,
    [`rooms/${code}/progress`]: null,
    [`rooms/${code}/reveal`]: null,
    [`rooms/${code}/meta/status`]: 'playing',
    [`rooms/${code}/meta/startedAt`]: serverTimestamp()
  };
  for (const uid of playerIds) {
    updates[`rooms/${code}/players/${uid}/attempts`] = 0;
    updates[`rooms/${code}/players/${uid}/solved`] = false;
    updates[`rooms/${code}/players/${uid}/solvedAt`] = null;
  }
  await update(ref(db), updates);
}

// Host ends the round early: the secret is copied to the room so everyone can see it.
export async function endRound({ code }) {
  const secret = (await get(ref(db, `secrets/${code}`))).val();
  if (!secret) throw new Error('The secret for this round is missing.');
  await update(ref(db, `rooms/${code}`), { 'meta/status': 'finished', reveal: secret });
}

// Game page (host only): checks every new guess and writes the feedback.
// Returns a function that stops checking.
export async function runHost({ code, settings }) {
  const secret = (await get(ref(db, `secrets/${code}`))).val();
  if (!secret || secret.length !== settings.digits) throw new Error('The secret for this round is missing.');
  const roomRef = ref(db, `rooms/${code}`);
  let players = (await get(ref(db, `rooms/${code}/players`))).val() || {};
  const solved = new Set(Object.keys(players).filter(id => players[id].solved));
  const counts = {}, seen = new Set();
  let tree = {}, running = false, again = false, stopped = false, retry = null;

  async function handle() {
    const pending = [];
    for (const [uid, list] of Object.entries(tree)) {
      counts[uid] ??= Object.values(list).filter(g => g.result).length;
      for (const [pid, g] of Object.entries(list)) {
        if (!g.result && !seen.has(pid)) pending.push({ uid, pid, value: g.value, at: g.at ?? 0 });
      }
    }
    pending.sort((a, b) => a.at - b.at);
    for (const p of pending) {
      seen.add(p.pid);
      const known = Boolean(players[p.uid]?.name);
      const verdict = judgeGuess({
        secret, settings, ...p, attempts: counts[p.uid],
        alreadySolved: solved.has(p.uid) || !known, now: p.at || serverTimestamp() // time of the guess, not of the check
      });
      try { await update(roomRef, verdict.updates); }
      catch (err) { seen.delete(p.pid); throw err; }
      if (!verdict.ignored) {
        counts[p.uid] = verdict.attempts;
        if (verdict.solved) solved.add(p.uid);
      }
    }
    if (pending.length && isRoundOver(players, solved)) {
      await update(roomRef, { 'meta/status': 'finished', reveal: secret });
    }
  }

  async function pump() {
    if (stopped) return;
    if (running) { again = true; return; }
    running = true;
    try {
      do { again = false; await handle(); } while (again);
    } catch (err) {
      console.warn('Host check failed', err);
      clearTimeout(retry);
      retry = setTimeout(pump, 3000); // try again, so a guess is never stuck on "Checking"
    }
    running = false;
  }

  const stopPlayers = onValue(ref(db, `rooms/${code}/players`), snap => { players = snap.val() || {}; });
  const stopGuesses = onValue(ref(db, `rooms/${code}/guesses`), snap => { tree = snap.val() || {}; pump(); });
  return () => { stopped = true; clearTimeout(retry); stopPlayers(); stopGuesses(); };
}
