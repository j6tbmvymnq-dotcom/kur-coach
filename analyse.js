// analyse.js – reine Logik für die Vollbild-Analyse im Verlauf: Größen, Normierung, Zusammenhänge.
// Kein DOM, keine DB. Tests: tests/analyse.test.js
// Schlaf/HRV/Ruhepuls am Datum D gehören zur Nacht, die am Morgen von D endet (calc.js: "heute, sonst gestern").
import { addTage, tageZwischen } from './calc.js';

const nf0 = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 0 });
const nf1 = new Intl.NumberFormat('de-DE', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const f0 = (v) => nf0.format(v);
const f1 = (v) => nf1.format(v);
const hmm = (min) => { const m = Math.round(min); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const zahlOderNull = (v) => (v == null || !isFinite(v) ? null : Number(v));

/** Größen, die an einem noch laufenden heutigen Tag unvollständig sind: heutiger Tag zählt nicht */
const ohneHeute = (tag, v) => (tag.heute ? null : zahlOderNull(v));

/**
 * key, name, einheit (Anzeige), farbe (für dunklen Grund, an Okabe-Ito angelehnt, aufgehellt), strich (SVG-dasharray, '' = durchgezogen),
 * holen(tag) -> Zahl oder null, heuteUnvollstaendig, fmt(wert) -> Text ohne Einheit.
 */
export const GROESSEN = [
  { key: 'gewicht', name: 'Gewicht', einheit: 'kg', farbe: '#ff9e6b', strich: '', holen: (t) => zahlOderNull(t.gewicht), heuteUnvollstaendig: false, fmt: f1 },
  { key: 'kfa', name: 'Körperfett', einheit: '%', farbe: '#ffb3c7', strich: '6 3', holen: (t) => zahlOderNull(t.kfa), heuteUnvollstaendig: false, fmt: f1 },
  { key: 'kcal', name: 'Kalorien', einheit: 'kcal', farbe: '#f7c948', strich: '', holen: (t) => ohneHeute(t, t.kcal), heuteUnvollstaendig: true, fmt: f0 },
  { key: 'protein', name: 'Protein', einheit: 'g', farbe: '#7bd88f', strich: '', holen: (t) => ohneHeute(t, t.protein), heuteUnvollstaendig: true, fmt: f0 },
  { key: 'kh', name: 'Kohlenhydrate', einheit: 'g', farbe: '#b6e36b', strich: '6 3', holen: (t) => ohneHeute(t, t.kh), heuteUnvollstaendig: true, fmt: f0 },
  { key: 'schritte', name: 'Schritte', einheit: 'Schritte', farbe: '#56b4e9', strich: '', holen: (t) => ohneHeute(t, t.schritte), heuteUnvollstaendig: true, fmt: f0 },
  { key: 'trainingMin', name: 'Training', einheit: 'min', farbe: '#9fdcff', strich: '2 3', holen: (t) => ohneHeute(t, t.trainingMin), heuteUnvollstaendig: true, fmt: f0 },
  {
    key: 'saetze', name: 'Kraftsätze', einheit: 'Sätze', farbe: '#b79cf0', strich: '',
    holen: (t) => (t.heute ? null : (t.saetze > 0 ? Number(t.saetze) : (t.hatDaten ? 0 : null))), heuteUnvollstaendig: true, fmt: f0,
  },
  { key: 'schlaf', name: 'Schlaf', einheit: 'h', farbe: '#e59ac4', strich: '', holen: (t) => zahlOderNull(t.schlaf), heuteUnvollstaendig: false, fmt: hmm },
  { key: 'hrv', name: 'HRV', einheit: 'ms', farbe: '#4fd1c5', strich: '', holen: (t) => zahlOderNull(t.hrv), heuteUnvollstaendig: false, fmt: f0 },
  { key: 'ruhepuls', name: 'Ruhepuls', einheit: 'bpm', farbe: '#ff6b6b', strich: '6 3', holen: (t) => zahlOderNull(t.ruhepuls), heuteUnvollstaendig: false, fmt: f0 },
  { key: 'stimmung', name: 'Stimmung', einheit: 'von 5', farbe: '#f0e442', strich: '', holen: (t) => zahlOderNull(t.stimmung), heuteUnvollstaendig: false, fmt: f0 },
  { key: 'energie', name: 'Energie', einheit: 'von 5', farbe: '#ffd9a0', strich: '2 3', holen: (t) => zahlOderNull(t.energie), heuteUnvollstaendig: false, fmt: f0 },
  { key: 'hunger', name: 'Hunger', einheit: 'von 5', farbe: '#c4cdc8', strich: '7 3 1 3', holen: (t) => zahlOderNull(t.hunger), heuteUnvollstaendig: false, fmt: f0 },
];

export const groesse = (key) => GROESSEN.find((g) => g.key === key) || null;

/** Wert mit Einheit für Tafeln, z. B. "7:30 h", "92,4 kg"; null -> "–" */
export function wertText(key, v) {
  const g = groesse(key);
  if (v == null || !g) return '–';
  return `${g.fmt(v)} ${g.einheit}`;
}

// ---------------------------------------------------------------- Statistik-Grundlagen
const mittelwert = (a) => a.reduce((s, x) => s + x, 0) / a.length;

/** z-Werte (Mittel 0, SD 1), Anzeige auf ±2,5 begrenzt; SD 0 -> alle 0; nulls bleiben null */
export function normiere(werte = []) {
  const w = werte.filter((v) => v != null);
  if (!w.length) return werte.map(() => null);
  const m = mittelwert(w);
  const sd = w.length > 1 ? Math.sqrt(w.reduce((s, x) => s + (x - m) ** 2, 0) / (w.length - 1)) : 0;
  return werte.map((v) => {
    if (v == null) return null;
    if (!(sd > 1e-12)) return 0;
    return Math.max(-2.5, Math.min(2.5, (v - m) / sd));
  });
}

/** Ränge 1..n, bei Bindungen der mittlere Rang */
function raenge(a) {
  const idx = a.map((v, i) => i).sort((p, q) => a[p] - a[q]);
  const r = new Array(a.length);
  for (let i = 0; i < idx.length;) {
    let j = i;
    while (j + 1 < idx.length && a[idx[j + 1]] === a[idx[i]]) j++;
    const rang = (i + j) / 2 + 1;
    for (let k = i; k <= j; k++) r[idx[k]] = rang;
    i = j + 1;
  }
  return r;
}

/** Spearman-Rangkorrelation (Pearson auf mittleren Rängen); null bei < 3 Paaren oder konstanter Reihe */
export function spearman(x, y) {
  const px = [], py = [];
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] != null && y[i] != null) { px.push(x[i]); py.push(y[i]); }
  if (px.length < 3) return null;
  const rx = raenge(px), ry = raenge(py);
  const mx = mittelwert(rx), my = mittelwert(ry);
  let sxy = 0, sxx = 0, syy = 0;
  for (let i = 0; i < rx.length; i++) { sxy += (rx[i] - mx) * (ry[i] - my); sxx += (rx[i] - mx) ** 2; syy += (ry[i] - my) ** 2; }
  if (sxx < 1e-12 || syy < 1e-12) return null;
  return Math.max(-1, Math.min(1, sxy / Math.sqrt(sxx * syy)));
}

