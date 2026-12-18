// Arma, raggi e droni in 3D, disegnati sopra il video della fotocamera.
import * as T from '../vendor/three.module.min.js';

const INK = 0x0a2029, ICE = 0x1f9cc7, SHELL = 0xf1f8fb, ORANGE = 0xff5a1f, GLOW = 0x7fe9ff;
const CELLS = 24, EYE = .72;
const v3 = (x, y, z) => new T.Vector3(x, y, z);
const mix = (a, b, k) => a + (b - a) * k;

export class Stage {
  constructor(canvas) {
    this.r = new T.WebGLRenderer({ canvas, antialias: true, alpha: true, powerPreference: 'high-performance' });
    this.r.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    this.r.toneMapping = T.ACESFilmicToneMapping; this.r.toneMappingExposure = .92;
    this.r.autoClear = false;
    this.scene = new T.Scene(); this.world = new T.Scene();
    this.cam = new T.PerspectiveCamera(40, 1, .05, 60); this.eye = new T.PerspectiveCamera(40, 1, .05, 60);
    const env = this.environment(); this.scene.environment = env; this.world.environment = env;
    for (const s of [this.scene, this.world]) {
      const sun = new T.DirectionalLight(0xffffff, 1.9); sun.position.set(-2, 4, 3); s.add(sun, new T.HemisphereLight(0xffffff, 0x3c7f95, .25)); s.environmentIntensity = .62;
    }
    this.mode = 'home'; this.kick = 0; this.aim = 0; this.aimOn = false; this.drop = 1; this.dropTo = 0; this.reloadT = -1; this.ammo = CELLS;
    this.swayX = this.swayY = 0; this.q = new T.Quaternion(); this.hasQ = false; this.t = 0; this.fovV = 40;
    this.drones = []; this.bits = [];
    this.gun = this.build(); this.scene.add(this.gun);
    this.beams(); this.resize();
  }

  environment() {
    const s = new T.Scene(), g = new T.SphereGeometry(8, 24, 12), c = [], top = new T.Color(0xffffff), low = new T.Color(0x3c7f95), mid = new T.Color(0xbfe9f5);
    const p = g.attributes.position;
    for (let i = 0; i < p.count; i++) { const y = p.getY(i) / 8, k = y > 0 ? mid.clone().lerp(top, y) : mid.clone().lerp(low, Math.min(1, -y * 2)); c.push(k.r, k.g, k.b); }
    g.setAttribute('color', new T.Float32BufferAttribute(c, 3));
    s.add(new T.Mesh(g, new T.MeshBasicMaterial({ vertexColors: true, side: T.BackSide })));
    const panel = new T.Mesh(new T.PlaneGeometry(5, 2), new T.MeshBasicMaterial({ color: new T.Color(6, 6, 6), side: T.DoubleSide })); panel.position.set(-3, 5, 2); panel.lookAt(0, 0, 0); s.add(panel);
    const pm = new T.PMREMGenerator(this.r), rt = pm.fromScene(s, .03); pm.dispose(); return rt.texture;
  }

