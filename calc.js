// calc.js – alle Berechnungen von Kur-Coach. Reine Funktionen, keine DOM-/DB-Zugriffe.
// Tests: tests.html

export const MET = {
  gehen: 3.5, nordic_walking: 5.0, rad_indoor: 6.8, rad_outdoor: 6.8, rad_intensiv: 8.5,
  schwimmen: 6.0, aquagym: 4.0, kraft: 5.0, tabata: 8.0, hiit: 8.0, kurs: 6.5, zumba: 6.5,
  yoga: 2.5, sauna: 0, sonstiges: 3.0,
};

// ---------------------------------------------------------------- Hilfen
export const runde = (x, stellen = 0) => {
  if (x == null || !isFinite(x)) return null;
  const f = 10 ** stellen;
  return Math.round(x * f) / f;
};

/** "87,9" | "1.234,5" | 87.9 | "" -> Zahl oder null */
export function zahl(v) {
  if (v == null) return null;
  if (typeof v === 'number') return isFinite(v) ? v : null;
  let s = String(v).trim().replace(/[^0-9,.\-]/g, '');
  if (s.includes(',') && s.includes('.')) s = s.replace(/\./g, '');
  s = s.replace(',', '.');
  if (s === '' || s === '-' || s === '.') return null;
  const n = Number(s);
  return isFinite(n) ? n : null;
}

