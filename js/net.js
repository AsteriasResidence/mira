// Collegamento diretto tra telefoni (WebRTC). Passano solo nome, colore, colpi e punteggi: mai immagini.
import { Match } from './match.js';
const ABC = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789', PREFIX = 'mira-asr-';
const rnd = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => ABC[b % ABC.length]).join('');
export const isCode = c => new RegExp(`^[${ABC}]{5}$`).test(c);
const options = () => ({ debug: 0, ...(globalThis.MIRA_PEER || {}) });

export class Host {
  constructor(on) { this.on = on; this.conns = new Map(); this.tokens = new Map(); this.closed = false; this.me = 'h'; this.isHost = true; }
  async open(name, color) {
    for (let i = 0; ; i++) {
      this.code = rnd(5);
      try { await this.listen(); break; } catch (e) { if (e.type !== 'unavailable-id' || i > 4) throw e; }
    }
    this.match = new Match(m => { for (const c of this.conns.values()) if (c.open) c.send(m); this.on(m); });
    this.match.add('h', name, color);
    this.timer = setInterval(() => this.match.tick(), 100);
    this.beat = setInterval(() => {
      const now = performance.now();
      for (const [id, c] of this.conns) { const p = this.match.players.get(id); if (p) { const on = now - c.seen < 6000; if (p.on !== on) this.match.online(id, on); } }
      this.match.push();
    }, 2000);
  }
  listen() {
    return new Promise((ok, no) => {
      const p = this.peer = new Peer(PREFIX + this.code, options());
      const late = setTimeout(() => { p.destroy(); no(Object.assign(new Error('timeout'), { type: 'network' })); }, 15000);
      p.on('open', () => { clearTimeout(late); ok(); });
      p.on('error', e => { if (p.open || this.match) return; clearTimeout(late); p.destroy(); no(e); });
      p.on('disconnected', () => { if (!this.closed && !p.destroyed && this.match) setTimeout(() => { if (!this.closed && !p.destroyed && p.disconnected) p.reconnect(); }, 1500); });
      p.on('connection', c => this.accept(c));
    });
  }
  accept(c) {
    let id = null, count = 0, since = performance.now();
    const bye = why => { try { c.send({ t: 'no', why }); } catch {} setTimeout(() => c.close(), 400); };
    c.on('data', m => {
      if (!m || typeof m !== 'object' || this.closed) return;
      const now = c.seen = performance.now();
      if (now - since > 1000) { since = now; count = 0; }
      if (++count > 40) return; // troppi messaggi: ignorati
      if (m.t === 'join' && !id) {
        const tok = String(m.token || '').slice(0, 40);
        const old = this.tokens.get(tok);
        if (tok && old && this.match.players.has(old)) {
          id = old; this.conns.get(id)?.close(); this.conns.set(id, c); c.send({ t: 'you', id }); this.match.online(id, true);
        } else {
          id = 'p' + rnd(6); this.conns.set(id, c);
          c.send({ t: 'you', id });
          if (!this.match.add(id, m.name, m.color)) { this.conns.delete(id); id = null; return bye('full'); }
          if (tok) this.tokens.set(tok, id);
        }
      } else if (!id) return;
      else if (m.t === 'hit') this.match.hit(id, String(m.to), m.head === true);
      else if (m.t === 'color') this.match.color(id, m.c);
      else if (m.t === 'bye') { this.conns.delete(id); this.match.remove(id); id = null; c.close(); }
    });
    c.on('close', () => { if (id && this.conns.get(id) === c) { this.conns.delete(id); this.match.online(id, false); } });
    c.on('error', () => {});
  }
  kick(id) { const c = this.conns.get(id); this.conns.delete(id); this.match.remove(id); if (c) { try { c.send({ t: 'no', why: 'kick' }); } catch {} setTimeout(() => c.close(), 400); } }
  hit(to, head) { this.match.hit('h', to, head); }
  color(c) { this.match.color('h', c); }
  close() {
    if (this.closed) return; this.closed = true;
    clearInterval(this.timer); clearInterval(this.beat);
    for (const c of this.conns.values()) try { c.send({ t: 'no', why: 'host' }); } catch {}
    const p = this.peer; setTimeout(() => p?.destroy(), 150);
    this.conns.clear(); this.tokens.clear(); this.match?.players.clear(); this.match = null;
  }
}

export class Guest {
  constructor(on) { this.on = on; this.closed = false; this.token = rnd(24); this.isHost = false; this.tries = 0; }
  async open(code, name, color) {
    this.code = code; this.name = name; this.wantColor = color;
    await new Promise((ok, no) => {
      const p = this.peer = new Peer(options());
      const late = setTimeout(() => { p.destroy(); no(Object.assign(new Error('timeout'), { type: 'network' })); }, 20000);
      this.ok = () => { clearTimeout(late); this.ok = null; ok(); };
      p.on('open', () => { if (!this.conn) this.dial(); });
      p.on('error', e => { if (this.ok) { clearTimeout(late); p.destroy(); no(e); } else if (e.type === 'peer-unavailable') this.retry(); });
    });
  }
  dial() {
    const c = this.conn = this.peer.connect(PREFIX + this.code, { reliable: true, serialization: 'json' });
    c.on('open', () => { this.seen = performance.now(); c.send({ t: 'join', token: this.token, name: this.name, color: this.wantColor }); });
    c.on('data', m => {
      if (this.closed || c !== this.conn || !m || typeof m !== 'object') return;
      this.seen = performance.now();
      if (m.t === 'you') { this.me = String(m.id); this.tries = 0; this.ok?.(); this.on({ t: 'link', up: true }); }
      else if (m.t === 'no') { this.closed = true; this.on({ t: 'over', why: m.why }); }
      else this.on(m);
    });
    c.on('close', () => { if (c === this.conn) this.retry(); });
    c.on('error', () => {});
    clearInterval(this.watch);
    this.watch = setInterval(() => { this.send({ t: 'hb' }); if (this.seen && performance.now() - this.seen > 7000) this.retry(); }, 1000);
  }
  retry() {
    if (this.closed || this.waiting || this.ok) return;
    clearInterval(this.watch); this.seen = 0;
    if (++this.tries > 8) { this.closed = true; return this.on({ t: 'over', why: 'lost' }); }
    this.on({ t: 'link', up: false });
    this.waiting = setTimeout(() => {
      this.waiting = 0; if (this.closed) return;
      const old = this.conn; this.conn = null; try { old?.close(); } catch {}
      if (this.peer.disconnected && !this.peer.destroyed) this.peer.reconnect(); else this.dial(); // con reconnect, dial() parte dall'evento open
      this.seen = performance.now();
    }, 1500);
  }
  send(m) { if (this.conn?.open) this.conn.send(m); }
  hit(to, head) { this.send({ t: 'hit', to, head }); }
  color(c) { this.wantColor = c; this.send({ t: 'color', c }); }
  close() {
    if (!this.closed) this.send({ t: 'bye' });
    this.closed = true; clearInterval(this.watch); clearTimeout(this.waiting);
    const p = this.peer; setTimeout(() => p?.destroy(), 150);
    this.token = this.name = null;
  }
}
