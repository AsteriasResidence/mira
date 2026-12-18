import { Stage } from './stage.js';
import { Vision, COLORS, nearestByShirt } from './vision.js';
import { Host, Guest, isCode } from './net.js';
import { RULES } from './match.js';
import { Sound } from './sound.js';
import qrcode from '../vendor/qrcode.mjs';

// Tutto quello che il gioco sa sta in queste variabili. Nessun salvataggio: alla chiusura sparisce.
const $ = id => document.getElementById(id);
const MAG = 24, RATE = 150, RELOAD = 1.5;
const video = $('cam'), hud = $('hud'), sound = new Sound(), stage = new Stage($('gl'));
let vision = new Vision(video);
let net = null, me = null, color = -1, state = null, stateAt = 0, training = false, stream = null, wake = null, busy = false;
let gun, hiddenAt = 0, linkUp = true;
const fresh = () => ({ ammo: MAG, firing: false, aim: false, next: 0, reload: 0, sum: 0, sumT: 0, sumTo: null, kills: 0, noticeT: 0, feedT: 0, lastBeep: 0, hurtT: 0, spread: 0 });
gun = fresh();

// ---------- Ingresso
const NAMES = ['Lince', 'Volpe', 'Falco', 'Gufo', 'Puma', 'Corvo', 'Tasso', 'Vespa', 'Lupo', 'Geco', 'Riccio', 'Cobra'];
const pick = a => a[Math.random() * a.length | 0];
$('nick').value = pick(NAMES);
function swatches(box, on) {
  box.replaceChildren(...COLORS.map((c, i) => {
    const b = document.createElement('button'); b.type = 'button'; b.style.setProperty('--c', c.hex); b.setAttribute('aria-label', c.name);
    b.onclick = () => { color = i; paintSwatches(); on(i); }; return b;
  }));
}
function paintSwatches() {
  for (const box of [$('swHome'), $('swLobby')]) [...box.children].forEach((b, i) => b.setAttribute('aria-pressed', i === color));
  $('colorname').textContent = color < 0 ? 'scegli' : COLORS[color].name.toLowerCase();
}
swatches($('swHome'), () => {}); swatches($('swLobby'), c => net?.color(c)); paintSwatches();
stage.slot = () => { const r = $('slot').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2, w: r.width, h: r.height }; };

const hashCode = () => { const c = location.hash.slice(1).toUpperCase(); return isCode(c) ? c : ''; };
function paintInvite() {
  const c = hashCode(); $('invite').hidden = !c; $('invite').querySelector('b').textContent = c; $('code').value = c;
  $('create').textContent = c ? 'Entra nella partita' : 'Crea partita'; $('home').classList.toggle('invited', !!c); document.querySelector('.join').hidden = !!c;
}
paintInvite(); addEventListener('hashchange', () => { if (screen_() === 'home') paintInvite(); });
$('setup').onsubmit = e => e.preventDefault();
$('nick').onkeydown = $('code').onkeydown = e => { if (e.key === 'Enter') { e.target.blur(); if (e.target.id === 'code') $('join').click(); } };
$('create').onclick = () => hashCode() ? enter('guest', hashCode()) : enter('host');
$('join').onclick = () => { const c = $('code').value.trim().toUpperCase(); isCode(c) ? enter('guest', c) : ask('Codice non valido', 'Il codice ha cinque caratteri, per esempio K7QFP. Chiedilo a chi ha creato la partita.'); };
$('train').onclick = () => enter('solo');

const screen_ = () => document.body.dataset.screen;
function show(s) { document.body.dataset.screen = s; stage.mode = s === 'home' ? 'home' : s === 'play' ? 'play' : 'off'; $(s)?.scrollTo?.(0, 0); }

function ask(title, text, yes) {
  const s = $('sheet'); s.querySelector('h2').textContent = title; s.querySelector('p').textContent = text;
  $('sok').textContent = yes ? yes[0] : 'Va bene'; $('sno').hidden = !yes; s.hidden = false; $('sok').focus();
  return new Promise(ok => { $('sok').onclick = () => { s.hidden = true; ok(true); }; $('sno').onclick = () => { s.hidden = true; ok(false); }; });
}

