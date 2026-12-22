import { db } from '../core/firebase.js';
import { ref, update, onValue } from 'https://www.gstatic.com/firebasejs/13.4.0/firebase-database.js';
import { GAMES, MODES, DIFFICULTIES, DEFAULT_GAME, defaultSettings, cleanSettings, describeSettings, gameOf, maxDigits } from '../games/registry.js';
import { toast } from '../core/ui.js';

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};

function field(label, ...children) {
  const box = el('div', 'field');
  box.append(el('span', 'label', label), ...children);
  return box;
}

function segmented(label, options, pick) {
  const group = el('div', 'seg');
  group.setAttribute('role', 'radiogroup');
  group.setAttribute('aria-label', label);
  const hint = el('small', 'hint');
  const buttons = Object.entries(options).map(([key, option]) => {
    const b = el('button', 'seg-btn', option.label);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.onclick = () => pick(key);
    group.append(b);
    return [key, b];
  });
  return {
    node: field(label, group, hint),
    set(value) {
      buttons.forEach(([key, b]) => {
        b.classList.toggle('on', key === value);
        b.setAttribute('aria-checked', String(key === value));
      });
      hint.textContent = options[value].hint;
    }
  };
}

export function initSettings({ code, hostId, myId }) {
  const isHost = myId === hostId;
  const body = document.getElementById('settingsBody');
  let gameId = DEFAULT_GAME;
  let settings = defaultSettings(gameId);
  let sync = () => {};

  async function save(patch, newGame) {
    const id = newGame || gameId;
    const next = cleanSettings(id, newGame ? defaultSettings(id) : { ...settings, ...patch });
    const updates = {};
    // Only write what changed. If repeats is switched off, digits may be clamped too.
    for (const key of Object.keys(next)) if (newGame || next[key] !== settings[key]) updates[`settings/${key}`] = next[key];
    if (newGame) updates['meta/gameId'] = newGame;
    if (!Object.keys(updates).length) return;
    try { await update(ref(db, `rooms/${code}`), updates); }
    catch (err) { toast(err.message); }
  }

  if (isHost) {
    const game = el('select', 'input');
    game.setAttribute('aria-label', 'Game');
    for (const [id, g] of Object.entries(GAMES)) game.append(new Option(g.name, id));
    game.onchange = () => save({}, game.value);

    const digitsValue = el('output', 'digits-val');
    const slider = el('input', 'range');
    slider.type = 'range';
    slider.setAttribute('aria-label', 'Number of digits');
    slider.oninput = () => { digitsValue.textContent = slider.value; };
    slider.onchange = () => save({ digits: Number(slider.value) });
    const digitsRow = el('div', 'digits-row');
    digitsRow.append(slider, digitsValue);
    const digitsHint = el('small', 'hint');

    const mode = segmented('Mode', MODES, key => save({ mode: key }));
    const difficulty = segmented('Difficulty', DIFFICULTIES, key => save({ difficulty: key }));

    const repeats = el('input');
    repeats.type = 'checkbox';
    repeats.id = 'repeats';
    repeats.onchange = () => save({ repeats: repeats.checked });
    const repeatsLabel = el('label', 'check', 'Allow repeated digits');
    repeatsLabel.htmlFor = 'repeats';
    repeatsLabel.prepend(repeats);
    const repeatsHint = el('small', 'hint');

    body.replaceChildren(
      field('Game', game),
      field('Digits', digitsRow, digitsHint),
      mode.node, difficulty.node,
      field('Repeated digits', repeatsLabel, repeatsHint)
    );

    sync = () => {
      game.value = gameId;
      slider.min = gameOf(gameId).digits.min;
      slider.max = maxDigits(gameId, settings.repeats);
      slider.value = settings.digits;
      digitsValue.textContent = settings.digits;
      digitsHint.textContent = 'More digits make the secret harder to crack.';
      mode.set(settings.mode);
      difficulty.set(settings.difficulty);
      repeats.checked = settings.repeats;
      repeatsHint.textContent = settings.repeats ? 'A digit can appear more than once, like 4488.' : 'Every digit in the secret is different (max 10 digits).';
    };
  } else {
    sync = () => {
      const list = el('ul', 'facts');
      for (const [name, value] of describeSettings(gameId, settings)) {
        const row = el('li');
        row.append(el('span', '', name), el('strong', '', value));
        list.append(row);
      }
      body.replaceChildren(list, el('p', 'hint', `${MODES[settings.mode].hint} ${DIFFICULTIES[settings.difficulty].hint}`));
    };
  }

  sync();
  onValue(ref(db, `rooms/${code}/meta/gameId`), snap => {
    gameId = snap.val() in GAMES ? snap.val() : DEFAULT_GAME;
    settings = cleanSettings(gameId, settings);
    sync();
  }, err => toast(err.message));
  onValue(ref(db, `rooms/${code}/settings`), snap => {
    settings = cleanSettings(gameId, snap.val() || {});
    sync();
  }, err => toast(err.message));
}
