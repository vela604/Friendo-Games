// Small canvas charts for the RL page. No library needed.
const GRID = 'rgba(255,255,255,.12)';
const MUTED = '#b9b3dc';
const INK = '#f4f2ff';

function prep(canvas, height = 170) {
  const dpr = window.devicePixelRatio || 1;
  const w = Math.max(200, canvas.clientWidth || 320);
  canvas.width = Math.round(w * dpr);
  canvas.height = Math.round(height * dpr);
  canvas.style.height = `${height}px`;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, w, height);
  ctx.font = '600 11px Manrope, system-ui, sans-serif';
  return { ctx, w, h: height };
}

function empty(canvas, text) {
  const { ctx, w, h } = prep(canvas);
  ctx.fillStyle = MUTED;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(text, w / 2, h / 2);
}

function roundRect(ctx, x, y, w, h, r) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.arcTo(x + w, y, x + w, y + h, rad);
  ctx.arcTo(x + w, y + h, x, y + h, rad);
  ctx.arcTo(x, y + h, x, y, rad);
  ctx.arcTo(x, y, x + w, y, rad);
  ctx.closePath();
}

// values: numbers in time order (oldest first)
export function lineChart(canvas, values, { color = '#4fd8eb', min = null, max = null, format = v => String(v) } = {}) {
  const clean = (values || []).filter(v => typeof v === 'number' && Number.isFinite(v));
  if (clean.length < 2) return empty(canvas, 'Not enough data yet. Train the AI first.');
  const { ctx, w, h } = prep(canvas);
  const pad = { l: 42, r: 12, t: 18, b: 16 };
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
  let lo = min ?? Math.min(...clean), hi = max ?? Math.max(...clean);
  if (min === null && max === null) {
    const head = (hi - lo) * 0.15 || 1;
    lo -= head; hi += head;
  } else if (hi === lo) hi = lo + 1;
  if (lo < 0 && (min ?? 0) >= 0) lo = 0;

  const x = i => pad.l + (iw * i) / (clean.length - 1);
  const y = v => pad.t + ih - ((v - lo) / (hi - lo)) * ih;

  ctx.strokeStyle = GRID;
  ctx.fillStyle = MUTED;
  ctx.lineWidth = 1;
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  for (let g = 0; g <= 2; g++) {
    const v = lo + ((hi - lo) * g) / 2;
    const yy = y(v);
    ctx.beginPath(); ctx.moveTo(pad.l, yy); ctx.lineTo(w - pad.r, yy); ctx.stroke();
    ctx.fillText(format(v), 4, yy);
  }

  const grad = ctx.createLinearGradient(0, pad.t, 0, h - pad.b);
  grad.addColorStop(0, color + '55');
  grad.addColorStop(1, color + '00');
  ctx.beginPath();
  ctx.moveTo(x(0), y(clean[0]));
  clean.forEach((v, i) => ctx.lineTo(x(i), y(v)));
  ctx.lineTo(x(clean.length - 1), h - pad.b);
  ctx.lineTo(x(0), h - pad.b);
  ctx.closePath();
  ctx.fillStyle = grad;
  ctx.fill();

  ctx.beginPath();
  clean.forEach((v, i) => (i ? ctx.lineTo(x(i), y(v)) : ctx.moveTo(x(i), y(v))));
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5;
  ctx.lineJoin = 'round';
  ctx.stroke();

  ctx.fillStyle = color;
  clean.forEach((v, i) => {
    if (i === clean.length - 1 || clean.length <= 12) {
      ctx.beginPath();
      ctx.arc(x(i), y(v), i === clean.length - 1 ? 4 : 2.5, 0, Math.PI * 2);
      ctx.fill();
    }
  });

  const last = clean.at(-1);
  ctx.fillStyle = INK;
  ctx.textAlign = 'right';
  ctx.textBaseline = 'top';
  ctx.fillText(format(last), w - pad.r, 2);
}

// items: [{label, value, color?}]. signed allows negative bars (Q values).
export function barChart(canvas, items, { color = '#8b6cff', signed = false, format = v => String(v) } = {}) {
  const list = (items || []).filter(it => it && typeof it.value === 'number');
  if (!list.length || list.every(it => Math.abs(it.value) < 1e-9)) return empty(canvas, 'No data yet.');
  const { ctx, w, h } = prep(canvas);
  const pad = { l: 8, r: 8, t: 20, b: 24 };
  const iw = w - pad.l - pad.r, ih = h - pad.t - pad.b;
  const vals = list.map(it => it.value);
  let lo = signed ? Math.min(0, ...vals) : 0;
  let hi = signed ? Math.max(0, ...vals) : Math.max(...vals);
  if (hi === lo) hi = lo + 1;
  const y = v => pad.t + ih - ((v - lo) / (hi - lo)) * ih;
  const gap = 14;
  const bw = Math.min(64, (iw - gap * (list.length - 1)) / list.length);
  const total = bw * list.length + gap * (list.length - 1);
  let x0 = pad.l + (iw - total) / 2;
  const zero = y(0);

  if (signed) {
    ctx.strokeStyle = GRID;
    ctx.beginPath(); ctx.moveTo(pad.l, zero); ctx.lineTo(w - pad.r, zero); ctx.stroke();
  }
  ctx.textAlign = 'center';
  for (const it of list) {
    const yv = y(it.value);
    const top = Math.min(yv, zero);
    const bh = Math.max(2, Math.abs(yv - zero));
    ctx.fillStyle = it.color || color;
    roundRect(ctx, x0, top, bw, bh, 6);
    ctx.fill();
    ctx.fillStyle = INK;
    ctx.textBaseline = 'bottom';
    ctx.fillText(format(it.value), x0 + bw / 2, top - 4);
    ctx.fillStyle = MUTED;
    ctx.textBaseline = 'top';
    ctx.fillText(it.label, x0 + bw / 2, h - pad.b + 6);
    x0 += bw + gap;
  }
}