/** Linearen Zeittrend abziehen (kleinste Quadrate über tagIndex); Rest = Abweichung vom Trend */
export function entdrifte(werte = [], tagIndex = []) {
  const n = werte.length;
  if (!n) return [];
  const mx = mittelwert(tagIndex), my = mittelwert(werte);
  let sxy = 0, sxx = 0;
  for (let i = 0; i < n; i++) { sxy += (tagIndex[i] - mx) * (werte[i] - my); sxx += (tagIndex[i] - mx) ** 2; }
  const b = sxx > 1e-12 ? sxy / sxx : 0;
  return werte.map((v, i) => v - my - b * (tagIndex[i] - mx));
}

// ---------------------------------------------------------------- Paare
/** Vorab festgelegte Paare (keine Alles-gegen-alles-Suche). y liegt am Tag D + versatz. */
export const PAARE = [
  {
    id: 'training-hrv', x: 'trainingMin', y: 'hrv', versatz: 1, titel: 'Training und HRV in der Nacht danach',
    positiv: 'Nach Tagen mit mehr Training war deine HRV eher höher.', negativ: 'Nach Tagen mit mehr Training war deine HRV eher niedriger.',
  },
  {
    id: 'training-ruhepuls', x: 'trainingMin', y: 'ruhepuls', versatz: 1, titel: 'Training und Ruhepuls am Morgen danach',
    positiv: 'Nach Tagen mit mehr Training war dein Ruhepuls am nächsten Morgen eher höher.', negativ: 'Nach Tagen mit mehr Training war dein Ruhepuls am nächsten Morgen eher niedriger.',
  },
  {
    id: 'saetze-schlaf', x: 'saetze', y: 'schlaf', versatz: 1, titel: 'Kraftsätze und Schlaf in der Nacht danach',
    positiv: 'Nach Tagen mit mehr Kraftsätzen hast du in der Nacht danach eher länger geschlafen.', negativ: 'Nach Tagen mit mehr Kraftsätzen hast du in der Nacht danach eher kürzer geschlafen.',
  },
  {
    id: 'schritte-schlaf', x: 'schritte', y: 'schlaf', versatz: 1, titel: 'Schritte und Schlaf in der Nacht danach',
    positiv: 'Nach Tagen mit mehr Schritten hast du in der Nacht danach eher länger geschlafen.', negativ: 'Nach Tagen mit mehr Schritten hast du in der Nacht danach eher kürzer geschlafen.',
  },
  {
    id: 'schlaf-hrv', x: 'schlaf', y: 'hrv', versatz: 0, titel: 'Schlaf und HRV am selben Morgen',
    positiv: 'Nach längeren Nächten war deine HRV eher höher.', negativ: 'Nach längeren Nächten war deine HRV eher niedriger.',
  },
  {
    id: 'schlaf-energie', x: 'schlaf', y: 'energie', versatz: 0, titel: 'Schlaf und Energie am selben Tag',
    positiv: 'Nach längeren Nächten hast du dich eher energiegeladener gefühlt.', negativ: 'Nach längeren Nächten hast du dich eher weniger energiegeladen gefühlt.',
  },
  {
    id: 'schlaf-hunger', x: 'schlaf', y: 'hunger', versatz: 0, titel: 'Schlaf und Hunger am selben Tag',
    positiv: 'Nach längeren Nächten war dein Hunger eher größer.', negativ: 'Nach längeren Nächten war dein Hunger eher kleiner.',
  },
  {
    id: 'schlaf-kcal', x: 'schlaf', y: 'kcal', versatz: 0, titel: 'Schlaf und Kalorien am selben Tag',
    positiv: 'Nach längeren Nächten hast du eher mehr gegessen.', negativ: 'Nach längeren Nächten hast du eher weniger gegessen.',
  },
  {
    id: 'kcal-gewicht', x: 'kcal', y: 'gewicht', versatz: 1, yDiff: true, titel: 'Kalorien und Gewichtsänderung über Nacht',
    positiv: 'An Tagen mit mehr Kalorien stieg dein Gewicht bis zum nächsten Morgen eher stärker.', negativ: 'An Tagen mit mehr Kalorien stieg dein Gewicht bis zum nächsten Morgen eher weniger.',
  },
  {
    id: 'kh-gewicht', x: 'kh', y: 'gewicht', versatz: 1, yDiff: true, titel: 'Kohlenhydrate und Gewichtsänderung über Nacht',
    positiv: 'An Tagen mit mehr Kohlenhydraten stieg dein Gewicht bis zum nächsten Morgen eher stärker.', negativ: 'An Tagen mit mehr Kohlenhydraten stieg dein Gewicht bis zum nächsten Morgen eher weniger.',
  },
];

