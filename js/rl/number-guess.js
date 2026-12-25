// Reinforcement learning agent for Number Guess. Pure functions (no Firebase, no DOM).
//
// The agent keeps every secret that still fits the clues it has seen (for small games) and
// Q-learning decides which action to use for the current state:
//   deduce  = guess one of the remaining possible secrets
//   refine  = keep the known green digits and test one new digit
//   explore = try a random legal guess
// One episode is one full game. Learning updates the shared Q table (plain object key -> value).
import { generateSecret, score, feedback } from '../games/number-guess/logic.js';

export const ACTIONS = ['deduce', 'refine', 'explore'];
export const ACTION_LABELS = { deduce: 'Deduce', refine: 'Refine', explore: 'Explore' };
const ALPHA = 0.15;
const GAMMA = 0.85;
const SOLVE_REWARD = 10;
const STEP_REWARD = -1;
const Q_LIMIT = 50;
const ENUM_LIMIT = 12000; // full candidate search up to 4 digits (10,000 with repeats)

export const maxAttemptsFor = ({ digits }) => digits * 3 + 6;

export function stateKey(settings, attempt) {
  return `${settings.digits}-${settings.difficulty}-${settings.repeats ? 'r' : 'u'}-t${Math.min(attempt, 3)}`;
}
export const qKey = (state, action) => `${state}-${action}`;
export const qValue = (weights, state, action) => {
  const v = weights[qKey(state, action)];
  return typeof v === 'number' && Number.isFinite(v) ? v : 0;
};

// Delta between two weight tables, so a training batch can be merged into the shared model
export function weightDelta(before, after) {
  const delta = {};
  for (const [key, value] of Object.entries(after)) {
    const d = (Number(value) || 0) - (Number(before[key]) || 0);
    if (Math.abs(d) > 1e-9) delta[key] = Math.round(d * 10000) / 10000;
  }
  return delta;
}

const randomLegal = (settings, rng) => generateSecret(settings.digits, settings.repeats, rng);

function spaceSize(digits, repeats) {
  let size = 1;
  for (let i = 0; i < digits; i++) size *= repeats ? 10 : 10 - i;
  return size;
}

const cache = new Map();
function allSecrets(digits, repeats) {
  const key = `${digits}-${repeats ? 'r' : 'u'}`;
  if (cache.has(key)) return cache.get(key);
  const out = [];
  const buf = [];
  const step = () => {
    if (buf.length === digits) { out.push(buf.join('')); return; }
    for (let d = 0; d <= 9; d++) {
      const ch = String(d);
      if (!repeats && buf.includes(ch)) continue;
      buf.push(ch);
      step();
      buf.pop();
    }
  };
  step();
  cache.set(key, out);
  return out;
}

// True when the clues this candidate would give are the same as the observed clues
function matches(marks, result, difficulty) {
  let green = 0, yellow = 0;
  for (let i = 0; i < marks.length; i++) {
    const m = marks[i];
    if (m === 'g') green++;
    else if (m === 'y') yellow++;
  }
  if (green !== result.green || yellow !== result.yellow) return false;
  if (difficulty === 'easy') return marks === result.marks;
  if (difficulty === 'medium' && result.marks !== undefined) {
    for (let i = 0; i < marks.length; i++) if ((marks[i] === 'g' ? 'g' : '-') !== result.marks[i]) return false;
  }
  return true;
}

// Keep the best guess's green positions and try one new digit in one other position
function refineGuess(settings, history, rng) {
  const n = settings.digits;
  if (!history.length) return randomLegal(settings, rng);
  const base = history.reduce((best, h) => (h.result.green >= best.result.green ? h : best));
  const marks = base.result.marks;
  const digits = [...base.guess];
  const free = [];
  for (let i = 0; i < n; i++) if (!marks || marks[i] !== 'g') free.push(i);
  if (!free.length) return randomLegal(settings, rng);
  const pos = free[Math.floor(rng() * free.length)];
  const tried = new Set(history.map(h => h.guess[pos]));
  const used = new Set(digits);
  used.delete(digits[pos]);
  let choices = [];
  for (let d = 0; d <= 9; d++) {
    const ch = String(d);
    if (used.has(ch) || ch === digits[pos] || tried.has(ch)) continue;
    choices.push(ch);
  }
  if (!choices.length) {
    for (let d = 0; d <= 9; d++) {
      const ch = String(d);
      if (!used.has(ch) && ch !== digits[pos]) choices.push(ch);
    }
  }
  if (!choices.length) return randomLegal(settings, rng);
  digits[pos] = choices[Math.floor(rng() * choices.length)];
  return digits.join('');
}

function pickAction(weights, state, epsilon, rng) {
  if (epsilon > 0 && rng() < epsilon) return ACTIONS[Math.floor(rng() * ACTIONS.length)];
  let best = -Infinity, choices = [];
  for (const action of ACTIONS) {
    const v = qValue(weights, state, action);
    if (v > best + 1e-9) { best = v; choices = [action]; }
    else if (Math.abs(v - best) <= 1e-9) choices.push(action);
  }
  return choices[Math.floor(rng() * choices.length)];
}

// Plays one full game. weights is changed in place when learn is true.
// Returns {solved, guesses, history: [{guess, result, action}], secret, maxAttempts}.
export function playEpisode({ settings, weights = {}, learn = false, epsilon = 0.1, rng = Math.random }) {
  const { digits, difficulty } = settings;
  const secret = generateSecret(digits, settings.repeats, rng);
  const useAll = spaceSize(digits, settings.repeats) <= ENUM_LIMIT;
  let pool = useAll ? allSecrets(digits, settings.repeats) : [];
  const history = [];
  const maxAttempts = maxAttemptsFor(settings);

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const state = stateKey(settings, attempt);
    const action = pickAction(weights, state, epsilon, rng);
    let guess;
    if (action === 'deduce' && pool.length) guess = pool[Math.floor(rng() * pool.length)];
    else if (action === 'explore') guess = randomLegal(settings, rng);
    else guess = refineGuess(settings, history, rng);
    const result = feedback(secret, guess, difficulty);
    const solved = result.green === digits;
    history.push({ guess, result, action });

    if (learn) {
      const nextState = stateKey(settings, attempt + 1);
      const future = solved ? 0 : Math.max(...ACTIONS.map(a => qValue(weights, nextState, a)));
      const key = qKey(state, action);
      const old = qValue(weights, state, action);
      const reward = solved ? SOLVE_REWARD : STEP_REWARD;
      const next = old + ALPHA * (reward + GAMMA * future - old);
      weights[key] = Math.max(-Q_LIMIT, Math.min(Q_LIMIT, Math.round(next * 10000) / 10000));
    }
    if (solved) return { solved: true, guesses: attempt + 1, history, secret, maxAttempts };
    if (useAll) {
      const next = [];
      for (const c of pool) if (matches(score(c, guess), result, difficulty)) next.push(c);
      pool = next;
    }
  }
  return { solved: false, guesses: maxAttempts, history, secret, maxAttempts };
}
