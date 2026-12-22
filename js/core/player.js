import { db } from './firebase.js';
import { ref, set, onValue, onDisconnect } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';

export function savedName() {
  try { return localStorage.getItem('gh-name') || ''; } catch { return ''; }
}
export function saveName(name) {
  try { localStorage.setItem('gh-name', name); } catch { /* storage blocked */ }
}

// Marks the player online, and offline automatically when the connection drops
export function trackPresence(code, uid) {
  const online = ref(db, `rooms/${code}/players/${uid}/online`);
  return onValue(ref(db, '.info/connected'), async snap => {
    if (snap.val() !== true) return;
    try {
      await onDisconnect(online).set(false);
      await set(online, true);
    } catch (err) { console.warn('Presence failed', err); }
  });
}