async function enter(kind, code) {
  if (busy) return;
  if (color < 0 && kind !== 'solo') return ask('Di che colore è la tua maglia?', 'Tocca il colore più vicino: serve agli altri telefoni per riconoscerti.');
  busy = true;
  const name = $('nick').value.trim() || pick(NAMES), label = $('create').textContent;
  sound.unlock(); $('create').textContent = 'Un attimo…';
  for (const id of ['create', 'join', 'train']) $(id).disabled = true;
  try {
    // Permessi: vanno chiesti subito dopo il tocco.
    const motion = window.DeviceOrientationEvent?.requestPermission ? DeviceOrientationEvent.requestPermission().catch(() => 'denied') : null;
    await motion; addEventListener('deviceorientation', onOrient);
    await openCamera();
    if (vision.state === 'off') vision = new Vision(video);
    vision.onstate = paintVision; keepAwake();
    if (kind === 'solo') { training = true; me = 'h'; startPlay(); stage.startDrones(); notice('Gira su te stesso: i droni sono tutto intorno. Pollice destro spara, sinistro mira.', 6000); }
    else {
      net = kind === 'host' ? new Host(onNet) : new Guest(onNet);
      kind === 'host' ? await net.open(name, color) : await net.open(code, name, color);
      me = net.me; history.replaceState(null, '', '#' + net.code);
      if (screen_() === 'home') show('lobby');
      paintLobby();
    }
  } catch (e) {
    await leave(); console.warn(e); explain(e);
  }
  for (const id of ['create', 'join', 'train']) $(id).disabled = false;
  $('create').textContent = label; paintInvite(); busy = false;
}
function explain(e) {
  if (e.camera === 'none') return ask('Qui la fotocamera non funziona', 'Apri il link direttamente in Safari o Chrome, non dentro un’altra app.');
  if (e.name === 'NotAllowedError') return ask('Serve la fotocamera', 'Il gioco mostra la stanza attraverso la fotocamera. Consenti l’accesso nelle impostazioni del browser per questo sito e riprova.');
  if (e.name === 'NotFoundError' || e.name === 'NotReadableError' || e.name === 'OverconstrainedError') return ask('Fotocamera non disponibile', 'Chiudi le altre app che la stanno usando e riprova.');
  if (e.type === 'peer-unavailable') return ask('Partita non trovata', 'Il codice è sbagliato oppure chi l’ha creata ha chiuso il gioco. Fatti mandare un nuovo invito.');
  if (e.full) return ask('Partita al completo', 'Ci sono già otto giocatori.');
  return ask('Collegamento non riuscito', 'Controlla internet e riprova. Se siete su reti diverse, collegatevi allo stesso Wi-Fi o allo stesso hotspot.');
}

// ---------- Fotocamera (solo video, mai registrato)
async function openCamera() {
  if (!navigator.mediaDevices?.getUserMedia) throw Object.assign(new Error('camera'), { camera: 'none' });
  stream = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 60 } } });
  video.srcObject = stream; await video.play().catch(() => {});
}
function closeCamera() { stream?.getTracks().forEach(t => t.stop()); stream = null; video.srcObject = null; }
video.addEventListener('resize', () => stage.frame(video.videoWidth, video.videoHeight));
video.addEventListener('loadedmetadata', () => stage.frame(video.videoWidth, video.videoHeight));
const onOrient = e => stage.orient(e);
async function keepAwake() { try { wake = await navigator.wakeLock?.request('screen'); } catch {} }
addEventListener('resize', () => stage.resize());

