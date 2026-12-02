// Gemeinsame Datenladung für Heute, Checkliste und Tagesstart
import * as db from '../db.js';
import * as calc from '../calc.js';
import { kurkontext, videoAusTermin } from '../kurlog.js';
import * as gym from '../gym.js';
import * as st from '../statistik.js';
import { kurabschlussText } from '../nachkur.js';

export const ZIEL_TRAINING_MIN = 45;

let standardCache = null;
export async function standardChecklisten() {
  if (!standardCache) {
    try {
      const r = await fetch('./data/checklisten.json');
      const j = await r.json();
      delete j._hinweis;
      standardCache = j;
    } catch { standardCache = {}; }
  }
  return JSON.parse(JSON.stringify(standardCache));
}

let evidenzCache = null;
export async function ladeEvidenz() {
  if (!evidenzCache) {
    try { evidenzCache = await (await fetch('./data/evidenz.json')).json(); } catch { return null; }
  }
  return evidenzCache;
}

/** Platzhalter {protein_portion}, {protein_schlaf}, {kreatin} in Checklistentexten ersetzen (nie "{...}" anzeigen) */
export function ersetzePlatzhalter(text, messung, einst = null) {
  const plan = calc.proteinPlan(messung);
  let t = String(text ?? '');
  t = plan ? t.replace(/\{protein_portion\}/g, String(plan.portion))
    : t.replace(/\{protein_portion\}\s*g\b/g, '~0,4 g/kg').replace(/\{protein_portion\}/g, '~0,4 g/kg');
  return t.replace(/\{protein_schlaf\}/g, String(calc.EVIDENZ.proteinVorSchlafG[1]))
    .replace(/\{kreatin\}/g, String(calc.EVIDENZ.kreatinG))
    .replace(/\{ki\}/g, calc.kiName(einst))
    .replace(/\{im_projekt\}/g, calc.kiName(einst) === 'Claude' ? ' im Projekt Kur-Coach' : '')
    .replace(/\{[a-z_]+\}/gi, '');
}

// Reine Logik liegt in calc.js (testbar); hier nur re-exportiert. Zeilen ohne gewicht (Umfang) werden ignoriert.
export const messungenAufsteigend = calc.messungenAufsteigend;
export const messungenProTag = calc.messungenProTag;
export const letzteMessung = calc.letzteMessung;

export function slotStarts(einst) {
  const out = { ...calc.SLOT_START };
  for (const [s, t] of Object.entries(einst?.slot_zeiten || {})) {
    const m = calc.zeitZuMin(t);
    if (m != null && calc.istSlot(s)) out[s] = m;
  }
  return out;
}

/** Readiness eines Tages: tageswerte der letzten 7 Vortage laden und Ampel berechnen */
export async function ladeReadiness(datum = calc.isoDatum(), tag = null) {
  const heute = tag || (await db.get('tageswerte', datum)) || {};
  const vorher = (await Promise.all([1, 2, 3, 4, 5, 6, 7].map((i) => db.get('tageswerte', calc.addTage(datum, -i))))).filter(Boolean);
  return calc.readiness(heute, vorher);
}

export async function ladeTag(datum = calc.isoDatum()) {
  const [profil, messungen, tageswerte, trainings, mahlzeiten, termine] = await Promise.all([
    db.get('profil', 'me'), db.all('messungen'), db.get('tageswerte', datum),
    db.byDatum('trainings', datum), db.byDatum('mahlzeiten', datum), db.byDatum('termine', datum),
  ]);
  const tag = tageswerte || {};
  const messung = letzteMessung(messungen);
  const readiness = await ladeReadiness(datum, tag);
  const ziele = calc.tagesziele({ profil: profil || {}, messung, tag, trainings, datum, readiness: readiness.ampel, messungen });
  const summe = calc.summeMahlzeiten(mahlzeiten);
  const trainingMin = calc.trainingsSumme(trainings);
  const kurtag = calc.kurTag(profil?.kur_start, datum, profil?.kur_tage || 21);
  return {
    datum, profil, einst: profil?.einstellungen || {}, messung, tag, trainings, mahlzeiten,
    termine: termine.sort((a, b) => (a.start || '').localeCompare(b.start || '')),
    ziele, summe, trainingMin, kurtag, messungen, readiness,
  };
}

