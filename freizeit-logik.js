// Reine Logik für den Freizeit-Screen (ohne DOM/DB, testbar): Freie Zeit, Sortierung, Tagesbindung, Heute-Tipp
const WT = ['So', 'Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa'];
const MON = ['Jan.', 'Feb.', 'März', 'Apr.', 'Mai', 'Juni', 'Juli', 'Aug.', 'Sept.', 'Okt.', 'Nov.', 'Dez.'];
const p2 = (n) => String(n).padStart(2, '0');

export const TAG_VON = '08:00';
export const TAG_BIS = '16:30'; // Sonnenuntergang
export const MIN_FENSTER = 120;
export const NAH_KM = 5;

export const iso = (d) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const parse = (s) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || '')); return m ? new Date(+m[1], +m[2] - 1, +m[3]) : null; };
export const plusTage = (datum, n) => { const d = parse(datum); d.setDate(d.getDate() + n); return iso(d); };
export const wochentag = (datum) => parse(datum)?.getDay();

export function datumKurz(s) {
  const d = parse(s);
  return d ? `${WT[d.getDay()]}, ${d.getDate()}. ${MON[d.getMonth()]}` : '';
}
/** "Sa 28.11." */
export function datumMini(s) {
  const d = parse(s);
  return d ? `${WT[d.getDay()]} ${d.getDate()}.${p2(d.getMonth() + 1)}.` : '';
}
/** "Heute" / "Morgen" / "Sa 28.11." */
export function tagLabel(datum, heute) {
  if (datum === heute) return 'Heute';
  if (datum === plusTage(heute, 1)) return 'Morgen';
  return datumMini(datum);
}

export function zuMin(hhmm) {
  const m = /^(\d{1,2}):(\d{2})/.exec(String(hhmm || ''));
  return m ? +m[1] * 60 + +m[2] : null;
}
export const minZu = (m) => `${p2(Math.floor(m / 60))}:${p2(m % 60)}`;

/** Nur echte http(s)-URLs; sonst null */
export function sicherUrl(u) {
  try { const x = new URL(String(u)); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : null; } catch { return null; }
}

// ---------------------------------------------------------------- Freie Zeit
/**
 * Freie Fenster eines Tages. termine: Termine dieses Tages (start/ende 'HH:MM').
 * Termine ohne Startzeit (ganztägig/Notiz) blockieren nichts; ohne Ende gilt 60 min.
 * Für heute beginnt das Fenster frühestens jetzt (auf 15 min aufgerundet).
 */
export function freieFenster(termine, datum, jetzt = new Date(), opt = {}) {
  const von = zuMin(opt.von || TAG_VON), bis = zuMin(opt.bis || TAG_BIS), mind = opt.min ?? MIN_FENSTER;
  let start = von;
  if (iso(jetzt) === datum) start = Math.max(von, Math.ceil((jetzt.getHours() * 60 + jetzt.getMinutes()) / 15) * 15);
  else if (iso(jetzt) > datum) return [];
  const belegt = (termine || [])
    .filter((t) => t && !t.geloescht && zuMin(t.start) != null)
    .map((t) => { const a = zuMin(t.start); let b = zuMin(t.ende); if (b == null || b <= a) b = a + 60; return [a, b]; })
    .sort((x, y) => x[0] - y[0]);
  const fenster = [];
  let pos = start;
  for (const [a, b] of belegt) {
    if (a - pos >= mind && Math.min(a, bis) - pos >= mind) fenster.push([pos, Math.min(a, bis)]);
    pos = Math.max(pos, b);
    if (pos >= bis) break;
  }
  if (bis - pos >= mind) fenster.push([pos, bis]);
  return fenster.map(([a, b]) => ({ datum, von: minZu(a), bis: minZu(b), minuten: b - a }));
}

/** Freie Fenster für heute + (tage-1) Folgetage. termineProTag: { 'YYYY-MM-DD': [Termine] } */
export function freieZeit(termineProTag, jetzt = new Date(), tage = 4, opt = {}) {
  const heute = iso(jetzt);
  const aus = [];
  for (let i = 0; i < tage; i++) {
    const d = plusTage(heute, i);
    aus.push(...freieFenster(termineProTag?.[d] || [], d, jetzt, opt));
  }
  return aus;
}

export function fensterText(f, heute) {
  const tag = f.datum === heute ? 'Heute' : f.datum === plusTage(heute, 1) ? 'Morgen' : WT[wochentag(f.datum)];
  return `${tag} ${f.von}–${f.bis} frei`;
}

