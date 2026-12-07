// statistik.js – reine Funktionen für die Ansicht "Verlauf": Tagesreihen, Zielerreichung, EWMA,
// Rekorde, Meilensteine, Wochenvergleich, Kraft. Keine DOM-/DB-Zugriffe (Daten kommen als Parameter).
// Tests: tests/statistik.test.js
import * as calc from './calc.js';
import { bestwerteListe } from './gym.js';

export const ZIEL_TRAINING_MIN = 45;      // wie ui/daten.js
export const TREFFER_MIN = 3;             // "Tag mit Treffer": mindestens 3 von 4 Zielen
export const KCAL_TOLERANZ = 0.10;        // Kalorienziel erreicht = Ist innerhalb Ziel ± 10 %
export const ZIEL_KEYS = ['kcal', 'protein', 'schritte', 'training'];

const mittel = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);
const sdev = (a) => {
  if (a.length < 2) return 0;
  const m = mittel(a);
  return Math.sqrt(a.reduce((s, x) => s + (x - m) ** 2, 0) / (a.length - 1));
};
const num = (v) => { const n = calc.zahl(v); return n == null ? null : n; };

/** extra-Objekt einer Zeile (jsonb) – tolerant gegen null, Text und Arrays */
export function extraObj(zeile) {
  const e = zeile?.extra;
  return e && typeof e === 'object' && !Array.isArray(e) ? e : null;
}

// ---------------------------------------------------------------- Zeitraum
/** Alle Tage von von bis bis (einschließlich) */
export function datenListe(von, bis) {
  const out = [];
  const n = calc.tageZwischen(von, bis);
  for (let i = 0; i <= n; i++) out.push(calc.addTage(von, i));
  return out;
}

/**
 * modus 'kur' (kur_start .. kur_start + kur_tage − 1, Zukunft inklusive) oder '7' (letzte 7 Tage bis heute).
 * Ohne kur_start fällt 'kur' auf '7' zurück.
 */
export function zeitraum(profil, heute, modus = 'kur') {
  const kurStart = profil?.kur_start || null;
  const kurTage = profil?.kur_tage || 21;
  if (modus === 'kur' && kurStart) {
    const bis = calc.addTage(kurStart, kurTage - 1);
    return { modus: 'kur', von: kurStart, bis, tage: datenListe(kurStart, bis), kurStart, kurTage };
  }
  const von = calc.addTage(heute, -6);
  return { modus: '7', von, bis: heute, tage: datenListe(von, heute), kurStart, kurTage };
}

export const GESAMT_AB_TAG = 8;           // Kur-Gesamtachse (alle Kurtage) erst ab Kurtag 8
export const ACHSE_MIN_TAGE = 5;          // kürzeste Diagrammachse im Kurmodus

/** Kurtag 1.. (Anzahl Tage seit Kurstart inklusive heute), 0 vor Kurstart */
function kurTagNr(zr, heute) { return Math.max(0, calc.tageZwischen(zr.von, heute) + 1); }

/** Gesamtachse (alle Kurtage) ist erst ab Kurtag 8 sinnvoll */
export function gesamtAchseMoeglich(zr, heute) {
  return zr.modus === 'kur' && kurTagNr(zr, heute) >= GESAMT_AB_TAG;
}

/**
 * Tage der Diagramm-X-Achse. Kurmodus: nur bis heute + 1 Tag (mindestens ACHSE_MIN_TAGE, höchstens Kurende),
 * damit wenige Datenpunkte nicht in 21 Tagen verschwinden. gesamt = true (ab Kurtag 8) zeigt alle Kurtage.
 */
export function achsenTage(zr, heute, gesamt = false) {
  if (zr.modus !== 'kur' || (gesamt && gesamtAchseMoeglich(zr, heute))) return zr.tage;
  const ziel = calc.addTage(heute, 1);
  const mind = calc.addTage(zr.von, ACHSE_MIN_TAGE - 1);
  let bis = ziel > mind ? ziel : mind;
  if (bis > zr.bis) bis = zr.bis;
  return datenListe(zr.von, bis);
}

/** Nur der Abschnitt mit Werten: -> [ersterIndex, letzterIndex + 1] (für slice) oder null ohne Werte */
export function datenFenster(werte = []) {
  const idx = werte.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
  return idx.length ? [idx[0], idx[idx.length - 1] + 1] : null;
}