  build() {
    const g = new T.Group(), M = (color, rough, metal = 0, extra = {}) => new T.MeshStandardMaterial({ color, roughness: rough, metalness: metal, ...extra });
    const shell = M(SHELL, .32), ice = M(ICE, .28, .1), ink = M(INK, .5, .15), tip = M(ORANGE, .35);
    const glass = new T.MeshBasicMaterial({ color: 0xaef0ff, transparent: true, opacity: .13, side: T.DoubleSide, depthWrite: false });
    // Sagoma laterale (s = avanti, y = alto) estrusa in larghezza.
    const slab = (pts, w, mat, bevel = .035, x = 0) => {
      const sh = new T.Shape(pts.map(p => new T.Vector2(...p)));
      const geo = new T.ExtrudeGeometry(sh, { depth: w - bevel * 2, bevelEnabled: true, bevelSize: bevel, bevelThickness: bevel, bevelSegments: 4 });
      geo.translate(0, 0, -(w - bevel * 2) / 2); geo.rotateY(Math.PI / 2);
      const m = new T.Mesh(geo, mat); m.position.x = x; g.add(m); return m;
    };
    const box = (w, h, d, x, y, s, mat) => { const m = new T.Mesh(new T.BoxGeometry(w, h, d), mat); m.position.set(x, y, -s); g.add(m); return m; };
    const tube = (r, r2, len, y, s, mat, seg = 28) => { const m = new T.Mesh(new T.CylinderGeometry(r, r2, len, seg), mat); m.rotation.x = -Math.PI / 2; m.position.set(0, y, -s); g.add(m); return m; };

    slab([[-1.05, -.02], [-.95, .27], [-.8, .32], [1.22, .32], [1.5, .2], [1.52, -.08], [1.0, -.2], [.15, -.27], [-.75, -.22]], .46, shell, .06);
    for (const x of [-.235, .235]) slab([[-.72, .0], [-.6, .17], [.92, .17], [1.2, .06], [1.0, -.07], [.1, -.12], [-.6, -.1]], .05, ice, .016, x);
    for (const x of [-.262, .262]) for (let i = 0; i < 4; i++) box(.012, .09, .05, x, .04, -.42 + i * .12, ink);
    slab([[-.62, -.18], [-.98, -1.0], [-.9, -1.1], [-.58, -1.12], [-.5, -1.05], [-.2, -.22]], .3, ink, .05);
    slab([[-1.5, .16], [-1.46, .24], [-.95, .24], [-.95, -.02], [-1.3, -.34], [-1.5, -.36]], .3, ink, .05);
    const guard = new T.Mesh(new T.TorusGeometry(.2, .035, 10, 24, Math.PI * 1.1), ink); guard.rotation.set(0, Math.PI / 2, 0); guard.rotation.order = 'YXZ'; guard.rotation.z = Math.PI * .98; guard.position.set(0, -.27, .0); g.add(guard);
    box(.07, .2, .06, 0, -.32, -.06, tip);
    // Batteria luminosa
    tube(.15, .15, .5, -.42, .72, M(GLOW, .2, 0, { emissive: GLOW, emissiveIntensity: .9 }));
    for (const s of [.44, 1.0]) tube(.185, .185, .09, -.42, s, ink);
    box(.12, .2, .5, 0, -.26, .72, ink);
    // Canna e punta arancio
    tube(.15, .17, .55, .06, 1.72, ice); for (let i = 0; i < 3; i++) tube(.2, .2, .05, .06, 1.62 + i * .12, shell);
    tube(.19, .165, .26, .06, 2.08, tip); tube(.1, .1, .27, .06, 2.085, M(INK, .6));
    // Celle: sono le cariche rimaste
    box(.4, .05, 1.78, 0, .39, .04, ink);
    this.cells = [];
    const on = M(0x064a66, .62, 0, { emissive: 0x00a3de, emissiveIntensity: .72 }), off = M(0x0e2a33, .55);
    this.cellMat = [off, on];
    for (let r = 0; r < 8; r++) for (let c = 0; c < 3; c++) {
      const m = new T.Mesh(new T.BoxGeometry(.092, .05, .145), on); m.position.set((c - 1) * .124, .43, .74 - r * .205); g.add(m); this.cells.push(m);
    }
    // Mirino a specchio
    slab([[.84, .34], [.84, .5], [.9, .55], [1.16, .55], [1.24, .46], [1.24, .34]], .4, ice, .03);
    const w = .21, h0 = .5, h1 = .95, rr = .15, path = new T.CurvePath();
    const z = -1.08, q = (a, b, c) => path.add(new T.QuadraticBezierCurve3(a, b, c)), l = (a, b) => path.add(new T.LineCurve3(a, b));
    l(v3(-w, h0, z), v3(-w, h1 - rr, z)); q(v3(-w, h1 - rr, z), v3(-w, h1, z), v3(-w + rr, h1, z)); l(v3(-w + rr, h1, z), v3(w - rr, h1, z)); q(v3(w - rr, h1, z), v3(w, h1, z), v3(w, h1 - rr, z)); l(v3(w, h1 - rr, z), v3(w, h0, z));
    g.add(new T.Mesh(new T.TubeGeometry(path, 60, .03, 10), ice));
    const pane = new T.Mesh(new T.PlaneGeometry(w * 2, h1 - h0), glass); pane.position.set(0, (h0 + h1) / 2, z); g.add(pane);
    this.dot = new T.Mesh(new T.CircleGeometry(.013, 20), new T.MeshBasicMaterial({ color: ORANGE, transparent: true, depthTest: false, toneMapped: false })); this.dot.position.set(0, EYE, z + .01); this.dot.renderOrder = 5; g.add(this.dot);
    this.muzzle = v3(0, .06, -2.25);
    return g;
  }

