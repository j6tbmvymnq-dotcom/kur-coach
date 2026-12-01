// Studio: Pausentimer (Endzeitpunkt-basiert), Ton, Vibration, Screen Wake Lock
import { h } from './util.js';

const KEY = 'kc_pause_ende';
let ende = null, bar = null, zeitEl = null, labelEl = null, tick = null, ctx = null;

// ---------------------------------------------------------------- Audio
// iOS: Der AudioContext startet 'suspended', wird bei fremder Audio-App (Spotify), Anruf oder Hintergrund 'interrupted'
// und lässt sich nur aus einer Nutzergeste (oder gelegentlich ohne) wieder starten. Deshalb: bei jeder Geste entsperren,
// bei visibilitychange/pageshow/statechange erneut versuchen, Ton erst planen, wenn der Kontext läuft, sonst Fallback <audio>.
const laeuft = () => !!ctx && ctx.state === 'running';

function sessionTyp(neu) {
  try {
    const as = navigator.audioSession;
    if (!as) return null;
    const alt = as.type;
    as.type = neu;
    return alt;
  } catch { return null; }
}

export function entsperreAudio() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    if (!ctx) {
      ctx = new AC();
      ctx.addEventListener?.('statechange', () => { if (ctx && ctx.state !== 'running' && !document.hidden) versucheResume(); });
    }
    if (ctx.state !== 'running') versucheResume();
    // stummer Puffer: schaltet die iOS-Audioausgabe sicher frei (Geste nötig)
    try {
      const buf = ctx.createBuffer(1, 1, 22050), src = ctx.createBufferSource();
      src.buffer = buf; src.connect(ctx.destination); src.start(0);
    } catch { /* egal */ }
    if (!laeuft()) entsperreFallback();
  } catch { /* kein Ton */ }
}

function versucheResume() {
  try {
    const r = ctx?.resume?.();
    if (r && r.catch) r.catch(() => {});
    return r;
  } catch { return null; }
}

// Fallback: <audio>-Element mit erzeugtem WAV (Piepfolge); wird bei Geste einmal stumm "angespielt"
let fallbackEl = null, fallbackFrei = false;
function wavPiepfolge() {
  const rate = 8000, teile = [[0, 880], [0.3, 880], [0.6, 1175]], dauer = 1.0;
  const n = Math.floor(rate * dauer), daten = new Int16Array(n);
  for (const [t0, f] of teile) {
    const a = Math.floor(t0 * rate), l = Math.floor(0.2 * rate);
    for (let i = 0; i < l && a + i < n; i++) {
      const env = Math.min(1, i / (0.01 * rate), (l - i) / (0.04 * rate));
      daten[a + i] = Math.round(Math.sin(2 * Math.PI * f * i / rate) * 0.8 * env * 32767);
    }
  }
  const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
  const str = (o, t) => { for (let i = 0; i < t.length; i++) v.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); str(8, 'WAVEfmt '); v.setUint32(16, 16, true); v.setUint16(20, 1, true);
  v.setUint16(22, 1, true); v.setUint32(24, rate, true); v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true);
  str(36, 'data'); v.setUint32(40, n * 2, true);
  new Int16Array(buf, 44, n).set(daten);
  let bin = ''; const u8 = new Uint8Array(buf);
  for (let i = 0; i < u8.length; i += 0x8000) bin += String.fromCharCode.apply(null, u8.subarray(i, i + 0x8000));
  return 'data:audio/wav;base64,' + btoa(bin);
}
function entsperreFallback() {
  try {
    if (fallbackFrei || typeof Audio === 'undefined') return;
    if (!fallbackEl) { fallbackEl = new Audio(wavPiepfolge()); fallbackEl.preload = 'auto'; }
    fallbackEl.muted = true;
    const p = fallbackEl.play();
    const frei = () => { fallbackFrei = true; try { fallbackEl.pause(); fallbackEl.currentTime = 0; fallbackEl.muted = false; } catch { /* egal */ } };
    if (p && p.then) p.then(frei).catch(() => {}); else frei();
  } catch { /* egal */ }
}
function spieleFallback() {
  try {
    if (!fallbackEl) return false;
    fallbackEl.muted = false; fallbackEl.volume = 1; fallbackEl.currentTime = 0;
    const p = fallbackEl.play();
    if (p && p.catch) p.catch(() => {});
    return true;
  } catch { return false; }
}

function pieps(t0) {
  // drei kurze, markante Töne (zwei tiefere, ein höherer), kräftige Lautstärke
  [0, 0.3, 0.6].forEach((d, i) => {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'square'; o.frequency.value = i === 2 ? 1175 : 880;
    g.gain.setValueAtTime(0.0001, t0 + d);
    g.gain.exponentialRampToValueAtTime(0.6, t0 + d + 0.015);
    g.gain.setValueAtTime(0.6, t0 + d + 0.15);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + d + 0.2);
    o.connect(g); g.connect(ctx.destination);
    o.start(t0 + d); o.stop(t0 + d + 0.22);
  });
}

let sessionReset = null;
/** Andere Audio-Apps (Musik) kurz leiser stellen: audioSession 'transient' = mischt, senkt fremde Wiedergabe ab */
function duckenAn() {
  const alt = sessionTyp('transient');
  clearTimeout(sessionReset);
  sessionReset = setTimeout(() => { sessionTyp(duckAlt || 'auto'); duckAlt = null; }, 2200);
  if (alt != null && duckAlt == null && alt !== 'transient') duckAlt = alt;
}
let duckAlt = null;