// ---------------------------------------------------------------- Orte
export function kmZahl(o) {
  const k = o?.entfernung_km;
  if (k == null || k === '') return null;
  const n = Number(String(k).replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}

/** Nach Entfernung aufsteigend, ohne Angabe zuletzt, dann Name */
export function sortiereOrte(orte) {
  return [...orte].sort((a, b) => {
    const ka = kmZahl(a), kb = kmZahl(b);
    if (ka == null && kb != null) return 1;
    if (kb == null && ka != null) return -1;
    if (ka !== kb && ka != null) return ka - kb;
    return String(a.name).localeCompare(String(b.name), 'de');
  });
}

export const FILTER = [
  ['nah', 'Nah (≤ 5 km)'], ['bad', 'Bad/Therme'], ['natur', 'Natur'], ['kultur', 'Kultur/Regen'],
  ['card', 'Mit AuszeitCard'], ['merk', 'Gemerkt'], ['alle', 'Alle'],
];
const KULTUR = new Set(['kultur', 'stadt', 'freizeit']);

export function filtereOrte(orte, filter, merkliste = []) {
  const m = new Set(merkliste);
  const pass = (o) => {
    switch (filter) {
      case 'nah': { const k = kmZahl(o); return k != null && k <= NAH_KM; }
      case 'bad': return o.kategorie === 'bad';
      case 'natur': return o.kategorie === 'natur';
      case 'kultur': return KULTUR.has(o.kategorie);
      case 'card': return !!o.auszeitcard;
      case 'merk': return m.has(o.id);
      default: return true;
    }
  };
  return sortiereOrte(orte.filter((o) => o && o.name && pass(o)));
}

export const KATEGORIE_NAME = { bad: 'Bad/Therme', natur: 'Natur', kultur: 'Kultur', stadt: 'Stadt', freizeit: 'Ausflug' };

/** Vorschläge für ein freies Fenster: max. n Orte, die samt Anfahrt hineinpassen */
export function vorschlaege(fenster, orte, opt = {}) {
  const n = opt.n ?? 2, wetter = opt.wetter || null, merk = new Set(opt.merkliste || []);
  const punkt = (o) => {
    const km = kmZahl(o) ?? 99;
    const dauer = (Number(o.dauer_h) || 1) * 60;
    if (dauer + 2 * Math.round(km * 1.5) > fenster.minuten) return null;
    if (wetter === 'regen' && !(o.kategorie === 'kultur' || o.kategorie === 'bad' || o.kategorie === 'freizeit')) return null;
    if (wetter === 'sonne' && o.kategorie === 'bad') return null;
    let p = 100 - km;
    if (merk.has(o.id)) p += 40;
    if (o.auszeitcard) p += 15;
    if (wetter === 'sonne' && o.kategorie === 'natur') p += 20;
    return p;
  };
  return orte.filter((o) => o && o.name)
    .map((o) => [o, punkt(o)]).filter(([, p]) => p != null)
    .sort((a, b) => b[1] - a[1]).slice(0, n).map(([o]) => o);
}

// ---------------------------------------------------------------- Veranstaltungen
/** Laufende/kommende Events ab heute, begrenzt auf das Kur-Ende, sortiert nach Beginn */
export function kommendeEvents(events, heute, ende = '2026-12-16') {
  return (events || [])
    .filter((e) => e && e.name && (e.bis || e.von || '') >= heute && (e.von || e.bis || '') <= ende)
    .sort((a, b) => String(a.von || a.bis).localeCompare(String(b.von || b.bis)) || String(a.name).localeCompare(String(b.name), 'de'));
}
export const eventLaeuftAm = (e, datum) => (e.von || e.bis) <= datum && (e.bis || e.von) >= datum;
/** Event ist als unbestätigt markiert (nur explizit bestaetigt=false) */
export const unbestaetigt = (x) => x?.bestaetigt === false;

/** Kurzer Ort: Text vor dem ersten Komma */
export const ortKurz = (s) => String(s || '').split(/[,(]/)[0].trim();

// ---------------------------------------------------------------- Empfehlungen (Tagesbindung)
/**
 * Gilt Empfehlung e am Datum? ctx: { heute, jetzt, ruhetag (bool für datum), wetter }
 * wochenende: nur an den echten Wochentagen e.wochentage (Standard Sa+So), innerhalb gueltig_ab/gueltig_bis.
 * abend: nur heute ab 17 Uhr. regen/sonne: nur bei passendem Handschalter, nur heute.
 */
export function empfehlungGilt(e, datum, ctx = {}) {
  if (!e || !e.titel) return false;
  if (e.gueltig_ab && datum < e.gueltig_ab) return false;
  if (e.gueltig_bis && datum > e.gueltig_bis) return false;
  const heute = ctx.heute || iso(ctx.jetzt || new Date());
  switch (e.wann) {
    case 'ruhetag': return !!ctx.ruhetag;
    case 'wochenende': return (Array.isArray(e.wochentage) ? e.wochentage : [6, 0]).includes(wochentag(datum));
    case 'abend': return datum === heute && (ctx.jetzt || new Date()).getHours() >= 17;
    case 'regen': return datum === heute && ctx.wetter === 'regen';
    case 'sonne': return datum === heute && ctx.wetter === 'sonne';
    default: return false;
  }
}

/** Empfehlungen für heute und die nächsten Tage als [{datum, empf}], je Empfehlung nur der früheste Tag */
export function empfehlungenPlan(daten, jetzt, termineProTag, wetter, tage = 4) {
  const heute = iso(jetzt), gesehen = new Set(), aus = [];
  for (let i = 0; i < tage; i++) {
    const d = plusTage(heute, i);
    const ruhetag = !(termineProTag?.[d] || []).some((t) => t.kategorie === 'training');
    for (const e of daten.empfehlungen || []) {
      if (gesehen.has(e.titel)) continue;
      if (empfehlungGilt(e, d, { heute, jetzt, ruhetag, wetter })) { gesehen.add(e.titel); aus.push({ datum: d, empf: e }); }
    }
  }
  return aus;
}

// ---------------------------------------------------------------- Recherche-Hinweise trennen
const HINWEIS_RE = /(Quellen? |nicht (vollständig )?(bestätigt|belegt|veröffentlicht|gefunden|geprüft)|2025 war|bitte prüfen|bitte im Fahrplan|Fahrplan prüfen|Winterzeiten|Winterpreise|noch nicht|unbestätigt|unklar)/i;
/** Trennt Recherche-Notizen vom Nutztext: { text, hinweis } (Sätze, die Quellenlage beschreiben, wandern in hinweis) */
export function trenneHinweis(text) {
  const s = String(text || '').trim();
  if (!s) return { text: '', hinweis: '' };
  const teile = s.match(/[^.!?]+(?:\([^)]*\))?[.!?]*\s*/g) || [s];
  const nutz = [], hin = [];
  for (const t of teile) (HINWEIS_RE.test(t) ? hin : nutz).push(t.trim());
  return { text: nutz.join(' ').trim(), hinweis: hin.join(' ').trim() };
}

// ---------------------------------------------------------------- Links
/** google = true (Android): Google-Maps-Link, sonst Apple Karten wie bisher */
export function kartenUrl(x, google = false) {
  const q = String(x?.adresse || x?.ort || x?.name || '').trim();
  if (!q) return null;
  const mitName = x?.adresse || !x?.name ? q : `${x.name}, ${q}`;
  if (google) return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(mitName)}`;
  return `https://maps.apple.com/?daddr=${encodeURIComponent(mitName)}`;
}
/** Erste Telefonnummer aus Feldern (nur wenn so in den Daten steht) */
export function telefonVon(x) {
  if (x?.telefon) return String(x.telefon);
  const t = [x?.oeffnungszeiten, x?.leistung, x?.anreise, x?.beschreibung].filter(Boolean).join(' ');
  const m = /(\+49[\d \-/]{6,})/.exec(t);
  return m ? m[1].trim().replace(/[\s-]+$/, '') : null;
}
export const telUrl = (nr) => (nr ? `tel:${String(nr).replace(/[^\d+]/g, '')}` : null);
/** Fahrplan-Link nur, wenn in den Daten vorhanden (fahrplan oder bwegt/bahn.de-URL im Anreise-Text) */
export function fahrplanUrl(x) {
  if (x?.fahrplan && sicherUrl(x.fahrplan)) return sicherUrl(x.fahrplan);
  const m = /https?:\/\/(?:[\w.-]*bwegt\.de|[\w.-]*bahn\.de)[^\s)]*/i.exec(String(x?.anreise || ''));
  return m ? sicherUrl(m[0]) : null;
}