/**
 * Enge Y-Achse direkt um die Werte (kein Aufrunden auf ganze Schritte), damit Details sichtbar sind.
 * minSpanne verhindert, dass reines Messrauschen bildfüllend wird. Schritte 0,1/0,2/0,5/1/2/5/10 (eine Nachkommastelle genügt).
 */
export function engeGrenzen(werte = [], minSpanne = 1, anzahl = 4) {
  const w = werte.filter((v) => v != null && isFinite(v));
  if (!w.length) return { min: 0, max: 1, ticks: [0, 1] };
  let min = Math.min(...w), max = Math.max(...w);
  const rand = (max - min) * 0.08;
  min -= rand; max += rand;
  if (max - min < minSpanne) { const m = (min + max) / 2; min = m - minSpanne / 2; max = m + minSpanne / 2; }
  const schritt = [0.1, 0.2, 0.5, 1, 2, 5, 10, 20, 50].find((x) => (max - min) / x <= anzahl + 1) || 100;
  const ticks = [];
  for (let k = Math.ceil(min / schritt - 1e-9); k * schritt <= max + 1e-9; k++) ticks.push(Math.round(k * schritt * 10) / 10);
  return { min, max, ticks };
}

// ---------------------------------------------------------------- Gruppieren / Baseline
export function nachDatum(arr = []) {
  const m = new Map();
  for (const r of arr) {
    if (!r || r.geloescht || !r.datum) continue;
    if (!m.has(r.datum)) m.set(r.datum, []);
    m.get(r.datum).push(r);
  }
  return m;
}

/** Baseline eines tageswerte-Felds: Schnitt und Standardabweichung der 7 Vortage (ab 3 Werten) */
export function baseline(twMap, datum, key, n = 7) {
  const werte = [];
  for (let i = 1; i <= n; i++) {
    const v = num(twMap.get(calc.addTage(datum, -i))?.[key]);
    if (v != null) werte.push(v);
  }
  if (werte.length < 3) return null;
  return { mittel: mittel(werte), sd: sdev(werte), n: werte.length };
}

/** Letzte Messung mit Datum <= datum aus einer aufsteigenden Liste (eine Messung pro Tag) */
function messungBis(messungen, datum) {
  let m = null;
  for (const x of messungen) { if (x.datum <= datum) m = x; else break; }
  return m;
}

// ---------------------------------------------------------------- Tagesreihen
/**
 * roh: { profil, tageswerte[], mahlzeiten[], trainings[], messungen[] (eine pro Tag, aufsteigend, mit Gewicht),
 *        messungenKfa[] (eine pro Tag, mit kfa), termine[], checks[] }
 * liefert pro Datum ein Objekt mit Istwerten, Zielen, Erreicht-Flags und Anteilen.
 */
