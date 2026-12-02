// diagnose.js – lokales Änderungsprotokoll für Gesundheits-Tageswerte + Aufbau des KURDIAG-Blocks (reine Logik).
// Format und Auswertung: docs/diagnose.md. Das Protokoll ist ein Ringpuffer im localStorage (max. 300 Einträge);
// es darf NIE etwas blockieren oder werfen – bei jedem Problem wird einfach nichts protokolliert.
import { korrekturEintraege } from './korrektur.js';

export const HEALTH_FELDER = ['schritte', 'distanz_km', 'aktive_kcal', 'ruhe_kcal', 'trainingsminuten', 'stehstunden', 'ruhepuls',
  'hrv_ms', 'schlaf_min', 'schlaf_tief_min', 'schlaf_rem_min', 'atemfrequenz', 'vo2max', 'gehpuls_avg'];
export const LOG_KEY = 'kc_diag_log_v1';
export const LOG_MAX = 300;

const istObj = (o) => o != null && typeof o === 'object' && !Array.isArray(o);
const gleichZahl = (a, b) => (a == null && b == null) || (a != null && b != null && Number(a) === Number(b));

function speicherStd() {
  try { return typeof localStorage !== 'undefined' ? localStorage : null; } catch { return null; }
}

/** Geänderte Gesundheitsfelder zwischen alter Zeile und Patch: [{feld, alt, neu}] (Korrektur-Änderungen als 'korrektur:<feld>') */
export function aenderungen(alt, felder) {
  const out = [];
  if (!istObj(felder)) return out;
  for (const f of HEALTH_FELDER) {
    if (!(f in felder)) continue;
    const neu = felder[f];
    const vor = alt ? alt[f] : null;
    if (!gleichZahl(vor, neu)) out.push({ feld: f, alt: vor ?? null, neu: neu ?? null });
  }
  if (istObj(felder.extra)) {
    const a = korrekturEintraege(alt?.extra);
    const n = korrekturEintraege(felder.extra);
    for (const f of new Set([...Object.keys(a), ...Object.keys(n)])) {
      const wa = a[f]?.wert ?? null;
      const wn = n[f]?.wert ?? null;
      if (!gleichZahl(wa, wn)) out.push({ feld: `korrektur:${f}`, alt: wa, neu: wn });
    }
  }
  return out;
}

/** Protokolliert Änderungen (Ringpuffer). Gibt die neuen Einträge zurück; wirft nie. */
export function protokolliere(quelle, datum, alt, felder, opts = {}) {
  try {
    const liste = aenderungen(alt, felder);
    if (!liste.length) return [];
    const st = opts.speicher === undefined ? speicherStd() : opts.speicher;
    const t = (opts.jetzt || new Date()).toISOString();
    const neu = liste.map((a) => ({ t, q: quelle, d: datum, f: a.feld, a: a.alt, n: a.neu }));
    if (st) {
      let alle = [];
      try { const roh = JSON.parse(st.getItem(LOG_KEY) || '[]'); if (Array.isArray(roh)) alle = roh; } catch { alle = []; }
      alle.push(...neu);
      if (alle.length > LOG_MAX) alle = alle.slice(alle.length - LOG_MAX);
      st.setItem(LOG_KEY, JSON.stringify(alle));
    }
    return neu;
  } catch { return []; }
}

export function leseProtokoll(opts = {}) {
  try {
    const st = opts.speicher === undefined ? speicherStd() : opts.speicher;
    if (!st) return [];
    const roh = JSON.parse(st.getItem(LOG_KEY) || '[]');
    return Array.isArray(roh) ? roh.filter((e) => istObj(e) && e.t && e.f) : [];
  } catch { return []; }
}

/** extra mit Quellenstempel (der Server liest ihn für ingest_log); alles andere in extra bleibt erhalten */
export function stempel(extra, quelle, at = new Date().toISOString()) {
  return { ...(istObj(extra) ? extra : {}), _quelle: { q: quelle, at } };
}