// ---------- Uscita: cancella tutto
async function leave() {
  net?.close(); net = null; closeCamera(); vision.wipe(); stage.stopDrones(); sound.wipe();
  removeEventListener('deviceorientation', onOrient); stage.hasQ = false;
  wake?.release?.().catch(() => {}); wake = null;
  state = null; me = null; training = false; gun = fresh(); linkUp = true;
  for (const id of ['players', 'rank', 'etable', 'feed', 'notice', 'lockname', 'qr', 'lcode', 'sum', 'etitle', 'clock']) $(id).replaceChildren();
  hud.className = ''; $('center').classList.remove('show'); video.style.setProperty('--zoom', 1);
  history.replaceState(null, '', location.pathname); paintInvite(); show('home');
}
function wipeNow() { net?.close(); net = null; closeCamera(); vision.wipe(); state = null; $('nick').value = ''; }
addEventListener('pagehide', wipeNow);
addEventListener('pageshow', e => { if (e.persisted) location.replace(location.pathname); });
// App in secondo piano: fotocamera spenta subito; dopo 20 secondi sparisce anche la partita.
document.addEventListener('visibilitychange', async () => {
  if (screen_() === 'home' && !busy) return;
  if (document.hidden) { hiddenAt = Date.now(); gun.firing = false; closeCamera(); return; }
  if (!hiddenAt) return; const away = Date.now() - hiddenAt; hiddenAt = 0;
  if (away > 20000) { await leave(); return ask('Partita cancellata', 'Il gioco è rimasto in secondo piano, quindi ha cancellato tutto. Rientra con l’invito.'); }
  try { await openCamera(); keepAwake(); sound.unlock(); } catch (e) { await leave(); explain(e); }
});
const confirmLeave = async () => { if (training || await ask('Vuoi uscire?', net?.isHost ? 'Hai creato tu la partita: se esci finisce per tutti.' : 'Perdi il punteggio di questa partita.', ['Esci'])) leave(); };
$('quit').onclick = $('lleave').onclick = $('eleave').onclick = confirmLeave;

// ---------- Messaggi dagli altri telefoni
const byId = id => state?.players.find(p => p.id === id);
const num = (v, d = 0) => Number.isFinite(v) ? v : d;
function onNet(m) {
  if (m.t === 'state') {
    if (!Array.isArray(m.players) || !['lobby', 'count', 'play', 'end'].includes(m.phase)) return;
    const was = state?.phase, mine = byId(me);
    state = { phase: m.phase, minutes: num(m.minutes, 5), left: num(m.left), players: m.players.slice(0, RULES.MAX).map(p => ({ id: String(p.id), name: String(p.name).slice(0, 14), color: COLORS[p.color] ? p.color : 0, hp: num(p.hp), kills: num(p.kills), deaths: num(p.deaths), on: p.on !== false, dead: num(p.dead), shield: num(p.shield) })) };
    stateAt = performance.now();
    if (busy && !net?.me) return;
    me = net?.me ?? me;
    if (m.phase === 'lobby') { if (was !== 'lobby' && screen_() !== 'home') { gun.firing = false; show('lobby'); } paintLobby(); }
    else if (m.phase === 'end') { if (was !== 'end') finish(); paintEnd(); }
    else {
      if (screen_() !== 'play') startPlay();
      if (was === 'count' && m.phase === 'play') { sound.beep(true); gun = { ...fresh(), aim: gun.aim }; stage.setAmmo(MAG); notice('Pollice destro spara, sinistro mira', 4000); }
      const now = byId(me); if (mine?.dead && now && !now.dead) { gun.ammo = MAG; gun.reload = 0; stage.reloadT = -1; stage.setAmmo(MAG); notice('Sei di nuovo in gioco', 1500); }
      paintRank();
    }
  } else if (m.t === 'hit' && m.to === me) {
    const p = byId(me); if (p) p.hp = num(m.hp); gun.hurtT = performance.now(); sound.hurt(); navigator.vibrate?.(60);
  } else if (m.t === 'hit') { const p = byId(String(m.to)); if (p) p.hp = num(m.hp); }
  else if (m.t === 'kill') {
    const a = byId(String(m.from)), b = byId(String(m.to)); if (!a || !b) return;
    if (b.id === me) { b.dead = RULES.RESPAWN; stateAt = performance.now(); gun.killer = a.name; gun.firing = false; setAim(false); sound.died(); navigator.vibrate?.([120, 60, 120]); }
    else if (a.id === me) { feed('Hai eliminato ' + b.name); sound.kill(); navigator.vibrate?.([30, 30, 30]); }
    else feed(a.name + ' ha eliminato ' + b.name);
  } else if (m.t === 'link') { linkUp = m.up; me = net?.me ?? me; }
  else if (m.t === 'over') {
    const why = m.why; if (busy && why === 'full') { net.closed = true; }
    leave().then(() => ask(...({ full: ['Partita al completo', 'Ci sono già otto giocatori.'], kick: ['Sei fuori dalla partita', 'Chi l’ha creata ti ha tolto dalla sala.'], host: ['Partita chiusa', 'Chi l’ha creata è uscito. Tutti i dati sono stati cancellati.'] }[why] || ['Collegamento perso', 'Non riesco più a raggiungere chi ha creato la partita.'])));
  }
}

