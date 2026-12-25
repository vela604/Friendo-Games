import { signIn } from '../core/firebase.js';
import { savedName, saveName } from '../core/player.js';
import { toast } from '../core/ui.js';
import { GAMES, DEFAULT_GAME, MODES, DIFFICULTIES, gameOf, defaultSettings, cleanSettings, maxDigits } from '../games/registry.js';
import * as RL from '../rl/number-guess.js';
import { lineChart, barChart } from '../rl/charts.js';
import { watchRL, newSessionKey, saveBatch } from '../rl/store.js';

const $ = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const gameId = params.get('game') in GAMES ? params.get('game') : DEFAULT_GAME;
const rl = { 'number-guess': RL }[gameId] || RL;
const game = gameOf(gameId);
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms));
const fmtInt = n => Number(n || 0).toLocaleString();
const fmtShort = n => (Number(n) >= 1000 ? `${(Number(n) / 1000).toFixed(1)}k` : String(Math.round(Number(n) || 0)));
const fmtDuration = ms => {
  const sec = Math.max(0, Number(ms) || 0) / 1000;
  return sec < 60 ? `${sec.toFixed(1)}s` : `${Math.floor(sec / 60)}m ${Math.round(sec % 60)}s`;
};
const fmtSpeed = eps => {
  const n = Number(eps) || 0;
  return n >= 1000 ? `${(n / 1000).toFixed(1)}k eps/s` : `${Math.round(n)} eps/s`;
};
const epsilonFor = episodes => Math.max(0.05, 0.5 / (1 + episodes / 1500));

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
  const buttons = {};
  for (const [key, option] of Object.entries(options)) {
    const b = el('button', 'seg-btn', option.label);
    b.type = 'button';
    b.setAttribute('role', 'radio');
    b.onclick = () => pick(key);
    group.append(b);
    buttons[key] = b;
  }
  return {
    node: field(label, group, hint),
    set(value) {
      for (const [key, b] of Object.entries(buttons)) {
        b.classList.toggle('on', key === value);
        b.setAttribute('aria-checked', String(key === value));
      }
      hint.textContent = options[value]?.hint || '';
    }
  };
}

function timeAgo(at) {
  const sec = Math.max(0, Math.round((Date.now() - (Number(at) || 0)) / 1000));
  if (sec < 60) return 'just now';
  if (sec < 3600) return `${Math.floor(sec / 60)}m ago`;
  if (sec < 86400) return `${Math.floor(sec / 3600)}h ago`;
  return `${Math.floor(sec / 86400)}d ago`;
}

// Settings controls in the same style as the lobby (digits, mode, difficulty, repeats)
// allDigits hides the digits slider, so training covers every digit length.
function buildSettings(root, { showMode, allDigits, start }) {
  let s = cleanSettings(gameId, { ...defaultSettings(gameId), ...start });
  const slider = allDigits ? null : el('input', 'range');
  const out = el('output', 'digits-val');
  const digitsHint = el('small', 'hint', 'More digits make the game harder.');
  const fields = [];
  if (slider) {
    slider.type = 'range';
    slider.min = game.digits.min;
    slider.setAttribute('aria-label', 'Number of digits');
    slider.oninput = () => { out.textContent = slider.value; };
    slider.onchange = () => set({ digits: Number(slider.value) });
    const digitsRow = el('div', 'digits-row');
    digitsRow.append(slider, out);
    fields.push(field('Digits', digitsRow, digitsHint));
  }
  const difficulty = segmented('Difficulty', DIFFICULTIES, key => set({ difficulty: key }));
  const mode = showMode ? segmented('Mode', MODES, key => set({ mode: key })) : null;
  const repeatsInput = el('input');
  repeatsInput.type = 'checkbox';
  const repeatsLabel = el('label', 'check', 'Allow repeated digits');
  repeatsLabel.htmlFor = `repeats-${showMode ? 'test' : 'train'}`;
  repeatsInput.id = repeatsLabel.htmlFor;
  repeatsLabel.prepend(repeatsInput);
  repeatsInput.onchange = () => set({ repeats: repeatsInput.checked });
  const repeatsHint = el('small', 'hint');
  if (mode) fields.push(mode.node);
  fields.push(difficulty.node, field('Repeated digits', repeatsLabel, repeatsHint));
  root.replaceChildren(...fields);

  function sync() {
    if (slider) {
      slider.max = maxDigits(gameId, s.repeats);
      slider.value = s.digits;
      out.textContent = s.digits;
    }
    difficulty.set(s.difficulty);
    if (mode) mode.set(s.mode);
    repeatsInput.checked = s.repeats;
    repeatsHint.textContent = s.repeats ? 'A digit can appear more than once, like 4488.' : 'Every digit is different (max 10 digits).';
  }
  function set(patch) {
    s = cleanSettings(gameId, { ...s, ...patch });
    sync();
  }
  sync();
  return { get: () => ({ ...s }) };
}