// ---------------------------------------------------------------- KURDIAG-Block
const p2 = (n) => String(n).padStart(2, '0');
/** 'MM-TT HH:MM' in Ortszeit des Geräts */
export function kurzZeit(iso) {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '?';
  return `${p2(d.getMonth() + 1)}-${p2(d.getDate())} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
const nurUhr = (iso) => { const k = kurzZeit(iso); return k === '?' ? '?' : k.slice(6); };

/** Wert für die Textausgabe: Zahlen bloß, Text in Anführungszeichen (zeigt Text/Zahl-Fehler der Kurzbefehle), null = '-' */
export function wertText(v) {
  if (v == null) return '-';
  if (typeof v === 'number') return String(v);
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean') return v ? 'ja' : 'nein';
  try { return JSON.stringify(v); } catch { return '?'; }
}

function objText(o, nurFelder) {
  if (!istObj(o)) return '-';
  const teile = [];
  for (const k of Object.keys(o)) {
    if (nurFelder && !nurFelder.includes(k)) continue;
    const v = o[k];
    if (k === 'korrektur' && istObj(v)) {
      const kk = Object.entries(v).filter(([, e]) => istObj(e) && e.wert != null).map(([f, e]) => `${f}:${wertText(e.wert)}`);
      if (kk.length) teile.push(`korrektur(${kk.join(',')})`);
      continue;
    }
    teile.push(`${k}=${wertText(v)}`);
  }
  return teile.length ? teile.join(' ') : '-';
}

function tagZeile(lokal, server, serverDa) {
  const basis = lokal || server;
  const teile = [basis.datum];
  const felder = HEALTH_FELDER.filter((f) => basis[f] != null).map((f) => `${f}=${wertText(basis[f])}`);
  teile.push(felder.length ? felder.join(' ') : 'keine Gesundheitswerte');
  if (!lokal) teile.push('(nur auf Server)');
  if (lokal?.updated_at) teile.push(`upd=${kurzZeit(lokal.updated_at)}`);
  if (lokal) {
    const kor = korrekturEintraege(lokal.extra);
    const ks = Object.entries(kor).map(([f, e]) => (e.wert != null
      ? `${f}=${e.wert}@${nurUhr(e.at)}${e.vorher != null ? ` (vorher ${e.vorher})` : ''}`
      : `${f} aufgehoben@${nurUhr(e.at)}`));
    if (ks.length) teile.push(`KORREKTUR ${ks.join(', ')}`);
  }
  if (serverDa) {
    if (lokal && !server) teile.push('SRV: Zeile fehlt');
    if (lokal && server) {
      const abw = HEALTH_FELDER.filter((f) => !gleichZahl(lokal[f], server[f]))
        .map((f) => `${f} lokal=${wertText(lokal[f])} srv=${wertText(server[f])}`);
      if (abw.length) teile.push(`ABWEICHUNG ${abw.join('; ')}`);
      else teile.push('srv=gleich');
      if (server.server_at) teile.push(`srv_at=${kurzZeit(server.server_at)}`);
    }
  }
  return teile.join(' | ');
}

/** ISO-Datum n Tage vor `bis` (YYYY-MM-DD, rein lokal gerechnet) */
export function datumMinus(bis, n) {
  const [y, m, d] = bis.split('-').map(Number);
  const t = new Date(y, m - 1, d - n, 12, 0, 0);
  return `${t.getFullYear()}-${p2(t.getMonth() + 1)}-${p2(t.getDate())}`;
}

/**
 * Baut den Text. Eingabe:
 *  heute 'YYYY-MM-DD', tage 3|7|14, jetzt ISO, version {sw, app}, geraet, tz,
 *  profil {wearable, ziel_modus, schritte_ziel}, sync {online, angemeldet, offen, tot, letzterSync, fehler, queue:[{key, felder, versuche, fehler}]},
 *  lokal [Zeilen roh], server [Zeilen]|null, serverFehler,
 *  serverLog [Zeilen]|null, serverLogStatus 'ok'|'fehlt'|'fehler'|'offline', serverLogFehler,
 *  lokalLog [Einträge]
 */
export function baueKurdiag(e) {
  const von = datumMinus(e.heute, e.tage - 1);
  const imBereich = (d) => !!d && d >= von && d <= e.heute;
  const z = [];
  z.push('KURDIAG v1');
  z.push(`erstellt: ${e.jetzt} | zeitraum: ${e.tage} Tage (${von} bis ${e.heute})`);
  z.push(`app: sw=${e.version?.sw || '?'} app=${e.version?.app || '?'} | geraet: ${e.geraet || '?'} | tz: ${e.tz || '?'}`);
  const p = e.profil || {};
  z.push(`profil: wearable=${p.wearable ?? '-'} ziel_modus=${p.ziel_modus ?? '-'} schritte_ziel=${p.schritte_ziel ?? '-'}`);
  const s = e.sync || {};
  z.push(`sync: online=${s.online ? 'ja' : 'nein'} angemeldet=${s.angemeldet ? 'ja' : 'nein'} offen=${s.offen ?? '?'} tot=${s.tot ?? '?'} letzter=${s.letzterSync ? kurzZeit(s.letzterSync) : '-'} fehler=${s.fehler || '-'}`);
  for (const q of (s.queue || []).slice(0, 10)) z.push(`queue: ${q.key} felder=${(q.felder || []).join(',') || '-'} versuche=${q.versuche ?? 0}${q.fehler ? ` fehler=${q.fehler}` : ''}`);

  const logStatus = e.serverLogStatus || (e.serverLog ? 'ok' : 'offline');
  const logText = logStatus === 'ok' ? `ok (${(e.serverLog || []).length} Zeilen)`
    : logStatus === 'fehlt' ? 'SQL 2026-12-02 noch nicht ausgefuehrt'
      : logStatus === 'fehler' ? `Fehler (${e.serverLogFehler || '?'})` : 'nicht gelesen (offline)';
  z.push(`server: tageswerte=${e.server ? 'gelesen' : `nicht gelesen${e.serverFehler ? ` (${e.serverFehler})` : ''}`} | ingest_log=${logText}`);

  z.push('-- tageswerte (lokal; Server-Vergleich) --');
  const lokal = new Map((e.lokal || []).filter((r) => imBereich(r.datum)).map((r) => [r.datum, r]));
  const server = new Map((e.server || []).filter((r) => imBereich(r.datum)).map((r) => [r.datum, r]));
  const tage = [...new Set([...lokal.keys(), ...server.keys()])].sort();
  if (!tage.length) z.push('(keine Tageswerte im Zeitraum)');
  for (const d of tage) z.push(tagZeile(lokal.get(d), server.get(d), !!e.server));

  z.push('-- server-log (zeit | quelle | datum | werte roh -> ergebnis) --');
  if (logStatus === 'ok') {
    const zeilen = (e.serverLog || []).filter((r) => imBereich(r.datum) || !r.datum).sort((a, b) => String(a.at).localeCompare(String(b.at)));
    if (!zeilen.length) z.push('(keine Eintraege im Zeitraum)');
    for (const r of zeilen) z.push(`${kurzZeit(r.at)} | ${r.quelle || '?'} | ${r.datum || '-'} | ${objText(r.werte)} -> ${objText(r.ergebnis, [...HEALTH_FELDER, 'korrektur'])}`);
  } else z.push(logStatus === 'fehlt' ? '(Tabelle ingest_log fehlt: SQL 2026-12-02 noch nicht ausgefuehrt)' : '(nicht verfuegbar)');

  z.push('-- lokal-log (zeit | quelle | datum | feld alt->neu) --');
  const ll = (e.lokalLog || []).filter((r) => imBereich(r.d)).sort((a, b) => String(a.t).localeCompare(String(b.t)));
  if (!ll.length) z.push('(keine lokalen Aenderungen im Zeitraum)');
  for (const r of ll) z.push(`${kurzZeit(r.t)} | ${r.q} | ${r.d} | ${r.f} ${wertText(r.a)}->${wertText(r.n)}`);
  z.push('-- ende KURDIAG --');
  return z.join('\n');
}

/** Kurzbeschreibung des Geräts aus dem User-Agent (ohne Details, die identifizieren könnten) */
export function geraetKurz(ua = '', standalone = false) {
  const u = String(ua);
  let os = 'unbekannt';
  const ios = u.match(/(iPhone|iPad|iPod)[^)]*?OS (\d+)[_.](\d+)/i);
  if (ios) os = `${ios[1]} iOS ${ios[2]}.${ios[3]}`;
  else if (/iPhone|iPad|iPod/i.test(u)) os = 'iOS';
  else if (/Android/i.test(u)) { const m = u.match(/Android (\d+)/i); os = `Android ${m ? m[1] : ''}`.trim(); }
  else if (/Windows/i.test(u)) os = 'Windows';
  else if (/Mac OS X/i.test(u)) os = 'macOS';
  let br = 'Browser';
  if (/EdgA?\//.test(u)) br = 'Edge';
  else if (/CriOS|Chrome\//.test(u)) br = 'Chrome';
  else if (/FxiOS|Firefox\//.test(u)) br = 'Firefox';
  else if (/Safari\//.test(u)) br = 'Safari';
  return `${os} ${br}${standalone ? ' (Home-Bildschirm-App)' : ''}`;
}

/** CACHE_VERSION aus dem Text von sw.js */
export function swVersionAusText(text) {
  const m = String(text || '').match(/CACHE_VERSION\s*=\s*['"]([^'"]+)['"]/);
  return m ? m[1] : null;
}

/** Fehlermeldung des RPC kc_diag_log -> 'fehlt' (SQL nicht ausgeführt) oder 'fehler' */
export function logFehlerArt(msg) {
  return /could not find|schema cache|PGRST202|does not exist|not found|404/i.test(String(msg || '')) ? 'fehlt' : 'fehler';
}
