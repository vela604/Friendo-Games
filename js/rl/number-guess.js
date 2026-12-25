// Reinforcement learning agent for Number Guess. Pure functions (no Firebase, no DOM).
//
// The agent keeps a pool of secrets that still fit every clue it has seen.
//   - Small games (up to 4 digits): the pool lists every possible secret.
//   - Large games (5 digits and up): the pool is a small sample of consistent secrets,
//     refilled with clue-guided samples when it runs low. Deduce guesses from this pool,
//     so it is real candidate filtering at every digit length.
// Q-learning decides which action to use for the current state:
//   deduce  = guess one of the remaining candidate secrets
//   refine  = keep the known green digits and test one new digit
//   explore = try a random legal guess
//
// State keys start with the digit length, so every digit length keeps its own Q table:
//   {digits}-{difficulty}-{r|u}-g{green}-y{yellow}-c{candidates}-t{turn}
//   green, yellow = clue counts of the last guess (capped at 4)
//   candidates    = bucket of remaining candidates (see candidateBucket)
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
const CAND_EDGES = [0, 1, 5, 20, 100, 1000]; // bucket edges for remaining candidates
const POOL_TARGET = 24; // sampled pool size for large games
const POOL_LOW = 6; // refill the sampled pool below this size
const SAMPLE_BUDGET = 48; // candidate generation tries per episode for large games
const GUIDE_NODES = 400; // backtracking cap for one guided candidate

export const maxAttemptsFor = ({ digits }) => digits * 3 + 6;

export function candidateBucket(count) {
  const n = Math.max(0, Math.round(Number(count) || 0));
  for (let i = 0; i < CAND_EDGES.length; i++) if (n <= CAND_EDGES[i]) return i;
  return CAND_EDGES.length;
}

export function stateKey(settings, attempt, clues = {}) {
  const green = Math.min(4, Math.max(0, Number(clues.green) || 0));
  const yellow = Math.min(4, Math.max(0, Number(clues.yellow) || 0));
  const candidates = candidateBucket(clues.candidates);
  const turn = Math.min(attempt, 3);
  return `${settings.digits}-${settings.difficulty}-${settings.repeats ? 'r' : 'u'}-g${green}-y${yellow}-c${candidates}-t${turn}`;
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

function cluesOf(history, poolSize) {
  const last = history[history.length - 1];
  return {
    green: last ? last.result.green : 0,
    yellow: last ? last.result.yellow : 0,
    candidates: poolSize
  };
}

const fullMarks = result => typeof result.marks === 'string' && !result.marks.includes('-');

// Clues turned into constraints:
//   fixed[i]  = digit known green at position i
//   notAt[i]  = digits that cannot sit at position i
//   exact[d]  = digit d appears exactly this many times (full marks only)
//   lower[d]  = digit d appears at least this many times (full marks only)
// Hard mode gives counts only, so it gives almost no positional constraints.
function buildGuide(settings, history) {
  const n = settings.digits;
  const fixed = Array(n).fill(null);
  const notAt = Array.from({ length: n }, () => new Set());
  const exact = {};
  const lower = {};
  const allFull = history.length > 0 && history.every(h => fullMarks(h.result));
  for (const h of history) {
    const marks = h.result.marks;
    if (!marks) continue;
    const k = {}, m = {};
    for (let i = 0; i < n; i++) {
      const d = h.guess[i];
      k[d] = (k[d] || 0) + 1;
      if (marks[i] === 'g') {
        fixed[i] = d;
        m[d] = (m[d] || 0) + 1;
      } else {
        notAt[i].add(d);
        if (marks[i] === 'y') m[d] = (m[d] || 0) + 1;
      }
    }
    if (!allFull) continue;
    for (const d of Object.keys(k)) {
      const got = m[d] || 0;
      if (got < k[d]) exact[d] = got;
      else lower[d] = Math.max(lower[d] || 0, k[d]);
    }
  }
  return { n, fixed, notAt, exact, lower, allFull };
}

// Random legal secret that fits the guide constraints, or null when none is found
// within the node budget. Works for every digit length because it builds the secret
// position by position instead of listing the whole space.
function sampleGuided(guide, repeats, rng) {
  const { n, fixed, notAt, exact, lower } = guide;
  const maxCount = [];
  const need = [];
  for (let d = 0; d < 10; d++) {
    const ch = String(d);
    maxCount[d] = exact[ch] !== undefined ? exact[ch] : (repeats ? n : 1);
    need[d] = exact[ch] !== undefined ? exact[ch] : (lower[ch] || 0);
  }
  const count = Array(10).fill(0);
  const out = Array(n).fill(null);
  const order = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9];
  let nodes = 0;

  const roomLeft = pos => {
    let needLeft = 0, capLeft = 0;
    for (let d = 0; d < 10; d++) {
      needLeft += Math.max(0, need[d] - count[d]);
      capLeft += Math.max(0, maxCount[d] - count[d]);
    }
    const left = n - pos;
    return needLeft <= left && capLeft >= left;
  };

  const fill = pos => {
    if (++nodes > GUIDE_NODES) return false;
    if (pos === n) return roomLeft(n);
    if (!roomLeft(pos)) return false;
    if (fixed[pos] !== null) {
      const d = Number(fixed[pos]);
      if (count[d] >= maxCount[d]) return false;
      out[pos] = fixed[pos];
      count[d]++;
      if (fill(pos + 1)) return true;
      count[d]--;
      out[pos] = null;
      return false;
    }
    for (let i = 9; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [order[i], order[j]] = [order[j], order[i]];
    }
    for (const d of order) {
      const ch = String(d);
      if (count[d] >= maxCount[d] || notAt[pos].has(ch)) continue;
      out[pos] = ch;
      count[d]++;
      if (fill(pos + 1)) return true;
      count[d]--;
      out[pos] = null;
    }
    return false;
  };

  return fill(0) ? out.join('') : null;
}