export function baueTage(roh, datumListe, heute) {
  const tw = new Map((roh.tageswerte || []).filter((t) => t && !t.geloescht).map((t) => [t.datum, t]));
  const mzBy = nachDatum(roh.mahlzeiten), trBy = nachDatum(roh.trainings);
  const terBy = nachDatum(roh.termine), chBy = nachDatum((roh.checks || []).filter((c) => c.erledigt_at));
  const messBy = new Map((roh.messungen || []).map((m) => [m.datum, m]));
  const kfaBy = new Map((roh.messungenKfa || []).map((m) => [m.datum, m]));
  const messungen = roh.messungen || [];

  return datumListe.map((datum) => {
    const t = tw.get(datum) || null;
    const mz = mzBy.get(datum) || [];
    const tr = trBy.get(datum) || [];
    const messung = messungBis(messungen, datum);
    const messTag = messBy.get(datum) || null;
    const vorher = [1, 2, 3, 4, 5, 6, 7].map((i) => tw.get(calc.addTage(datum, -i))).filter(Boolean);
    const readiness = calc.readiness(t || {}, vorher);
    const summe = calc.summeMahlzeiten(mz);
    const trMin = calc.trainingsSumme(tr);
    const zukunft = datum > heute;
    const ziele = roh.profil && messung && !zukunft
      ? calc.tagesziele({ profil: roh.profil, messung, tag: t || {}, trainings: tr, datum, readiness: readiness.ampel, messungen })
      : null;
    const hatDaten = !zukunft && !!(t || mz.length || tr.length || messTag);

    const kcalIst = mz.length ? summe.kcal : null;
    const proteinIst = mz.length ? summe.protein : null;
    const schritte = t?.schritte ?? null;
    const trainingMin = tr.length ? trMin : (num(t?.trainingsminuten) ?? (hatDaten ? 0 : null));
    const kcalZiel = ziele?.kcal ?? null;
    const proteinZiel = ziele?.makros?.protein ?? null;
    const schritteZiel = ziele?.schritte ?? null;

    const anteil = {
      kcal: kcalIst != null && kcalZiel ? kcalIst / kcalZiel : null,
      protein: proteinIst != null && proteinZiel ? proteinIst / proteinZiel : null,
      schritte: schritte != null && schritteZiel ? schritte / schritteZiel : null,
      training: trainingMin != null && hatDaten ? trainingMin / ZIEL_TRAINING_MIN : null,
    };
    const erreicht = {
      kcal: anteil.kcal == null ? null : anteil.kcal >= 1 - KCAL_TOLERANZ && anteil.kcal <= 1 + KCAL_TOLERANZ,
      protein: anteil.protein == null ? null : anteil.protein >= 1,
      schritte: anteil.schritte == null ? null : anteil.schritte >= 1,
      training: anteil.training == null ? null : anteil.training >= 1,
    };
    const anzahl = ZIEL_KEYS.filter((k) => erreicht[k] === true).length;

    return {
      datum, zukunft, hatDaten, heute: datum === heute,
      kcal: kcalIst, protein: proteinIst, kh: mz.length ? summe.kh : null, fett: mz.length ? summe.fett : null,
      schritte, distanz: num(t?.distanz_km), aktiveKcal: t?.aktive_kcal ?? null, trainingMin,
      stehstunden: t?.stehstunden ?? null,
      schlaf: t?.schlaf_min ?? null, tief: t?.schlaf_tief_min ?? null, rem: t?.schlaf_rem_min ?? null,
      hrv: num(t?.hrv_ms), ruhepuls: num(t?.ruhepuls), atem: num(t?.atemfrequenz),
      hrvBasis: zukunft ? null : baseline(tw, datum, 'hrv_ms'), ruheBasis: zukunft ? null : baseline(tw, datum, 'ruhepuls'),
      stimmung: t?.stimmung_1_5 ?? null, energie: t?.energie_1_5 ?? null, hunger: t?.hunger_1_5 ?? null, notiz: t?.notiz || null,
      muskelkater: extraObj(t)?.muskelkater ?? null,
      gewicht: messTag?.gewicht ?? null, kfa: kfaBy.get(datum)?.kfa ?? null, messung: messTag,
      ziele, kcalZiel, proteinZiel, schritteZiel, anteil, erreicht, anzahl, readiness,
      mahlzeiten: mz, trainings: tr, termine: terBy.get(datum) || [], checks: (chBy.get(datum) || []).length,
      saetze: 0,
    };
  });
}

// ---------------------------------------------------------------- Gewichtstrend
/**
 * Exponentiell gewichteter Mittelwert, lückenbewusst: alpha_eff = 1 − (1 − alpha)^(Tage seit letzter Messung).
 * punkte: [{datum, wert}] aufsteigend, eine pro Tag. -> [{datum, wert, trend}]
 */
export function ewma(punkte = [], alpha = 0.25) {
  const out = [];
  let trend = null, letzter = null;
  for (const p of punkte) {
    if (p.wert == null) continue;
    if (trend == null) trend = p.wert;
    else {
      const gap = Math.max(1, calc.tageZwischen(letzter, p.datum));
      const a = 1 - (1 - alpha) ** gap;
      trend += a * (p.wert - trend);
    }
    letzter = p.datum;
    out.push({ datum: p.datum, wert: p.wert, trend });
  }
  return out;
}

/** Tempo in Einheiten pro Woche: Regression der Trendlinie der letzten 14 Tage; ab 5 Messungen, sonst null */
export function tempoProWoche(trendPunkte = [], tage = 14, minMessungen = 5) {
  if (!trendPunkte.length) return null;
  const ende = trendPunkte[trendPunkte.length - 1].datum;
  const fenster = trendPunkte.filter((p) => calc.tageZwischen(p.datum, ende) < tage);
  if (fenster.length < minMessungen) return null;
  const x0 = fenster[0].datum;
  const xs = fenster.map((p) => calc.tageZwischen(x0, p.datum));
  const ys = fenster.map((p) => p.trend);
  const mx = mittel(xs), my = mittel(ys);
  const zaehler = xs.reduce((s, x, i) => s + (x - mx) * (ys[i] - my), 0);
  const nenner = xs.reduce((s, x) => s + (x - mx) ** 2, 0);
  if (!nenner) return null;
  return (zaehler / nenner) * 7;
}