function digitChoices(repeats) {
  const choices = [];
  for (let d = game.digits.min; d <= maxDigits(gameId, repeats); d++) choices.push(d);
  return choices;
}

const state = { q: {}, totals: {}, contrib: {}, history: [], sessions: [], uid: null };
let trainPanel, testPanel, session = null, testing = false;

// ---------- Analysis and charts ----------

function bestFromContrib() {
  const best = Object.values(state.contrib)
    .map(c => Number(c.bestGuesses) || 0)
    .filter(v => v > 0);
  return best.length ? `${Math.min(...best)} guesses` : '—';
}

let raf = 0;
function scheduleAnalysis() {
  if (raf) return;
  raf = requestAnimationFrame(() => { raf = 0; renderAnalysis(); });
}

function renderAnalysis() {
  const t = state.totals;
  const episodes = Number(t.episodes) || 0;
  const players = Object.keys(state.contrib).length;
  const stats = [
    ['Episodes trained', fmtInt(episodes)],
    ['Total guesses', fmtInt(t.guesses)],
    ['Solve rate', `${episodes ? Math.round(((t.solved || 0) / episodes) * 100) : 0}%`],
    ['Avg guesses', episodes ? ((t.guesses || 0) / episodes).toFixed(2) : '—'],
    ['Training sessions', fmtInt(t.sessions)],
    ['Players trained', players],
    ['Exploration ε', epsilonFor(episodes).toFixed(2)],
    ['Best round', bestFromContrib()]
  ];
  $('stats').replaceChildren(...stats.map(([label, value]) => {
    const box = el('div', 'stat');
    box.append(el('small', '', label), el('strong', '', value));
    return box;
  }));

  const hist = state.history;
  lineChart($('chartGuesses'), hist.map(h => h.avgGuesses), {
    color: '#4fd8eb', format: v => (Math.abs(v) >= 100 ? fmtShort(v) : Number(v).toFixed(1))
  });
  lineChart($('chartSolve'), hist.map(h => (Number(h.solveRate) || 0) * 100), {
    color: '#2fbf71', min: 0, max: 100, format: v => `${Math.round(v)}%`
  });

  const sums = {}, counts = {};
  for (const [key, value] of Object.entries(state.q)) {
    if (typeof value !== 'number') continue;
    const action = Object.keys(rl.ACTION_LABELS).find(a => key.endsWith(`-${a}`));
    if (!action) continue;
    sums[action] = (sums[action] || 0) + value;
    counts[action] = (counts[action] || 0) + 1;
  }
  const actionColors = { deduce: '#4fd8eb', refine: '#8b6cff', explore: '#e9b824' };
  barChart($('chartActions'), Object.keys(rl.ACTION_LABELS).map(a => ({
    label: rl.ACTION_LABELS[a],
    value: counts[a] ? +(sums[a] / counts[a]).toFixed(2) : 0,
    color: actionColors[a]
  })), { signed: true, format: v => Number(v).toFixed(1) });

  const by = t.byDifficulty || {};
  barChart($('chartDifficulty'), [
    { label: 'Easy', value: Number(by.easy) || 0, color: '#2fbf71' },
    { label: 'Medium', value: Number(by.medium) || 0, color: '#e9b824' },
    { label: 'Hard', value: Number(by.hard) || 0, color: '#8b6cff' }
  ], { format: v => fmtShort(v) });

  $('analysisNote').textContent = episodes
    ? `${fmtInt(episodes)} episodes from ${players} player${players === 1 ? '' : 's'} so far. The AI explores less as it trains.`
    : 'No training yet. Start the first training session below.';
}