// ---------- Sala
function paintLobby() {
  if (!state || !net) return;
  const host = net.isHost, n = state.players.length, code = net.code, url = location.origin + location.pathname + '#' + code;
  if ($('lcode').textContent !== code) {
    $('lcode').textContent = code; const q = qrcode(0, 'M'); q.addData(url); q.make(); $('qr').innerHTML = q.createSvgTag({ cellSize: 4, margin: 0, scalable: true });
  }
  $('ltitle').textContent = n === 1 ? 'In sala: solo tu' : 'In sala: ' + n;
  $('players').replaceChildren(...state.players.map(p => {
    const li = document.createElement('li'), s = document.createElement('span'); li.style.setProperty('--c', COLORS[p.color].hex); s.textContent = p.name; li.append(s);
    const tag = !p.on ? 'si ricollega' : p.id === me ? 'tu' : p.id === 'h' ? 'ha creato la partita' : '';
    if (tag) { const e = document.createElement('em'); e.textContent = tag; li.append(e); }
    if (host && p.id !== me) { const b = document.createElement('button'); b.type = 'button'; b.textContent = 'Togli'; b.onclick = () => net.kick(p.id); li.append(b); }
    return li;
  }));
  $('dup').hidden = n < 3 || new Set(state.players.map(p => p.color)).size === n;
  $('hostbox').hidden = !host; for (const b of $('mins').children) b.setAttribute('aria-pressed', +b.dataset.m === state.minutes);
  $('start').disabled = n < 2 || vision.state !== 'ready';
  const boss = state.players.find(p => p.id === 'h')?.name || 'chi ha creato la partita';
  $('lwait').textContent = vision.state === 'error' ? 'Questo browser non riesce a riconoscere le persone: aggiornalo o usa un altro telefono.'
    : vision.state !== 'ready' ? 'Preparo il riconoscimento delle persone, qualche secondo…'
    : host ? (n < 2 ? 'Manca almeno un amico. Tieni aperta questa pagina mentre giocate.' : '') : `Durata ${state.minutes} minuti. Aspetta che ${boss} inizi.`;
}
function paintVision() { if (screen_() === 'lobby') paintLobby(); if (screen_() === 'play' && vision.state === 'ready') notice('', 0); }
$('mins').onclick = e => { const m = +e.target.dataset?.m; if (m) net?.match?.duration(m); };
$('start').onclick = () => { sound.unlock(); net?.match?.start(); };
$('share').onclick = async () => {
  const url = location.origin + location.pathname + '#' + net.code, text = 'Vieni a giocare a Mira! Apri il link e consenti la fotocamera.';
  try { if (navigator.share) return await navigator.share({ title: 'Mira', text, url }); } catch (e) { if (e.name === 'AbortError') return; }
  try { await navigator.clipboard.writeText(url); $('share').textContent = 'Link copiato'; setTimeout(() => $('share').textContent = 'Invita amici', 1800); } catch { ask('Invito', url); }
};

