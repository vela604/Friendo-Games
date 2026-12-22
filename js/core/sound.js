// Small sound effects made with the Web Audio API (no audio files). Mute is remembered on this device.
let ctx = null;
let muted = false;
try { muted = localStorage.getItem('gh-muted') === '1'; } catch { /* storage blocked */ }

// [frequency in Hz, length in seconds, wave type]
const SOUNDS = {
  tap: [[660, 0.04]],
  back: [[440, 0.05]],
  flip: [[520, 0.07], [660, 0.09]],
  win: [[523, 0.1], [659, 0.1], [784, 0.1], [1047, 0.25]],
  error: [[200, 0.12, 'square'], [160, 0.16, 'square']],
  end: [[784, 0.12], [659, 0.12], [523, 0.25]]
};

function audio() {
  const AC = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!AC) return null;
  ctx ??= new AC();
  if (ctx.state === 'suspended') ctx.resume().catch(() => {});
  return ctx;
}

export function play(name) {
  const steps = SOUNDS[name];
  if (muted || !steps) return;
  try {
    const c = audio();
    if (!c) return;
    let t = c.currentTime;
    for (const [freq, length, type = 'sine'] of steps) {
      const osc = c.createOscillator();
      const gain = c.createGain();
      osc.type = type;
      osc.frequency.value = freq;
      gain.gain.setValueAtTime(0.0001, t);
      gain.gain.exponentialRampToValueAtTime(0.12, t + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, t + length);
      osc.connect(gain);
      gain.connect(c.destination);
      osc.start(t);
      osc.stop(t + length + 0.02);
      t += length;
    }
  } catch { /* sound is optional, never break the game */ }
}

export const isMuted = () => muted;

export function setMuted(flag) {
  muted = Boolean(flag);
  try { localStorage.setItem('gh-muted', muted ? '1' : '0'); } catch { /* ignore */ }
}

// Turns a button into the sound on/off switch
export function bindMute(button) {
  const sync = () => {
    button.textContent = muted ? '🔇' : '🔊';
    button.setAttribute('aria-pressed', String(muted));
    button.setAttribute('aria-label', muted ? 'Sound off' : 'Sound on');
  };
  button.onclick = () => { setMuted(!muted); sync(); play('tap'); };
  sync();
}