/** Lokales Datum als YYYY-MM-DD (nicht UTC!) */
export function isoDatum(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function tageZwischen(vonIso, bisIso) {
  const a = Date.UTC(...vonIso.split('-').map((x, i) => (i === 1 ? x - 1 : +x)));
  const b = Date.UTC(...bisIso.split('-').map((x, i) => (i === 1 ? x - 1 : +x)));
  return Math.round((b - a) / 86400000);
}

export function addTage(iso, n) {
  const [y, m, d] = iso.split('-').map(Number);
  return isoDatum(new Date(y, m - 1, d + n));
}

/** Kurtag 1..kurTage; vor Beginn negativ/0 -> {tag, status:'vorher'|'laeuft'|'vorbei'} */
export function kurTag(kurStart, datum, kurTage = 21) {
  if (!kurStart) return { tag: null, status: 'unbekannt', von: kurTage };
  const tag = tageZwischen(kurStart, datum) + 1;
  const status = tag < 1 ? 'vorher' : tag > kurTage ? 'vorbei' : 'laeuft';
  return { tag, status, von: kurTage };
}

export function alter(geburtsjahr, datum = isoDatum()) {
  if (!geburtsjahr) return null;
  return Number(datum.slice(0, 4)) - geburtsjahr;   // Jahresgenauigkeit reicht für den Grundumsatz
}

// ---------------------------------------------------------------- Umsatz
/** Mifflin-St Jeor. geschlecht 'm' | 'w' */
export function bmrMifflin({ geschlecht, gewicht, groesse_cm, alter }) {
  if (!gewicht || !groesse_cm || alter == null) return null;
  const s = geschlecht === 'w' ? -161 : 5;
  return 10 * gewicht + 6.25 * groesse_cm - 5 * alter + s;
}

/** Katch-McArdle: 370 + 21,6 × fettfreie Masse (kg) */
export function bmrKatch(fettfreieMasse) {
  if (!fettfreieMasse) return null;
  return 370 + 21.6 * fettfreieMasse;
}

/** Fettfreie Masse aus Messung (fettmasse oder kfa) */
export function fettfreieMasse({ gewicht, fettmasse, kfa }) {
  if (!gewicht) return null;
  if (fettmasse != null) return gewicht - fettmasse;
  if (kfa != null) return gewicht * (1 - kfa / 100);
  return null;
}

/**
 * Fettfreie Masse als Median der Messungen der letzten 7 Tage (datum-6 ... datum), weil der KFA der Waage
 * (BIA) durch Moorbad/Sauna/Flüssigkeit schwankt. Nur Zeilen mit Gewicht und (Fettmasse oder KFA).
 * Ohne Messung im Fenster: Fallback auf die FFM der übergebenen letzten Messung (oder null).
 */
export function fettfreieMasseMedian(messungen = [], datum = isoDatum(), fallbackMessung = null) {
  const von = addTage(datum, -6);
  const werte = (messungen || [])
    .filter((m) => m && !m.geloescht && m.gewicht != null && m.datum && m.datum >= von && m.datum <= datum)
    .map((m) => fettfreieMasse(m));
  const med = median(werte);
  if (med != null) return med;
  return fallbackMessung ? fettfreieMasse(fallbackMessung) : null;
}

/**
 * Grundumsatz: Mifflin, bei bekannter Fettmasse Mittelwert aus Mifflin und Katch.
 * Optional `messungen` (alle Messungen): Katch nutzt dann den Median der FFM der letzten 7 Tage.
 */
export function grundumsatz(profil, messung, datum = isoDatum(), messungen = null) {
  const gewicht = messung?.gewicht;
  const mifflin = bmrMifflin({
    geschlecht: profil?.geschlecht, gewicht, groesse_cm: profil?.groesse_cm,
    alter: alter(profil?.geburtsjahr, datum),
  });
  const ffm = messungen ? fettfreieMasseMedian(messungen, datum, messung) : (messung ? fettfreieMasse(messung) : null);
  const katch = ffm ? bmrKatch(ffm) : null;
  const wert = mifflin != null && katch != null ? (mifflin + katch) / 2 : mifflin ?? katch;
  return { mifflin: runde(mifflin), katch: runde(katch), wert: runde(wert) };
}


// ---------------------------------------------------------------- Trainingsdauer (Anzeige/Berechnung, ohne Datenumschreiben)
export const MAX_LAUF_MIN = 120;

function trainingStartMs(t) {
  if (t?.start && String(t.start).includes('T')) { const x = Date.parse(t.start); if (!isNaN(x)) return x; }
  const [y, m, d] = String(t?.datum || '1970-01-01').split('-').map(Number);
  const hm = /^(\d\d):(\d\d)/.exec(t?.start || '');
  return new Date(y, m - 1, d, hm ? +hm[1] : 0, hm ? +hm[2] : 0).getTime();
}
const istAppKraft = (t) => t?.art === 'kraft' && (t.quelle || 'app') === 'app';

/** App-Krafttraining von einem früheren Tag ohne Ende und ohne Dauer = nicht beendet */
export function trainingNichtBeendet(t, jetzt = new Date()) {
  return !!t && istAppKraft(t) && !t.ende && t.minuten == null && !!t.datum && t.datum < isoDatum(jetzt);
}

/**
 * Dauer in Minuten für Anzeige und Summen. Laufende Einheit (heute, ohne Ende): Zeit seit Start, max. 120.
 * Nicht beendete Einheit von gestern/älter: null. Zu spät beendete App-Krafteinheiten (Ende am selben oder nächsten Tag): max. 120.
 */
export function trainingMinuten(t, jetzt = new Date()) {
  if (!t) return null;
  if (t.minuten != null || t.ende) {
    let m = t.minuten ?? Math.max(1, Math.round((Date.parse(t.ende) - trainingStartMs(t)) / 60000));
    if (istAppKraft(t) && m > MAX_LAUF_MIN) m = MAX_LAUF_MIN;
    return m;
  }
  if (!istAppKraft(t)) return null;
  if (trainingNichtBeendet(t, jetzt)) return null;
  return Math.min(MAX_LAUF_MIN, Math.max(0, Math.round((jetzt.getTime() - trainingStartMs(t)) / 60000)));
}

/** Summe der Trainingsminuten eines Tages */
export const trainingsSumme = (trainings = [], jetzt = new Date()) => trainings.reduce((s, t) => s + (trainingMinuten(t, jetzt) || 0), 0);

/** kcal einer Trainingseinheit nach MET (nur Mehrverbrauch über Ruhe: MET − 1) */
export function trainingKcal(art, minuten, gewicht) {
  const met = MET[art] ?? MET.sonstiges;
  if (!met || !minuten || !gewicht) return 0;
  return Math.max(0, (met - 1) * gewicht * (minuten / 60));
}

/** Schritte -> kcal. 0,04 kcal pro Schritt bei 70 kg, linear aufs Körpergewicht normiert. */
export function schritteKcal(schritte, gewicht) {
  if (!schritte || !gewicht) return 0;
  return schritte * 0.04 * (gewicht / 70);
}

/**
 * Gesamtumsatz.
 * Mit Watch (aktiveKcal != null): Umsatz = BMR + aktive × FAKTOR_AKTIV + TEF (ersetzt die Schätzung, nie doppelt).
 *   TEF (Verdauung, ~8 % der Energieaufnahme) wird bei Energiegleichgewicht (Aufnahme = Umsatz) gerechnet:
 *   U = B + A' + 0,08·U  =>  U = (B + A') / 0,92,  TEF = 0,08/0,92 · (B + A'). Kein Zirkelschluss mit dem
 *   Kalorienziel; bei einem Defizit von 250 kcal wäre der echte TEF nur ~20 kcal kleiner (vernachlässigt).
 * Ohne Watch: BMR × 1,35 + Schritte + Trainings (MET). Der Faktor 1,35 enthält den TEF bereits -> dort KEIN TEF addieren.
 * Rückgabe: wert (kompatibel), quelle, bmr, aktiv (= aktive × Faktor), tef; im Schätzzweig aktiv/tef = null.
 */
export function gesamtumsatz({ bmr, aktiveKcal = null, schritte = 0, gewicht, trainings = [] }) {
  if (!bmr) return { wert: null, quelle: 'fehlt', bmr: null, aktiv: null, tef: null };
  // Plausibilität: > 3.500 aktive kcal/Tag ist ein Messfehler (z. B. doppelt summiert) -> Schätzung verwenden
  if (aktiveKcal != null && aktiveKcal > 0 && aktiveKcal <= 3500) {
    const aktiv = aktiveKcal * EVIDENZ.faktorAktiv;
    const basis = bmr + aktiv;
    const tef = basis * EVIDENZ.tefAnteil / (1 - EVIDENZ.tefAnteil);
    return { wert: runde(basis + tef), quelle: 'watch', bmr: runde(bmr), aktiv: runde(aktiv), tef: runde(tef) };
  }
  const tr = trainings.reduce((s, t) => s + trainingKcal(t.art, trainingMinuten(t), gewicht), 0);
  return { wert: runde(bmr * 1.35 + schritteKcal(schritte, gewicht) + tr), quelle: 'schaetzung', bmr: runde(bmr), aktiv: null, tef: null };
}

/**
 * Vergleich mit Apples „Ruheenergie“ (nur Info, fließt NICHT in den Umsatz ein: Apples Methode ist nicht
 * veröffentlicht/validiert). Median der letzten bis zu 7 VOLLEN Tage (nur Tage vor heute, Werte 800–4000).
 * ruheListe: [{ datum, ruhe_kcal }]. Hinweis bei |Abweichung| > 15 %.
 */
export function ruheCheck(bmr, ruheListe = [], heute = isoDatum()) {
  const tage = (ruheListe || [])
    .filter((x) => x && x.datum && x.datum < heute && x.ruhe_kcal != null)
    .map((x) => ({ datum: x.datum, v: Number(x.ruhe_kcal) }))
    .filter((x) => isFinite(x.v) && x.v >= 800 && x.v <= 4000)
    .sort((a, b) => b.datum.localeCompare(a.datum))
    .slice(0, 7);
  const med = median(tage.map((x) => x.v));
  if (med == null) return { apple_median: null, abweichung_prozent: null, hinweis: null, tage: 0 };
  const abw = bmr ? runde(((med - bmr) / bmr) * 100, 1) : null;
  const hinweis = abw != null && Math.abs(abw) > 15
    ? `Apple-Ruheenergie liegt ${Math.abs(abw)} % ${abw > 0 ? 'über' : 'unter'} dem berechneten Grundumsatz. Nur Info: Apples Methode ist nicht veröffentlicht, die App rechnet weiter mit dem Grundumsatz.`
    : null;
  return { apple_median: runde(med), abweichung_prozent: abw, hinweis, tage: tage.length };
}

/** Tagesziel kcal = Umsatz − Defizit (15–30 %), nie unter Grundumsatz */
export function kcalZiel(umsatz, bmr, defizitProzent = 25) {
  if (!umsatz) return null;
  const d = Math.min(30, Math.max(15, defizitProzent ?? 25)) / 100;
  return runde(Math.max(bmr ?? 0, umsatz * (1 - d)));
}

/** Makros: Protein g/kg (1,8–2,4), Fett ≥ 0,7 g/kg, Rest KH */
export function makros(kcal, gewicht, proteinGkg = 2.0) {
  if (!kcal || !gewicht) return null;
  const pk = Math.min(2.4, Math.max(1.8, proteinGkg ?? 2.0));
  const protein = runde(gewicht * pk);
  const fett = runde(gewicht * 0.7);
  const kh = Math.max(0, runde((kcal - protein * 4 - fett * 9) / 4));
  return { protein, fett, kh };
}

/** Schritteziel: Basis, an Tagen mit wenig Training (< 45 min geplant/geloggt) 20.000 */
export function schritteZiel(basis = 15000, trainingsMinuten = 0) {
  return trainingsMinuten < 45 ? Math.max(basis, 20000) : basis;
}

// ---------------------------------------------------------------- Evidenzbasierte Ziele
// Werte und Quellen: docs/evidenz.md. Der Nutzer setzt keine Ziele selbst.
export const EVIDENZ = {
  abnahmeProzentWoche: 0.8,     // 0,5–1,0 %/Woche erhält Magermasse (Helms 2014; Garthe 2011)
  maxDefizitAnteil: 0.30,       // nie mehr als 30 % unter Umsatz
  proteinGproKgFFM: 2.6,        // 2,3–3,1 g/kg FFM im Defizit + Kraft (Helms 2014; ISSN Jäger 2017)
  proteinGproKgOhneFFM: 2.0,    // Fallback ohne Körperfett-Messung
  proteinGrenzenGkg: [1.6, 2.4],
  proteinProMahlzeitGkg: 0.4,   // 4 Mahlzeiten à 0,4 g/kg (Schoenfeld & Aragon 2018)
  proteinVorSchlafG: [30, 40],  // Trommelen/Snijders, Kasein-reich (Magerquark/Skyr)
  fettMinGkg: 0.7, fettMinAnteil: 0.20,
  kcalProKgFett: 7700,
  kreatinG: 5,                  // 3–5 g/Tag Monohydrat, Zeitpunkt egal (ISSN Kreider 2017)
  maxUeberschussAnteil: 0.10,   // Lean Bulk: max. +10 % über Umsatz (Iraki 2019)
  faktorAktiv: 0.8,             // Anteil der Watch-Aktivenergie, der zählt. Heuristik, keine Quelle (Watch überschätzt Ausdauer tendenziell; Germini 2022: MAPE > 30 %)
  tefAnteil: 0.08,              // Thermischer Effekt der Nahrung ~8–10 % der Aufnahme (Westerterp 2004); konservativ 8 %
};

// Ziel-Modi. rate = Gewichtsänderung in % Körpergewicht pro Woche (positiv = Abnahme).
export const ZIEL_MODI = {
  fettabbau:     { name: 'Fettabbau', rate: 0.8, proteinGproKgFFM: 2.6, schritte: [15000, 20000] },
  rekomposition: { name: 'Rekomposition', rate: 0.25, proteinGproKgFFM: 2.6, schritte: [10000, 12000] },
  aufbau:        { name: 'Aufbau', rate: -0.25, proteinGproKgFFM: 2.2, schritte: [8000, 10000] },
  // Zusatzmodi für weitere Nutzer (Standard bleibt Rekomposition): moderates Defizit ca. 20 % bzw. Erhaltung
  abnehmen:      { name: 'Abnehmen (moderat)', rate: 0.5, proteinGproKgFFM: 2.6, schritte: [10000, 12000] },
  fitness:       { name: 'Fitness (Gewicht halten)', rate: 0, proteinGproKgFFM: 2.0, schritte: [8000, 10000] },
};
export const STANDARD_MODUS = 'rekomposition';
export const modus = (profil) => ZIEL_MODI[profil?.einstellungen?.ziel_modus] ? profil.einstellungen.ziel_modus : STANDARD_MODUS;

/** Protein-Tagesziel in g: über fettfreie Masse, sonst Körpergewicht; begrenzt auf 1,6–2,4 g/kg */
export function proteinZiel(messung, faktorFFM = EVIDENZ.proteinGproKgFFM) {
  const g = messung?.gewicht;
  if (!g) return null;
  const ffm = fettfreieMasse(messung);
  const roh = ffm ? ffm * faktorFFM : g * EVIDENZ.proteinGproKgOhneFFM;
  const [lo, hi] = EVIDENZ.proteinGrenzenGkg;
  return runde(Math.min(hi * g, Math.max(lo * g, roh)));
}

/** Defizit in kcal/Tag aus Zielrate (% Körpergewicht pro Woche). readiness 'rot' -> halbe Rate */
export function defizitKcal(gewicht, readiness = null, rate = EVIDENZ.abnahmeProzentWoche) {
  if (!gewicht) return null;
  const r = readiness === 'rot' ? rate / 2 : rate;
  return runde((gewicht * (r / 100) * EVIDENZ.kcalProKgFett) / 7);
}

/**
 * kcal-Ziel = Umsatz − Defizit. Defizit max. 30 % des Umsatzes, nie unter Grundumsatz.
 * Negative Rate (Aufbau) = Überschuss, max. +10 % des Umsatzes.
 */
export function kcalZielEvidenz(umsatz, bmr, gewicht, readiness = null, rate = EVIDENZ.abnahmeProzentWoche) {
  if (!umsatz) return null;
  const roh = defizitKcal(gewicht, readiness, rate) ?? 0;
  const d = roh >= 0
    ? Math.min(roh, umsatz * EVIDENZ.maxDefizitAnteil)
    : Math.max(roh, -umsatz * EVIDENZ.maxUeberschussAnteil);
  return runde(Math.max(bmr ?? 0, umsatz - d));
}

/** Makros nach Evidenz: Protein fest, Fett ≥ 0,7 g/kg und ≥ 20 % kcal, Rest KH */
export function makrosEvidenz(kcal, messung, faktorFFM = EVIDENZ.proteinGproKgFFM) {
  const gewicht = messung?.gewicht;
  if (!kcal || !gewicht) return null;
  const protein = proteinZiel(messung, faktorFFM);
  const fett = runde(Math.max(gewicht * EVIDENZ.fettMinGkg, (kcal * EVIDENZ.fettMinAnteil) / 9));
  const kh = Math.max(0, runde((kcal - protein * 4 - fett * 9) / 4));
  return { protein, fett, kh };
}

/** Protein-Verteilung: Portionen über den Tag (für Checklisten/Plan) */
export function proteinPlan(messung, profil = null) {
  const ziel = proteinZiel(messung, ZIEL_MODI[modus(profil)].proteinGproKgFFM);
  if (!ziel) return null;
  // 4 gleiche Portionen (Richtwert ≥ 0,4 g/kg) + Portion vor dem Schlafen; Summe = Tagesziel
  const schlaf = EVIDENZ.proteinVorSchlafG[1];
  const portion = runde((ziel - schlaf) / 4);
  return {
    ziel, portion, richtwert: runde(messung.gewicht * EVIDENZ.proteinProMahlzeitGkg),
    mahlzeiten: [
      { slot: 'fruehstueck', g: portion }, { slot: 'mittag', g: portion }, { slot: 'nachmittag', g: portion },
      { slot: 'abend', g: ziel - schlaf - 3 * portion }, { slot: 'spaetabend', g: schlaf },
    ],
  };
}

/** Ein kompletter Tagesziel-Block (für Heute-Screen und KURKONTEXT) – evidenzbasiert */
export function tagesziele({ profil, messung, tag = {}, trainings = [], datum = isoDatum(), readiness = null, messungen = null }) {
  const gu = grundumsatz(profil, messung, datum, messungen);
  const gewicht = messung?.gewicht ?? null;
  const um = gesamtumsatz({
    bmr: gu.wert, aktiveKcal: tag.aktive_kcal ?? null, schritte: tag.schritte ?? 0, gewicht, trainings,
  });
  const m = modus(profil), M = ZIEL_MODI[m];
  const kcal = kcalZielEvidenz(um.wert, gu.wert, gewicht, readiness, M.rate);
  const trMin = trainingsSumme(trainings);
  return {
    modus: m, rate: M.rate,
    grundumsatz: gu, umsatz: um, kcal,
    defizit: um.wert && kcal ? runde(um.wert - kcal) : null,   // negativ = Überschuss
    makros: makrosEvidenz(kcal, messung, M.proteinGproKgFFM),
    schritte: trMin < 45 ? M.schritte[1] : M.schritte[0],
  };
}

/** Summen aus Mahlzeiten */
export function summeMahlzeiten(mahlzeiten = []) {
  return mahlzeiten.filter((m) => !m.geloescht).reduce(
    (s, m) => ({
      kcal: s.kcal + (zahl(m.kcal) || 0), protein: s.protein + (zahl(m.protein) || 0),
      kh: s.kh + (zahl(m.kh) || 0), fett: s.fett + (zahl(m.fett) || 0),
    }),
    { kcal: 0, protein: 0, kh: 0, fett: 0 },
  );
}

/** Warnung: an den letzten 2 Tagen jeweils > 1.000 kcal unter Ziel. tage: [{kcalIst, kcalZiel}] (älteste zuerst) */
export function warnungZuWenig(tage = []) {
  const l = tage.slice(-2);
  return l.length === 2 && l.every((t) => t.kcalZiel && t.kcalIst != null && t.kcalZiel - t.kcalIst > 1000);
}

// ---------------------------------------------------------------- Checklisten / Slots
export const SLOTS = ['morgen', 'fruehstueck', 'vormittag', 'mittag', 'nachmittag', 'abend', 'spaetabend', 'abschluss'];
export const SLOT_NAMEN = {
  morgen: 'Morgen', fruehstueck: 'Frühstück', vormittag: 'Vormittag', mittag: 'Mittag',
  nachmittag: 'Nachmittag', abend: 'Abend', spaetabend: 'Später Abend', abschluss: 'Tagesabschluss',
};
// Startzeiten (Minuten seit 0 Uhr); entsprechen den Automationen in docs/iphone-automationen.md
export const SLOT_START = {
  morgen: 0, fruehstueck: 450, vormittag: 630, mittag: 720, nachmittag: 900,
  abend: 1080, spaetabend: 1230, abschluss: 1290,
};

export function slotNachUhrzeit(d = new Date(), starts = SLOT_START) {
  const min = d.getHours() * 60 + d.getMinutes();
  let slot = 'morgen';
  for (const s of SLOTS) if (min >= (starts[s] ?? SLOT_START[s])) slot = s;
  if (min < 240) slot = 'abschluss';           // 0–4 Uhr gehört noch zum Vortag
  return slot;
}

export function istSlot(s) { return SLOTS.includes(s); }

export const zeitZuMin = (t) => {
  if (!t) return null;
  const [h, m] = String(t).split(':').map(Number);
  return h * 60 + (m || 0);
};

/**
 * Anteil des Tagesziels, der bis jetzt erreicht sein sollte (07:00 -> 0, 21:00 -> 1).
 */
export function tagesAnteil(d = new Date()) {
  const min = d.getHours() * 60 + d.getMinutes();
  return Math.min(1, Math.max(0, (min - 420) / (840)));
}

/**
 * Bedingung eines Checklistenpunkts. Unbekannte Bedingungen -> true (lieber zeigen als verstecken).
 * ctx: { schritte, proteinIst, proteinZiel, termine:[{start,titel,kategorie}], jetzt:Date, aerztlicheSperre:[...] }
 */
export function bedingungErfuellt(wenn, ctx = {}) {
  if (!wenn) return true;
  const w = String(wenn).trim();
  let m = w.match(/^steps\s*(<|<=|>|>=)\s*(\d+)$/);
  if (m) {
    const s = ctx.schritte ?? 0, n = Number(m[2]);
    return { '<': s < n, '<=': s <= n, '>': s > n, '>=': s >= n }[m[1]];
  }
  // "steps<ziel" bzw. "steps<ziel*0.5": relativ zum Schritteziel des Tages (aus tagesziele)
  m = w.match(/^steps\s*(<|>=)\s*ziel(?:\s*\*\s*([\d.]+))?$/);
  if (m) {
    if (!ctx.schritteZiel) return true;
    const n = ctx.schritteZiel * (m[2] ? Number(m[2]) : 1), s = ctx.schritte ?? 0;
    return m[1] === '<' ? s < n : s >= n;
  }
  m = w.match(/^kein_termin_vor_(\d{1,2}):(\d{2})$/);
  if (m) {
    const grenze = Number(m[1]) * 60 + Number(m[2]);
    return !(ctx.termine || []).some((t) => !t.geloescht && zeitZuMin(t.start) != null && zeitZuMin(t.start) < grenze);
  }
  if (w === 'protein_unter_plan') {
    if (!ctx.proteinZiel) return true;
    return (ctx.proteinIst ?? 0) < ctx.proteinZiel * tagesAnteil(ctx.jetzt ?? new Date());
  }
  if (w === 'keine_aerztliche_sperre') {
    return !(ctx.aerztlicheSperre || []).includes('sauna');
  }
  return true;
}

/** Termine der nächsten `stunden` h ab jetzt als zusätzliche Checklistenpunkte */
export function terminPunkte(termine = [], jetzt = new Date(), stunden = 3) {
  const now = jetzt.getHours() * 60 + jetzt.getMinutes();
  return termine
    .filter((t) => !t.geloescht && t.start)
    .filter((t) => { const s = zeitZuMin(t.start); return s >= now - 15 && s <= now + stunden * 60; })
    .sort((a, b) => zeitZuMin(a.start) - zeitZuMin(b.start))
    .map((t) => ({ id: `termin_${t.id}`, text: `${t.start.slice(0, 5)} ${t.titel}${t.ort ? ' – ' + t.ort : ''}`, termin: true }));
}

/** Streak: Anzahl aufeinanderfolgender Tage (bis einschließlich heute/gestern) mit erfuellt(tag) */
export function streak(tageNeuesteZuerst = [], erfuellt) {
  let n = 0;
  for (const t of tageNeuesteZuerst) { if (erfuellt(t)) n++; else break; }
  return n;
}

// ---------------------------------------------------------------- Readiness (docs/apple-watch.md)
const mittel = (a) => (a.length ? a.reduce((s, x) => s + x, 0) / a.length : null);

/**
 * Readiness-Ampel. heute: tageswerte von heute; vorher: tageswerte der Vortage (beliebige Reihenfolge,
 * es zählen die letzten 7 mit Wert). Punkte (Abzüge):
 *  HRV < 90 % des 7-Tage-Schnitts −1, < 80 % −2 | Ruhepuls ≥ +3 −1, ≥ +5 −2 | Schlaf < 7 h −1, < 6 h −2 |
 *  Energie (1–5) ≤ 2 −1. Summe 0/−1 grün, −2/−3 gelb, ≤ −4 rot.
 * Weniger als 3 Vortage mit HRV oder Ruhepuls -> 'kalibrierung' (Schlaf/Energie trotzdem als Gründe).
 * -> { ampel: 'gruen'|'gelb'|'rot'|'kalibrierung'|null, punkte, gruende[] }
 */
export function readiness(heute = {}, vorher = []) {
  const v = [...vorher].filter((t) => t && !t.geloescht).sort((a, b) => String(b.datum).localeCompare(String(a.datum)));
  const hrvBasis = v.map((t) => zahl(t.hrv_ms)).filter((x) => x != null).slice(0, 7);
  const rpBasis = v.map((t) => zahl(t.ruhepuls)).filter((x) => x != null).slice(0, 7);
  let punkte = 0; const gruende = [];
  const hrv = zahl(heute.hrv_ms), rp = zahl(heute.ruhepuls), schlaf = zahl(heute.schlaf_min), en = zahl(heute.energie_1_5);
  const kalibriert = hrvBasis.length >= 3 || rpBasis.length >= 3;

  if (hrv != null && hrvBasis.length >= 3) {
    const r = hrv / mittel(hrvBasis);
    if (r < 0.8) { punkte -= 2; gruende.push(`HRV deutlich unter Schnitt (${runde(hrv)} ms)`); }
    else if (r < 0.9) { punkte -= 1; gruende.push(`HRV unter Schnitt (${runde(hrv)} ms)`); }
  }
  if (rp != null && rpBasis.length >= 3) {
    const d = rp - mittel(rpBasis);
    if (d >= 5) { punkte -= 2; gruende.push(`Ruhepuls +${runde(d)} über Schnitt`); }
    else if (d >= 3) { punkte -= 1; gruende.push(`Ruhepuls +${runde(d)} über Schnitt`); }
  }
  if (schlaf != null) {
    if (schlaf < 360) { punkte -= 2; gruende.push(`Kurzer Schlaf (${runde(schlaf / 60, 1)} h)`); }
    else if (schlaf < 420) { punkte -= 1; gruende.push(`Etwas wenig Schlaf (${runde(schlaf / 60, 1)} h)`); }
  }
  if (en != null && en <= 2) { punkte -= 1; gruende.push('Energie niedrig'); }

  if (hrv == null && rp == null && schlaf == null && en == null) return { ampel: null, punkte: 0, gruende };
  if (!kalibriert) return { ampel: 'kalibrierung', punkte, gruende };
  return { ampel: punkte <= -4 ? 'rot' : punkte <= -2 ? 'gelb' : 'gruen', punkte, gruende };
}

export const READINESS_TEXT = {
  gruen: 'Plan wie vorgesehen – harte Einheit okay.',
  gelb: 'Krafttraining ja, aber kein HIIT/Tabata; dafür mehr lockeres Gehen.',
  rot: 'Lockerer Tag: Gehen, Yoga, Aqua. Krafttraining nur mit 1 Satz weniger, Defizit halbiert.',
  kalibrierung: 'Kalibrierung: Für Vergleichswerte braucht es noch ein paar Tage Watch-Daten.',
};

// ---------------------------------------------------------------- Gym: Progression
/** Epley */
export function e1rm(gewicht, wdh) {
  if (!gewicht || !wdh) return null;
  return runde(gewicht * (1 + wdh / 30), 1);
}

/** Auf Schrittweite des Geräts runden (Standard: abrunden) */
export function aufSchritt(gewicht, schritt = 2.5, modus = 'ab') {
  if (gewicht == null) return null;
  const s = schritt || 2.5;
  const f = modus === 'auf' ? Math.ceil : modus === 'nah' ? Math.round : Math.floor;
  return runde(f(gewicht / s + 1e-9) * s, 2);
}

/** Aufwärm-Schemata je Modus: [Anteil vom Arbeitsgewicht, Wdh.] (Ribeiro 2020, docs/gym-logger.md) */
export const AUFWAERM_MODI = {
  'grund-erst': [[0.5, 8], [0.7, 4], [0.85, 2]],
  'grund-folge': [[0.65, 5]],
  'iso-erst': [[0.5, 10], [0.75, 4]],
  'iso-folge': [[0.55, 8]],
};

/**
 * Aufwärmsätze nach Übungstyp. modus: 'grund-erst' | 'grund-folge' | 'iso-erst' | 'iso-folge'
 * (true -> 'grund-folge', false/undefined -> 'grund-erst').
 * -> [{typ:'aufwaermen', gewicht, wdh, prozent}]
 */
export function aufwaermsaetze(arbeitsgewicht, schritt = 2.5, modus = 'grund-erst') {
  if (!arbeitsgewicht || arbeitsgewicht <= 0) return [];
  if (modus === true) modus = 'grund-folge';
  const plan = AUFWAERM_MODI[modus] || AUFWAERM_MODI['grund-erst'];
  const out = [];
  for (const [p, wdh] of plan) {
    const g = aufSchritt(arbeitsgewicht * p, schritt, 'nah');
    if (g <= 0 || g >= arbeitsgewicht) continue;
    if (out.length && out[out.length - 1].gewicht === g) continue;
    out.push({ typ: 'aufwaermen', gewicht: g, wdh, prozent: Math.round(p * 100) });
  }
  return out;
}

/** Pausentimer in Sekunden */
export function pausenDauer(satzTyp, uebungTyp = 'grund') {
  if (satzTyp === 'aufwaermen') return 60;
  return uebungTyp === 'isolation' ? 90 : 150;
}

/** Arbeitssätze einer Einheit zusammenfassen */
export function einheitZusammenfassung(saetze = []) {
  const arbeit = saetze.filter((s) => !s.geloescht && s.typ === 'arbeit' && s.gewicht != null && s.wdh != null);
  if (!arbeit.length) return null;
  const topGewicht = Math.max(...arbeit.map((s) => s.gewicht));
  const top = arbeit.filter((s) => s.gewicht === topGewicht);
  return {
    topGewicht, saetze: top, anzahl: top.length,
    gesamtWdh: top.reduce((s, x) => s + x.wdh, 0),
    volumen: arbeit.reduce((s, x) => s + x.gewicht * x.wdh, 0),
    bestE1rm: Math.max(...arbeit.map((s) => e1rm(s.gewicht, s.wdh))),
  };
}

/**
 * Double Progression (docs/gym-logger.md).
 * uebung: { schrittweite_kg, wdh_min, wdh_max }
 * einheiten: Array von Satz-Arrays, NEUESTE ZUERST (nur diese Übung).
 * readiness: 'gruen' | 'gelb' | 'rot' | 'kalibrierung' | null
 * -> { gewicht, wdhMin, wdhMax, wdhZiel:[pro Satz], saetze, grund, hinweis }
 */
export function vorschlag(uebung = {}, einheiten = [], readiness = null) {
  const schritt = zahl(uebung.schrittweite_kg) || 2.5;
  const wmin = uebung.wdh_min ?? 8, wmax = uebung.wdh_max ?? 12;
  const zus = einheiten.map(einheitZusammenfassung).filter(Boolean);
  const basis = { wdhMin: wmin, wdhMax: wmax, hinweis: null };

  if (!zus.length) {
    return { ...basis, gewicht: null, saetze: 3, wdhZiel: [wmin, wmin, wmin],
      grund: `Erstes Mal: Gewicht wählen, mit dem ${wmin}–${wmax} saubere Wdh. gehen.` };
  }
  const l = zus[0];
  const saetzeAnzahl = Math.max(2, l.anzahl);
  let gewicht = l.topGewicht, wdhZiel, grund, hinweis = null, saetze = saetzeAnzahl;

  const alleOben = l.saetze.every((s) => s.wdh >= wmax && (s.rir == null || s.rir >= 1));
  // Rückgang: 2 Einheiten in Folge weniger Gesamt-Wdh bei gleichem Gewicht
  const rueckgang = zus.length >= 3
    && zus[0].topGewicht === zus[1].topGewicht && zus[1].topGewicht === zus[2].topGewicht
    && zus[0].gesamtWdh < zus[1].gesamtWdh && zus[1].gesamtWdh < zus[2].gesamtWdh;

  if (rueckgang) {
    gewicht = aufSchritt(l.topGewicht * 0.95, schritt, 'ab');
    if (gewicht >= l.topGewicht) gewicht = l.topGewicht - schritt;
    wdhZiel = Array(saetze).fill(wmin);
    grund = '2× in Folge weniger Wdh. → 1 Einheit −5 %.';
    hinweis = 'Erholung prüfen (Schlaf, HRV). Im Defizit ist Halten okay.';
  } else if (alleOben) {
    gewicht = runde(l.topGewicht + schritt, 2);
    wdhZiel = Array(saetze).fill(wmin);
    grund = `Alle Sätze ≥ ${wmax} Wdh. → +${String(schritt).replace('.', ',')} kg`;
  } else {
    const wdh = l.saetze.map((s) => s.wdh);
    while (wdh.length < saetze) wdh.push(wdh[wdh.length - 1]);
    const schwach = wdh.indexOf(Math.min(...wdh));
    wdhZiel = wdh.map((w, i) => Math.min(wmax, i === schwach ? w + 1 : w));
    grund = `Gleiches Gewicht, +1 Wdh. im schwächsten Satz (${wdh[schwach]} → ${wdh[schwach] + 1})`;
  }

  if (readiness === 'rot') {
    if (gewicht > l.topGewicht) gewicht = l.topGewicht;
    saetze = Math.max(1, saetze - 1);
    wdhZiel = wdhZiel.slice(0, saetze);
    grund = 'Readiness rot: gleiches Gewicht, 1 Satz weniger.';
  }
  return { ...basis, gewicht, saetze, wdhZiel, grund, hinweis };
}

/** "140 kg × 12, 12, 11 (RIR 1)" */
export function letztesMalText(saetze = []) {
  const z = einheitZusammenfassung(saetze);
  if (!z) return null;
  const rirs = z.saetze.map((s) => s.rir).filter((r) => r != null);
  const g = String(z.topGewicht).replace('.', ',');
  return `${g} kg × ${z.saetze.map((s) => s.wdh).join(', ')}${rirs.length ? ` (RIR ${Math.min(...rirs)})` : ''}`;
}

/** Neue Bestwerte einer Einheit gegenüber der Historie: [{uebung_id, e1rm, vorher}] */
export function neueBestwerte(saetzeHeute = [], saetzeHistorie = []) {
  const best = {};
  for (const s of saetzeHistorie) {
    if (s.geloescht || s.typ !== 'arbeit') continue;
    const e = e1rm(s.gewicht, s.wdh);
    if (e && (best[s.uebung_id] ?? 0) < e) best[s.uebung_id] = e;
  }
  const heute = {};
  for (const s of saetzeHeute) {
    if (s.geloescht || s.typ !== 'arbeit') continue;
    const e = e1rm(s.gewicht, s.wdh);
    if (e && (heute[s.uebung_id] ?? 0) < e) heute[s.uebung_id] = e;
  }
  return Object.entries(heute)
    .filter(([id, e]) => e > (best[id] ?? 0))
    .map(([uebung_id, e]) => ({ uebung_id, e1rm: e, vorher: best[uebung_id] ?? null }));
}

// ---------------------------------------------------------------- Messungen (Gewicht vs. Umfang), Wiegen-Vorbelegung
/** Messungen mit Gewicht, älteste zuerst. Zeilen ohne gewicht (z. B. Umfang-Zeilen) werden ignoriert. */
export function messungenAufsteigend(alle = []) {
  return alle.filter((m) => m && !m.geloescht && m.gewicht != null)
    .sort((a, b) => `${a.datum} ${a.zeit || ''}`.localeCompare(`${b.datum} ${b.zeit || ''}`));
}

/** Eine Messung pro Tag (aufsteigend): nüchterne bevorzugt, sonst die früheste des Tages. */
export function messungenProTag(alle = []) {
  const proTag = new Map();
  for (const m of messungenAufsteigend(alle)) {
    const alt = proTag.get(m.datum);
    if (!alt || (alt.bedingung !== 'nuechtern' && m.bedingung === 'nuechtern')) proTag.set(m.datum, m);
  }
  return [...proTag.values()];
}

/** Letzte Messung mit Gewicht */
export function letzteMessung(alle = []) {
  return messungenProTag(alle).at(-1) || null;
}

/** Bedingung fürs Wiegen nach Uhrzeit: vor 10:00 nüchtern, sonst sonstiges */
export function bedingungNachUhrzeit(jetzt = new Date()) {
  return jetzt.getHours() < 10 ? 'nuechtern' : 'sonstiges';
}

export const UMFANG_FELDER = ['schulter', 'brust', 'taille', 'arm'];

/** Umfang-Zeile: id <datum>-umfang, bedingung 'umfang', gewicht null, extra.umfaenge {schulter,brust,taille,arm}; null ohne Wert */
export function umfangZeile(datum, werte = {}, zeit = null, alt = null) {
  const umf = {};
  let any = false;
  for (const k of UMFANG_FELDER) {
    const n = zahl(werte[k]);
    // nicht eingegebene Felder behalten den bisherigen Wert desselben Tages
    const v = n != null ? n : (zahl(alt?.extra?.umfaenge?.[k]) ?? null);
    umf[k] = v;
    if (v != null) any = true;
  }
  if (!any) return null;
  const row = { id: `${datum}-umfang`, datum, bedingung: 'umfang', gewicht: null, quelle: 'manuell', extra: { ...(alt?.extra || {}), umfaenge: umf } };
  if (zeit) row.zeit = zeit;
  return row;
}

/** Neueste Umfang-Zeile (mit mind. einem Wert) oder null */
export function letzteUmfaenge(alle = []) {
  const z = alle.filter((m) => m && !m.geloescht && m.extra?.umfaenge && UMFANG_FELDER.some((k) => zahl(m.extra.umfaenge[k]) != null))
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)));
  const m = z.at(-1);
  if (!m) return null;
  const u = {};
  for (const k of UMFANG_FELDER) u[k] = zahl(m.extra.umfaenge[k]);
  return { datum: m.datum, ...u, verhaeltnis: u.schulter != null && u.taille ? runde(u.schulter / u.taille, 2) : null };
}

