import { play } from '../../core/sound.js';

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const KEYS = ['1', '2', '3', '4', '5', 'back', '6', '7', '8', '9', '0', 'go']; // two rows of six
const LABELS = { back: '⌫', go: 'Go' };
const NAMES = { back: 'Delete', go: 'Submit guess' };

// onSubmit(value) must return '' when the guess was sent, or an error message
export function createBoard({ inputRoot, historyRoot, digits, repeats, onSubmit }) {
  const cols = digits <= 8 ? digits : Math.ceil(digits / 2);
  const grid = cls => {
    const box = el('div', `cells ${cls}`.trim());
    box.style.setProperty('--cols', cols);
    return box;
  };
  let value = '', locked = true, busy = false;

  const slots = grid('slots');
  slots.style.setProperty('--cols', digits); // always one row
  slots.setAttribute('aria-label', 'Your guess');
  const slotTiles = Array.from({ length: digits }, () => slots.appendChild(el('div', 'tile')));
  const pad = el('div', 'keypad');
  const buttons = {};
  for (const k of KEYS) {
    const b = el('button', k === 'go' ? 'key go' : 'key', LABELS[k] ?? k);
    b.type = 'button';
    b.setAttribute('aria-label', NAMES[k] ?? k);
    b.onclick = () => press(k);
    buttons[k] = b;
    pad.append(b);
  }
  inputRoot.replaceChildren(slots, pad);

  const list = el('div', 'list');
  const empty = el('p', 'hint', 'No guesses yet.');
  historyRoot.replaceChildren(empty, list);
  const rows = new Map();

  function refresh() {
    slotTiles.forEach((tile, i) => {
      const next = value[i] ?? '';
      if (next && tile.textContent !== next) { tile.classList.remove('pop'); void tile.offsetWidth; tile.classList.add('pop'); }
      tile.textContent = next;
      tile.classList.toggle('cursor', !locked && i === value.length);
    });
    const full = value.length === digits;
    for (const k of KEYS) {
      if (k === 'back') buttons[k].disabled = locked || !value;
      else if (k === 'go') buttons[k].disabled = locked || busy || !full;
      else buttons[k].disabled = locked || full || (!repeats && value.includes(k));
    }
  }

  function shake() {
    play('error');
    slots.classList.remove('shake');
    void slots.offsetWidth;
    slots.classList.add('shake');
  }

  async function press(k) {
    if (locked || busy) return;
    if (k === 'back') { value = value.slice(0, -1); play('back'); }
    else if (k === 'go') {
      if (value.length !== digits) return;
      busy = true;
      refresh();
      const error = await onSubmit(value);
      busy = false;
      if (!error) value = '';
      else shake();
    } else if (value.length < digits && (repeats || !value.includes(k))) { value += k; play('tap'); }
    refresh();
  }

  const onKey = e => {
    if (e.ctrlKey || e.metaKey || e.altKey) return;
    if (/^[0-9]$/.test(e.key)) press(e.key);
    else if (e.key === 'Backspace') press('back');
    else if (e.key === 'Enter') press('go');
    else return;
    e.preventDefault();
  };
  document.addEventListener('keydown', onKey);

  function buildRow(guess) {
    const node = el('div', 'guess-row');
    const cells = grid('');
    const tiles = [...guess].map((d, i) => {
      const tile = cells.appendChild(el('div', 'tile', d));
      tile.style.setProperty('--i', i);
      return tile;
    });
    const info = el('small');
    node.append(cells, info);
    return { node, tiles, info };
  }

  function paint(row, entry) {
    const r = entry.result;
    const marks = r?.marks ?? '';
    const reveal = Boolean(r && row.pending);
    row.tiles.forEach((tile, i) => {
      const cls = 'tile' + (marks[i] === 'g' ? ' green' : marks[i] === 'y' ? ' yellow' : '');
      if (tile.dataset.cls === cls && !reveal) return; // unchanged: do not restart the animation
      tile.dataset.cls = cls;
      tile.className = cls + (reveal ? ' reveal' : '');
    });
    if (reveal) { row.pending = false; play(r.green === digits ? 'win' : 'flip'); }
    row.info.textContent = r ? `${r.green} correct place, ${r.yellow} wrong place` : 'Checking…';
    row.node.classList.toggle('pending', !r);
  }

  // entries: [{id, value, result?}] oldest first. Newest is shown on top.
  function setHistory(entries) {
    const ids = new Set(entries.map(e => e.id));
    for (const [id, row] of rows) if (!ids.has(id)) { row.node.remove(); rows.delete(id); }
    for (const entry of entries) {
      let row = rows.get(entry.id);
      if (!row) {
        row = buildRow(entry.value);
        row.pending = !entry.result;
        rows.set(entry.id, row);
        list.prepend(row.node);
      }
      paint(row, entry);
    }
    empty.hidden = rows.size > 0;
  }

  refresh();
  return {
    setLocked(flag) { locked = flag; refresh(); },
    setHistory,
    destroy() { document.removeEventListener('keydown', onKey); }
  };
}
