// Suoni generati al volo: nessun file, nessun microfono.
export class Sound {
  unlock() {
    if (!this.ac) {
      const AC = window.AudioContext || window.webkitAudioContext; if (!AC) return;
      this.ac = new AC(); this.out = this.ac.createGain(); this.out.gain.value = .5;
      const c = this.ac.createDynamicsCompressor(); this.out.connect(c).connect(this.ac.destination);
      const n = this.noise = this.ac.createBuffer(1, this.ac.sampleRate * .5, this.ac.sampleRate), d = n.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    }
    this.ac.resume?.();
  }
  set muted(m) { this._m = m; if (this.out) this.out.gain.value = m ? 0 : .5; }
  get muted() { return !!this._m; }
  tone(type, f0, f1, dur, vol, at = 0) {
    if (!this.ac) return; const t = this.ac.currentTime + at, o = this.ac.createOscillator(), g = this.ac.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
    o.connect(g).connect(this.out); o.start(t); o.stop(t + dur + .02);
  }
  hiss(freq, q, dur, vol, at = 0, type = 'bandpass') {
    if (!this.ac) return; const t = this.ac.currentTime + at, s = this.ac.createBufferSource(), f = this.ac.createBiquadFilter(), g = this.ac.createGain();
    s.buffer = this.noise; f.type = type; f.frequency.value = freq; f.Q.value = q;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur);
    s.connect(f).connect(g).connect(this.out); s.start(t, Math.random() * .2); s.stop(t + dur + .02);
  }
  shot() { const j = .95 + Math.random() * .1; this.tone('sawtooth', 1500 * j, 150, .13, .34); this.tone('square', 520 * j, 70, .09, .22); this.hiss(2600, .7, .07, .4); }
  hit() { this.tone('triangle', 1900, 1300, .06, .5); }
  head() { this.tone('triangle', 2500, 2100, .07, .55); this.tone('triangle', 3300, 2900, .09, .45, .05); }
  kill() { [660, 880, 1320].forEach((f, i) => this.tone('square', f, f * .98, .14, .22, i * .08)); }
  hurt() { this.tone('sine', 190, 55, .22, .9); this.hiss(500, .8, .12, .5); }
  died() { this.tone('sawtooth', 420, 48, .7, .42); }
  dry() { this.hiss(3800, 4, .03, .5); }
  reload() { this.hiss(1500, 3, .05, .7); this.tone('sine', 260, 820, .75, .14, .35); this.hiss(2300, 3, .05, .8, 1.25); }
  beep(hi) { this.tone('square', hi ? 1180 : 590, hi ? 1180 : 590, hi ? .4 : .1, .22); }
  wipe() { this.ac?.close(); this.ac = null; }
}