// ---------- Partita
function startPlay() {
  gun = fresh(); stage.setAmmo(MAG); stage.reloadT = -1; stage.drop = 1; setAim(false); show('play');
  if (vision.state !== 'ready' && vision.state !== 'error') notice('Preparo il riconoscimento delle persone…', 60000);
  stage.frame(video.videoWidth, video.videoHeight); $('pips').replaceChildren(...Array.from({ length: MAG / 2 }, () => document.createElement('i'))); paintAmmo();
}
function finish() { gun.firing = false; setAim(false); show('end'); sound.beep(true); }
function paintEnd() {
  const list = ranked(), top = list[0], tie = list[1] && list[1].kills === top?.kills;
  $('etitle').textContent = !top ? 'Fine' : tie ? 'Pareggio' : top.id === me ? 'Hai vinto' : 'Vince ' + top.name;
  $('etable').replaceChildren(...list.map(p => {
    const tr = document.createElement('tr'); if (p.id === me) tr.className = 'me';
    for (const v of [p.name, p.kills, p.deaths]) { const td = document.createElement('td'); td.textContent = v; tr.append(td); }
    const sw = document.createElement('i'); sw.className = 'sw'; sw.style.background = COLORS[p.color].hex; tr.firstChild.prepend(sw); return tr;
  }));
  const host = net?.isHost; $('again').hidden = $('tolobby').hidden = !host; $('again').disabled = list.length < 2;
  $('ewait').textContent = host ? '' : 'La rivincita la lancia chi ha creato la partita.';
}
$('again').onclick = () => net?.match?.start(); $('tolobby').onclick = () => net?.match?.lobby();
const ranked = () => [...(state?.players || [])].sort((a, b) => b.kills - a.kills || a.deaths - b.deaths);
function paintRank() {
  $('rank').replaceChildren(...ranked().map(p => {
    const li = document.createElement('li'), s = document.createElement('span'), b = document.createElement('b'); li.style.setProperty('--c', COLORS[p.color].hex);
    li.className = (p.id === me ? 'me' : '') + (p.dead || !p.on ? ' ko' : ''); s.textContent = p.name; b.textContent = p.kills; li.append(s, b); return li;
  }));
}
function paintAmmo() { [...$('pips').children].forEach((e, i) => e.className = i * 2 < gun.ammo ? 'f' : ''); hud.classList.toggle('dry', gun.ammo <= 6); }
function notice(t, ms) { $('notice').textContent = t; gun.noticeT = performance.now() + ms; }
function feed(t) { $('feed').textContent = t; gun.feedT = performance.now() + 2600; }
function setAim(on) { gun.aim = on; stage.aimOn = on; hud.classList.toggle('aiming', on); $('aim').classList.toggle('on', on); video.style.setProperty('--zoom', on ? 2 : 1); }
function reload() { if (gun.reload || gun.ammo === MAG || !alive()) return; gun.reload = performance.now() + RELOAD * 1000; stage.reload(RELOAD); sound.reload(); $('reload').classList.add('on'); video.style.setProperty('--zoom', 1); }
const alive = () => training || (state?.phase === 'play' && byId(me) && !deadLeft());
const deadLeft = () => { const p = byId(me); return p?.dead ? Math.max(0, p.dead - (performance.now() - stateAt)) : 0; };

// A chi sto puntando?
function aimed(now) {
  if (training) { const d = stage.droneAt(); if (d) return { drone: d, key: d }; }
  const t = vision.target(now); if (!t) return null;
  if (training) return { person: true, head: t.head, key: 'p' };
  const others = state.players.filter(p => p.id !== me); if (!others.length) return null;
  const p = others.length === 1 ? others[0] : nearestByShirt(t.rgb, others);
  return { player: p, head: t.head, key: p.id };
}
function shoot(now) {
  gun.next = now + RATE; gun.ammo--; gun.spread = 1; stage.setAmmo(gun.ammo); stage.fire(); sound.shot(); paintAmmo();
  const a = aimed(now);
  if (a) {
    if (a.drone) { mark(RULES.BODY * 2, false, a); if (stage.hitDrone(a.drone)) { gun.kills++; sound.kill(); feed('Drone abbattuto'); } }
    else if (a.person) mark(a.head ? RULES.HEAD : RULES.BODY, a.head, a);
    else if (a.player.on && !a.player.dead && !(a.player.shield - (now - stateAt) > 0)) { net.hit(a.player.id, a.head); mark(a.head ? RULES.HEAD : RULES.BODY, a.head, a); }
  }
  if (gun.ammo <= 0) reload();
}
function mark(dmg, head, a) {
  const now = performance.now(); if (now - gun.sumT > 1200 || gun.sumTo !== a.key) gun.sum = 0;
  gun.sum += dmg; gun.sumT = now; gun.sumTo = a.key; $('sum').textContent = gun.sum; $('mark').className = head ? 'head' : ''; head ? sound.head() : sound.hit();
}