// ---------------------------------------------------------------- Schnell-Mahlzeit
/** Nächste freie id <datum>-manuellN (eigener Präfix, damit KURLOG-ids wie <datum>-snack1 nie überschrieben werden) */
export function snackId(datum, vorhandeneIds = []) {
  const set = new Set(vorhandeneIds);
  let n = 1;
  while (set.has(`${datum}-manuell${n}`)) n++;
  return `${datum}-manuell${n}`;
}

/** Letzte n verschiedene Mahlzeiten (Name + kcal + Protein), neueste zuerst; Zeilen ohne Name/kcal übersprungen */
export function mahlzeitVorschlaege(mahlzeiten = [], n = 8) {
  const sortiert = mahlzeiten.filter((m) => m && !m.geloescht && String(m.beschreibung || '').trim() && zahl(m.kcal) != null)
    .sort((a, b) => `${b.datum} ${b.zeit || ''}`.localeCompare(`${a.datum} ${a.zeit || ''}`));
  const gesehen = new Set();
  const out = [];
  for (const m of sortiert) {
    const name = String(m.beschreibung).trim();
    const key = `${name.toLowerCase()}|${zahl(m.kcal)}|${zahl(m.protein) ?? ''}`;
    if (gesehen.has(key)) continue;
    gesehen.add(key);
    out.push({ beschreibung: name, kcal: zahl(m.kcal), protein: zahl(m.protein), kh: zahl(m.kh), fett: zahl(m.fett) });
    if (out.length >= n) break;
  }
  return out;
}