// ---------------------------------------------------------------- Treffer, bester Tag, Vergleich
export function trefferTage(tage) {
  const mitDaten = tage.filter((t) => t.hatDaten);
  return { treffer: mitDaten.filter((t) => t.anzahl >= TREFFER_MIN).length, von: mitDaten.length };
}

/** Aktuelle Folge von Tagen mit Treffer (bis heute; ist heute noch offen, zählt ab gestern). 0 = ausblenden. */
export function streakTage(tage, heute) {
  const bisher = tage.filter((t) => t.datum <= heute).sort((a, b) => b.datum.localeCompare(a.datum));
  let i = 0;
  if (bisher[0]?.datum === heute && bisher[0].anzahl < TREFFER_MIN) i = 1;
  let n = 0;
  for (; i < bisher.length; i++) { if (bisher[i].anzahl >= TREFFER_MIN) n++; else break; }
  return n;
}

/** Meiste erfüllte Ziele, bei Gleichstand der jüngste Tag (nur Tage mit mindestens einem Ziel) */
export function besterTag(tage) {
  let best = null;
  for (const t of tage) {
    if (!t.hatDaten || t.anzahl < 1) continue;
    if (!best || t.anzahl > best.anzahl || (t.anzahl === best.anzahl && t.datum > best.datum)) best = t;
  }
  return best;
}

function fenster(tage, von, bis) { return tage.filter((t) => t.datum >= von && t.datum <= bis); }

/** Letzte 7 Tage (bis heute) gegen die 7 Tage davor. fn(tag) -> Zahl|null; agg 'mittel' | 'summe' */
export function vergleich(tage, heute, fn, agg = 'mittel') {
  const rechne = (liste) => {
    const w = liste.map(fn).filter((x) => x != null);
    if (!w.length) return null;
    const s = w.reduce((a, b) => a + b, 0);
    return agg === 'summe' ? s : s / w.length;
  };
  const aktuell = rechne(fenster(tage, calc.addTage(heute, -6), heute));
  const vorher = rechne(fenster(tage, calc.addTage(heute, -13), calc.addTage(heute, -7)));
  const diff = aktuell != null && vorher != null && vorher > 0 ? ((aktuell - vorher) / vorher) * 100 : null;
  return { aktuell, vorher, diffProzent: diff };
}

export function wochenvergleich(tage, heute) {
  const tr = (t) => (t.hatDaten ? (t.trainingMin || 0) : null);
  const sa = (t) => (t.hatDaten ? (t.saetze || 0) : null);
  return [
    { key: 'protein', label: 'Protein', einheit: 'g', ...vergleich(tage, heute, (t) => t.protein) },
    { key: 'schritte', label: 'Schritte', einheit: '', ...vergleich(tage, heute, (t) => t.schritte) },
    { key: 'training', label: 'Training', einheit: 'min', ...vergleich(tage, heute, tr, 'summe') },
    { key: 'saetze', label: 'Sätze', einheit: '', ...vergleich(tage, heute, sa, 'summe') },
  ];
}

// ---------------------------------------------------------------- Kraft
/**
 * Pro Übung e1RM je Trainingstag (Maximum), PR = neues Maximum gegenüber allen früheren Tagen.
 * Basis: gym.bestwerteListe (nur Arbeitssätze; historieAlle beachtet statistik_ab).
 * -> [{id, name, best, sessions, verlauf:[{datum, e1rm, pr}]}] meistgemachte zuerst
 */
export function kraftReihen(hist, katalogMap) {
  return bestwerteListe(hist, katalogMap).map((b) => {
    const proTag = new Map();
    for (const v of b.verlauf) if (v.datum) proTag.set(v.datum, Math.max(proTag.get(v.datum) || 0, v.e1rm));
    const verlauf = [...proTag].sort((a, c) => a[0].localeCompare(c[0])).map(([datum, e1rm]) => ({ datum, e1rm, pr: false }));
    let max = 0;
    verlauf.forEach((p, i) => { p.pr = i > 0 && p.e1rm > max; max = Math.max(max, p.e1rm); });
    return { id: b.id, name: b.name, best: b.best, sessions: verlauf.length, verlauf };
  }).filter((r) => r.verlauf.length).sort((a, b) => b.sessions - a.sessions || b.best - a.best);
}

