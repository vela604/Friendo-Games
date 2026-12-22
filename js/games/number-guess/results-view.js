import { buildResults, formatTime } from './results.js';

const el = (tag, cls, text) => {
  const node = document.createElement(tag);
  if (cls) node.className = cls;
  if (text !== undefined) node.textContent = text;
  return node;
};
const MEDALS = ['🥇', '🥈', '🥉'];
const plural = n => `${n} ${n === 1 ? 'guess' : 'guesses'}`;

// Shows the secret and the final scoreboard. Private mode is fine too: it uses only counts and times.
// The reveal animation plays once; later updates (like a player going offline) redraw quietly.
export function createResults(root, { myId }) {
  let secretShown = false, rowsShown = false;
  return {
    render({ players, reveal, startedAt }) {
      const nodes = [];
      if (reveal) {
        const box = el('div', 'secret');
        box.append(el('small', 'hint', 'The secret was'));
        const cells = el('div', secretShown ? 'cells still' : 'cells');
        cells.style.setProperty('--cols', reveal.length <= 8 ? reveal.length : Math.ceil(reveal.length / 2));
        [...reveal].forEach((d, i) => {
          const tile = el('div', 'tile green', d);
          tile.style.setProperty('--i', i);
          cells.append(tile);
        });
        box.append(cells);
        nodes.push(box);
        secretShown = true;
      }
      const list = el('ol', rowsShown ? 'rlist' : 'rlist enter');
      for (const p of buildResults(players, startedAt)) {
        const row = el('li', 'rrow' + (p.uid === myId ? ' me' : '') + (p.rank === 1 ? ' top' : ''));
        row.style.setProperty('--i', list.children.length);
        const who = el('div', 'who');
        who.append(
          el('strong', '', p.name + (p.uid === myId ? ' (you)' : '')),
          el('small', '', p.solved ? `${plural(p.attempts)} · ${formatTime(p.time)}` : `Not solved · ${plural(p.attempts)}`)
        );
        row.append(el('span', 'rank', p.rank ? (MEDALS[p.rank - 1] ?? `#${p.rank}`) : '–'), who);
        list.append(row);
      }
      nodes.push(list);
      rowsShown = true;
      root.replaceChildren(...nodes);
    }
  };
}
