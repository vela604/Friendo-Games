import { db, signIn } from '../core/firebase.js';
import { trackPresence } from '../core/player.js';
import { ref, get, set, push, update, onValue, serverTimestamp } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { toast } from '../core/ui.js';
import { play, bindMute } from '../core/sound.js';
import { cleanSettings, MODES, DIFFICULTIES, DEFAULT_GAME } from '../games/registry.js';
import { createBoard } from '../games/number-guess/view.js';
import { createPlayersView } from '../games/number-guess/players-view.js';
import { validateGuess } from '../games/number-guess/logic.js';
import { createResults } from '../games/number-guess/results-view.js';
import { runHost, startRound, endRound } from '../games/number-guess/host.js';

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
  const state = { entries: [], me: {}, hostOnline: true, finished: meta.status === 'finished', reveal: null, startedAt: meta.startedAt };
  const data = { players: {}, guesses: {}, progress: {} };

  $('roomTag').textContent = code;
  bindMute($('mute'));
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

  const results = createResults($('results'), { myId });

  // Two tabs above the keypad: your own guesses, and the other players
  const tabs = { guesses: [$('tabGuesses'), $('paneGuesses')], players: [$('tabPlayers'), $('panePlayers')] };
  function showTab(name) {
    for (const [key, [button, pane]] of Object.entries(tabs)) {
      button.classList.toggle('on', key === name);
      button.setAttribute('aria-selected', String(key === name));
      pane.hidden = key !== name;
    }
  }
  for (const [key, [button]] of Object.entries(tabs)) button.onclick = () => showTab(key);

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
    const last = state.entries.at(-1);
    if (!lock && last?.result) note = `Last guess ${last.value}: ${last.result.green} correct place, ${last.result.yellow} wrong place`;
    board.setLocked(lock);
    $('boardNote').textContent = note;
    $('dock').hidden = state.finished;
    $('dock').classList.toggle('done', Boolean(state.me.solved) && !state.finished);
    $('resultsBox').hidden = !state.finished;
    $('endRound').hidden = !isHost || state.finished;
    $('playAgain').hidden = $('toLobby').hidden = !isHost || !state.finished;
    $('back').hidden = isHost || !state.finished;
    if (state.finished) results.render({ players: data.players, reveal: state.reveal, startedAt: state.startedAt });
  }

  // Host controls. End round needs a second tap so it cannot happen by accident.
  let armedEnd = null;
  $('endRound').onclick = async () => {
    const button = $('endRound');
    if (!armedEnd) {
      button.textContent = 'Tap again to end';
      armedEnd = setTimeout(() => { armedEnd = null; button.textContent = 'End round'; }, 4000);
      return;
    }
    clearTimeout(armedEnd); armedEnd = null;
    button.textContent = 'End round';
    button.disabled = true;
    try { await endRound({ code }); }
    catch (err) { toast(err.message); button.disabled = false; }
  };
  $('playAgain').onclick = async () => {
    const button = $('playAgain');
    button.disabled = true;
    try {
      const playerIds = Object.entries(data.players).filter(([, p]) => p.name).map(([id]) => id);
      await startRound({ code, settings, playerIds }); // everyone reloads when startedAt changes
    } catch (err) { toast(err.message); button.disabled = false; }
  };
  $('toLobby').onclick = async () => {
    $('toLobby').disabled = true;
    try {
      await update(ref(db), {
        [`rooms/${code}/meta/status`]: 'lobby', [`rooms/${code}/reveal`]: null, [`secrets/${code}`]: null
      });
    } catch (err) { toast(err.message); $('toLobby').disabled = false; }
  };

  let stopHost = () => {};
  if (isHost && meta.status === 'playing') {
    try { stopHost = await runHost({ code, settings }); }
    catch (err) { toast(err.message); } // the page still opens, so the host can end the round
  }
  const stopPresence = trackPresence(code, myId);

  onValue(ref(db, `rooms/${code}/meta`), snap => {
    const m = snap.val();
    if (!m) return goHome();
    if (m.status === 'lobby') return location.replace(`lobby.html?code=${code}`);
    if (m.startedAt !== meta.startedAt) return location.reload(); // a new round began
    if (m.status === 'finished' && !state.finished) play('end');
    state.finished = m.status === 'finished';
    state.startedAt = m.startedAt;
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
