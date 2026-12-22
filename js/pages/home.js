import { isConfigured, signIn, watchConnection } from '../core/firebase.js';
import { createRoom, joinRoom } from '../core/room.js';
import { savedName, saveName } from '../core/player.js';
import { toast } from '../core/ui.js';

const $ = id => document.getElementById(id);
const nameInput = $('name');
nameInput.value = savedName();
$('code').value = new URLSearchParams(location.search).get('code') || '';

async function enter(button, action) {
  const name = nameInput.value.trim();
  if (!name) { nameInput.focus(); return toast('Enter your name first.'); }
  saveName(name);
  button.disabled = true;
  try {
    const code = await action(name);
    location.href = `lobby.html?code=${code}`;
  } catch (err) {
    toast(err.message);
    button.disabled = false;
  }
}

$('create').onclick = e => enter(e.currentTarget, createRoom);
$('joinForm').onsubmit = e => {
  e.preventDefault();
  const code = $('code').value.trim().toUpperCase();
  if (!/^[A-Z0-9]{6}$/.test(code)) return toast('The room code has 6 letters or numbers.');
  enter(e.submitter, name => joinRoom(code, name));
};

const status = $('status');
if (!isConfigured) status.textContent = 'Firebase is not set up yet.';
else signIn()
  .then(() => watchConnection(on => status.textContent = on ? 'Connected to Firebase' : 'Connecting…'))
  .catch(err => status.textContent = `Could not sign in: ${err.code}`);
