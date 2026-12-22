import { db, signIn } from './firebase.js';
import { DEFAULT_GAME, defaultSettings } from '../games/registry.js';
import { ref, get, set, update, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';

const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const MAX_PLAYERS = 8;
const newCode = () => Array.from(crypto.getRandomValues(new Uint8Array(6)), n => CHARS[n % CHARS.length]).join('');
const read = async path => (await get(ref(db, path))).val();

export async function createRoom(name) {
  const user = await signIn();
  let code = newCode();
  while (await read(`rooms/${code}/meta`)) code = newCode();
  // meta must be written first: the rules use it to recognise the host
  await set(ref(db, `rooms/${code}/meta`), {
    hostId: user.uid, gameId: DEFAULT_GAME, status: 'lobby', createdAt: serverTimestamp()
  });
  await set(ref(db, `rooms/${code}/settings`), defaultSettings(DEFAULT_GAME));
  await update(ref(db, `rooms/${code}/players/${user.uid}`), { name, joinedAt: serverTimestamp(), online: true });
  return code;
}

export async function joinRoom(code, name) {
  const user = await signIn();
  const meta = await read(`rooms/${code}/meta`);
  if (!meta) throw new Error('No room found with that code.');
  if (await read(`rooms/${code}/kicked/${user.uid}`)) throw new Error('The host removed you from this room.');
  const players = (await read(`rooms/${code}/players`)) || {};
  const returning = Boolean(players[user.uid]);
  if (!returning && meta.status !== 'lobby') throw new Error('This game has already started.');
  if (!returning && Object.keys(players).length >= MAX_PLAYERS) throw new Error('This room is full.');
  const data = { name, online: true };
  if (!returning) data.joinedAt = serverTimestamp();
  await update(ref(db, `rooms/${code}/players/${user.uid}`), data);
  return code;
}