// ---------- Leaderboard and sessions ----------

function renderBoard() {
  const rows = Object.entries(state.contrib)
    .filter(([, c]) => c && c.name)
    .sort((a, b) => (Number(b[1].episodes) || 0) - (Number(a[1].episodes) || 0));
  if (!rows.length) {
    $('board').replaceChildren(el('li', 'hint', 'No training yet. Be the first on the board.'));
    return;
  }
  $('board').replaceChildren(...rows.map(([uid, c], i) => {
    const row = el('li', 'rrow' + (uid === state.uid ? ' me' : '') + (i === 0 ? ' top' : ''));
    const rank = el('span', 'rank', ['🥇', '🥈', '🥉'][i] ?? String(i + 1));
    const who = el('div', 'who');
    const ep = Number(c.episodes) || 0;
    const sessions = Number(c.sessions) || 0;
    who.append(
      el('strong', '', `${c.name}${uid === state.uid ? ' (you)' : ''}`),
      el('small', '', `${fmtInt(ep)} episodes · ${sessions} session${sessions === 1 ? '' : 's'} · avg ${ep ? ((c.guesses || 0) / ep).toFixed(1) : '—'} guesses${c.bestGuesses ? ` · best ${c.bestGuesses}` : ''}`)
    );
    row.append(rank, who);
    return row;
  }));
}

function renderSessions() {
  const list = state.sessions || [];
  if (!list.length) {
    $('sessions').replaceChildren(el('li', 'hint', 'No sessions recorded yet.'));
    return;
  }
  $('sessions').replaceChildren(...list.map(s => {
    const li = el('li', 'rl-row');
    const name = el('strong', '', s.name || 'Player');
    name.style.flex = '1';
    name.style.overflowWrap = 'anywhere';
    const extra = [];
    if (Number(s.durationMs) > 0) extra.push(fmtDuration(s.durationMs));
    if (Number(s.speed) > 0) extra.push(fmtSpeed(s.speed));
    const details = [
      `${fmtInt(s.episodes)} episodes`,
      `avg ${s.avgGuesses ? Number(s.avgGuesses).toFixed(1) : '—'}`,
      ...extra,
      timeAgo(s.at)
    ].join(' · ');
    li.append(name, el('small', '', details));
    return li;
  }));
}

// ---------- Training ----------

function setTrainingUI(on) {
  $('trainBtn').hidden = on;
  $('stopBtn').hidden = !on;
  $('stopBtn').disabled = false;
  $('trainLive').hidden = !on;
  $('trainerName').disabled = on;
}

function updateTrainLive() {
  const s = session;
  if (!s) return;
  const ep = s.totals.episodes || 0;
  const eps = epsilonFor(Math.max(state.totals.episodes || 0, ep));
  const elapsed = Math.max(1, performance.now() - s.startedPerf);
  $('liveEpisodes').textContent = fmtInt(ep);
  $('liveAvg').textContent = ep ? (s.totals.guesses / ep).toFixed(2) : '—';
  $('liveSolve').textContent = ep ? `${Math.round((s.totals.solved / ep) * 100)}%` : '—';
  $('liveLast').textContent = s.last ? `${s.last.guesses} guesses` : '—';
  $('liveTime').textContent = fmtDuration(elapsed);
  $('liveSpeed').textContent = ep ? fmtSpeed(ep / (elapsed / 1000)) : '—';
  $('liveEps').textContent = `Exploration: ${eps.toFixed(2)} (less exploration = more confidence)`;
  const confidence = Math.round((1 - (eps - 0.05) / 0.45) * 100);
  $('liveBar').style.width = `${Math.max(0, Math.min(100, confidence))}%`;
}