export function piep() {
  try { duckenAn(); } catch { /* egal */ }
  try {
    entsperreAudio();
    if (laeuft()) { pieps(ctx.currentTime + 0.05); }
    else if (ctx) {
      // Kontext nicht aktiv (suspended/interrupted): resume abwarten, sonst Fallback-Ton
      let gespielt = false;
      const r = versucheResume();
      const los = () => { if (gespielt) return; gespielt = true; if (laeuft()) pieps(ctx.currentTime + 0.05); else spieleFallback(); };
      if (r && r.then) r.then(() => setTimeout(los, 0), () => { gespielt = true; spieleFallback(); }); else los();
      setTimeout(() => { if (!gespielt) { gespielt = true; spieleFallback(); } }, 400);
    } else spieleFallback();
  } catch { spieleFallback(); }
  try { if (navigator.vibrate) navigator.vibrate([200, 100, 200, 100, 300]); } catch { /* nicht überall */ }
}

// bei jeder Berührung im Studio entsperren (nicht nur beim ersten Mal; ein bereits laufender Kontext bleibt unberührt)
const geste = () => { if (imStudio() && (!laeuft() || !fallbackFrei)) entsperreAudio(); };
['pointerdown', 'touchend', 'click', 'keydown'].forEach((ev) => document.addEventListener(ev, geste, { capture: true, passive: true }));
const zurueck = () => { if (!document.hidden && ctx && ctx.state !== 'running') versucheResume(); };
document.addEventListener('visibilitychange', zurueck);
window.addEventListener('pageshow', zurueck);
window.addEventListener('focus', zurueck);

// ---------------------------------------------------------------- Timer
const imStudio = () => (location.hash || '').startsWith('#/studio');
const speichern = () => { try { if (ende) sessionStorage.setItem(KEY, String(ende)); else sessionStorage.removeItem(KEY); } catch { /* egal */ } };
const mmss = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

function baue() {
  if (bar) return;
  zeitEl = h('div', { class: 'pause-zeit', 'aria-live': 'off' }, '0:00');
  labelEl = h('div', { class: 'pause-label' }, 'Pause');
  bar = h('div', { class: 'pause-leiste', role: 'timer', hidden: true },
    h('div', { class: 'pause-info' }, labelEl, zeitEl),
    h('button', { type: 'button', class: 'btn', onclick: () => { ende = (ende || Date.now()) + 30000; speichern(); aktualisiere(); } }, '+30 s'),
    h('button', { type: 'button', class: 'btn', onclick: stoppe }, 'Überspringen'));
  document.body.append(bar);
}

function aktualisiere() {
  if (!ende) { if (bar) bar.hidden = true; return; }
  const rest = Math.ceil((ende - Date.now()) / 1000);
  if (rest <= 0) { fertig(); return; }
  bar.hidden = !imStudio();
  bar.classList.remove('vorbei');
  labelEl.textContent = 'Pause';
  zeitEl.textContent = mmss(rest);
}

function fertig() {
  ende = null; speichern();
  clearInterval(tick); tick = null;
  if (!bar) return;
  piep();
  bar.hidden = !imStudio();
  bar.classList.add('vorbei');
  labelEl.textContent = 'Pause vorbei';
  zeitEl.textContent = '0:00';
  setTimeout(() => { if (!ende && bar) { bar.hidden = true; bar.classList.remove('vorbei'); } }, 4000);
}

function laufen() {
  clearInterval(tick);
  tick = setInterval(aktualisiere, 250);
  aktualisiere();
}

export function startPause(sekunden) {
  baue();
  ende = Date.now() + sekunden * 1000;
  speichern();
  laufen();
}

export function stoppe() {
  ende = null; speichern();
  clearInterval(tick); tick = null;
  if (bar) { bar.hidden = true; bar.classList.remove('vorbei'); }
}

/** Beim Betreten des Studios: laufenden Timer nach Neuladen wiederherstellen */
export function timerWiederherstellen() {
  baue();
  if (ende) { laufen(); return; }
  let v = null;
  try { v = Number(sessionStorage.getItem(KEY)); } catch { v = null; }
  if (v && v > Date.now()) { ende = v; laufen(); } else { speichern(); aktualisiere(); }
}

document.addEventListener('visibilitychange', () => { if (!document.hidden && ende) aktualisiere(); });
window.addEventListener('pageshow', () => { if (ende) aktualisiere(); });
window.addEventListener('hashchange', () => { if (bar && ende) bar.hidden = !imStudio(); });

// ---------------------------------------------------------------- Wake Lock
let sentinel = null, wlAktiv = false;
async function anfordern() {
  try {
    if (!wlAktiv || !navigator.wakeLock || (sentinel && !sentinel.released)) return;
    sentinel = await navigator.wakeLock.request('screen');
  } catch { /* still ignorieren */ }
}
export function wakeLockAn() { wlAktiv = true; anfordern(); }
export function wakeLockAus() {
  wlAktiv = false;
  try { sentinel?.release(); } catch { /* egal */ }
  sentinel = null;
}
document.addEventListener('visibilitychange', () => { if (!document.hidden && wlAktiv) anfordern(); });
window.addEventListener('hashchange', () => { if (!imStudio()) wakeLockAus(); });


// ---------------------------------------------------------------- Trainingsmodus (Hauptnavigation ausblenden)
/** Setzt/entfernt body.im-training (blendet per CSS die Nav aus). Fällt bei jedem Routenwechsel weg. */
export function trainingsModus(an) {
  try { document.body.classList.toggle('im-training', !!an); } catch { /* egal */ }
}
window.addEventListener('hashchange', () => { if (!imStudio()) trainingsModus(false); });
window.addEventListener('pagehide', () => trainingsModus(false));
