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
export function createResults(root, { myId }) {
  return {
    render({ players, reveal, startedAt }) {
      const nodes = [];
      if (reveal) {
        const box = el('div', 'secret');
        box.append(el('small', 'hint', 'The secret was'));
        const cells = el('div', 'cells');
        cells.style.setProperty('--cols', reveal.length <= 8 ? reveal.length : Math.ceil(reveal.length / 2));
        [...reveal].forEach(d => cells.append(el('div', 'tile green', d)));
        box.append(cells);
        nodes.push(box);
      }
      const list = el('ol', 'rlist');
      for (const p of buildResults(players, startedAt)) {
        const row = el('li', 'rrow' + (p.uid === myId ? ' me' : '') + (p.rank === 1 ? ' top' : ''));
        const who = el('div', 'who');
        who.append(
          el('strong', '', p.name + (p.uid === myId ? ' (you)' : '')),
          el('small', '', p.solved ? `${plural(p.attempts)} · ${formatTime(p.time)}` : `Not solved · ${plural(p.attempts)}`)
        );
        row.append(el('span', 'rank', p.rank ? (MEDALS[p.rank - 1] ?? `#${p.rank}`) : '–'), who);
        list.append(row);
      }
      nodes.push(list);
      root.replaceChildren(...nodes);
    }
  };
}