/** Checklistenpunkte eines Slots (gefiltert nach `wenn`, plus Termine der nächsten 3 h) */
export async function punkteFuerSlot(slot, d) {
  const std = await standardChecklisten();
  const basis = d.einst.checklisten?.[slot] ?? std[slot] ?? [];
  const ctx = {
    schritte: d.tag.schritte || 0, schritteZiel: d.ziele.schritte ?? null,
    proteinIst: d.summe.protein, proteinZiel: d.ziele.makros?.protein ?? null,
    termine: d.termine, jetzt: new Date(), aerztlicheSperre: d.einst.aerztliche_sperre || [],
  };
  const punkte = basis.filter((p) => calc.bedingungErfuellt(p.wenn, ctx))
    .map((p) => ({ ...p, text: ersetzePlatzhalter(p.text, d.messung, d.einst) }));
  const advent = slot === 'morgen' && calc.adventAktiv(d.profil) ? calc.adventPunkt(d.datum) : null;
  if (advent && !punkte.some((p) => p.id === advent.id)) punkte.splice(Math.min(1, punkte.length), 0, advent);
  return [...punkte, ...calc.terminPunkte(d.termine, new Date(), 3)];
}

/** Warnung: 2 Tage in Folge > 1.000 kcal unter Ziel (nur bei erfassten Mahlzeiten) */
export async function zuWenigWarnung(d) {
  if (!d.profil) return false;
  const tage = [];
  for (const off of [-2, -1]) {
    const dat = calc.addTage(d.datum, off);
    const [mz, tw, tr] = await Promise.all([db.byDatum('mahlzeiten', dat), db.get('tageswerte', dat), db.byDatum('trainings', dat)]);
    const ziel = calc.tagesziele({ profil: d.profil, messung: d.messung, tag: tw || {}, trainings: tr, datum: dat, messungen: d.messungen }).kcal;
    tage.push({ kcalIst: mz.length ? calc.summeMahlzeiten(mz).kcal : null, kcalZiel: ziel });
  }
  return calc.warnungZuWenig(tage);
}

function readinessKurz(r) {
  if (!r?.ampel) return null;
  const g = r.gruende?.length ? ` (${r.gruende.join('; ')})` : '';
  return `${r.ampel}${g}`;
}

/** Wochenbericht (letzte 7 Tage) für den KURKONTEXT; bei jedem Fehler null (Kontext bleibt nutzbar) */
export async function ladeWochenbericht(d) {
  try {
    const [tageswerte, mahlzeiten, trainings, termine, checks, saetze] = await Promise.all([
      db.all('tageswerte'), db.all('mahlzeiten'), db.all('trainings'), db.all('termine'), db.all('checklisten_status'), db.all('saetze'),
    ]);
    const proTag = messungenProTag(d.messungen);
    const roh = { profil: d.profil, tageswerte, mahlzeiten, trainings, termine, checks, messungen: proTag, messungenKfa: messungenProTag(d.messungen.filter((m) => m.kfa != null)) };
    const tage = st.baueTage(roh, st.datenListe(calc.addTage(d.datum, -6), d.datum), d.datum);
    const trend = st.ewma(proTag.map((m) => ({ datum: m.datum, wert: m.gewicht })), 0.25);
    let volumen = [];
    try {
      const k = await gym.ladeUebungen(db);
      volumen = gym.wochenVolumen({ saetze, trainings, katalogMap: k.map, vorlagen: k.vorlagen, heute: d.datum });
    } catch { volumen = []; }
    return st.wochenBericht({ tage, trend, volumen, umfang: st.umfangKennzahlen(st.umfangReihe(d.messungen)), heute: d.datum });
  } catch { return null; }
}

/** Ist-Stand von heute für den KURKONTEXT; bei jedem Fehler null (Kontext bleibt nutzbar) */
export async function ladeJetzt(d, jetzt = new Date()) {
  try {
    const [tageswerte, saetze] = await Promise.all([db.all('tageswerte'), db.all('saetze')]);
    const gestern = tageswerte.find((t) => t.datum === calc.addTage(d.datum, -1)) || {};
    const heuteIds = new Set(d.trainings.map((t) => t.id));
    const saetzeProTraining = {};
    for (const s of saetze) if (!s.geloescht && s.typ === 'arbeit' && heuteIds.has(s.training_id)) saetzeProTraining[s.training_id] = (saetzeProTraining[s.training_id] || 0) + 1;
    return calc.tagesstand({
      datum: d.datum, jetzt, tag: d.tag, gestern, tageswerte, profil: d.profil || {}, ziele: d.ziele,
      mahlzeiten: d.mahlzeiten, trainings: d.trainings, termine: d.termine, saetzeProTraining,
    });
  } catch { return null; }
}