// ---------- Comandi: pollice destro spara, sinistro mira
const fingers = new Set();
$('touch').addEventListener('pointerdown', e => {
  if (e.pointerType === 'touch' && e.clientX < innerWidth * .45) return;
  fingers.add(e.pointerId); gun.firing = true; e.preventDefault();
});
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, e => { fingers.delete(e.pointerId); if (!fingers.size) gun.firing = false; });
const press = (id, fn) => $(id).addEventListener('pointerdown', e => { e.preventDefault(); e.stopPropagation(); fn(); });
press('aim', () => { setAim(!gun.aim); if (gun.reload) video.style.setProperty('--zoom', 1); }); press('reload', reload);
$('mute').onclick = () => { sound.muted = !sound.muted; $('mute').classList.toggle('off', sound.muted); };
addEventListener('keydown', e => { if (screen_() !== 'play' || e.repeat || !$('sheet').hidden) return; if (e.code === 'Space') { e.preventDefault(); gun.firing = true; } else if (e.key === 'r') reload(); else if (e.key === 'Shift') setAim(!gun.aim); });
addEventListener('keyup', e => { if (e.code === 'Space') gun.firing = false; });
for (const ev of ['gesturestart', 'dblclick', 'contextmenu']) document.addEventListener(ev, e => e.preventDefault(), { passive: false });
hud.addEventListener('touchmove', e => e.preventDefault(), { passive: false });

// ---------- Ciclo principale
let prev = performance.now(); const clock = ms => { const s = Math.ceil(ms / 1000); return (s / 60 | 0) + ':' + String(s % 60).padStart(2, '0'); };
const put = (el, t) => { if (el.textContent !== t) el.textContent = t; };
function frame(now) {
  requestAnimationFrame(frame); const dt = Math.min(.05, (now - prev) / 1000); prev = now;
  if (screen_() === 'play') play(now);
  stage.update(dt); gun.spread = Math.max(0, gun.spread - dt * 6);
}
function play(now) {
  vision.tick(now);
  const left = state ? Math.max(0, state.left - (now - stateAt)) : 0, counting = !training && state?.phase === 'count', dead = training ? 0 : deadLeft(), down = !training && !!byId(me)?.dead, ok = alive();
  stage.raise(ok && !counting);
  if (gun.reload && now >= gun.reload) { gun.reload = 0; gun.ammo = MAG; stage.setAmmo(MAG); paintAmmo(); $('reload').classList.remove('on'); if (gun.aim) video.style.setProperty('--zoom', 2); }
  if (gun.firing && ok && !gun.reload && now >= gun.next && gun.ammo > 0) shoot(now);
  const a = ok ? aimed(now) : null;
  hud.classList.toggle('lock', !!a); hud.classList.toggle('firing', gun.firing && ok);
  $('cross').style.setProperty('--sp', gun.spread * 9 + 'px');
  put($('lockname'), a?.player && state.players.length > 2 ? a.player.name : '');
  const since = now - gun.sumT, mk = $('mark').style; mk.opacity = since < 900 ? 1 : Math.max(0, 1 - (since - 900) / 300); mk.transform = `scale(${1 + Math.max(0, 1 - since / 110) * .35})`;
  $('edge').style.opacity = gun.hurtT && now - gun.hurtT < 420 ? 1 - (now - gun.hurtT) / 420 : '';
  const hp = training ? RULES.HP : byId(me)?.hp ?? 0; put($('hpn'), String(hp)); $('hpb').style.transform = `scaleX(${hp / RULES.HP})`; hud.classList.toggle('low', hp > 0 && hp <= 60);
  $('life').style.visibility = training ? 'hidden' : '';
  put($('clock'), training ? String(gun.kills) : counting ? '' : clock(left));
  if (gun.noticeT && now > gun.noticeT) { gun.noticeT = 0; $('notice').textContent = ''; } if (gun.feedT && now > gun.feedT) { gun.feedT = 0; $('feed').textContent = ''; }
  if (!linkUp) put($('notice'), 'Connessione persa, riprovo…'); else if ($('notice').textContent.startsWith('Connessione persa')) $('notice').textContent = '';
  const c = $('center'), on = counting || down; c.classList.toggle('show', on); $('cross').style.visibility = on ? 'hidden' : '';
  if (on) {
    const s = Math.ceil((counting ? left : dead) / 1000); put(c.firstElementChild, String(counting ? s || 'Via' : s || 0));
    put(c.lastElementChild, counting ? 'Allontanatevi!' : 'Ti ha eliminato ' + (gun.killer || 'un avversario'));
    if (counting && s <= 3 && s > 0 && gun.lastBeep !== s) { gun.lastBeep = s; sound.beep(false); }
  }
  const side = training ? stage.droneSide() : 0; $('arrowL').classList.toggle('show', side < 0); $('arrowR').classList.toggle('show', side > 0);
}
show('home'); requestAnimationFrame(frame);