/** Neue manuelle Mahlzeit-Zeile (Felder laut schema.sql, quelle 'manuell'); null bei fehlendem Namen/kcal */
export function mahlzeitZeile({ datum, zeit, name, kcal, protein, kh, fett }, vorhandeneIds = []) {
  const k = zahl(kcal);
  const nm = String(name ?? '').trim();
  if (!nm || k == null || k < 0) return null;
  const row = { id: snackId(datum, vorhandeneIds), datum, zeit, typ: 'snack', beschreibung: nm, kcal: Math.round(k), konfidenz: 'niedrig', extra: { quelle: 'manuell' } };
  for (const [f, v] of [['protein', protein], ['kh', kh], ['fett', fett]]) { const n = zahl(v); if (n != null) row[f] = n; }
  return row;
}

// ---------------------------------------------------------------- Abend-Check-in
export const KATER = ['keiner', 'leicht', 'stark'];

/** Felder fürs Patchen von tageswerte; extra wird mit dem bisherigen extra gemergt. Leere Werte werden weggelassen. */
export function checkinFelder({ stimmung, energie, hunger, muskelkater, gut } = {}, altExtra = null) {
  const f = {};
  const eins = (v) => { const n = zahl(v); return n != null && n >= 1 && n <= 5 ? Math.round(n) : null; };
  if (eins(stimmung) != null) f.stimmung_1_5 = eins(stimmung);
  if (eins(hunger) != null) f.hunger_1_5 = eins(hunger);
  const g = String(gut ?? '').trim();
  if (g) f.notiz = g;
  // Energie abends getrennt von energie_1_5 (Morgenwert, geht in die Readiness ein)
  const ex = {};
  if (eins(energie) != null) ex.energie_abend = eins(energie);
  if (KATER.includes(muskelkater)) ex.muskelkater = muskelkater;
  if (Object.keys(ex).length) f.extra = { ...(altExtra || {}), ...ex };
  return f;
}

