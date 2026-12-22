const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const counts = r => `${r.green} correct place, ${r.yellow} wrong place`;

// Common mode: you see the other players' guesses. Private mode: only counts, never the digits.
export function createPlayersView(root, { digits, mode, myId, hostId }) {
  const cols = digits <= 8 ? digits : Math.ceil(digits / 2);

  function commonRows(list = {}) {
    return Object.values(list)
      .filter(g => g.result)
      .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
      .map(g => {
        const row = el('div', 'prow mini');
        const cells = el('div', 'cells');
        cells.style.setProperty('--cols', cols);
        const marks = g.result.marks ?? '';
        [...g.value].forEach((d, i) => {
          cells.append(el('div', 'tile' + (marks[i] === 'g' ? ' green' : marks[i] === 'y' ? ' yellow' : ''), d));
        });
        row.append(cells, el('small', '', counts(g.result)));
        return row;
      });
  }

  function privateRows(list = {}) {
    const keys = Object.keys(list).sort(); // push ids are in time order
    return keys.map((key, i) => el('div', 'prow', `Guess ${i + 1}: ${counts(list[key])}`)).reverse();
  }

  function card(uid, p, { guesses, progress }) {
    const box = el('li', p.online === false ? 'pcard offline' : 'pcard');
    const head = el('div', 'phead');
    const attempts = p.attempts ?? 0;
    head.append(
      el('strong', '', p.name + (uid === myId ? ' (you)' : '')),
      el('small', '', [uid === hostId && 'Host', p.online === false ? 'Offline' : 'Online'].filter(Boolean).join(', ')),
      el('span', p.solved ? 'badge ok' : 'badge', p.solved ? `Guessed in ${attempts}` : `${attempts} ${attempts === 1 ? 'guess' : 'guesses'}`)
    );
    box.append(head);
    if (uid !== myId) { // your own guesses are already shown above
      const rows = mode === 'common' ? commonRows(guesses[uid]) : privateRows(progress[uid]);
      if (rows.length) { const wrap = el('div', 'prows'); wrap.append(...rows); box.append(wrap); }
    }
    return box;
  }

  return {
    render({ players = {}, guesses = {}, progress = {} }) {
      const list = Object.entries(players).filter(([, p]) => p.name).sort((a, b) => (a[1].joinedAt ?? 0) - (b[1].joinedAt ?? 0));
      root.replaceChildren(...list.map(([uid, p]) => card(uid, p, { guesses, progress })));
    }
  };
}