/** Alle Nicht-Aufwärm-Sätze je Datum: Map datum -> [{uebung_id, satz}] (Cardio ausgeschlossen) */
function saetzeAlle(hist, katalogMap) {
  const out = [];
  for (const [id, gruppen] of hist) {
    const u = katalogMap?.get(id);
    if (u && u.typ === 'cardio') continue;
    for (const g of gruppen) {
      if (!g.datum) continue;
      for (const s of g.saetze) if (!s.geloescht && s.typ !== 'aufwaermen') out.push({ datum: g.datum, uebung_id: id, satz: s });
    }
  }
  return out;
}

/** Map datum -> Anzahl Arbeitssätze */
export function saetzeProTag(hist, katalogMap) {
  const m = new Map();
  for (const x of saetzeAlle(hist, katalogMap)) m.set(x.datum, (m.get(x.datum) || 0) + 1);
  return m;
}

/** Sätze je Muskelgruppe (uebungen.kategorie): letzte 7 Tage bis `bis` gegen die 7 davor. -> [{kategorie, aktuell, vorher}] */
export function wochenSaetze(hist, katalogMap, bis) {
  const a0 = calc.addTage(bis, -6), v0 = calc.addTage(bis, -13), v1 = calc.addTage(bis, -7);
  const m = new Map();
  for (const x of saetzeAlle(hist, katalogMap)) {
    const kat = katalogMap?.get(x.uebung_id)?.kategorie;
    if (!kat || kat === 'cardio') continue;
    const e = m.get(kat) || { kategorie: kat, aktuell: 0, vorher: 0 };
    if (x.datum >= a0 && x.datum <= bis) e.aktuell++;
    else if (x.datum >= v0 && x.datum <= v1) e.vorher++;
    m.set(kat, e);
  }
  return [...m.values()].filter((e) => e.aktuell || e.vorher).sort((a, b) => b.aktuell - a.aktuell || b.vorher - a.vorher);
}

/** Übungen eines Tages: [{id, name, saetze, bester:{gewicht,wdh}, e1rm, pr}] */
export function kraftTag(hist, katalogMap, reihen, datum) {
  const out = [];
  for (const [id, gruppen] of hist) {
    const u = katalogMap?.get(id);
    if (!u || u.typ === 'cardio') continue;
    const arbeit = gruppen.filter((g) => g.datum === datum).flatMap((g) => g.saetze)
      .filter((s) => !s.geloescht && s.typ === 'arbeit' && s.gewicht != null && s.wdh != null);
    if (!arbeit.length) continue;
    let bester = arbeit[0], be = calc.e1rm(bester.gewicht, bester.wdh) ?? 0;
    for (const s of arbeit) { const e = calc.e1rm(s.gewicht, s.wdh) ?? 0; if (e > be) { be = e; bester = s; } }
    const r = reihen?.find((x) => x.id === id);
    out.push({ id, name: u.name, saetze: arbeit.length, bester: { gewicht: bester.gewicht, wdh: bester.wdh }, e1rm: be, pr: !!r?.verlauf.find((p) => p.datum === datum)?.pr });
  }
  return out.sort((a, b) => b.e1rm - a.e1rm);
}

// ---------------------------------------------------------------- Rekorde & Meilensteine
/**
 * Rekord-Karten (nur Verbesserungen). tage: Tagesreihen, kraft: kraftReihen().
 * -> [{id, typ, label, wert, einheit, datum, neu, name?}] neue (letzte 7 Tage) zuerst
 */