// ---------------------------------------------------------------- Tagesstand ("jetzt") für den KURKONTEXT
/** Median einer Zahlenliste (leer -> null) */
export function median(liste = []) {
  const a = liste.filter((x) => typeof x === 'number' && isFinite(x)).sort((x, y) => x - y);
  if (!a.length) return null;
  const m = a.length >> 1;
  return a.length % 2 ? a[m] : (a[m - 1] + a[m]) / 2;
}

/**
 * Persönliche Schrittlänge in Metern: Median distanz_km/schritte der Tage der letzten 7 Tage bis `heute`
 * (nur Tage mit >= 1.000 Schritten, plausibel 0,4–1,2 m). Sonst 0,415 × Größe. {m, quelle} oder null.
 */
export function schrittlaenge(tageswerte = [], groesseCm = null, heute = isoDatum()) {
  const ab = addTage(heute, -6);
  const werte = tageswerte
    .filter((t) => t && !t.geloescht && t.datum >= ab && t.datum <= heute && zahl(t.schritte) >= 1000 && zahl(t.distanz_km) > 0)
    .map((t) => (zahl(t.distanz_km) * 1000) / zahl(t.schritte))
    .filter((x) => x >= 0.4 && x <= 1.2);
  const md = median(werte);
  if (md != null) return { m: md, quelle: 'gemessen' };
  const g = zahl(groesseCm);
  return g ? { m: 0.415 * g / 100, quelle: 'groesse' } : null;
}

