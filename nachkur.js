// Übergang nach der Kur: Sichtbarkeit, Heimplan, Alltagsanker, Erhaltungs-Hinweis, KURABSCHLUSS-Text.
// Reine Funktionen (kein DOM, keine DB). Datum immer als Parameter. Tests: tests/nachkur.test.js
import * as calc from './calc.js';
import * as st from './statistik.js';

export const NACH_KUR_AB_TAG = 17;

/** Karte "Nach der Kur" ab Kurtag 17 (und nach Kurende) */
export function nachKurSichtbar(kurStart, datum, kurTage = 21) {
  const k = calc.kurTag(kurStart, datum, kurTage);
  return (k.status === 'laeuft' && k.tag >= NACH_KUR_AB_TAG) || k.status === 'vorbei';
}

export const ANKER = [
  'Protein 2 g pro kg Körpergewicht',
  '8 bis 9 Stunden im Bett',
  '8.000 bis 10.000 Schritte',
  'Krafttraining fix im Kalender (3 Einheiten pro Woche)',
  'Kein Alkohol',
];

/** Protein-Tagesziel Heim: 2 g/kg, auf 5 g gerundet; null ohne Gewicht */
export function proteinHeim(gewicht) {
  const g = calc.zahl(gewicht);
  return g ? Math.round((g * 2) / 5) * 5 : null;
}

/** Heimplan-Vorlagen -> [{key, name, zeilen:['Beinpresse, 3 Sätze', …]}] (unbekannte Übungen fallen weg) */
export function heimplanListe(heimplan = {}, katalogMap = new Map()) {
  return Object.entries(heimplan).map(([key, v]) => ({
    key, name: v.name || key,
    zeilen: (v.uebungen || []).filter((p) => katalogMap.has(p.id)).map((p) => `${katalogMap.get(p.id).name}, ${p.saetze} Sätze`),
  }));
}

export const WOCHEN_VORSCHLAG = 'Drei Einheiten pro Woche, abwechselnd A und B (Woche 1: A, B, A, Woche 2: B, A, B), mindestens ein Tag Pause dazwischen.';

/** Hinweis Erhaltung: Umsatz statt Defizit (nur Text) */
export function erhaltungText(umsatz, kcalZiel = null) {
  const u = calc.zahl(umsatz);
  const wert = u ? `etwa ${Math.round(u / 10) * 10} kcal` : 'so viel, wie du verbrauchst';
  const ziel = calc.zahl(kcalZiel) ? ` (heute geplant: ${Math.round(kcalZiel)} kcal)` : '';
  return `Erhaltung heißt: ${wert} essen, also Umsatz statt Defizit${ziel}. Von der Kur aus in Schritten von 100 bis 150 kcal pro Woche anheben, Protein bleibt gleich.`;
}

const dz = (v, n = 1) => (v == null ? '–' : String(Math.round(v * 10 ** n) / 10 ** n).replace('.', ','));
const vz = (v) => (v == null ? '' : ` (${v > 0 ? '+' : ''}${dz(v)})`);
const datumDe = (iso) => String(iso || '').split('-').reverse().join('.');

/**
 * KURABSCHLUSS-Text zum Einfügen im Claude-Projekt.
 * { messungen, tageswerte, trainings, kraft (statistik.kraftReihen), kurStart, kurTage, datum }
 */
export function kurabschlussText({ messungen = [], tageswerte = [], trainings = [], kraft = [], kurStart, kurTage = 21, datum }) {
  const ende = kurStart ? calc.addTage(kurStart, kurTage - 1) : datum;
  const bis = ende < datum ? ende : datum;
  const von = kurStart || datum;
  const imFenster = (r) => r && !r.geloescht && r.datum >= von && r.datum <= bis;
  const k = calc.kurTag(kurStart, datum, kurTage);
  const z = ['KURABSCHLUSS v1'];
  z.push(`kur: ${datumDe(von)} bis ${datumDe(bis)} | tag ${k.tag != null ? Math.min(k.tag, kurTage) : '–'}/${kurTage}`);

  const mess = calc.messungenProTag(messungen).filter(imFenster);
  if (mess.length) {
    const tr = st.ewma(mess.map((m) => ({ datum: m.datum, wert: m.gewicht })), 0.25);
    const a = mess[0], b = mess[mess.length - 1];
    z.push(`gewicht_kg: ${dz(a.gewicht)} (${datumDe(a.datum)}) → ${dz(b.gewicht)} (${datumDe(b.datum)})${vz(mess.length > 1 ? b.gewicht - a.gewicht : null)} | trend ${dz(tr[0].trend)} → ${dz(tr.at(-1).trend)}`);
    const kfa = mess.filter((m) => m.kfa != null);
    if (kfa.length) z.push(`kfa_%: ${dz(kfa[0].kfa)} → ${dz(kfa.at(-1).kfa)}${vz(kfa.length > 1 ? kfa.at(-1).kfa - kfa[0].kfa : null)}`);
  }
  const um = st.umfangKennzahlen(st.umfangReihe(messungen.filter(imFenster)));
  if (um?.werte.length) {
    const t = um.werte.map((w) => `${w.name} ${dz(w.von)} → ${dz(w.bis)}${vz(w.diff)}`).join(' | ');
    const vh = um.verhaeltnis ? ` | schulter/taille ${dz(um.verhaeltnis.von, 2)} → ${dz(um.verhaeltnis.bis, 2)}` : '';
    z.push(`umfaenge_cm: ${t}${vh}`);
  }
  const kr = kraft.filter((r) => r.verlauf.length >= 2).slice(0, 8)
    .map((r) => `${r.name} ${dz(r.verlauf[0].e1rm)} → ${dz(r.verlauf.at(-1).e1rm)}${vz(r.verlauf.at(-1).e1rm - r.verlauf[0].e1rm)}`);
  if (kr.length) z.push(`kraft_e1rm_kg (erste → letzte Einheit): ${kr.join(' | ')}`);

  const tr = trainings.filter(imFenster).filter((t) => (calc.trainingMinuten(t) || 0) > 0 || t.art === 'kraft');
  const schritte = tageswerte.filter(imFenster).map((t) => calc.zahl(t.schritte)).filter((v) => v != null);
  const sum = schritte.reduce((s, x) => s + x, 0);
  const teile = [`trainings ${tr.length} (davon Kraft ${tr.filter((t) => t.art === 'kraft').length}, ${Math.round(calc.trainingsSumme(tr))} min)`];
  if (schritte.length) teile.push(`schritte ${Math.round(sum).toLocaleString('de-DE')} (Ø ${Math.round(sum / schritte.length).toLocaleString('de-DE')} pro Tag, ${schritte.length} Tage)`);
  z.push(`summe: ${teile.join(' | ')}`);
  z.push('wunsch: Bitte Heimplan (3 Einheiten Ganzkörper) und Erhaltungsphase mit mir besprechen.');
  return z.join('\n');
}