export function slug(s) {
  return String(s || '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 40) || 'termin';
}

/** Termin-Datensatz für db.put('termine', …); passt zum Schema (quelle liegt in extra) */
export function planTermin({ datum, start, ende, titel, ort, ref }) {
  return {
    id: `fz-${datum}-${slug(titel)}`, datum, start: start || null, ende: ende || null, titel, kategorie: 'freizeit',
    ort: ort || null, extra: { quelle: 'freizeit', ref: ref || null },
  };
}

// ---------------------------------------------------------------- Heute-Tipp
/**
 * Freizeit-Tipp für die Heute-Karte: { titel, text } oder null.
 * termine = Termine von heute. Nur wenn heute noch ein freies Fenster >= 2 h existiert
 * und (Event läuft heute und ist bestätigt, es ist vor 17 Uhr) oder (Ruhetag-Empfehlung).
 */
export function tippFuerHeute(daten, jetzt = new Date(), termine = []) {
  if (!daten) return null;
  const heute = iso(jetzt);
  const fenster = freieFenster(termine, heute, jetzt)[0];
  if (!fenster) return null;
  const frei = `${fenster.von}–${fenster.bis} frei`;
  const ev = (daten.events || []).filter((e) => e && e.name && !unbestaetigt(e) && eventLaeuftAm(e, heute))
    .sort((a, b) => String(a.name).localeCompare(String(b.name), 'de'))[0];
  if (ev) return { titel: ev.name, text: ['Heute', trenneHinweis(ev.uhrzeit).text, ortKurz(ev.ort), frei].filter(Boolean).join(' · ') };
  const ruhetag = !(termine || []).some((t) => t.kategorie === 'training');
  const emp = (daten.empfehlungen || []).find((e) => e.wann === 'ruhetag' && empfehlungGilt(e, heute, { heute, jetzt, ruhetag }));
  return emp ? { titel: emp.titel, text: frei } : null;
}