export function consistentWith(cand, history, difficulty) {
  for (const h of history) {
    if (!matches(score(cand, h.guess), h.result, difficulty)) return false;
  }
  return true;
}

// One random secret consistent with all clues so far, or null.
function sampleConsistent(settings, history, guide, rng) {
  const guided = guide.allFull || guide.fixed.some(d => d !== null) || guide.notAt.some(s => s.size > 0);
  for (let attempt = 0; attempt < 2; attempt++) {
    const cand = (guided && sampleGuided(guide, settings.repeats, rng)) || randomLegal(settings, rng);
    if (consistentWith(cand, history, settings.difficulty)) return cand;
  }
  return null;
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
  if (!useAll) {
    for (let i = 0; i < POOL_TARGET; i++) pool.push(randomLegal(settings, rng));
  }
  let guide = buildGuide(settings, []);
  let sampleBudget = useAll ? 0 : SAMPLE_BUDGET;
  const history = [];
  const maxAttempts = maxAttemptsFor(settings);

  const topUp = () => {
    while (!useAll && pool.length < POOL_TARGET && sampleBudget > 0) {
      sampleBudget--;
      const cand = sampleConsistent(settings, history, guide, rng);
      if (cand && !pool.includes(cand)) pool.push(cand);
    }
  };

  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const state = stateKey(settings, attempt, cluesOf(history, pool.length));
    const picked = pickAction(weights, state, epsilon, rng);
    let action = picked;
    let guess;
    if (picked === 'deduce' && pool.length) guess = pool[Math.floor(rng() * pool.length)];
    else if (picked === 'explore') guess = randomLegal(settings, rng);
    else {
      if (picked === 'deduce') action = 'refine'; // empty pool: no candidate to deduce from
      guess = refineGuess(settings, history, rng);
    }
    const result = feedback(secret, guess, difficulty);
    const solved = result.green === digits;
    history.push({ guess, result, action });
    guide = buildGuide(settings, history);

    pool = pool.filter(c => matches(score(c, guess), result, difficulty));
    if (!useAll && pool.length < POOL_LOW) topUp();

    if (learn) {
      const key = qKey(state, action);
      const old = qValue(weights, state, action);
      const reward = solved ? SOLVE_REWARD : STEP_REWARD;
      let future = 0;
      if (!solved) {
        const next = stateKey(settings, attempt + 1, cluesOf(history, pool.length));
        future = Math.max(...ACTIONS.map(a => qValue(weights, next, a)));
      }
      const nextQ = old + ALPHA * (reward + GAMMA * future - old);
      weights[key] = Math.max(-Q_LIMIT, Math.min(Q_LIMIT, Math.round(nextQ * 10000) / 10000));
    }
    if (solved) return { solved: true, guesses: attempt + 1, history, secret, maxAttempts };
  }
  return { solved: false, guesses: maxAttempts, history, secret, maxAttempts };
}