export const MIN_TAGE = 10;
export const TENDENZ_MAX_N = 13;   // bei 10 bis 13 Tagen höchstens "Tendenz"

/** Kritischer |rho| (Fisher-z-Näherung für Spearman) bei z = 1,96 (5 %) bzw. 2,576 (1 %) */
export const krit = (n, z) => Math.tanh((z * 1.03) / Math.sqrt(n - 4));

/**
 * Paare strikt über das Kalenderdatum bilden (Lücken beachten), beide Reihen entdriften, Spearman auf den Resten.
 * -> { n, rho, stufe: 'zuwenig' | 'keins' | 'tendenz' | 'auffaellig', punkte: [{datum, x, y}] } (Rohwerte, y ggf. Differenz)
 */
export function zusammenhang(paar, tage = []) {
  const gx = groesse(paar.x), gy = groesse(paar.y);
  const map = new Map(tage.map((t) => [t.datum, t]));
  const start = tage.length ? tage[0].datum : null;
  const punkte = [], idx = [];
  for (const t of tage) {
    const x = gx.holen(t);
    if (x == null) continue;
    const t2 = map.get(addTage(t.datum, paar.versatz || 0));
    if (!t2) continue;
    let y = gy.holen(t2);
    if (y == null) continue;
    if (paar.yDiff) {
      const y0 = gy.holen(t);
      if (y0 == null) continue;
      y -= y0;
    }
    punkte.push({ datum: t.datum, x, y });
    idx.push(tageZwischen(start, t.datum));
  }
  const n = punkte.length;
  if (n < MIN_TAGE) return { n, rho: n >= 3 ? spearman(entdrifte(punkte.map((p) => p.x), idx), entdrifte(punkte.map((p) => p.y), idx)) : null, stufe: 'zuwenig', punkte };
  const rho = spearman(entdrifte(punkte.map((p) => p.x), idx), entdrifte(punkte.map((p) => p.y), idx));
  let stufe = 'keins';
  if (rho != null) {
    const a = Math.abs(rho);
    if (a >= krit(n, 2.576)) stufe = 'auffaellig';
    else if (a >= krit(n, 1.96)) stufe = 'tendenz';
    if (stufe === 'auffaellig' && n <= TENDENZ_MAX_N) stufe = 'tendenz';
  }
  return { n, rho, stufe, punkte };
}

/** Alltagsnaher, nie kausaler Befund; keine p-Werte, kein rho */
export function befundText(paar, erg) {
  if (!erg || erg.stufe === 'zuwenig') return `Noch zu wenige Tage (${erg ? erg.n : 0} von ${MIN_TAGE}).`;
  if (erg.stufe === 'keins' || erg.rho == null) return 'Kein klares Muster in deinen Daten.';
  return erg.rho > 0 ? paar.positiv : paar.negativ;
}

export const ETIKETT = { auffaellig: 'deutlich', tendenz: 'Tendenz' };