export function rekorde(tage, kraft, heute) {
  const mitDaten = tage.filter((t) => t.hatDaten);
  const out = [];
  const maxVon = (key, id, label, einheit, min = 2) => {
    const l = mitDaten.filter((t) => t[key] != null && t[key] > 0);
    if (l.length < min) return;
    let b = l[0];
    for (const t of l) if (t[key] > b[key] || (t[key] === b[key] && t.datum > b.datum)) b = t;
    out.push({ id, typ: id, label, wert: b[key], einheit, datum: b.datum });
  };
  maxVon('schritte', 'schritte', 'Meiste Schritte', 'Schritte');
  maxVon('schlaf', 'schlaf', 'Längster Schlaf', 'min');
  maxVon('hrv', 'hrv', 'Höchste HRV', 'ms');
  for (const k of kraft || []) {
    if (k.verlauf.length < 2) continue;
    const erst = k.verlauf[0].e1rm;
    let b = k.verlauf[0];
    for (const p of k.verlauf) if (p.e1rm >= b.e1rm) b = p;
    const delta = calc.runde(b.e1rm - erst, 1);
    if (delta > 0) out.push({ id: `kraft-${k.id}`, typ: 'kraft', label: 'e1RM', name: k.name, wert: delta, einheit: 'kg', datum: b.datum, e1rm: b.e1rm });
  }
  const grenze = calc.addTage(heute, -6);
  out.forEach((r) => { r.neu = r.datum >= grenze; });
  return out.sort((a, b) => Number(b.neu) - Number(a.neu) || b.datum.localeCompare(a.datum));
}

/**
 * Einmalige Meilensteine mit Datum, aufsteigend. trend: ewma()-Punkte. hist: historieAlle (für 100-kg-Marke).
 * -> [{id, label, datum}]
 */
export function meilensteine({ tage, trend = [], hist = null, kurStart = null, kurTage = 21, heute }) {
  const out = [];
  const erst = (fn) => tage.filter((t) => t.hatDaten && fn(t)).sort((a, b) => a.datum.localeCompare(b.datum))[0];
  const t10 = erst((t) => (t.schritte || 0) >= 10000);
  if (t10) out.push({ id: 'schritte10k', label: 'Erster Tag mit 10.000 Schritten', datum: t10.datum });
  const tt = erst((t) => t.trainings.length > 0 || (t.trainingMin || 0) > 0);
  if (tt) out.push({ id: 'training1', label: 'Erstes Training', datum: tt.datum });
  if (kurStart) {
    for (const n of [7, 14, 21]) {
      if (n > kurTage) continue;
      const d = calc.addTage(kurStart, n - 1);
      if (d <= heute) out.push({ id: `kurtag${n}`, label: `Kurtag ${n} erreicht`, datum: d });
    }
  }
  if (trend.length >= 2) {
    const p = trend.find((x) => x.trend <= trend[0].trend - 1);
    if (p) out.push({ id: 'trend-1kg', label: '1 kg weniger im Trend', datum: p.datum });
  }
  if (hist) {
    let d100 = null;
    for (const gruppen of hist.values()) {
      for (const g of gruppen) {
        if (!g.datum) continue;
        if (g.saetze.some((s) => !s.geloescht && s.typ === 'arbeit' && (s.gewicht || 0) >= 100) && (!d100 || g.datum < d100)) d100 = g.datum;
      }
    }
    if (d100) out.push({ id: 'kg100', label: '100 kg in einer Übung', datum: d100 });
  }
  return out.sort((a, b) => a.datum.localeCompare(b.datum) || a.id.localeCompare(b.id));
}

/** Map datum -> Anzahl Meilensteine (Punkt im Kalender) */
export function meilensteinTage(ms) {
  const m = new Map();
  for (const x of ms) m.set(x.datum, (m.get(x.datum) || 0) + 1);
  return m;
}

// ---------------------------------------------------------------- Umfänge (messungen, bedingung 'umfang')
export const UMFANG_KEYS = ['schulter', 'brust', 'taille', 'arm'];
export const UMFANG_NAMEN = { schulter: 'Schulter', brust: 'Brust', taille: 'Taille', arm: 'Arm' };
const rund2 = (n) => Math.round(n * 100) / 100;

/**
 * Umfangs-Messungen -> [{datum, schulter, brust, taille, arm}] aufsteigend, ein Eintrag pro Tag
 * (mehrere Zeilen am Tag werden zusammengeführt, die spätere gewinnt je Feld). Zeilen ohne Zahlen fallen weg.
 */
export function umfangReihe(messungen = []) {
  const proTag = new Map();
  const zeilen = (messungen || []).filter((m) => m && !m.geloescht && m.datum && m.bedingung === 'umfang')
    .sort((a, b) => `${a.datum} ${a.zeit || ''}`.localeCompare(`${b.datum} ${b.zeit || ''}`));
  for (const m of zeilen) {
    const u = extraObj(m)?.umfaenge;
    if (!u || typeof u !== 'object') continue;
    const e = proTag.get(m.datum) || { datum: m.datum };
    for (const k of UMFANG_KEYS) { const v = num(u[k]); if (v != null && v > 0) e[k] = v; }
    proTag.set(m.datum, e);
  }
  return [...proTag.values()].filter((e) => UMFANG_KEYS.some((k) => e[k] != null)).sort((a, b) => a.datum.localeCompare(b.datum));
}