/** Offene Punkte der aktuellen Checklisten-Slots (Text), bei Fehler [] */
export async function ladeOffeneCheckliste(d, jetzt = new Date()) {
  try {
    const slot = calc.slotNachUhrzeit(jetzt, slotStarts(d.einst));
    const [punkte, status] = await Promise.all([punkteFuerSlot(slot, d), db.byDatum('checklisten_status', d.datum)]);
    const erledigt = new Set(status.filter((s) => !s.geloescht).map((s) => s.punkt_id));
    return punkte.filter((p) => !p.termin && !erledigt.has(p.id)).map((p) => String(p.text || '').trim()).filter(Boolean);
  } catch { return []; }
}

/** Letzte Einheit der Vorlage, die heute im Plan steht (Terminname enthält Vorlagennamen); sonst null */
export async function ladeLetzteEinheit(d) {
  try {
    const k = await gym.ladeUebungen(db);
    const norm = (x) => String(x || '').toLowerCase().replace(/\s+/g, ' ').trim();
    const titel = d.termine.map((t) => norm(t.titel));
    const key = Object.keys(k.vorlagen).find((v) => k.vorlagen[v]?.name && titel.some((x) => x.includes(norm(k.vorlagen[v].name))));
    if (!key) return null;
    const letzte = (await gym.letzteKrafteinheiten(db, 20)).find((t) => t.vorlage === key && t.datum < d.datum);
    if (!letzte) return null;
    const saetze = (await db.all('saetze', (s) => s.training_id === letzte.id && !s.geloescht && s.typ === 'arbeit' && s.gewicht != null))
      .sort((a, b) => (a.reihenfolge || 0) - (b.reihenfolge || 0));
    const proUebung = new Map();
    for (const s of saetze) {
      const alt = proUebung.get(s.uebung_id);
      const n = (alt?.saetze || 0) + 1;
      if (!alt || s.gewicht > alt.gewicht) proUebung.set(s.uebung_id, { name: k.map.get(s.uebung_id)?.name || s.uebung_id, gewicht: s.gewicht, wdh: s.wdh, saetze: n });
      else alt.saetze = n;
    }
    return { name: k.vorlagen[key].name, datum: letzte.datum, uebungen: [...proUebung.values()] };
  } catch { return null; }
}

/** Kraft-Slots (Termine mit Rotationsname) samt berechnetem Namen je Slot; Fehler -> leere Zuordnung */
export async function ladeKraft(heute = calc.isoDatum()) {
  const [termine, trs, k, profil] = await Promise.all([db.all('termine'), gym.rotationsTrainings(db), gym.ladeUebungen(db), db.get('profil', 'me')]);
  const vorlagen = k.vorlagen || {};
  const map = gym.krafSlotsZuordnen(termine, trs, vorlagen, heute);
  const kurEnde = profil?.kur_start ? calc.addTage(profil.kur_start, (profil.kur_tage || 21) - 1) : null;
  return { termine, vorlagen, map, kurEnde, heute };
}

