// Passa al worker un quadrato centrale del video e tiene solo l'ultimo risultato, in memoria.
const SIZE = 320;

export class Vision {
  constructor(video) {
    this.video = video;
    this.canvas = Object.assign(document.createElement('canvas'), { width: SIZE, height: SIZE });
    this.ctx = this.canvas.getContext('2d', { willReadFrequently: true });
    this.state = 'loading';
    this.onstate = () => {};
    this.lock = null;
    this.near = true;
    this.start();
  }
  start() {
    this.busy = false; this.last = 0; this.avg = 90; this.id = 0; this.crops = {};
    this.worker = new Worker('js/vision-worker.js');
    this.worker.onerror = e => { e.preventDefault?.(); this.set('error'); };
    this.worker.onmessage = ({ data }) => {
      if (data.ready) return this.set('ready');
      if (data.error) return this.set('error');
      if (data.id) { this.busy = false; if (data.id === this.crops.id) this.avg += (Math.min(400, performance.now() - this.crops.t) - this.avg) * .2; this.read(data); }
    };
  }
  set(s) { this.state = s; this.onstate(s); }

  tick(now) {
    const v = this.video;
    if (this.state !== 'ready' || v.readyState < 2 || !v.videoWidth) return;
    if (this.busy && now - this.last < 1500) return;
    if (now - this.last < 55) return;
    const S = Math.min(v.videoWidth, v.videoHeight);
    // Alterna inquadratura larga (amici vicini) e stretta (amici lontani).
    const k = this.id % 2 ? 0.5 : 1;
    const c = S * k;
    this.ctx.drawImage(v, (v.videoWidth - c) / 2, (v.videoHeight - c) / 2, c, c, 0, 0, SIZE, SIZE);
    const img = this.ctx.getImageData(0, 0, SIZE, SIZE);
    this.busy = true; this.last = now;
    this.id++;
    this.crops = { id: this.id, k, t: now };
    this.worker.postMessage({ id: this.id, buf: img.data.buffer }, [img.data.buffer]);
  }

  read({ id, boxes }) {
    if (id !== this.crops.id) return;
    const { k, t } = this.crops;
    let best = null;
    for (const b of boxes) {
      const x = (b.x + b.w / 2 - .5) * k, y0 = (b.y - .5) * k, w = b.w * k, h = b.h * k;
      const tol = 0.012;
      if (Math.abs(x) > w * 0.42 + tol || y0 > tol || y0 + h < -tol) continue;
      const topSeen = b.y > 0.012;
      const headH = Math.min(h * 0.36, Math.max(h * 0.13, w * 0.55));
      const head = topSeen && -y0 < headH && Math.abs(x) < w * 0.3;
      const score = b.s - Math.abs(x) / w * .3;
      if (!best || score > best.score) best = { score, head, rgb: b.rgb, t, w, h };
    }
    if (best) this.lock = best;
    else if (this.lock && t - this.lock.t > this.hold) this.lock = null;
  }
  // Quanto resta valido un aggancio: di più sui telefoni lenti, così il mirino non sfarfalla.
  get hold() { return Math.min(900, Math.max(260, this.avg * 3)); }
  // Chi c'è adesso al centro del mirino?
  target(now) { return this.lock && now - this.lock.t < this.hold + 120 ? this.lock : null; }

  wipe() {
    this.worker?.terminate(); this.worker = null;
    this.lock = null; this.crops = {};
    this.ctx.clearRect(0, 0, SIZE, SIZE);
    this.state = 'off';
  }
}

export const COLORS = [
  ['Bianco', '#f4f4f2'], ['Grigio', '#8b8f94'], ['Nero', '#1c1d20'], ['Marrone', '#6b4329'],
  ['Rosso', '#d0232b'], ['Arancio', '#f07a1c'], ['Giallo', '#f3cf2b'], ['Verde', '#2d9a4a'],
  ['Azzurro', '#62b8e8'], ['Blu', '#2346a8'], ['Viola', '#7a3fa8'], ['Rosa', '#f08fb6'],
].map(([name, hex]) => ({ name, hex, lab: lab([1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16))) }));

function lab(rgb) {
  const [r, g, b] = rgb.map(v => (v /= 255) > .04045 ? ((v + .055) / 1.055) ** 2.4 : v / 12.92);
  const f = v => v > .008856 ? Math.cbrt(v) : 7.787 * v + 16 / 116;
  const x = f((r * .4124 + g * .3576 + b * .1805) / .95047), y = f(r * .2126 + g * .7152 + b * .0722), z = f((r * .0193 + g * .1192 + b * .9505) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
// Tra i giocatori, quello con la maglia più simile al colore visto. La luce conta meno della tinta.
export function nearestByShirt(rgb, players) {
  const [L, a, b] = lab(rgb);
  let best = null, bd = 1e9;
  for (const p of players) {
    const c = COLORS[p.color].lab;
    const d = Math.hypot((L - c[0]) * .45, a - c[1], b - c[2]);
    if (d < bd) { bd = d; best = p; }
  }
  return best;
}