/**
 * Kennzahlen: je Maß erster vs. letzter Messtag mit Wert und Schulter/Taille-Verhältnis (größer = breiter wirkend).
 * -> null ohne Daten; sonst { werte:[{key,name,von,bis,vonDatum,bisDatum,diff}], verhaeltnis:{von,bis,diff}|null, tage }
 * diff = null, wenn nur ein Messtag existiert.
 */
export function umfangKennzahlen(reihe = []) {
  if (!reihe.length) return null;
  const werte = [];
  for (const key of UMFANG_KEYS) {
    const l = reihe.filter((e) => e[key] != null);
    if (!l.length) continue;
    const a = l[0], b = l[l.length - 1];
    werte.push({ key, name: UMFANG_NAMEN[key], von: a[key], bis: b[key], vonDatum: a.datum, bisDatum: b.datum,
      diff: l.length > 1 ? rund2(b[key] - a[key]) : null });
  }
  const sw = reihe.filter((e) => e.schulter != null && e.taille != null);
  let verhaeltnis = null;
  if (sw.length) {
    const a = sw[0], b = sw[sw.length - 1];
    const von = rund2(a.schulter / a.taille), bis = rund2(b.schulter / b.taille);
    verhaeltnis = { von, bis, diff: sw.length > 1 ? rund2(bis - von) : null };
  }
  return { werte, verhaeltnis, tage: reihe.length };
}

// ---------------------------------------------------------------- Anzeige-Texte (nur anzeigen, keine Deutung)
const FEEDBACK_NAMEN = { pump: 'Pump', gelenke: 'Gelenke', muskelkater: 'Muskelkater', kater: 'Muskelkater' };

function wertText(v) {
  if (v == null || v === '') return null;
  if (typeof v === 'number') return String(v).replace('.', ',');
  if (typeof v === 'boolean') return v ? 'ja' : 'nein';
  if (Array.isArray(v)) return v.map(wertText).filter(Boolean).join(', ') || null;
  if (typeof v === 'object') {
    const t = Object.entries(v).map(([k, x]) => { const w = wertText(x); return w == null ? null : `${k[0].toUpperCase()}${k.slice(1)} ${w}`; }).filter(Boolean);
    return t.length ? t.join(', ') : null;
  }
  return String(v);
}

/** tageswerte.extra.muskelkater (Zahl, Text oder Objekt je Muskelgruppe) -> Text oder null */
export function muskelkaterText(v) { return wertText(v); }

/** trainings.extra.feedback {pump, gelenke, muskelkater} -> "Pump 4 · Gelenke 2" oder null */
export function feedbackText(fb) {
  if (fb == null || typeof fb !== 'object' || Array.isArray(fb)) return wertText(fb);
  const teile = [];
  for (const k of ['pump', 'gelenke', 'muskelkater', 'kater']) { const w = wertText(fb[k]); if (w != null) teile.push(`${FEEDBACK_NAMEN[k]} ${w}`); }
  for (const [k, v] of Object.entries(fb)) { if (FEEDBACK_NAMEN[k]) continue; const w = wertText(v); if (w != null) teile.push(`${k[0].toUpperCase()}${k.slice(1)} ${w}`); }
  return teile.length ? teile.join(' · ') : null;
}

// ---------------------------------------------------------------- Bedingungen der Checklisten (lesbar)
const nf = (n) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, '.');