function runEpisode() {
  const s = session;
  const digits = s.digitChoices[s.digitPos % s.digitChoices.length];
  s.digitPos++;
  const settings = { ...s.settings, digits };
  const eps = epsilonFor(Math.max(state.totals.episodes || 0, s.totals.episodes));
  const res = rl.playEpisode({ settings, weights: s.weights, learn: true, epsilon: eps });
  s.totals.episodes++;
  s.totals.guesses += res.guesses;
  if (res.solved) s.totals.solved++;
  s.batch.episodes++;
  s.batch.guesses += res.guesses;
  if (res.solved) {
    s.batch.solved++;
    s.batch.bestGuesses = s.batch.bestGuesses ? Math.min(s.batch.bestGuesses, res.guesses) : res.guesses;
  }
  s.last = res;
}

function tick() {
  if (!session || session.stop) return;
  const start = performance.now();
  let ran = 0;
  while (ran < 80 && performance.now() - start < 12) {
    runEpisode();
    ran++;
  }
  updateTrainLive();
  session.timer = setTimeout(tick, 0);
}

async function flushSession() {
  const s = session;
  if (!s || s.flushing || !s.batch.episodes) return true;
  s.flushing = true;
  const isNew = !s.counted;
  const durationMs = Math.max(0, Date.now() - s.startedAt);
  const speed = +(s.totals.episodes / (Math.max(1, durationMs) / 1000)).toFixed(2);
  try {
    await saveBatch({
      gameId,
      uid: s.uid,
      name: s.name,
      session: { key: s.key, ...s.totals, durationMs, speed },
      batch: { ...s.batch, difficulty: s.settings.difficulty, newSession: isNew },
      delta: rl.weightDelta(s.synced, s.weights),
      epsilon: epsilonFor(Math.max(state.totals.episodes || 0, s.totals.episodes))
    });
    s.synced = { ...s.weights };
    if (isNew) s.counted = true;
    s.batch = { episodes: 0, guesses: 0, solved: 0, bestGuesses: 0 };
    return true;
  } catch (err) {
    toast(`Could not save training: ${err.message}`);
    return false;
  } finally {
    s.flushing = false;
  }
}

function startTraining() {
  if (session) return;
  const name = $('trainerName').value.trim();
  if (!name) { toast('Enter your name first.'); $('trainerName').focus(); return; }
  if (!state.uid) { toast('Still connecting to Firebase. Try again in a moment.'); return; }
  saveName(name);
  const settings = trainPanel.get();
  const choices = digitChoices(settings.repeats);
  session = {
    name, uid: state.uid, settings,
    digitChoices: choices, digitPos: Math.floor(Math.random() * choices.length),
    key: newSessionKey(gameId),
    startedAt: Date.now(), startedPerf: performance.now(),
    weights: { ...state.q }, synced: { ...state.q },
    batch: { episodes: 0, guesses: 0, solved: 0, bestGuesses: 0 },
    totals: { episodes: 0, guesses: 0, solved: 0 },
    counted: false, stop: false, flushing: false, timer: null, interval: null, last: null
  };
  setTrainingUI(true);
  $('trainNote').textContent = 'Training… episodes are saved to Firebase every few seconds.';
  session.interval = setInterval(() => flushSession(), 2500);
  tick();
}

async function stopTraining() {
  const s = session;
  if (!s || s.stop) return;
  s.stop = true;
  clearTimeout(s.timer);
  clearInterval(s.interval);
  $('stopBtn').disabled = true;
  while (s.flushing) await sleep(50);
  const saved = await flushSession();
  const summary = s.totals;
  const durationMs = summary.episodes ? Math.max(1, Date.now() - s.startedAt) : 0;
  const speed = durationMs ? summary.episodes / (durationMs / 1000) : 0;
  session = null;
  setTrainingUI(false);
  $('trainNote').textContent = !summary.episodes
    ? 'No episodes were trained.'
    : saved
      ? `Saved ${fmtInt(summary.episodes)} episodes in ${fmtDuration(durationMs)} (${fmtSpeed(speed)}). Solve rate ${Math.round((summary.solved / summary.episodes) * 100)}%, average ${(summary.guesses / summary.episodes).toFixed(2)} guesses.`
      : `Trained ${fmtInt(summary.episodes)} episodes, but they could not be saved to Firebase. Check your connection and the database rules.`;
}

