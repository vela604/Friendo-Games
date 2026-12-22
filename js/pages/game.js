import { db, signIn } from '../core/firebase.js';
import { trackPresence } from '../core/player.js';
import { ref, get, set, push, onValue, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { toast } from '../core/ui.js';
import { cleanSettings, MODES, DIFFICULTIES, DEFAULT_GAME } from '../games/registry.js';
import { createBoard } from '../games/number-guess/view.js';
import { createPlayersView } from '../games/number-guess/players-view.js';
import { validateGuess } from '../games/number-guess/logic.js';
import { runHost } from '../games/number-guess/host.js';

const $ = id => document.getElementById(id);
const code = (new URLSearchParams(location.search).get('code') || '').toUpperCase();
const once = async path => (await get(ref(db, path))).val();

async function main() {
  const user = await signIn();
  const myId = user.uid;
  const goHome = () => location.replace(`index.html?code=${encodeURIComponent(code)}#join`);
  if (!/^[A-Z0-9]{6}$/.test(code) || !(await once(`rooms/${code}/players/${myId}`))) return goHome();
  const meta = await once(`rooms/${code}/meta`);
  if (!meta) return goHome();
  if (meta.status === 'lobby') return location.replace(`lobby.html?code=${code}`);

  const settings = cleanSettings(meta.gameId ?? DEFAULT_GAME, (await once(`rooms/${code}/settings`)) || {});
  const isHost = meta.hostId === myId;
  const state = { entries: [], me: {}, hostOnline: true, finished: meta.status === 'finished', reveal: null };
  const data = { players: {}, guesses: {}, progress: {} };

  $('roomTag').textContent = code;
  $('chips').replaceChildren(...[
    `${settings.digits} digits`, MODES[settings.mode].label, DIFFICULTIES[settings.difficulty].label,
    settings.repeats ? 'Repeats allowed' : 'No repeats'
  ].map(text => Object.assign(document.createElement('span'), { className: 'chip', textContent: text })));
  $('modeNote').textContent = MODES[settings.mode].hint;
  $('back').href = `lobby.html?code=${code}`;

  async function submit(value) {
    const error = validateGuess(value, settings);
    if (error) { toast(error); return error; }
    try {
      await set(push(ref(db, `rooms/${code}/guesses/${myId}`)), { value, at: serverTimestamp() });
      return '';
    } catch (err) { toast(err.message); return err.message; }
  }

  const board = createBoard({
    inputRoot: $('board'), historyRoot: $('history'),
    digits: settings.digits, repeats: settings.repeats, onSubmit: submit
  });
  const others = createPlayersView($('gamePlayers'), {
    digits: settings.digits, mode: settings.mode, myId, hostId: meta.hostId
  });

  function render() {
    const pending = state.entries.some(e => !e.result);
    let note = 'Enter your guess.', lock = false;
    if (state.finished) {
      note = state.reveal ? `Round over. The secret was ${state.reveal}.` : 'Round over.';
      lock = true;
    } else if (state.me.solved) {
      note = `You cracked it in ${state.me.attempts} ${state.me.attempts === 1 ? 'guess' : 'guesses'}. Waiting for the others…`;
      lock = true;
    } else if (pending) {
      note = state.hostOnline || isHost ? 'Checking your guess…' : 'The host is offline. Your guess is checked when they are back.';
      lock = true;
    }
    board.setLocked(lock);
    $('boardNote').textContent = note;
    $('back').hidden = !state.finished;
  }

  let stopHost = () => {};
  if (isHost && meta.status === 'playing') stopHost = await runHost({ code, settings });
  const stopPresence = trackPresence(code, myId);

  onValue(ref(db, `rooms/${code}/meta`), snap => {
    const m = snap.val();
    if (!m) return goHome();
    if (m.status === 'lobby') return location.replace(`lobby.html?code=${code}`);
    if (m.startedAt !== meta.startedAt) return location.reload(); // a new round began
    state.finished = m.status === 'finished';
    if (state.finished) stopHost();
    render();
  }, err => toast(err.message));
  onValue(ref(db, `rooms/${code}/reveal`), snap => { state.reveal = snap.val(); render(); });
  onValue(ref(db, `rooms/${code}/players`), snap => {
    data.players = snap.val() || {};
    const me = data.players[myId];
    if (!me?.name) { stopPresence(); stopHost(); return goHome(); } // removed by the host
    state.me = me;
    state.hostOnline = data.players[meta.hostId]?.online !== false;
    others.render(data);
    render();
  }, err => toast(err.message));
  // Common: everyone's guesses. Private: only the counts the host publishes in progress/.
  const live = settings.mode === 'common' ? 'guesses' : 'progress';
  onValue(ref(db, `rooms/${code}/${live}`), snap => {
    data[live] = snap.val() || {};
    others.render(data);
  }, err => console.warn(`Cannot read ${live}`, err));
  onValue(ref(db, `rooms/${code}/guesses/${myId}`), snap => {
    state.entries = Object.entries(snap.val() || {})
      .map(([id, g]) => ({ id, value: g.value, result: g.result, at: g.at ?? Infinity }))
      .sort((a, b) => (a.at > b.at) - (a.at < b.at));
    board.setHistory(state.entries);
    render();
  }, err => toast(err.message));
  render();
}

main().catch(err => toast(err.message));
