import { db } from '../core/firebase.js';
import { ref, get, onValue } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { startRound } from '../games/number-guess/host.js';
import { cleanSettings, DEFAULT_GAME, GAMES } from '../games/registry.js';
import { toast } from '../core/ui.js';

export function initStart({ code, isHost, getPlayers }) {
  // Everyone follows the host into the game
  const go = () => { location.href = `game.html?code=${code}`; };
  let starting = false; // the host moves on only after the start is saved
  onValue(ref(db, `rooms/${code}/meta/status`), snap => {
    if (snap.val() === 'playing' && !starting) go();
  });
  if (!isHost) return;
  const button = document.getElementById('start');
  button.hidden = false;
  button.onclick = async () => {
    button.disabled = true;
    starting = true;
    try {
      const gameId = (await get(ref(db, `rooms/${code}/meta/gameId`))).val();
      if (!(gameId in GAMES)) throw new Error('Pick a game first.');
      const raw = (await get(ref(db, `rooms/${code}/settings`))).val();
      const settings = cleanSettings(gameId || DEFAULT_GAME, raw || {});
      const playerIds = Object.entries(getPlayers()).filter(([, p]) => p.name).map(([id]) => id);
      await startRound({ code, settings, playerIds });
      go();
    } catch (err) {
      starting = false;
      toast(err.message);
      button.disabled = false;
    }
  };
}