/** Interner Bedingungsschlüssel (checklisten.json "wenn") -> lesbarer Text; unbekannte Schlüssel werden nie roh angezeigt */
export function bedingungText(wenn) {
  if (!wenn) return '';
  const w = String(wenn).trim();
  let m = w.match(/^kein_termin_vor_(\d{1,2}):(\d{2})$/);
  if (m) return `nur ohne Termin vor ${Number(m[1])}:${m[2]}`;
  if (w === 'protein_unter_plan') return 'nur wenn das Protein unter Plan liegt';
  if (w === 'keine_aerztliche_sperre') return 'nur ohne ärztliche Sperre';
  m = w.match(/^steps\s*(<|<=|>|>=)\s*ziel(?:\s*\*\s*([\d.]+))?$/);
  if (m) {
    const anteil = m[2] ? Math.round(Number(m[2]) * 100) : 100;
    const ziel = anteil === 100 ? 'dem Schritteziel' : `${anteil} % des Schritteziels`;
    return { '<': `nur unter ${ziel}`, '<=': `nur bis ${ziel}`, '>': `nur über ${ziel}`, '>=': `nur ab ${ziel}` }[m[1]];
  }
  m = w.match(/^steps\s*(<|<=|>|>=)\s*(\d+)$/);
  if (m) {
    const n = nf(Number(m[2]));
    return { '<': `nur unter ${n} Schritten`, '<=': `nur bis ${n} Schritte`, '>': `nur über ${n} Schritten`, '>=': `nur ab ${n} Schritten` }[m[1]];
  }
  return 'nur unter einer Bedingung';
}

// ---------------------------------------------------------------- Wochenbericht (KURKONTEXT) und Schlafkonsistenz
const fenster7 = (tage, heute, n = 7) => {
  const von = calc.addTage(heute, -(n - 1));
  return tage.filter((t) => t.datum >= von && t.datum <= heute);
};

/**
 * Schlafkonsistenz: Standardabweichung der Schlafdauer (min) der letzten 7 Tage (ab 4 Nächten).
 * Keine Bett-/Aufwachzeiten vorhanden, daher nur die Dauer. < 30 min gleichmäßig, < 60 etwas schwankend, sonst unregelmäßig.
 * -> { sdMin, n, einordnung: 'gleichmaessig'|'schwankend'|'unregelmaessig', text } | null
 */
export function schlafKonsistenz(tage = [], heute, n = 7) {
  const werte = fenster7(tage, heute, n).map((t) => num(t.schlaf)).filter((v) => v != null && v > 0);
  if (werte.length < 4) return null;
  const sdMin = Math.round(sdev(werte));
  const einordnung = sdMin < 30 ? 'gleichmaessig' : sdMin < 60 ? 'schwankend' : 'unregelmaessig';
  const text = { gleichmaessig: 'gleichmäßig', schwankend: 'etwas schwankend', unregelmaessig: 'unregelmäßig' }[einordnung];
  return { sdMin, n: werte.length, einordnung, text };
}

/**
 * Wochenbericht der letzten 7 Tage bis heute für den KURKONTEXT. Nur vorhandene Werte, sonst null.
 * tage: baueTage-Ergebnis; trend: ewma-Punkte (kg); volumen: gym.wochenVolumen; umfang: umfangKennzahlen
 */
export function wochenBericht({ tage = [], trend = [], volumen = [], umfang = null, heute }) {
  const w = fenster7(tage, heute);
  const abgeschlossen = w.filter((t) => t.datum < heute && t.hatDaten);
  const schlaf = w.map((t) => num(t.schlaf)).filter((v) => v != null && v > 0);
  const eiw = abgeschlossen.filter((t) => t.protein != null);
  const zielW = eiw.map((t) => t.proteinZiel).filter((v) => v != null);
  const stim = w.map((t) => num(t.stimmung)).filter((v) => v != null);
  const en = w.map((t) => num(t.energie)).filter((v) => v != null);
  const tempo = tempoProWoche(trend);
  const tr = trefferTage(abgeschlossen);
  const r1 = (v) => (v == null ? null : Math.round(v * 10) / 10);
  return {
    tempoKg: tempo == null ? null : Math.round(tempo * 100) / 100,
    saetze: volumen.filter((m) => m.ist > 0).map((m) => ({ label: m.label, ist: r1(m.ist) })),
    schlafH: schlaf.length >= 2 ? r1(mittel(schlaf) / 60) : null,
    protein: eiw.length ? { ist: Math.round(mittel(eiw.map((t) => t.protein))), ziel: zielW.length ? Math.round(mittel(zielW)) : null, n: eiw.length } : null,
    treffer: tr.von ? tr : null,
    stimmung: stim.length ? { wert: r1(mittel(stim)), n: stim.length } : null,
    energie: en.length ? { wert: r1(mittel(en)), n: en.length } : null,
    verhaeltnis: umfang?.verhaeltnis?.bis ?? null,
  };
}