/** KURKONTEXT-Text für den Tagesstart */
export async function baueKurkontext() {
  const d = await ladeTag();
  const gestern = calc.addTage(d.datum, -1);
  const [mzG, twG, trG, tmM] = await Promise.all([
    db.byDatum('mahlzeiten', gestern), db.get('tageswerte', gestern), db.byDatum('trainings', gestern),
    db.byDatum('termine', calc.addTage(d.datum, 1)),
  ]);
  // Letzter Abend-Check-in (heute, sonst gestern)
  const ci = [d.tag, twG].find((t) => t && (t.stimmung_1_5 != null || t.hunger_1_5 != null || t.extra?.muskelkater));
  const umf = calc.letzteUmfaenge(d.messungen);
  const sg = calc.summeMahlzeiten(mzG);
  const ab7 = calc.addTage(d.datum, -7);
  const reihe = messungenProTag(d.messungen).filter((m) => m.datum >= ab7);
  const mitKfa = reihe.filter((m) => m.kfa != null);
  const hinweise = [];
  if (!d.messung) hinweise.push('Noch kein Gewicht erfasst – Kalorienziel kann nicht berechnet werden.');
  if (await zuWenigWarnung(d)) hinweise.push('Seit zwei Tagen mehr als 1.000 kcal unter dem Ziel.');
  if (d.tag.schritte == null) hinweise.push('Für heute sind noch keine Schritte eingetragen.');
  let K = null;
  try { K = await ladeKraft(d.datum); } catch { K = null; }
  const planEintrag = (t) => ({ id: t.id, start: t.start, titel: gym.anzeigeTitel(t, K?.map), video: videoAusTermin(t), ausgesetzt: !!K?.map.get(t.id)?.ausgesetzt });
  const kraftSlots = K ? K.termine.filter((t) => K.map.has(t.id) && !K.map.get(t.id).erledigt && String(t.datum) >= d.datum)
    .sort((a, b) => String(a.datum).localeCompare(String(b.datum)) || String(a.start || '').localeCompare(String(b.start || '')))
    .map((t) => ({ id: t.id, datum: t.datum, start: t.start, name: K.map.get(t.id).name, ausgesetzt: K.map.get(t.id).ausgesetzt })) : [];
  const s = {
    tag: d.kurtag.tag, kurTage: d.profil?.kur_tage || 21, datum: d.datum,
    profil: {
      geschlecht: d.profil?.geschlecht ?? null, alter: calc.alter(d.profil?.geburtsjahr, d.datum),
      groesse_cm: d.profil?.groesse_cm ?? null,
    },
    ziele: {
      kcal: d.ziele.kcal, defizit: d.ziele.defizit ?? null, protein: d.ziele.makros?.protein ?? null, schritte: d.ziele.schritte,
      training: ZIEL_TRAINING_MIN,
    },
    gestern: {
      kcal: mzG.length ? sg.kcal : null, protein: mzG.length ? sg.protein : null,
      schritte: twG?.schritte ?? null, training: calc.trainingsSumme(trG),
    },
    trend: {
      gewichtVon: reihe[0]?.gewicht ?? null, gewichtBis: reihe.at(-1)?.gewicht ?? null,
      kfaVon: mitKfa[0]?.kfa ?? null, kfaBis: mitKfa.at(-1)?.kfa ?? null,
    },
    plan: d.termine.map(planEintrag),
    planMorgen: tmM.sort((a, b) => (a.start || '').localeCompare(b.start || '')).map(planEintrag),
    kraftSlots,
    readiness: readinessKurz(d.readiness),
    umfaenge: umf,
    woche: await ladeWochenbericht(d),
    jetzt: await ladeJetzt(d),
    offenCheckliste: await ladeOffeneCheckliste(d),
    letzteEinheit: await ladeLetzteEinheit(d),
    sperre: d.einst.aerztliche_sperre || [],
    checkin: ci ? { datum: ci.datum, stimmung: ci.stimmung_1_5 ?? null, energie: ci.extra?.energie_abend ?? null, hunger: ci.hunger_1_5 ?? null, muskelkater: ci.extra?.muskelkater ?? null, gut: ci.notiz ?? null } : null,
    hinweise,
  };
  return kurkontext(s);
}

/** KURABSCHLUSS-Text (Start vs. Ende, Umfänge, Kraft, Summen) für das Claude-Projekt */
export async function baueKurabschluss(datum = calc.isoDatum()) {
  const [profil, messungen, tageswerte, trainings] = await Promise.all([db.get('profil', 'me'), db.all('messungen'), db.all('tageswerte'), db.all('trainings')]);
  let kraft = [];
  try { const k = await gym.ladeUebungen(db); kraft = st.kraftReihen(await gym.historieAlle(db), k.map); } catch { kraft = []; }
  return kurabschlussText({ messungen, tageswerte, trainings, kraft, kurStart: profil?.kur_start, kurTage: profil?.kur_tage || 21, datum });
}

/** Nächste Trainingsvorlage (Rotation nach der zuletzt trainierten) und laufendes Training für den Heute-Button */
export async function naechsteVorlage() {
  const laufend = await gym.laufendesTraining(db);
  if (laufend) return { laufend: true, name: laufend.titel || 'Training' };
  const k = await gym.ladeUebungen(db);
  const keys = Object.keys(k.vorlagen);
  if (!keys.length) return { laufend: false, key: null, name: null, vorlagen: k.vorlagen };
  const key = gym.naechsteVorlageKey(keys, await gym.rotationsTrainings(db), calc.isoDatum());
  return { laufend: false, key, name: k.vorlagen[key].name, vorlagen: k.vorlagen };
}

/** Training direkt starten (wie Studio-Start: Kurwoche 1 mit einem Satz weniger je Übung) */
export async function starteVorlage(key, vorlagen) {
  const profil = await db.get('profil', 'me');
  const kt = calc.kurTag(profil?.kur_start, calc.isoDatum(), profil?.kur_tage ?? 21);
  const abzug = kt.status === 'laeuft' && kt.tag <= 7 ? 1 : 0;
  return gym.startTraining(db, key, vorlagen, new Date(), abzug);
}