/** Kilometer für eine Schrittzahl bei Schrittlänge in m (null bei fehlenden Werten) */
export function schritteInKm(schritte, laengeM) {
  const s = zahl(schritte), l = zahl(laengeM);
  return s == null || !l ? null : (s * l) / 1000;
}

/** Minuten als "2 h 10" / "45 min" */
export function minutenText(min) {
  const m = Math.round(zahl(min) ?? NaN);
  if (!isFinite(m) || m < 0) return null;
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60), r = m % 60;
  return r ? `${h} h ${r}` : `${h} h`;
}

/** Nächster Termin nach `jetztMin` (Minuten seit 0:00): {titel, start 'HH:MM', inMin} oder null */
export function naechsterTermin(termine = [], jetztMin) {
  const kand = (termine || []).filter((t) => t && !t.geloescht && t.start && zeitZuMin(t.start) != null && zeitZuMin(t.start) > jetztMin)
    .sort((a, b) => zeitZuMin(a.start) - zeitZuMin(b.start));
  const t = kand[0];
  return t ? { titel: t.titel || 'Termin', start: String(t.start).slice(0, 5), inMin: zeitZuMin(t.start) - jetztMin } : null;
}

/** "HH:MM" lokal aus ISO-Zeitstempel oder "HH:MM[:SS]" */
export function uhrzeitKurz(v) {
  if (!v) return null;
  const s = String(v);
  if (s.includes('T')) {
    const d = new Date(s);
    if (isNaN(d)) return null;
    return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
  }
  return /^\d\d:\d\d/.test(s) ? s.slice(0, 5) : null;
}

