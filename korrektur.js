// korrektur.js – manuelle Korrekturen von Gesundheits-Tageswerten (reine Logik, keine Abhängigkeiten).
//
// Speicherort: tageswerte.extra.korrektur = { <feld>: { wert: Zahl|null, at: ISO, vorher?: Zahl } }
//  - wert = Zahl      -> Korrektur aktiv: der Tageswert ist auf diese Zahl "festgehalten"
//  - wert = null      -> Korrektur aufgehoben (Grabstein, damit eine ältere Korrektur eines anderen Geräts
//                        sie nicht wieder einschaltet; je Feld gewinnt der Eintrag mit dem neueren `at`)
// Liegt bewusst in der vorhandenen jsonb-Spalte `extra`: kein neues Schema nötig, der Sync bleibt auch ohne
// das Server-SQL (update-2026-12-02-diagnose.sql) heil. Ohne SQL zeigt die App die Korrektur trotzdem
// (mitKorrektur wird beim Lesen in db.js angewendet), der Server hält den Wert dann nur nicht fest.

export const KORREKTUR_FELDER = ['schritte', 'aktive_kcal', 'ruhepuls', 'hrv_ms', 'schlaf_min'];

// Gleiche Grenzen wie der Server-Trigger kc_tageswerte_merge
export const GRENZEN = {
  schritte: [0, 100000], aktive_kcal: [0, 8000], ruhepuls: [25, 150], hrv_ms: [1, 400], schlaf_min: [0, 960],
};

const istObj = (o) => o != null && typeof o === 'object' && !Array.isArray(o);
const zeit = (s) => { const t = Date.parse(s); return Number.isNaN(t) ? -Infinity : t; };

/** Prüft/rundet einen Korrekturwert; null, wenn unplausibel */
export function pruefeKorrekturWert(feld, wert) {
  const g = GRENZEN[feld];
  const n = typeof wert === 'string' ? Number(String(wert).replace(',', '.')) : wert;
  if (!g || typeof n !== 'number' || !Number.isFinite(n)) return null;
  const r = Math.round(n);
  return r >= g[0] && r <= g[1] ? r : null;
}

/** Alle Einträge (auch Grabsteine) mit gültiger Form */
export function korrekturEintraege(extra) {
  const k = istObj(extra) ? extra.korrektur : null;
  const out = {};
  if (!istObj(k)) return out;
  for (const f of KORREKTUR_FELDER) if (istObj(k[f])) out[f] = k[f];
  return out;
}

/** Nur aktive Korrekturen: { feld: wert } */
export function aktiveKorrekturen(extra) {
  const out = {};
  const e = korrekturEintraege(extra);
  for (const f of Object.keys(e)) {
    const w = e[f].wert;
    if (typeof w === 'number' && Number.isFinite(w)) out[f] = w;
  }
  return out;
}

/** Zeile mit angewendeten Korrekturen (Kopie); ohne Korrektur dieselbe Zeile zurück */
export function mitKorrektur(row) {
  if (!row || !istObj(row.extra) || !istObj(row.extra.korrektur)) return row;
  const a = aktiveKorrekturen(row.extra);
  const felder = Object.keys(a);
  if (!felder.length) return row;
  const o = { ...row };
  for (const f of felder) o[f] = a[f];
  return o;
}

/** Je Feld gewinnt der Eintrag mit dem neueren `at` (bei Gleichstand `b`) – spiegelt kc_korrektur_merge im SQL */
export function mergeKorrektur(a, b) {
  const ea = korrekturEintraege({ korrektur: a });
  const eb = korrekturEintraege({ korrektur: b });
  const out = {};
  for (const f of KORREKTUR_FELDER) {
    if (ea[f] && eb[f]) out[f] = zeit(eb[f].at) >= zeit(ea[f].at) ? eb[f] : ea[f];
    else if (eb[f] || ea[f]) out[f] = eb[f] || ea[f];
  }
  return out;
}

/** Neues extra mit gesetzter Korrektur (alles andere in extra bleibt erhalten) */
export function setzeKorrektur(extra, feld, wert, at = new Date().toISOString(), vorher = null) {
  const w = pruefeKorrekturWert(feld, wert);
  if (w == null) throw new Error('Wert außerhalb des plausiblen Bereichs');
  const eintrag = { wert: w, at };
  if (typeof vorher === 'number' && Number.isFinite(vorher)) eintrag.vorher = Math.round(vorher);
  const basis = istObj(extra) ? extra : {};
  return { ...basis, korrektur: { ...korrekturEintraege(basis), [feld]: eintrag } };
}

/** Neues extra mit aufgehobener Korrektur (Grabstein, damit der Sync sie nicht wiederbelebt) */
export function hebeKorrekturAuf(extra, feld, at = new Date().toISOString()) {
  const basis = istObj(extra) ? extra : {};
  return { ...basis, korrektur: { ...korrekturEintraege(basis), [feld]: { wert: null, at } } };
}
