import { db, signIn } from '../core/firebase.js';
import { trackPresence } from '../core/player.js';
import { ref, get, update, onValue } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { toast } from '../core/ui.js';
import { initSettings } from './lobby-settings.js';
import { initStart } from './lobby-start.js';

const $ = id => document.getElementById(id);
const code = (new URLSearchParams(location.search).get('code') || '').toUpperCase();
const link = new URL(`index.html?code=${code}#join`, location.href).href;
let players = {}, hostId, myId, armed;

function render() {
  const list = Object.entries(players)
    .filter(([, p]) => p.name)
    .sort((a, b) => a[1].joinedAt - b[1].joinedAt);
  $('count').textContent = `Players (${list.length}/8)`;
  $('players').replaceChildren(...list.map(([uid, p]) => {
    const row = document.createElement('li');
    row.className = p.online ? 'player' : 'player offline';
    const name = document.createElement('span');
    name.textContent = p.name + (uid === myId ? ' (you)' : '');
    const info = document.createElement('small');
    info.textContent = [uid === hostId && 'Host', p.online ? 'Online' : 'Offline'].filter(Boolean).join(', ');
    row.append(name, info);
    if (myId === hostId && uid !== myId) {
      const kick = document.createElement('button');
      kick.className = 'btn small';
      kick.textContent = armed === uid ? 'Confirm' : 'Remove';
      kick.onclick = () => remove(uid);
      row.append(kick);
    }
    return row;
  }));
}

async function remove(uid) {
  if (armed !== uid) { armed = uid; return render(); }
  armed = null;
  try {
    await update(ref(db, `rooms/${code}`), { [`kicked/${uid}`]: true, [`players/${uid}`]: null });
  } catch (err) { toast(err.message); }
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    toast('Copied.');
  } catch {
    // Clipboard is blocked on plain http, so show the text for manual copy
    $('manual').hidden = false;
    $('manual').value = text;
    $('manual').select();
  }
}

$('copyCode').onclick = () => copy(code);
$('share').onclick = async () => {
  if (!navigator.share) return copy(link);
  try { await navigator.share({ title: 'GameHub', text: `Join my room: ${code}`, url: link }); }
  catch (err) { if (err.name !== 'AbortError') copy(link); }
};

try {
  const user = await signIn();
  myId = user.uid;
  const valid = /^[A-Z0-9]{6}$/.test(code);
  if (!valid || !(await get(ref(db, `rooms/${code}/players/${myId}`))).exists()) {
    location.replace(`index.html?code=${encodeURIComponent(code)}#join`);
  } else {
    hostId = (await get(ref(db, `rooms/${code}/meta/hostId`))).val();
    $('roomCode').textContent = code;
    $('note').textContent = myId === hostId ? 'You are the host. Share the code with your friends.' : 'Waiting for the host to start.';
    initSettings({ code, hostId, myId });
    initStart({ code, isHost: myId === hostId, getPlayers: () => players });
    const stopPresence = trackPresence(code, myId);
    const stopPlayers = onValue(ref(db, `rooms/${code}/players`), snap => {
      players = snap.val() || {};
      if (!players[myId]?.name) {
        stopPresence(); stopPlayers();
        players = {};
        $('note').textContent = 'The host removed you from this room.';
      }
      render();
    }, err => toast(err.message));
  }
} catch (err) { toast(err.message); }
