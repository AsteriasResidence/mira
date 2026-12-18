// Regole della partita. Gira solo sul telefono di chi l'ha creata; vive in memoria.
export const RULES = { HP: 200, BODY: 20, HEAD: 40, RESPAWN: 5000, SHIELD: 2000, COUNT: 10000, MAX: 8, GRACE: 25000 };
const cleanName = s => String(s ?? '').replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u2028-\u202e]/g, '').trim().slice(0, 14) || 'Giocatore';
const cleanColor = c => Number.isInteger(c) && c >= 0 && c < 12 ? c : 0;

export class Match {
  constructor(emit) { this.emit = emit; this.players = new Map(); this.phase = 'lobby'; this.minutes = 5; this.end = 0; }

  add(id, name, color) {
    if (this.players.size >= RULES.MAX) return false;
    this.players.set(id, { id, name: cleanName(name), color: cleanColor(color), hp: RULES.HP, kills: 0, deaths: 0, dead: 0, shield: 0, on: true, lastHit: 0, gone: 0 });
    this.push(); return true;
  }
  remove(id) { if (this.players.delete(id)) { this.enough(); this.push(); } }
  online(id, on) {
    const p = this.players.get(id); if (!p) return;
    p.on = on; p.gone = on ? 0 : performance.now(); this.push();
  }
  color(id, c) { const p = this.players.get(id); if (p && this.phase === 'lobby') { p.color = cleanColor(c); this.push(); } }
  duration(m) { if ([3, 5, 10].includes(m)) { this.minutes = m; this.push(); } }

  start() {
    if (this.players.size < 2) return;
    for (const p of this.players.values()) Object.assign(p, { hp: RULES.HP, kills: 0, deaths: 0, dead: 0, shield: 0 });
    this.phase = 'count'; this.end = performance.now() + RULES.COUNT; this.push();
  }
  lobby() { this.phase = 'lobby'; this.push(); }
  enough() { if ((this.phase === 'play' || this.phase === 'count') && this.players.size < 2) { this.phase = 'end'; this.end = 0; } }

  hit(from, to, head) {
    const now = performance.now(), a = this.players.get(from), b = this.players.get(to);
    if (this.phase !== 'play' || !a || !b || a === b || a.dead || b.dead || !b.on) return;
    if (now - a.lastHit < 95 || now < b.shield) return;
    a.lastHit = now;
    const dmg = head === true ? RULES.HEAD : RULES.BODY;
    b.hp = Math.max(0, b.hp - dmg);
    this.emit({ t: 'hit', from, to, dmg, head: head === true, hp: b.hp });
    if (!b.hp) {
      a.kills++; b.deaths++; b.dead = now + RULES.RESPAWN;
      this.emit({ t: 'kill', from, to }); this.push();
    }
  }
  tick() {
    const now = performance.now(); let dirty = false;
    if (this.phase === 'count' && now >= this.end) { this.phase = 'play'; this.end = now + this.minutes * 60000; dirty = true; }
    else if (this.phase === 'play' && now >= this.end) { this.phase = 'end'; dirty = true; }
    for (const p of this.players.values()) {
      if (p.dead && now >= p.dead) { p.dead = 0; p.hp = RULES.HP; p.shield = now + RULES.SHIELD; dirty = true; }
      if (!p.on && now - p.gone > RULES.GRACE) { this.players.delete(p.id); this.enough(); dirty = true; }
    }
    if (dirty) this.push();
  }
  push() { this.emit(this.snapshot()); }
  snapshot() {
    const now = performance.now();
    return {
      t: 'state', phase: this.phase, minutes: this.minutes, left: Math.max(0, this.end - now),
      players: [...this.players.values()].map(p => ({
        id: p.id, name: p.name, color: p.color, hp: p.hp, kills: p.kills, deaths: p.deaths, on: p.on,
        dead: p.dead ? Math.max(1, p.dead - now) : 0, shield: Math.max(0, p.shield - now),
      })),
    };
  }
}
