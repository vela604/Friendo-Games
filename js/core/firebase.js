import { initializeApp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-app.js';
import { getAuth, signInAnonymously } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-auth.js';
import { getDatabase, ref, onValue } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { firebaseConfig } from './firebase-config.js';

export const isConfigured = !Object.values(firebaseConfig).some(v => v.includes('PASTE_'));
const app = isConfigured ? initializeApp(firebaseConfig) : null;
export const auth = app && getAuth(app);
export const db = app && getDatabase(app);

// Resolves with the signed-in anonymous user
export async function signIn() {
  if (!isConfigured) throw new Error('Add your keys in js/core/firebase-config.js');
  await auth.authStateReady();
  return auth.currentUser ?? (await signInAnonymously(auth)).user;
}

export function watchConnection(callback) {
  return onValue(ref(db, '.info/connected'), snap => callback(snap.val() === true));
}
