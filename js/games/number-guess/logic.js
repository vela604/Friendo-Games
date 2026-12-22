// Number Guess rules. Pure functions only (no Firebase, no DOM), so they are easy to test.
//
// marks is one letter per digit:
//   g = right digit, right place   y = right digit, wrong place
//   x = digit not in the secret    - = unknown (Medium mode hides yellow and grey)

const DIGITS = '0123456789';

function randomFloat() {
  const c = globalThis.crypto;
  return c?.getRandomValues ? c.getRandomValues(new Uint32Array(1))[0] / 2 ** 32 : Math.random();
}

// Builds the secret as a string, so a leading zero is kept (like "0472").
// rng must return a number from 0 up to (not including) 1.
export function generateSecret(digits, repeats, rng = randomFloat) {
  if (!Number.isInteger(digits) || digits < 1) throw new Error('digits must be a whole number above 0');
  if (!repeats && digits > 10) throw new Error('Without repeated digits the secret can have at most 10 digits');
  const pick = max => Math.floor(rng() * max);
  if (repeats) return Array.from({ length: digits }, () => DIGITS[pick(10)]).join('');
  const pool = [...DIGITS]; // shuffle, then take the first few: all different
  for (let i = pool.length - 1; i > 0; i--) {
    const j = pick(i + 1);
    [pool[i], pool[j]] = [pool[j], pool[i]];
  }
  return pool.slice(0, digits).join('');
}

// Returns an error message, or '' when the guess is allowed
export function validateGuess(value, { digits, repeats }) {
  if (typeof value !== 'string' || !/^[0-9]+$/.test(value)) return 'Use digits 0 to 9 only.';
  if (value.length !== digits) return `Enter exactly ${digits} digits.`;
  if (!repeats && new Set(value).size !== value.length) return 'Every digit must be different.';
  return '';
}

// Full colour marks. Greens are taken first and each secret digit can match only once.
export function score(secret, guess) {
  const marks = Array(secret.length).fill('x');
  const left = {};
  for (let i = 0; i < secret.length; i++) {
    if (guess[i] === secret[i]) marks[i] = 'g';
    else left[secret[i]] = (left[secret[i]] || 0) + 1;
  }
  for (let i = 0; i < secret.length; i++) {
    if (marks[i] !== 'g' && left[guess[i]] > 0) {
      marks[i] = 'y';
      left[guess[i]]--;
    }
  }
  return marks.join('');
}

// What the host writes to guesses/{uid}/{pushId}/result for each difficulty:
//   easy   {marks, green, yellow}   medium {marks (greens only), green, yellow}   hard {green, yellow}
export function feedback(secret, guess, difficulty) {
  const marks = score(secret, guess);
  const result = {
    green: [...marks].filter(m => m === 'g').length,
    yellow: [...marks].filter(m => m === 'y').length
  };
  if (difficulty === 'easy') result.marks = marks;
  else if (difficulty === 'medium') result.marks = marks.replace(/[yx]/g, '-');
  return result;
}

export const isSolved = (result, digits) => result.green === digits;

// One call for the host: checks a guess and gives the feedback to write
export function checkGuess(secret, guess, settings) {
  const error = validateGuess(guess, settings);
  if (error) return { error };
  const result = feedback(secret, guess, settings.difficulty);
  return { result, solved: isSolved(result, settings.digits) };
}

// Ranking: solved first, then fewest guesses, then least time. Equal players share a rank.
// players: [{uid, name, solved, attempts, solvedAt}]
export function rankPlayers(players) {
  const key = p => [p.solved ? 0 : 1, p.attempts ?? 0, p.solved ? (p.solvedAt ?? Infinity) : 0];
  const same = (a, b) => key(a).every((v, i) => v === key(b)[i]);
  const sorted = [...players].sort((a, b) => {
    const ka = key(a), kb = key(b);
    for (let i = 0; i < ka.length; i++) if (ka[i] !== kb[i]) return ka[i] - kb[i];
    return 0;
  });
  return sorted.map((p, i) => {
    let first = i;
    while (first > 0 && same(sorted[first - 1], p)) first--;
    return { ...p, rank: first + 1 };
  });
}