const ART_NAMEN = { kraft: 'Kraft', gehen: 'Gehen', nordic_walking: 'Nordic Walking', rad_indoor: 'Rad', rad_outdoor: 'Rad', schwimmen: 'Schwimmen', aquagym: 'Aquagym', kurs: 'Kurs', yoga: 'Yoga', sauna: 'Sauna', sonstiges: 'Training' };

/**
 * Ist-Stand des heutigen Tages (nur vorhandene Werte). Reine Funktion, Zeit per `jetzt` (Date).
 * Eingabe: { datum, jetzt, tag (tageswerte heute), gestern (tageswerte gestern), tageswerte (mind. letzte 7 Tage),
 *   profil, ziele {kcal, schritte, makros:{protein}}, mahlzeiten, trainings, termine, saetzeProTraining {id: n Arbeitssätze},
 *   wasserZiel? }
 */
export function tagesstand({ datum = isoDatum(), jetzt = new Date(), tag = {}, gestern = {}, tageswerte = [], profil = {}, ziele = {}, mahlzeiten = [], trainings = [], termine = [], saetzeProTraining = {} } = {}) {
  const out = { uhrzeit: `${String(jetzt.getHours()).padStart(2, '0')}:${String(jetzt.getMinutes()).padStart(2, '0')}` };
  const jetztMin = jetzt.getHours() * 60 + jetzt.getMinutes();
  const mz = (mahlzeiten || []).filter((m) => m && !m.geloescht);
  const tr = (trainings || []).filter((t) => t && !t.geloescht);
  const tg = tag || {};
  const sl = schrittlaenge(tageswerte, profil?.groesse_cm, datum);
  const schritte = zahl(tg.schritte);
  if (schritte != null || ziele.schritte) {
    const ziel = zahl(ziele.schritte);
    const fehlen = ziel != null ? Math.max(0, ziel - (schritte ?? 0)) : null;
    out.schritte = { ist: schritte, ziel, fehlen, km: fehlen != null ? schritteInKm(fehlen, sl?.m) : null };
  }
  if (sl) out.schrittlaengeM = sl.m;
  if (mz.length || zahl(ziele.kcal)) {
    const s = summeMahlzeiten(mz);
    const kz = zahl(ziele.kcal), pz = zahl(ziele.makros?.protein);
    if (mz.length) {
      out.kcal = { ist: Math.round(s.kcal), ziel: kz, uebrig: kz != null ? Math.round(kz - s.kcal) : null };
      out.protein = { ist: Math.round(s.protein), ziel: pz, fehlen: pz != null ? Math.max(0, Math.round(pz - s.protein)) : null };
    }
  }
  if (zahl(tg.aktive_kcal) != null) out.aktiveKcal = Math.round(zahl(tg.aktive_kcal));
  const trMin = trainingsSumme(tr, jetzt);
  if (tr.length) out.trainingsMin = trMin;
  else if (zahl(tg.trainingsminuten) != null) out.trainingsMin = zahl(tg.trainingsminuten);
  if (zahl(tg.wasser_ml) != null) out.wasserMl = Math.round(zahl(tg.wasser_ml));
  out.erledigt = tr.slice().sort((a, b) => String(uhrzeitKurz(a.start) || '').localeCompare(String(uhrzeitKurz(b.start) || ''))).map((t) => {
    const app = (t.quelle || 'app') === 'app';
    const von = uhrzeitKurz(t.start);
    const laeuft = app && t.art === 'kraft' && !t.ende && t.minuten == null && t.datum === datum;
    const min = trainingMinuten(t, jetzt);
    let bis = t.ende ? uhrzeitKurz(t.ende) : null;
    if (!bis && von && min != null && !laeuft) { const e = zeitZuMin(von) + min; bis = `${String(Math.floor(e / 60) % 24).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`; }
    return {
      titel: t.titel || ART_NAMEN[t.art] || t.art || 'Training', von: app ? von : null, bis: app ? bis : null, min, laeuft,
      saetze: saetzeProTraining?.[t.id] || null, health: t.quelle === 'apple-health',
    };
  });
  out.gegessen = mz.slice().sort((a, b) => String(a.zeit || '').localeCompare(String(b.zeit || ''))).map((m) => ({
    zeit: m.zeit ? String(m.zeit).slice(0, 5) : null, typ: m.typ || null, kcal: zahl(m.kcal), protein: zahl(m.protein),
  }));
  const nf = (k) => zahl(tg[k]) ?? zahl(gestern?.[k]);
  const schlaf = zahl(tg.schlaf_min) ?? zahl(gestern?.schlaf_min);
  const nacht = { schlafMin: schlaf, hrv: nf('hrv_ms'), ruhepuls: nf('ruhepuls') };
  if (Object.values(nacht).some((v) => v != null)) out.nacht = nacht;
  const nt = naechsterTermin(termine, jetztMin);
  if (nt) out.naechster = nt;
  return out;
}