  beams() {
    const add = (color, o) => new T.MeshBasicMaterial({ color, transparent: true, opacity: o, blending: T.AdditiveBlending, depthWrite: false, depthTest: false, toneMapped: false });
    const geo = new T.CylinderGeometry(.012, .035, 1, 10, 1, true); geo.translate(0, .5, 0); geo.rotateX(-Math.PI / 2);
    const halo = new T.CylinderGeometry(.04, .1, 1, 10, 1, true); halo.translate(0, .5, 0); halo.rotateX(-Math.PI / 2);
    this.beam = new T.Group(); this.beamA = add(0xffffff, 1); this.beamB = add(ORANGE, .5);
    this.beam.add(new T.Mesh(geo, this.beamA), new T.Mesh(halo, this.beamB)); this.beam.visible = false; this.scene.add(this.beam);
    const c = document.createElement('canvas'); c.width = c.height = 64; const x = c.getContext('2d'), gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, '#fff'); gr.addColorStop(.25, '#ffd0b0'); gr.addColorStop(.6, 'rgba(255,90,31,.45)'); gr.addColorStop(1, 'rgba(255,90,31,0)'); x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    this.glow = new T.CanvasTexture(c);
    this.flash = new T.Sprite(new T.SpriteMaterial({ map: this.glow, blending: T.AdditiveBlending, depthTest: false, transparent: true, toneMapped: false })); this.flash.visible = false; this.scene.add(this.flash);
  }

  resize() {
    const w = innerWidth, h = innerHeight; this.r.setSize(w, h, false);
    this.cam.aspect = this.eye.aspect = w / h; this.frame();
  }
  // Campo visivo uguale a quello del video mostrato a tutto schermo.
  frame(vw = this.vw, vh = this.vh) {
    this.vw = vw; this.vh = vh;
    const w = innerWidth, h = innerHeight, long = 66 * Math.PI / 180;
    if (vw) {
      const tv = vw > vh ? Math.tan(long / 2) * vh / vw : Math.tan(long / 2);
      const s = Math.max(w / vw, h / vh); this.fovV = 2 * Math.atan(tv * Math.min(1, h / (vh * s))) * 180 / Math.PI;
    }
    this.eye.fov = this.fovV;
    this.cam.fov = w > h ? 40 : 58; this.cam.updateProjectionMatrix(); this.eye.updateProjectionMatrix();
  }

  setAmmo(n) { this.ammo = n; this.cells.forEach((m, i) => m.material = this.cellMat[i < n ? 1 : 0]); }
  fire() { this.kick = 1; this.shotT = 0; this.beamSeed = Math.random() * 6; }
  reload(sec) { this.reloadT = 0; this.reloadD = sec; }
  raise(up) { this.dropTo = up ? 0 : 1; }

  // Orientamento del telefono → direzione dello sguardo nel mondo.
  orient(e) {
    if (e.alpha == null || e.beta == null) return;
    const d = Math.PI / 180, o = (screen.orientation?.angle ?? window.orientation ?? 0) * d;
    const eu = new T.Euler(e.beta * d, e.alpha * d, -e.gamma * d, 'YXZ');
    const q = new T.Quaternion().setFromEuler(eu).multiply(new T.Quaternion(-Math.SQRT1_2, 0, 0, Math.SQRT1_2)).multiply(new T.Quaternion().setFromAxisAngle(v3(0, 0, 1), -o));
    if (this.hasQ) {
      const rel = this.q.clone().invert().multiply(q), f = v3(0, 0, -1).applyQuaternion(rel);
      this.swayX = T.MathUtils.clamp(this.swayX - f.x * 1.2, -.16, .16); this.swayY = T.MathUtils.clamp(this.swayY - f.y * 1.2, -.12, .12);
    }
    this.q.copy(q); this.hasQ = true;
  }

  // ---- Droni di allenamento
  startDrones(n = 4) { this.stopDrones(); for (let i = 0; i < n; i++) this.drones.push(this.drone(i)); }
  stopDrones() { for (const d of this.drones) this.world.remove(d.g); this.drones = []; for (const b of this.bits) this.world.remove(b.m); this.bits = []; }
  drone(i) {
    const g = new T.Group(), M = (c, r, e) => new T.MeshStandardMaterial({ color: c, roughness: r, ...(e ? { emissive: e, emissiveIntensity: 1 } : {}) });
    const core = new T.Mesh(new T.SphereGeometry(.2, 24, 16), M(SHELL, .3)); core.scale.y = .8;
    const eye = new T.Mesh(new T.SphereGeometry(.1, 20, 14), M(ORANGE, .2, ORANGE)); eye.position.z = .14;
    const ring = new T.Mesh(new T.TorusGeometry(.34, .04, 12, 36), M(INK, .4)); ring.rotation.x = Math.PI / 2;
    g.add(core, eye, ring);
    for (let k = 0; k < 4; k++) { const a = k * Math.PI / 2 + Math.PI / 4, p = new T.Mesh(new T.CylinderGeometry(.11, .11, .04, 18), M(ICE, .3)); p.position.set(Math.cos(a) * .36, .05, Math.sin(a) * .36); g.add(p); }
    this.world.add(g); const d = { g, ring, hp: 3, seed: i * 2.1, flash: 0 }; this.place(d, i); return d;
  }
  place(d, i) {
    const f = v3(0, 0, -1).applyQuaternion(this.hasQ ? this.q : new T.Quaternion()), base = Math.atan2(-f.x, -f.z);
    const spread = this.hasQ ? 1.5 : .55;
    d.yaw = base + (i != null ? (i - 1.5) / 1.5 * spread * .8 : (Math.random() * 2 - 1) * spread); d.pitch = (this.hasQ ? .08 : 0) + (Math.random() - .4) * (this.hasQ ? .4 : .22); d.dist = 4.5 + Math.random() * 3; d.hp = 3; d.born = this.t;
  }
  droneAt() {
    const f = v3(0, 0, -1).applyQuaternion(this.eye.quaternion);
    let best = null;
    for (const d of this.drones) { const p = d.g.position, a = f.angleTo(p); if (a < Math.atan(.42 / p.length()) && (!best || a < best.a)) best = { d, a }; }
    return best?.d || null;
  }
  hitDrone(d) {
    d.flash = 1; if (--d.hp > 0) return false;
    for (let i = 0; i < 14; i++) {
      const m = new T.Mesh(new T.TetrahedronGeometry(.04 + Math.random() * .07), new T.MeshStandardMaterial({ color: [SHELL, ICE, ORANGE][i % 3], roughness: .4 }));
      m.position.copy(d.g.position); this.world.add(m); this.bits.push({ m, v: v3(Math.random() - .5, Math.random() - .1, Math.random() - .5).multiplyScalar(5), t: 0 });
    }
    this.place(d); return true;
  }
  // Se nessun drone è visibile: da che parte girarsi (-1 sinistra, 1 destra).
  droneSide() {
    let best = null; const p = v3(0, 0, 0);
    for (const d of this.drones) { p.copy(d.g.position).applyQuaternion(this.eye.quaternion.clone().invert()); const a = Math.atan2(p.x, -p.z); if (best === null || Math.abs(a) < Math.abs(best)) best = a; }
    const lim = Math.atan(Math.tan(this.eye.fov * Math.PI / 360) * this.eye.aspect);
    return best === null || Math.abs(best) < lim ? 0 : Math.sign(best);
  }

  update(dt) {
    this.t += dt; const t = this.t, g = this.gun, land = innerWidth > innerHeight;
    this.r.clear();
    if (this.mode === 'off') return;
    if (this.mode === 'home') {
      g.visible = true; this.dot.visible = false; this.beam.visible = this.flash.visible = false;
      const W = innerWidth, H = innerHeight, f = Math.tan(this.cam.fov * Math.PI / 360);
      const r = this.slot?.() || { x: W / 2, y: H * .25, w: W, h: H * .4 };
      const size = Math.min(r.w / H * 2 / 4.3, r.h / H * 2 / 2.25), dist = 1 / (size * f * 1.0);
      g.position.set((r.x - W / 2) / (H / 2) * f * dist, -(r.y - H / 2) / (H / 2) * f * dist, -dist);
      g.rotation.set(.1 + Math.sin(t * .7) * .03, -Math.PI / 2 + .5 + Math.sin(t * .5) * .16, Math.sin(t * .6) * .04, 'XYZ');
      g.translateZ(.4); g.translateY(.2);
      this.r.render(this.scene, this.cam); return;
    }
    // Mondo dei droni
    if (this.drones.length) {
      if (this.hasQ) this.eye.quaternion.slerp(this.q, Math.min(1, dt * 28)); else this.eye.quaternion.set(0, 0, 0, 1);
      for (const d of this.drones) {
        const y = d.yaw + Math.sin(t * .5 + d.seed) * .16, p = d.pitch + Math.sin(t * .9 + d.seed * 2) * .05, c = Math.cos(p);
        d.g.position.set(-Math.sin(y) * c, Math.sin(p), -Math.cos(y) * c).multiplyScalar(d.dist); d.g.lookAt(0, 0, 0);
        d.flash = Math.max(0, d.flash - dt * 6); d.g.scale.setScalar(Math.min(1, (t - d.born) * 4) * (1 + d.flash * .25)); d.ring.rotation.z = t * 3;
      }
      this.bits = this.bits.filter(b => { b.t += dt; b.v.y -= 7 * dt; b.m.position.addScaledVector(b.v, dt); b.m.rotation.x += dt * 9; if (b.t > .9) { this.world.remove(b.m); b.m.geometry.dispose(); b.m.material.dispose(); return false; } return true; });
      this.eye.zoom = mix(1, 2, this.aim); this.eye.updateProjectionMatrix(); this.r.render(this.world, this.eye); this.r.clearDepth();
    }
    // Arma
    this.aim += ((this.aimOn && this.reloadT < 0 && !this.dropTo ? 1 : 0) - this.aim) * Math.min(1, dt * 14);
    this.kick = Math.max(0, this.kick - dt * 9); this.drop += (this.dropTo - this.drop) * Math.min(1, dt * 8);
    this.swayX *= 1 - Math.min(1, dt * 7); this.swayY *= 1 - Math.min(1, dt * 7);
    let dip = 0, roll = 0;
    if (this.reloadT >= 0) {
      this.reloadT += dt; const k = this.reloadT / this.reloadD; dip = Math.sin(Math.min(1, k) * Math.PI); roll = dip * .7;
      if (k > .3) { const n = Math.min(CELLS, Math.floor((k - .3) / .6 * CELLS)); if (n > this.ammo) this.setAmmo(n); }
      if (k >= 1) this.reloadT = -1;
    }
    const a = this.aim, still = 1 - a * .85, k2 = this.kick * this.kick;
    const hx = land ? .34 : .17, hy = land ? -.98 : -1.12, hz = land ? -1.75 : -1.95;
    g.position.set(
      mix(hx, 0, a) + this.swayX * still + Math.sin(t * 1.3) * .008 * still,
      mix(hy, -EYE, a) + this.swayY * still + Math.sin(t * 2.1) * .008 * still - dip * .5 - this.drop * 1.5,
      mix(hz, -1.35, a) + k2 * mix(.2, .09, a) + dip * .2);
    g.rotation.set(k2 * mix(.09, .012, a) - dip * .35 - this.drop * .5, mix(land ? .1 : .06, 0, a) - this.swayX * .5 * still, roll, 'YXZ');
    g.visible = this.drop < .97; this.dot.visible = a > .6; this.dot.material.opacity = (a - .6) / .4;
    // Raggio
    this.shotT = (this.shotT ?? 9) + dt; const life = 1 - this.shotT / .09;
    this.beam.visible = this.flash.visible = life > 0;
    if (life > 0) {
      g.updateMatrixWorld(); const m = this.muzzle.clone().applyMatrix4(g.matrixWorld), end = v3(0, 0, -40);
      this.beam.position.copy(m); this.beam.lookAt(m.clone().multiplyScalar(2).sub(end)); this.beam.scale.set(1, 1, m.distanceTo(end));
      this.beamA.opacity = life; this.beamB.opacity = life * .55;
      this.flash.position.copy(m); this.flash.material.rotation = this.beamSeed; this.flash.scale.setScalar(mix(.9, .45, a) * (.6 + life * .6));
    }
    this.r.render(this.scene, this.cam);
  }
}
