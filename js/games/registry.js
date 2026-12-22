// Every game is described here. To add a game: new folder in js/games/ plus one entry in GAMES.
export const MODES = {
  common: { label: 'Common', hint: 'Everyone sees every guess live, so you can learn from others.' },
  private: { label: 'Private', hint: 'You see only your own guesses. Others see your attempts and how many digits are correct or misplaced.' }
};

export const DIFFICULTIES = {
  easy: { label: 'Easy', hint: 'Every box turns green (right place), yellow (wrong place) or grey (absent).' },
  medium: { label: 'Medium', hint: 'Green boxes are shown. Yellow is only a count.' },
  hard: { label: 'Hard', hint: 'Only two counts: correct place and wrong place.' }
};

export const GAMES = {
  'number-guess': {
    name: 'Number Guess',
    tagline: 'Crack the secret number before your friends do.',
    players: { min: 2, max: 8 },
    digits: { min: 3, max: 12 },
    defaults: { digits: 4, mode: 'common', difficulty: 'easy', repeats: true }
  }
};

export const DEFAULT_GAME = 'number-guess';

const has = (obj, key) => Object.prototype.hasOwnProperty.call(obj, key);
export const gameOf = id => GAMES[has(GAMES, id) ? id : DEFAULT_GAME];

// Without repeated digits only 10 different digits exist, so the secret can be at most 10 long
export const maxDigits = (gameId, repeats) => {
  const { max } = gameOf(gameId).digits;
  return repeats ? max : Math.min(max, 10);
};

export function defaultSettings(gameId) {
  return { ...gameOf(gameId).defaults };
}

// Turns any input into a valid settings object
export function cleanSettings(gameId, input = {}) {
  const game = gameOf(gameId);
  const d = game.defaults;
  const repeats = typeof input.repeats === 'boolean' ? input.repeats : d.repeats;
  const n = Math.round(Number(input.digits));
  const digits = Number.isFinite(n) ? Math.min(maxDigits(gameId, repeats), Math.max(game.digits.min, n)) : d.digits;
  return {
    digits,
    mode: has(MODES, input.mode) ? input.mode : d.mode,
    difficulty: has(DIFFICULTIES, input.difficulty) ? input.difficulty : d.difficulty,
    repeats
  };
}

export function describeSettings(gameId, s) {
  return [
    ['Game', gameOf(gameId).name],
    ['Digits', String(s.digits)],
    ['Mode', MODES[s.mode].label],
    ['Difficulty', DIFFICULTIES[s.difficulty].label],
    ['Repeated digits', s.repeats ? 'Allowed' : 'Not allowed']
  ];
}