/** Name des KURKONTEXT-Exports je Tageszeit (nur Wording für den Nutzer) */
export function kontextName(d = new Date()) {
  const h = d.getHours();
  return h < 11 ? 'Tagesstart' : h < 20 ? 'Zwischenstand' : 'Tagesbilanz';
}

/**
 * Adventskalender-Punkt aktiv? Nur per Einstellung (einst.adventskalender === true).
 * Altbestand: Profile ohne diese Einstellung mit Kurstart 25.11.2026 (Luis) behalten das bisherige Verhalten.
 */
export function adventAktiv(profil) {
  const e = profil?.einstellungen?.adventskalender;
  if (e === true || e === false) return e;
  return String(profil?.kur_start || '').slice(0, 10) === '2026-11-25';
}

/** Name des KI-Assistenten für UI-Texte. Ohne Angabe (Altprofile) bleibt es "Claude". */
export function kiName(einst) {
  const a = einst?.ki_anbieter;
  if (a === 'chatgpt') return 'ChatGPT';
  if (a === 'gemini') return 'Gemini';
  if (a === 'andere') return 'KI';
  return 'Claude';
}

/** Adventskalender der Freundin (1.–24.12.): Morgenpunkt mit Türchen-Nummer, sonst null */
export function adventPunkt(datum) {
  const m = /^\d{4}-12-(\d{2})$/.exec(String(datum || ''));
  const n = m ? Number(m[1]) : 0;
  if (n < 1 || n > 24) return null;
  return { id: 'adventskalender', text: `Adventskalender: Türchen ${n} öffnen und ihr schreiben, was drin war – danke sagen` };
}