// ---------- Test ----------

function aiRow(entry, settings) {
  const row = el('div', 'ai-turn');
  const tag = el('span', 'ai-tag', `Guess ${entry.index}`);
  const cells = el('div', 'cells');
  cells.style.setProperty('--cols', settings.digits);
  const marks = entry.result.marks;
  [...entry.guess].forEach((d, i) => {
    const m = marks ? marks[i] : 'x';
    const tile = el('div', 'tile' + (m === 'g' ? ' green' : m === 'y' ? ' yellow' : ''), d);
    tile.style.setProperty('--i', i);
    cells.append(tile);
  });
  const info = el('small', '', `${entry.result.green} correct place, ${entry.result.yellow} wrong place · ${rl.ACTION_LABELS[entry.action] || ''}`);
  row.append(tag, cells, info);
  return row;
}

async function startTest() {
  if (testing) return;
  testing = true;
  $('testBtn').disabled = true;
  const settings = testPanel.get();
  const board = $('testBoard');
  board.replaceChildren();
  const summary = `${settings.digits} digits · ${MODES[settings.mode].label} mode · ${DIFFICULTIES[settings.difficulty].label} · ${settings.repeats ? 'Repeats allowed' : 'No repeats'}`;
  $('testNote').textContent = `${summary}. AI is thinking…`;
  await sleep(50);
  try {
    const res = rl.playEpisode({ settings, weights: { ...state.q }, learn: false, epsilon: 0 });
    const delay = res.history.length > 14 ? 120 : 300;
    for (const [i, h] of res.history.entries()) {
      const row = aiRow({ ...h, index: i + 1 }, settings);
      board.append(row);
      row.scrollIntoView({ block: 'nearest' });
      await sleep(delay);
    }
    $('testNote').textContent = res.solved
      ? `${summary}. AI solved it in ${res.guesses} ${res.guesses === 1 ? 'guess' : 'guesses'}. The secret was ${res.secret}.`
      : `${summary}. AI did not solve it in ${res.guesses} guesses. The secret was ${res.secret}.`;
  } catch (err) {
    toast(err.message);
    $('testNote').textContent = '';
  } finally {
    testing = false;
    $('testBtn').disabled = false;
  }
}

// ---------- Start the page ----------

async function main() {
  $('gameName').textContent = `${game.name} AI`;
  $('rlChips').replaceChildren(...['Reinforcement learning', 'Shared model', 'Saved in Firebase'].map(text => el('span', 'chip', text)));
  $('rlNote').textContent = `Train the ${game.name} AI together. Every episode from every player is added to the shared model in Firebase.`;
  trainPanel = buildSettings($('trainControls'), { showMode: false, allDigits: true, start: { difficulty: 'easy', repeats: true } });
  testPanel = buildSettings($('testControls'), { showMode: true, start: defaultSettings(gameId) });
  $('trainerName').value = savedName();
  $('trainBtn').onclick = startTraining;
  $('stopBtn').onclick = stopTraining;
  $('testBtn').onclick = startTest;
  document.addEventListener('visibilitychange', () => { if (document.hidden && session) flushSession(); });
  window.addEventListener('resize', scheduleAnalysis);
  renderAnalysis();
  renderBoard();
  renderSessions();

  try {
    const user = await signIn();
    state.uid = user.uid;
    const stop = watchRL(gameId, {
      totals: v => { state.totals = v; scheduleAnalysis(); },
      q: v => { state.q = v; scheduleAnalysis(); },
      contrib: v => { state.contrib = v; renderBoard(); scheduleAnalysis(); },
      history: v => { state.history = v; scheduleAnalysis(); },
      sessions: v => { state.sessions = v; renderSessions(); }
    });
    window.addEventListener('pagehide', stop);
    // Keep relative times fresh
    setInterval(() => { if (state.sessions.length) renderSessions(); }, 60000);
  } catch (err) {
    toast(err.message);
  }
}

main().catch(err => toast(err.message));
