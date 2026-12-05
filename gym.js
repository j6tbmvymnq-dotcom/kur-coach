// Gym-Logger: Datenlogik ohne DOM. Die db wird als Parameter übergeben (testbar mit Fake-db).
import * as calc from './calc.js';

/** Spalten der Tabelle `uebungen` (alles andere würde den Sync stören) */
export const UEB_SPALTEN = ['id', 'name', 'kategorie', 'typ', 'geraet', 'einstellung', 'schrittweite_kg',
  'wdh_min', 'wdh_max', 'alternativen', 'notiz', 'aktiv'];

// ---------------------------------------------------------------- Katalog
let katalogCache = null;

/** Katalog + Vorlagen aus data/uebungen.json (Netz nur für die eigene statische Datei bzw. Cache des SW) */
export async function ladeKatalog() {
  if (katalogCache) return katalogCache;
  const r = await fetch(new URL('./data/uebungen.json', import.meta.url));
  if (!r.ok) throw new Error('Übungskatalog konnte nicht geladen werden.');
  katalogCache = await r.json();
  return katalogCache;
}

/** Katalog + Overrides aus db `uebungen` (gleiche id überschreibt Felder; neue ids werden angehängt) -> Array */
export function mergeKatalog(basis = [], overrides = []) {
  const ov = new Map();
  for (const o of overrides) if (o && o.id && !o.geloescht) ov.set(o.id, o);
  const out = basis.map((b) => {
    const o = ov.get(b.id);
    if (!o) return { ...b };
    const m = { ...b };
    for (const [k, v] of Object.entries(o)) if (v != null && v !== '') m[k] = v;
    return m;
  });
  const bekannt = new Set(basis.map((b) => b.id));
  for (const o of ov.values()) if (!bekannt.has(o.id) && o.name) out.push({ ...o });
  return out;
}

export async function ladeUebungen(db) {
  const k = await ladeKatalog();
  const [ov, profil] = await Promise.all([db.all('uebungen'), db.get('profil', 'me')]);
  const liste = mergeKatalog(k.uebungen, ov);
  // Planänderungen aus dem Claude-Projekt (KURLOG "plan") überschreiben einzelne Vorlagen
  const planVorlagen = profil?.einstellungen?.plan?.vorlagen || {};
  // Zusatz-Einheiten (außerhalb der Rotation): Grundbestand aus uebungen.json "zusatz" + KURLOG plan.zusatz
  const zusatz = { ...(k.zusatz || {}), ...(profil?.einstellungen?.plan?.zusatz || {}) };
  return { liste, map: new Map(liste.map((u) => [u.id, u])), vorlagen: { ...(k.vorlagen || {}), ...planVorlagen }, zusatz, gym: profil?.einstellungen?.gym || {} };
}

/** Zeile für db.put('uebungen', …): Katalogwerte + bestehender Override + Änderungen, nur Tabellenspalten */
export function ueberschreibung(basis, bestehend, felder) {
  const m = { ...basis, ...(bestehend || {}), ...felder };
  const out = {};
  for (const k of UEB_SPALTEN) if (m[k] !== undefined) out[k] = m[k];
  return out;
}

const zf = (n) => (n == null || !isFinite(n) ? '' : String(Math.round(n * 100) / 100).replace('.', ','));
export const istCardio = (u) => u?.typ === 'cardio';
export const ohneGewicht = (u) => !istCardio(u) && u?.schrittweite_kg === 0;
export const einheitLabel = (u) => (istCardio(u) ? 'min' : u?.einheit === 's' ? 's' : 'Wdh');

// ---------------------------------------------------------------- Historie
function trainingZeit(tr) {
  if (!tr) return 0;
  if (tr.start && String(tr.start).includes('T')) {
    const t = Date.parse(tr.start);
    if (!isNaN(t)) return t;
  }
  const [y, m, d] = String(tr.datum || '1970-01-01').split('-').map(Number);
  const hm = /^(\d\d):(\d\d)/.exec(tr.start || '');
  return new Date(y, m - 1, d, hm ? +hm[1] : 0, hm ? +hm[2] : 0).getTime();
}

const sortSaetze = (a, b) => String(a.erledigt_at || '').localeCompare(String(b.erledigt_at || '')) || (a.satz_nr || 0) - (b.satz_nr || 0);

/**
 * Sätze + Trainings -> Map uebung_id -> [{training_id, datum, zeit, saetze}] NEUESTE ZUERST.
 * Gelöschte Sätze und das Training `ausserId` werden ausgelassen.
 * statistikAb: { uebung_id: 'JJJJ-MM-TT' } (Gerätewechsel) – ältere Sätze dieser Übung zählen nicht mehr.
 */
export function baueHistorie(saetze = [], trainings = [], ausserId = null, statistikAb = {}) {
  const tm = new Map(trainings.map((t) => [t.id, t]));
  const gr = new Map();
  for (const s of saetze) {
    if (!s || s.geloescht || s.training_id === ausserId) continue;
    const tr = tm.get(s.training_id);
    const ab = statistikAb?.[s.uebung_id];
    if (ab) {
      const t = Date.parse(s.erledigt_at);
      const dat = tr?.datum || (isNaN(t) ? null : calc.isoDatum(new Date(t)));
      if (dat && dat < ab) continue;
    }
    let m = gr.get(s.uebung_id);
    if (!m) gr.set(s.uebung_id, (m = new Map()));
    let g = m.get(s.training_id);
    if (!g) {
      const zeit = tr ? trainingZeit(tr) : (Date.parse(s.erledigt_at) || 0);
      g = { training_id: s.training_id, datum: tr?.datum || (zeit ? calc.isoDatum(new Date(zeit)) : null), zeit, saetze: [] };
      m.set(s.training_id, g);
    }
    g.saetze.push(s);
  }
  const out = new Map();
  for (const [id, m] of gr) {
    const arr = [...m.values()].sort((a, b) => b.zeit - a.zeit);
    arr.forEach((g) => g.saetze.sort(sortSaetze));
    out.set(id, arr);
  }
  return out;
}

export async function historieAlle(db, ausserId = null) {
  const [saetze, trainings, profil] = await Promise.all([db.all('saetze'), db.all('trainings'), db.get('profil', 'me')]);
  return baueHistorie(saetze, trainings, ausserId, profil?.einstellungen?.gym?.statistik_ab || {});
}

export async function historie(db, uebungId, ausserId = null) {
  const saetze = await db.all('saetze', (s) => s.uebung_id === uebungId);
  const [trainings, profil] = await Promise.all([db.all('trainings'), db.get('profil', 'me')]);
  return baueHistorie(saetze, trainings, ausserId, profil?.einstellungen?.gym?.statistik_ab || {}).get(uebungId) || [];
}

// ---------------------------------------------------------------- Plan / Aufwärmen
/** Aufwärm-Modus: Typ (Grund/Isolation) + erste Übung der Kategorie im Plan oder Folgeübung */
export function aufwaermModus(plan, index, katalogMap) {
  const u = katalogMap.get(plan[index]?.uebung_id);
  const iso = u?.typ === 'isolation' ? 'iso' : 'grund';
  const kat = u?.kategorie;
  let folge = false;
  if (kat) for (let i = 0; i < index; i++) if (katalogMap.get(plan[i].uebung_id)?.kategorie === kat) { folge = true; break; }
  return `${iso}-${folge ? 'folge' : 'erst'}`;
}

/** Übungsliste eines Trainings: gespeicherter Plan (extra.plan) oder Vorlage, plus Übungen, die nur in Sätzen vorkommen */
export function planAus(training, vorlagen = {}, saetze = []) {
  const gespeichert = training?.extra?.plan;
  let plan = Array.isArray(gespeichert) && gespeichert.length
    ? gespeichert.map((p) => ({ uebung_id: p.uebung_id, saetze: p.saetze ?? null }))
    : (vorlagen[training?.vorlage]?.uebungen || []).map((p) => ({ uebung_id: p.id, saetze: p.saetze ?? null }));
  const seen = new Set(plan.map((p) => p.uebung_id));
  for (const s of [...saetze].sort((a, b) => (a.reihenfolge || 0) - (b.reihenfolge || 0))) {
    if (s.geloescht || s.training_id !== training.id || seen.has(s.uebung_id)) continue;
    seen.add(s.uebung_id);
    plan.push({ uebung_id: s.uebung_id, saetze: null });
  }
  return plan;
}

const istAssistiert = (u) => /assist/i.test(`${u?.id || ''} ${u?.name || ''}`);

/**
 * Übungsspezifisches Aufwärmen ohne Gewichtsfeld (Körpergewicht/Klimmzug/assistiert) -> [{text, saetze, wdh}] oder null
 * (null = normales prozentuales Aufwärmen). Überschreibbar per einstellungen.gym.aufwaermen[uebung_id].
 * Assistierte Geräte: Gewicht = Unterstützung, prozentuale Sätze darunter wären SCHWERER – nie anwenden.
 */
export function aufwaermSpec(uebung, gymEinst = {}) {
  const ov = gymEinst?.aufwaermen?.[uebung?.id];
  if (Array.isArray(ov) && ov.length) {
    return ov.map((x) => ({ text: String(x.text || 'Aufwärmen'), saetze: Math.max(1, Math.round(calc.zahl(x.saetze) || 1)), wdh: Math.round(calc.zahl(x.wdh) || 0) || null }));
  }
  const name = `${uebung?.name || ''} ${uebung?.id || ''}`;
  const assist = istAssistiert(uebung);
  if (/klimmzug|pull-?up|chin/i.test(name)) {
    return [{ text: 'Schulterblatt-Züge am Hang', saetze: 2, wdh: 8 },
      { text: assist ? 'Lockere Klimmzüge mit deutlich mehr Unterstützung' : 'Lockere Klimmzüge (mind. 6 Wdh. in Reserve)', saetze: 1, wdh: 3 }];
  }
  if (/handstand|hspu/i.test(name)) {
    return [{ text: 'Pike-Liegestütze', saetze: 1, wdh: 5 }, { text: 'Handstand-Liegestütze, halbe Tiefe', saetze: 1, wdh: 3 }];
  }
  if (assist) return [{ text: 'Lockere Wiederholungen mit deutlich mehr Unterstützung', saetze: 1, wdh: 3 }];
  return null;
}

/** Vorschlag inkl. Sonderfälle (Cardio, Körpergewicht, Vorlagen-Satzzahl beim ersten Mal); opts.startgewicht = {kg, gesetzt_at} */
export function vorschlagFuer(uebung, einheiten, readiness = null, vorlagenSaetze = null, opts = {}) {
  if (istCardio(uebung)) {
    const letzte = einheiten.map((e) => e.filter((s) => s.typ === 'arbeit').reduce((a, s) => a + (s.wdh || 0), 0)).find((m) => m > 0);
    return { gewicht: null, saetze: 1, wdhMin: 0, wdhMax: 0, wdhZiel: [letzte || 20], grund: letzte ? `Letztes Mal ${letzte} min.` : 'Erstes Mal: Dauer wählen.', hinweis: null };
  }
  const v = calc.vorschlag(uebung, einheiten, readiness);
  const hatHistorie = einheiten.some((e) => calc.einheitZusammenfassung(e));
  if (vorlagenSaetze) {
    // Satzzahl = Volumen laut Plan (Hypertrophie-Reiz); Progression nur über Gewicht/Wdh.
    const n = readiness === 'rot' ? Math.max(1, vorlagenSaetze - 1) : vorlagenSaetze;
    const z = hatHistorie ? v.wdhZiel.slice(0, n) : [];
    while (z.length < n) z.push(z.length ? z[z.length - 1] : v.wdhMin);
    v.saetze = n;
    v.wdhZiel = z;
  }
  const sg = opts?.startgewicht;
  if (sg && calc.zahl(sg.kg) != null && !ohneGewicht(uebung)) {
    const ab = Date.parse(sg.gesetzt_at);
    const schonDanach = einheiten.some((e) => e.some((s) => !s.geloescht && s.typ === 'arbeit' && (isNaN(ab) || Date.parse(s.erledigt_at) > ab)));
    if (!schonDanach) {
      v.gewicht = calc.zahl(sg.kg);
      v.grund = `Startgewicht vom Coach: ${zf(v.gewicht)} kg`;
      v.hinweis = null;
    }
  }
  if (ohneGewicht(uebung)) {
    v.gewicht = 0;
    if (!hatHistorie) v.grund = uebung.einheit === 's'
      ? `Erstes Mal: ${v.wdhMin}–${v.wdhMax} s sauber halten, mit 1–2 s Reserve.`
      : `Erstes Mal: ${v.wdhMin}–${v.wdhMax} saubere Wdh.`;
    if (hatHistorie) v.grund = v.grund.replace(/ → \+[\d,]+ kg/, ' → mehr Wdh./Zeit steigern');
  }
  return v;
}

/**
 * Zeilen einer Übung im Training: Aufwärm- + Arbeitssätze, erledigte sind mit ihrer Satz-Zeile verknüpft.
 * erledigt: Sätze dieser Übung in diesem Training. extra: zusätzliche Arbeitssätze ("+ Satz").
 * -> [{typ, nr, gewicht, wdh, erledigt: Satz|null}]
 */
export function zeilen({ uebung, vorschlag: v, modus = 'grund-erst', erledigt = [], extra = 0, aufwaermen = null }) {
  const fertig = erledigt.filter((s) => !s.geloescht);
  const doneWarm = fertig.filter((s) => s.typ === 'aufwaermen');
  const doneArb = fertig.filter((s) => s.typ !== 'aufwaermen');
  const mitGewicht = !istCardio(uebung) && !ohneGewicht(uebung);
  // Erstes Mal ohne bekanntes Gewicht: ein leichter Technik-Satz (Steigerungs-Hinweis in der Übungsansicht)
  const warm = mitGewicht && v.gewicht
    ? calc.aufwaermsaetze(v.gewicht, uebung.schrittweite_kg || 2.5, modus)
    : mitGewicht ? [{ typ: 'aufwaermen', gewicht: null, wdh: 10, prozent: null }] : [];
  const out = [];
  aufwaermen = aufwaermen || (istAssistiert(uebung) ? aufwaermSpec(uebung) : null);
  if (aufwaermen) {
    // Spezifisches Aufwärmen: Text + Wdh., kein Gewichtsfeld, zählt nie in Statistik/Vorschlag (typ 'aufwaermen')
    const flach = [];
    for (const a of aufwaermen) for (let k = 1; k <= a.saetze; k++) flach.push({ text: a.saetze > 1 ? `${a.text} (${k}/${a.saetze})` : a.text, wdh: a.wdh });
    const nW = Math.max(flach.length, ...doneWarm.map((s) => s.satz_nr || 0), 0);
    for (let i = 1; i <= nW; i++) {
      const d = doneWarm.find((s) => s.satz_nr === i);
      const f = flach[i - 1];
      out.push({ typ: 'aufwaermen', nr: i, text: f?.text || 'Aufwärmen', ohneGewicht: true, gewicht: null, wdh: d ? d.wdh : f?.wdh ?? null, erledigt: d || null });
    }
  }
  const nWarm = aufwaermen ? 0 : Math.max(warm.length, ...doneWarm.map((s) => s.satz_nr || 0), 0);
  for (let i = 1; i <= nWarm; i++) {
    const d = doneWarm.find((s) => s.satz_nr === i);
    const w = warm[i - 1];
    out.push({ typ: 'aufwaermen', nr: i, gewicht: d ? d.gewicht : w?.gewicht ?? null, wdh: d ? d.wdh : w?.wdh ?? null, erledigt: d || null });
  }
  const nArb = Math.max((v.saetze || 1) + extra, ...doneArb.map((s) => s.satz_nr || 0), 1);
  let letztesGewicht = null;
  for (let i = 1; i <= nArb; i++) {
    const d = doneArb.find((s) => s.satz_nr === i);
    if (d) { letztesGewicht = d.gewicht; }
    const ziel = v.wdhZiel?.[i - 1] ?? v.wdhZiel?.[v.wdhZiel.length - 1] ?? v.wdhMin ?? null;
    out.push({
      typ: 'arbeit', nr: i,
      gewicht: d ? d.gewicht : (letztesGewicht ?? v.gewicht ?? null),
      wdh: d ? d.wdh : ziel, erledigt: d || null,
    });
  }
  return out;
}

// ---------------------------------------------------------------- Training anlegen / beenden
export async function laufendesTraining(db, datum = calc.isoDatum()) {
  const heute = await db.byDatum('trainings', datum);
  const offen = heute.filter((t) => t.art === 'kraft' && !t.ende && (t.quelle || 'app') === 'app')
    .sort((a, b) => trainingZeit(b) - trainingZeit(a));
  return offen[0] || null;
}

export async function letzteKrafteinheiten(db, n = 5, ausserId = null) {
  const alle = await db.all('trainings', (t) => t.art === 'kraft' && t.id !== ausserId && (t.ende || t.minuten != null));
  return alle.sort((a, b) => trainingZeit(b) - trainingZeit(a)).slice(0, n);
}

/** saetzeAbzug: z. B. 1 in Kurwoche 1 (Einstieg nach Pause, Muskelkater begrenzen); nie unter 2 Sätze */
export async function startTraining(db, vorlageKey, vorlagen = {}, jetzt = new Date(), saetzeAbzug = 0) {
  const v = vorlagen[vorlageKey];
  const plan = (v?.uebungen || []).map((p) => ({
    uebung_id: p.id,
    saetze: p.saetze == null ? null : p.saetze >= 3 ? Math.max(2, p.saetze - saetzeAbzug) : p.saetze,
  }));
  const row = {
    id: db.neueId('tr'), datum: calc.isoDatum(jetzt), start: jetzt.toISOString(), art: 'kraft',
    titel: v?.name || 'Freies Training', vorlage: v ? vorlageKey : 'frei', quelle: 'app', extra: { plan },
  };
  return db.put('trainings', row);
}

export async function speicherePlan(db, training, plan) {
  const extra = { ...(training.extra || {}), plan };
  const row = await db.patch('trainings', training.id, { extra });
  training.extra = extra;
  return row;
}

export async function speichereSatz(db, { training, uebung_id, reihenfolge, typ, nr, gewicht, wdh, rir = null, pause_s = null, jetzt = new Date() }) {
  return db.put('saetze', {
    id: db.neueId('sz'), training_id: training.id, uebung_id, reihenfolge, satz_nr: nr, typ,
    gewicht, wdh, rir, pause_s, erledigt_at: jetzt.toISOString(),
  });
}

/** Dauer (min) beim Beenden: Zeit seit Start, höchstens MAX_LAUF_MIN, mindestens 1 */
export function beendeDauer(training, jetzt = new Date()) {
  return Math.min(calc.MAX_LAUF_MIN, Math.max(1, Math.round((jetzt.getTime() - trainingZeit(training)) / 60000)));
}

/** dauerMin: feste Dauer (z. B. nachträgliches Beenden); Ende = Start + Dauer */
export async function beendeTraining(db, training, jetzt = new Date(), dauerMin = null) {
  const minuten = dauerMin != null ? Math.min(calc.MAX_LAUF_MIN, Math.max(1, Math.round(dauerMin))) : beendeDauer(training, jetzt);
  const ende = new Date(dauerMin != null || minuten === calc.MAX_LAUF_MIN ? trainingZeit(training) + minuten * 60000 : jetzt.getTime()).toISOString();
  const row = await db.patch('trainings', training.id, { ende, minuten });
  training.ende = ende;
  training.minuten = minuten;
  return row;
}

/** Offenes App-Krafttraining von einem früheren Tag (neuestes) samt Dauer bis zum letzten erledigten Satz */
export async function offenesFruehereTraining(db, heute = calc.isoDatum(), jetzt = new Date()) {
  const alle = await db.all('trainings', (t) => calc.trainingNichtBeendet(t, jetzt) && t.datum < heute);
  const t = alle.sort((a, b) => trainingZeit(b) - trainingZeit(a))[0];
  if (!t) return null;
  const saetze = await db.all('saetze', (s) => s.training_id === t.id);
  return { training: t, dauerMin: dauerBisLetztemSatz(t, saetze) };
}

/** Dauer = letzter erledigter Satz − Start, mind. 1 min, max. MAX_LAUF_MIN */
export function dauerBisLetztemSatz(training, saetze = []) {
  const zeiten = saetze.filter((s) => !s.geloescht && s.erledigt_at).map((s) => Date.parse(s.erledigt_at)).filter((x) => !isNaN(x));
  if (!zeiten.length) return 1;
  return Math.min(calc.MAX_LAUF_MIN, Math.max(1, Math.round((Math.max(...zeiten) - trainingZeit(training)) / 60000)));
}

// ---------------------------------------------------------------- Zusammenfassung / Text
const arbeitsSaetze = (saetze) => saetze.filter((s) => !s.geloescht && s.typ !== 'aufwaermen');

/**
 * Zusammenfassung einer beendeten Einheit.
 * hist: Map uebung_id -> Gruppen VOR diesem Training (baueHistorie mit ausserId).
 */
export function zusammenfassung(training, saetzeHeute, hist, katalogMap, plan = []) {
  const heute = saetzeHeute.filter((s) => !s.geloescht && s.training_id === training.id);
  const arb = arbeitsSaetze(heute);
  const volumen = arb.reduce((a, s) => a + (s.gewicht || 0) * (s.wdh || 0), 0);
  const ids = [...plan.map((p) => p.uebung_id), ...heute.map((s) => s.uebung_id)].filter((x, i, a) => a.indexOf(x) === i)
    .filter((id) => heute.some((s) => s.uebung_id === id));
  const flach = [];
  for (const gr of hist.values()) for (const g of gr) flach.push(...g.saetze);
  const bestwerte = calc.neueBestwerte(heute, flach).map((b) => ({ ...b, name: katalogMap.get(b.uebung_id)?.name || b.uebung_id }));
  const uebungen = ids.map((id) => {
    const u = katalogMap.get(id) || { id, name: id };
    const s = heute.filter((x) => x.uebung_id === id).sort(sortSaetze);
    const letzte = hist.get(id)?.[0]?.saetze || null;
    const z = (arr) => {
      const a = arbeitsSaetze(arr);
      if (istCardio(u)) return { minuten: a.reduce((x, y) => x + (y.wdh || 0), 0) };
      const e = calc.einheitZusammenfassung(arr);
      if (!e) return null;
      return { volumen: e.volumen, topGewicht: e.topGewicht, topWdh: Math.max(...e.saetze.map((x) => x.wdh)) };
    };
    return { id, name: u.name, uebung: u, saetze: s, heute: z(s), letzte: letzte ? z(letzte) : null };
  });
  const minuten = calc.trainingMinuten(training);
  return { minuten, anzahlSaetze: arb.length, volumen, bestwerte, uebungen };
}

const datumDe = (iso) => String(iso || '').split('-').reverse().join('.');

/** Kompakter Text für Claude: "Beinpresse: 140×12, 12, 11" */
export function trainingsText(training, z) {
  const kopf = `Training ${datumDe(training.datum)} – ${training.titel || 'Kraft'}`
    + `${z.minuten ? `, ${z.minuten} min` : ''}, ${z.anzahlSaetze} Arbeitssätze, Volumen ${zf(z.volumen)} kg`;
  const zeilenT = z.uebungen.map((u) => {
    const a = arbeitsSaetze(u.saetze);
    if (!a.length) return `${u.name}: nur Aufwärmen`;
    if (istCardio(u.uebung)) return `${u.name}: ${a.reduce((x, s) => x + (s.wdh || 0), 0)} min`;
    const teile = [];
    let cur = null;
    for (const s of a) {
      const g = s.gewicht || 0;
      if (cur && cur.g === g) cur.w.push(s.wdh);
      else teile.push((cur = { g, w: [s.wdh] }));
    }
    const einh = u.uebung.einheit === 's' ? ' s' : '';
    const txt = teile.map((t) => (t.g ? `${zf(t.g)}×${t.w.join(', ')}` : t.w.join(', '))).join('; ');
    const rirs = a.map((s) => s.rir).filter((r) => r != null);
    return `${u.name}: ${txt}${einh}${rirs.length ? ` (RIR ${Math.min(...rirs)})` : ''}`;
  });
  const best = z.bestwerte.length ? [`Neue Bestwerte (e1RM): ${z.bestwerte.map((b) => `${b.name} ${zf(b.e1rm)} kg`).join(', ')}`] : [];
  const fb = feedbackText(training?.extra?.feedback);
  return [kopf, ...zeilenT, ...best, ...(fb ? [fb] : [])].join('\n');
}

// ---------------------------------------------------------------- Bestwerte / Chart
/** je Übung mit Historie: bester e1RM + Verlauf (bester e1RM pro Einheit, ÄLTESTE ZUERST) */
export function bestwerteListe(hist, katalogMap) {
  const out = [];
  for (const [id, gruppen] of hist) {
    const u = katalogMap.get(id);
    if (!u || istCardio(u)) continue;
    const verlauf = gruppen.map((g) => {
      const e = g.saetze.filter((s) => s.typ === 'arbeit').map((s) => calc.e1rm(s.gewicht, s.wdh)).filter((x) => x != null);
      return e.length ? { datum: g.datum, e1rm: Math.max(...e) } : null;
    }).filter(Boolean).reverse();
    if (!verlauf.length) continue;
    out.push({ id, name: u.name, best: Math.max(...verlauf.map((v) => v.e1rm)), verlauf, zuletzt: gruppen[0].zeit });
  }
  return out.sort((a, b) => b.zuletzt - a.zuletzt);
}

/** Zeit-Übung: Phase und Restzeit aus Startzeitpunkt, Dauer (s) und jetzt (ms). Vorlauf in s. */
export function zeitPhase(start, dauer, jetzt, vorlauf = 3) {
  const el = (jetzt - start) / 1000;
  if (el < vorlauf) return { phase: 'vorlauf', rest: Math.max(1, Math.ceil(vorlauf - el)), gehalten: 0 };
  const lauf = el - vorlauf;
  if (lauf >= dauer) return { phase: 'fertig', rest: 0, gehalten: dauer };
  return { phase: 'lauf', rest: Math.ceil(dauer - lauf), gehalten: Math.floor(lauf) };
}

// ---------------------------------------------------------------- KURLOG "gym": Prüfen / Anwenden
const DATUM_RE = /^\d{4}-\d{2}-\d{2}$/;
const kurzDatum = (iso) => datumDe(iso).slice(0, 5) + '.';

/** Übung per id oder Name (case-insensitive) im gemergten Katalog finden */
export function findeUebung(liste, ref) {
  const r = String(ref ?? '').trim().toLowerCase();
  if (!r) return null;
  return liste.find((u) => u.id.toLowerCase() === r) || liste.find((u) => String(u.name || '').toLowerCase() === r) || null;
}

/**
 * Prüft den KURLOG-Schlüssel "gym" gegen den Katalog. -> { aufwaermen, tauschen, statistik_ab, startgewicht, notiz, zeilen, warnungen }
 * Unbekannte Übungen/Werte werden mit Warnung übersprungen, nie abgebrochen.
 */
export function pruefeGym(g, liste = [], jetzt = new Date()) {
  const out = { aufwaermen: {}, tauschen: [], statistik_ab: {}, startgewicht: {}, notiz: {}, zeilen: [], warnungen: [] };
  if (!g || typeof g !== 'object') return out;
  const arr = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const eintraege = (v) => (v && typeof v === 'object' && !Array.isArray(v) ? Object.entries(v) : []);
  const wer = (ref, wo) => {
    const u = findeUebung(liste, ref);
    if (!u) out.warnungen.push(`gym.${wo}: Übung „${ref}“ nicht im Katalog – übersprungen.`);
    return u;
  };
  for (const [ref, v] of eintraege(g.aufwaermen)) {
    const u = wer(ref, 'aufwaermen'); if (!u) continue;
    const liste2 = arr(v).filter((x) => x && typeof x === 'object' && x.text).map((x) => ({
      text: String(x.text), saetze: Math.max(1, Math.round(calc.zahl(x.saetze) || 1)), wdh: Math.round(calc.zahl(x.wdh) || 0) || null }));
    if (arr(v).length && !liste2.length) { out.warnungen.push(`gym.aufwaermen ${u.name}: keine gültigen Einträge (text, saetze, wdh) – übersprungen.`); continue; }
    out.aufwaermen[u.id] = liste2; // leere Liste = Überschreibung entfernen
    out.zeilen.push(liste2.length ? `Aufwärmen für ${u.name} angepasst` : `Aufwärmen für ${u.name}: Standard wiederhergestellt`);
  }
  arr(g.tauschen).forEach((t, i) => {
    if (!t || typeof t !== 'object') { out.warnungen.push(`gym.tauschen ${i + 1}: kein gültiger Eintrag – übersprungen.`); return; }
    const datum = String(t.datum ?? '');
    if (!DATUM_RE.test(datum)) { out.warnungen.push(`gym.tauschen ${i + 1}: Datum „${datum}“ nicht im Format JJJJ-MM-TT – übersprungen.`); return; }
    const a = wer(t.a, 'tauschen'), b = wer(t.b, 'tauschen');
    if (!a || !b) return;
    if (a.id === b.id) { out.warnungen.push(`gym.tauschen ${i + 1}: gleiche Übung zweimal – übersprungen.`); return; }
    out.tauschen.push({ datum, a: a.id, b: b.id });
    out.zeilen.push(`${kurzDatum(datum)}: Sätze ${a.name} ↔ ${b.name} getauscht`);
  });
  for (const [ref, v] of eintraege(g.statistik_ab)) {
    const u = wer(ref, 'statistik_ab'); if (!u) continue;
    if (v == null || v === '') { out.statistik_ab[u.id] = null; out.zeilen.push(`${u.name}: Statistik-Stichtag entfernt`); continue; }
    if (!DATUM_RE.test(String(v))) { out.warnungen.push(`gym.statistik_ab ${u.name}: Datum „${v}“ ungültig – übersprungen.`); continue; }
    out.statistik_ab[u.id] = String(v);
    out.zeilen.push(`${u.name}: Statistik ab ${kurzDatum(String(v))}`);
  }
  for (const [ref, v] of eintraege(g.startgewicht)) {
    const u = wer(ref, 'startgewicht'); if (!u) continue;
    const kg = calc.zahl(v && typeof v === 'object' ? v.kg : v);
    if (kg == null || kg < 0) { out.warnungen.push(`gym.startgewicht ${u.name}: ungültiges Gewicht – übersprungen.`); continue; }
    const at = v && typeof v === 'object' && !isNaN(Date.parse(v.gesetzt_at)) ? new Date(v.gesetzt_at).toISOString() : jetzt.toISOString();
    out.startgewicht[u.id] = { kg, gesetzt_at: at };
    out.zeilen.push(`Startgewicht ${u.name} ${zf(kg)} kg`);
  }
  for (const [ref, v] of eintraege(g.notiz)) {
    const u = wer(ref, 'notiz'); if (!u) continue;
    out.notiz[u.id] = String(v ?? '').trim() || null;
    out.zeilen.push(`Notiz ${u.name}: ${out.notiz[u.id] ? `„${out.notiz[u.id]}“` : 'entfernt'}`);
  }
  return out;
}

/** Tauscht die Sätze zweier Übungen in einem Training (uebung_id + Reihenfolge). -> Anzahl geänderter Sätze */
export async function tauscheSaetzeImTraining(db, trainingId, a, b) {
  const alle = await db.all('saetze', (s) => s.training_id === trainingId && !s.geloescht);
  const sa = alle.filter((s) => s.uebung_id === a), sb = alle.filter((s) => s.uebung_id === b);
  if (!sa.length && !sb.length) return 0;
  const ra = sa.find((s) => s.reihenfolge != null)?.reihenfolge, rb = sb.find((s) => s.reihenfolge != null)?.reihenfolge;
  for (const s of sa) await db.patch('saetze', s.id, rb != null ? { uebung_id: b, reihenfolge: rb } : { uebung_id: b });
  for (const s of sb) await db.patch('saetze', s.id, ra != null ? { uebung_id: a, reihenfolge: ra } : { uebung_id: a });
  return sa.length + sb.length;
}

/** Tausch in allen Kraft-Trainings eines Datums -> Anzahl geänderter Sätze */
export async function tauscheSaetze(db, datum, a, b) {
  const trs = await db.all('trainings', (t) => t.datum === datum && t.art === 'kraft');
  let n = 0;
  for (const t of trs) n += await tauscheSaetzeImTraining(db, t.id, a, b);
  return n;
}

/** Schreibt Teile von einstellungen.gym (merge pro Übung). teile: { statistik_ab?, startgewicht?, aufwaermen? } mit null/[] = entfernen */
export async function speichereGymEinstellung(db, teile) {
  const p = (await db.get('profil', 'me')) || {};
  const alt = p.einstellungen?.gym || {};
  const neu = { ...alt };
  for (const [feld, werte] of Object.entries(teile)) {
    const m = { ...(alt[feld] || {}) };
    for (const [id, v] of Object.entries(werte || {})) {
      if (v == null || (Array.isArray(v) && !v.length)) delete m[id]; else m[id] = v;
    }
    neu[feld] = m;
  }
  await db.patch('profil', 'me', { einstellungen: { ...(p.einstellungen || {}), gym: neu } });
  return neu;
}

/** Führt ein geprüftes gym-Objekt aus (pruefeGym). opts.basis: Map id -> Katalogzeile (sonst aus dem Katalog geladen) */
export async function wendeGymAn(db, geprueft, opts = {}) {
  if (!geprueft) return 0;
  let n = 0;
  const teile = {};
  for (const f of ['aufwaermen', 'statistik_ab', 'startgewicht']) if (Object.keys(geprueft[f] || {}).length) teile[f] = geprueft[f];
  if (Object.keys(teile).length) { await speichereGymEinstellung(db, teile); n += Object.values(teile).reduce((a, o) => a + Object.keys(o).length, 0); }
  for (const t of geprueft.tauschen || []) { await tauscheSaetze(db, t.datum, t.a, t.b); n++; }
  if (Object.keys(geprueft.notiz || {}).length) {
    const basis = opts.basis || new Map(((await ladeKatalog()).uebungen || []).map((u) => [u.id, u]));
    for (const [id, text] of Object.entries(geprueft.notiz)) {
      const best = await db.get('uebungen', id);
      await db.put('uebungen', ueberschreibung(basis.get(id) || { id }, best, { notiz: text }));
      n++;
    }
  }
  return n;
}

// ---------------------------------------------------------------- Wochenvolumen je Muskelziel
/** Muskelziele (Reihenfolge = Anzeige). Kurzlabel für die Balken. */
export const MUSKELZIELE = [
  { id: 'brust', label: 'Brust' }, { id: 'schulter-vorne', label: 'Schulter vorne' }, { id: 'schulter-seitlich', label: 'Schulter seitlich' },
  { id: 'schulter-hinten', label: 'Schulter hinten' }, { id: 'lat', label: 'Latissimus' }, { id: 'oberer-ruecken', label: 'Oberer Rücken' },
  { id: 'bizeps', label: 'Bizeps' }, { id: 'trizeps', label: 'Trizeps' }, { id: 'quadrizeps', label: 'Quadrizeps' },
  { id: 'beinbizeps', label: 'Beinbeuger' }, { id: 'gesaess', label: 'Gesäß' }, { id: 'waden', label: 'Waden' }, { id: 'bauch', label: 'Bauch' },
];
const MUSKEL_IDS = new Set(MUSKELZIELE.map((m) => m.id));
const KAT_MUSKEL = { beine: ['quadrizeps'], ruecken: ['lat'], brust: ['brust'], schulter: ['schulter-seitlich'], arme: ['bizeps'], rumpf: ['bauch'] };
/** Richtwert Wochensätze je Muskel (Hypertrophie) */
export const VOLUMEN_RICHTWERT = [10, 20];

/** Muskelziele einer Übung: Feld `muskeln` (erster = primär), sonst über die Kategorie; Cardio = [] */
export function muskelnFuer(u) {
  if (!u || istCardio(u)) return [];
  if (Array.isArray(u.muskeln)) {
    const m = u.muskeln.filter((x) => MUSKEL_IDS.has(x));
    if (m.length || u.muskeln.length === 0) return m;
  }
  return KAT_MUSKEL[u.kategorie] || [];
}

const montagVon = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  const wt = (new Date(y, m - 1, d).getDay() + 6) % 7; // Montag = 0
  return calc.addTage(iso, -wt);
};

/** Gewichtete Sätze: primärer Muskel 1, weitere 0,5 */
function addiere(map, u, n) {
  muskelnFuer(u).forEach((id, i) => map.set(id, (map.get(id) || 0) + n * (i === 0 ? 1 : 0.5)));
}

/**
 * Harte Arbeitssätze je Muskelziel in der Kalenderwoche (Mo–So) von `heute`, Ist gegen Soll.
 * Soll = Summe der Plan-Vorlagen (jede einmal pro Woche), sonst Richtwert-Untergrenze 10.
 * -> [{id, label, ist, soll, quelle: 'plan'|'richtwert'}] (nur Muskeln mit Ist oder Soll)
 */
export function wochenVolumen({ saetze = [], trainings = [], katalogMap = new Map(), vorlagen = {}, heute = calc.isoDatum() }) {
  const von = montagVon(heute), bis = calc.addTage(von, 6);
  const tm = new Map(trainings.map((t) => [t.id, t]));
  const ist = new Map();
  for (const s of saetze) {
    if (!s || s.geloescht || s.typ !== 'arbeit') continue;
    const tr = tm.get(s.training_id);
    const t = Date.parse(s.erledigt_at);
    const dat = tr?.datum || (isNaN(t) ? null : calc.isoDatum(new Date(t)));
    if (!dat || dat < von || dat > bis) continue;
    addiere(ist, katalogMap.get(s.uebung_id) || { kategorie: null }, 1);
  }
  const soll = new Map();
  for (const v of Object.values(vorlagen)) {
    for (const p of v?.uebungen || []) addiere(soll, katalogMap.get(p.id), p.saetze || 0);
  }
  const r1 = (n) => Math.round(n * 2) / 2;
  return MUSKELZIELE.map((m) => {
    const i = r1(ist.get(m.id) || 0), p = r1(soll.get(m.id) || 0);
    return { id: m.id, label: m.label, ist: i, soll: p > 0 ? p : VOLUMEN_RICHTWERT[0], quelle: p > 0 ? 'plan' : 'richtwert' };
  }).filter((x) => x.ist > 0 || x.quelle === 'plan');
}

// ---------------------------------------------------------------- Feedback nach dem Training (trainings.extra.feedback)
export const FEEDBACK = [
  { key: 'pump', label: 'Pump', werte: [['wenig', 'Wenig'], ['gut', 'Gut'], ['stark', 'Stark']] },
  { key: 'gelenke', label: 'Gelenke', werte: [['ok', 'Ok'], ['zwickt', 'Zwickt']] },
  { key: 'kater', label: 'Muskelkater vom letzten Mal', werte: [['keiner', 'Keiner'], ['leicht', 'Leicht'], ['stark', 'Stark']] },
];

/** Nur bekannte Felder/Werte behalten */
export function feedbackBereinigt(fb) {
  const out = {};
  for (const f of FEEDBACK) {
    const v = fb?.[f.key];
    if (f.werte.some(([w]) => w === v)) out[f.key] = v;
  }
  return out;
}

/** Eine Zeile für Export/Text, '' wenn nichts erfasst */
export function feedbackText(fb) {
  const b = feedbackBereinigt(fb);
  const teile = [];
  if (b.pump) teile.push(`Pump ${b.pump}`);
  if (b.gelenke) teile.push(`Gelenke ${b.gelenke}`);
  if (b.kater) teile.push(`Muskelkater vom letzten Mal ${b.kater}`);
  return teile.length ? `Feedback: ${teile.join(', ')}` : '';
}

/** Speichert das Feedback, ohne anderes training.extra (z. B. plan) zu verlieren. Leeres Feedback entfernt den Schlüssel. */
export async function speichereFeedback(db, training, feedback) {
  const aktuell = (await db.get('trainings', training.id)) || training;
  const extra = { ...(aktuell.extra || {}), ...(training.extra?.plan && !aktuell.extra?.plan ? { plan: training.extra.plan } : {}) };
  const fb = feedbackBereinigt(feedback);
  if (Object.keys(fb).length) extra.feedback = fb; else delete extra.feedback;
  const row = await db.patch('trainings', training.id, { extra });
  training.extra = extra;
  return row;
}

// ---------------------------------------------------------------- Highlights im Ende-Screen
/** Bis zu 3 Highlights: neue e1RM-Bestwerte (größter Sprung zuerst), danach Steigerungen gegenüber letztem Mal. -> [{name, text}] */
export function highlights(z, max = 3) {
  const out = [];
  const best = [...(z.bestwerte || [])].sort((a, b) => ((b.vorher ? b.e1rm / b.vorher : 1) - (a.vorher ? a.e1rm / a.vorher : 1)));
  for (const b of best) {
    out.push({ name: b.name, text: b.vorher ? `Bestwert e1RM ${zf(b.e1rm)} kg (vorher ${zf(b.vorher)})` : `Erste Einheit, e1RM ${zf(b.e1rm)} kg` });
  }
  if (out.length < max) {
    const schon = new Set(best.map((b) => b.name));
    for (const u of z.uebungen || []) {
      if (out.length >= max) break;
      if (schon.has(u.name) || !u.heute || !u.letzte || u.uebung?.typ === 'cardio') continue;
      const h = u.heute, l = u.letzte;
      if (h.topGewicht > l.topGewicht) out.push({ name: u.name, text: `${zf(h.topGewicht)} kg statt ${zf(l.topGewicht)} kg` });
      else if (h.topGewicht === l.topGewicht && h.topWdh > l.topWdh) out.push({ name: u.name, text: `${zf(h.topWdh)} statt ${zf(l.topWdh)} Wdh. bei ${zf(h.topGewicht)} kg` });
    }
  }
  return out.slice(0, max);
}

/** Kurztext für Aufwärmzeilen: "Schulterblatt-Züge am Hang (1/2)" -> "Schulterblatt-Züge" */
export function kurzText(text, max = 28) {
  let s = String(text || '').replace(/\s*\(\d+\/\d+\)\s*$/, '').trim();
  const cut = s.search(/ am | mit |, | \(/);
  if (cut > 3) s = s.slice(0, cut);
  if (s.length > max) { s = s.slice(0, max); const sp = s.lastIndexOf(' '); s = (sp > 10 ? s.slice(0, sp) : s).replace(/[\s,.-]+$/, '') + '…'; }
  return s;
}

/** Echte Sicherheits-/Schmerzwarnung aus der Übungsnotiz als eine kurze Zeile; sonst null (alles andere läuft über das Info-Sheet) */
export function sicherheitsZeile(notiz) {
  const z = String(notiz || '').split(/\r?\n/).map((x) => x.trim()).find((x) => /schmerz|vorsicht|achtung|warnung|verletz|nicht belasten/i.test(x));
  if (!z) return null;
  return z.length > 70 ? z.slice(0, 69).replace(/\s+\S*$/, '') + '…' : z;
}

// ---------------------------------------------------------------- Satz-Entwürfe (ungespeicherte Eingaben überleben Neuladen)
const ENTWURF_MAX_ALTER_MS = 3 * 24 * 3600 * 1000;
const lager = () => { try { return globalThis.localStorage || null; } catch { return null; } };

/** Reduziert die Entwürfe auf vom Nutzer geänderte Felder: { key: { gewicht?, wdh?, rir? } } */
export function entwurfKompakt(drafts = {}) {
  const out = {};
  for (const [k, dr] of Object.entries(drafts || {})) {
    const g = dr?.geaendert;
    if (!g) continue;
    const e = {};
    for (const f of ['gewicht', 'wdh', 'rir']) if (g[f]) e[f] = dr[f] ?? null;
    if (Object.keys(e).length) out[k] = e;
  }
  return out;
}

/** Legt gespeicherte Eingaben vorrangig über den Vorschlag (Grundwerte) */
export function entwurfAnwenden(basis, gespeichert) {
  const dr = { ...basis };
  if (!gespeichert) return dr;
  dr.geaendert = {};
  for (const f of ['gewicht', 'wdh', 'rir']) {
    if (Object.prototype.hasOwnProperty.call(gespeichert, f)) { dr[f] = gespeichert[f]; dr.geaendert[f] = true; }
  }
  return dr;
}

export function entwurfSchreiben(key, drafts, st = lager(), jetzt = Date.now()) {
  try {
    if (!st) return;
    const k = entwurfKompakt(drafts);
    if (Object.keys(k).length) st.setItem(key, JSON.stringify({ t: jetzt, d: k }));
    else st.removeItem(key);
  } catch { /* Speicher voll/gesperrt: egal */ }
}

export function entwurfLesen(key, st = lager(), jetzt = Date.now()) {
  try {
    if (!st) return {};
    const o = JSON.parse(st.getItem(key) || 'null');
    if (!o || typeof o.d !== 'object' || jetzt - (o.t || 0) > ENTWURF_MAX_ALTER_MS) return {};
    return o.d || {};
  } catch { return {}; }
}

export function entwurfLoeschen(key, st = lager()) { try { st?.removeItem(key); } catch { /* egal */ } }

// ---------------------------------------------------------------- Rotation (nächste Vorlage nach dem zuletzt absolvierten Training)
const vorlagenGruppe = (key) => (String(key).startsWith('ok') ? 'ok' : String(key).startsWith('uk') ? 'uk' : null);

/**
 * Nächste Vorlage der Rotation. Richtet sich nach dem tatsächlich zuletzt absolvierten Training, nicht nach dem Datum:
 * Wurde ein Training vorgezogen, folgt danach das nächste in der Reihenfolge (keine Wiederholung).
 * trainings: [{ vorlage, start?, datum, absolviert }] (absolviert = beendet oder mind. ein Arbeitssatz erfasst).
 * Schutz: Gleiche Muskelgruppe (ok/uk) wie das letzte Training, das höchstens 1 Tag zurückliegt, wird übersprungen.
 */
export function naechsteVorlageKey(keys = [], trainings = [], heute = calc.isoDatum()) {
  if (!keys.length) return null;
  const letzte = (trainings || []).filter((t) => t && t.absolviert && keys.includes(t.vorlage))
    .sort((a, b) => trainingZeit(b) - trainingZeit(a))[0];
  if (!letzte) return keys[0];
  const i = keys.indexOf(letzte.vorlage);
  const tageher = Math.round((Date.parse(heute + 'T12:00:00Z') - Date.parse(String(letzte.datum || heute) + 'T12:00:00Z')) / 86400000);
  const g = vorlagenGruppe(letzte.vorlage);
  for (let n = 1; n <= keys.length; n++) {
    const k = keys[(i + n) % keys.length];
    if (n === keys.length) return keys[(i + 1) % keys.length]; // alles gleiche Gruppe: normale Rotation
    if (g && tageher <= 1 && vorlagenGruppe(k) === g) continue;
    return k;
  }
  return keys[(i + 1) % keys.length];
}

/** Trainings für die Rotation aus der DB (zählt auch nicht beendete Einheiten mit Arbeitssätzen) */
export async function rotationsTrainings(db) {
  const [trs, saetze] = await Promise.all([
    db.all('trainings', (t) => t.art === 'kraft' && !!t.vorlage),
    db.all('saetze', (s) => s.typ !== 'aufwaermen'),
  ]);
  const mitSatz = new Set(saetze.map((s) => s.training_id));
  return trs.map((t) => ({ vorlage: t.vorlage, start: t.start, datum: t.datum, absolviert: !!(t.ende || t.minuten != null || mitSatz.has(t.id)) }));
}

// ---------------------------------------------------------------- Kraft-Slots (Termine) folgen der Rotation
const normName = (s) => String(s ?? '').toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]+/g, ' ').trim();
const ddmm = (d) => `${String(d || '').slice(8, 10)}.${String(d || '').slice(5, 7)}.`;
const slotMin = (t) => calc.zeitZuMin(String(t?.start || '').slice(0, 5));
const slotSort = (a, b) => String(a.datum).localeCompare(String(b.datum)) || String(a.start || '').localeCompare(String(b.start || ''));

/** Vorlagen-Key, den der Titel eines Termins nennt (Name aus den Vorlagen, tolerant gegen Präfix „Krafttraining“); sonst null */
export function vorlageAusTitel(titel, vorlagen = {}) {
  const t = ` ${normName(titel)} `;
  let best = null, len = 0;
  for (const [k, v] of Object.entries(vorlagen || {})) {
    for (const n of [normName(v?.name), normName(k)]) {
      if (n && t.includes(` ${n} `) && n.length > len) { best = k; len = n.length; }
    }
  }
  return best;
}

/** Kraft-Slot = Termin der Kategorie 'training', dessen Titel eine Rotationsvorlage nennt */
export const istKraftSlot = (t, vorlagen = {}) => !!t && !t.geloescht && t.kategorie === 'training' && vorlageAusTitel(t.titel, vorlagen) != null;
export const istAusgesetzt = (t) => t?.extra?.ausgesetzt === true;

/**
 * Berechnet für alle Kraft-Slots ab `heute` den Vorlagennamen nach Rotation (nur Anzeige, gespeicherter Titel bleibt).
 * Start = zuletzt absolviertes Training; ausgesetzte Slots werden übersprungen; ein Tag mit absolviertem Krafttraining gilt als erledigt.
 * vorlagen: { key: { name } }; trainings: wie naechsteVorlageKey. -> Map terminId -> { key, name, titel, ausgesetzt, erledigt }
 */
export function krafSlotsZuordnen(termine = [], trainings = [], vorlagen = {}, heute = calc.isoDatum()) {
  const keys = Object.keys(vorlagen || {});
  const map = new Map();
  if (!keys.length) return map;
  const slots = (termine || []).filter((t) => istKraftSlot(t, vorlagen)).sort(slotSort);
  const echt = (trainings || []).filter((t) => t && t.absolviert && keys.includes(t.vorlage));
  const sim = (trainings || []).slice();
  const eintrag = (key, extra) => ({ key, name: key ? vorlagen[key].name : null, titel: key ? `Krafttraining ${vorlagen[key].name}` : null, ausgesetzt: false, erledigt: false, ...extra });
  for (const t of slots) {
    const aus = istAusgesetzt(t);
    const eigen = vorlageAusTitel(t.titel, vorlagen);
    if (String(t.datum) < heute) { if (aus) map.set(t.id, eintrag(eigen, { ausgesetzt: true })); continue; }
    const getan = echt.filter((r) => r.datum === t.datum).sort((a, b) => trainingZeit(b) - trainingZeit(a))[0];
    if (getan) { map.set(t.id, eintrag(getan.vorlage, { erledigt: true })); continue; }
    if (aus) { map.set(t.id, eintrag(eigen, { ausgesetzt: true })); continue; }
    const key = naechsteVorlageKey(keys, sim, t.datum);
    sim.push({ vorlage: key, datum: t.datum, start: `${t.datum}T${String(t.start || '12:00').slice(0, 5)}:00`, absolviert: true });
    map.set(t.id, eintrag(key));
  }
  return map;
}

/** Anzeigetitel eines Termins: berechneter Rotationsname, sonst gespeicherter Titel */
export const anzeigeTitel = (t, zuordnung) => zuordnung?.get?.(t?.id)?.titel || t?.titel;

/**
 * Vorschau einer Verschiebung: alle Kraft-Slots ab `abDatum` (optional ab `abStart` am selben Tag) um `tage` Tage.
 * -> [{ id, titel, alt: {datum, start}, neu: {datum, start}, konflikte: [{titel, start, ende}], nachKurende }]
 */
export function kraftVerschieben(termine = [], vorlagen = {}, abDatum, tage = 1, opts = {}) {
  const n = Math.round(Number(tage));
  if (!abDatum || !isFinite(n) || n === 0 || Math.abs(n) > 14) return [];
  const slots = (termine || []).filter((t) => istKraftSlot(t, vorlagen) && String(t.datum) >= abDatum
    && !(opts.abStart && t.datum === abDatum && String(t.start || '') < String(opts.abStart))).sort(slotSort);
  const ids = new Set(slots.map((t) => t.id));
  const fest = (termine || []).filter((t) => !t.geloescht && !ids.has(t.id) && slotMin(t) != null);
  return slots.map((t) => {
    const neu = calc.addTage(t.datum, n);
    const a0 = slotMin(t);
    const a1 = a0 == null ? null : (calc.zeitZuMin(String(t.ende || '').slice(0, 5)) ?? a0 + 60);
    const konflikte = a0 == null ? [] : fest.filter((f) => f.datum === neu).filter((f) => {
      const b0 = slotMin(f), b1 = calc.zeitZuMin(String(f.ende || '').slice(0, 5)) ?? b0 + 30;
      return a0 < b1 && b0 < a1;
    }).map((f) => ({ titel: f.titel || 'Termin', start: String(f.start).slice(0, 5), ende: f.ende ? String(f.ende).slice(0, 5) : null }));
    return { id: t.id, titel: t.titel, alt: { datum: t.datum, start: t.start }, neu: { datum: neu, start: t.start }, konflikte, nachKurende: !!(opts.kurEnde && neu > opts.kurEnde) };
  });
}

/** Zeile für die Verschiebe-Vorschau */
export function verschiebeZeile(i) {
  const k = i.konflikte.length ? `  [Überschneidung: ${i.konflikte.map((x) => `${x.titel} ${x.start}${x.ende ? '–' + x.ende : ''}`).join(', ')}]` : '';
  return `${ddmm(i.alt.datum)} ${String(i.alt.start || '').slice(0, 5)} -> ${ddmm(i.neu.datum)} ${String(i.neu.start || '').slice(0, 5)}${i.nachKurende ? ' [nach Kurende]' : ''}${k}`;
}

/**
 * Prüft einen KURLOG-Block "kraft": { aussetzen, fortsetzen, verschieben_ab, tage }.
 * aussetzen/fortsetzen: Termin-id, Datum (nächster passender Kraft-Slot des Tages) oder Liste davon.
 * -> { aussetzen: [ids], fortsetzen: [ids], verschiebung: [items], zeilen, warnungen }
 */
export function pruefeKraft(kraft, termine = [], vorlagen = {}, opts = {}) {
  const out = { aussetzen: [], fortsetzen: [], verschiebung: [], zeilen: [], warnungen: [] };
  if (!kraft || typeof kraft !== 'object' || Array.isArray(kraft)) { out.warnungen.push('kraft: kein Objekt – ignoriert'); return out; }
  const bekannt = ['aussetzen', 'fortsetzen', 'verschieben_ab', 'tage', 'verschieben'];
  for (const k of Object.keys(kraft)) if (!bekannt.includes(k)) out.warnungen.push(`kraft: unbekannter Schlüssel „${k}“ ignoriert`);
  const slots = (termine || []).filter((t) => istKraftSlot(t, vorlagen)).sort(slotSort);
  const liste = (v) => (v == null ? [] : Array.isArray(v) ? v : [v]).map((x) => String(x ?? '').trim()).filter(Boolean);
  const loese = (ref, wunschAus) => {
    const t = slots.find((s) => s.id === ref)
      || (/^\d{4}-\d{2}-\d{2}$/.test(ref) ? slots.find((s) => s.datum === ref && istAusgesetzt(s) !== wunschAus) : null);
    if (!t) out.warnungen.push(`kraft: kein passender Kraft-Slot für „${ref}“ – übersprungen`);
    return t || null;
  };
  const sammle = (feld, wunschAus, ziel, verb) => {
    for (const ref of liste(kraft[feld])) {
      const t = loese(ref, wunschAus);
      if (!t || ziel.includes(t.id)) continue;
      if (istAusgesetzt(t) === wunschAus) { out.warnungen.push(`kraft: ${ddmm(t.datum)} ${String(t.start || '').slice(0, 5)} ist bereits ${wunschAus ? 'ausgesetzt' : 'aktiv'}`); continue; }
      ziel.push(t.id);
      out.zeilen.push(`Krafttraining ${verb}: ${ddmm(t.datum)} ${String(t.start || '').slice(0, 5)} ${t.titel || ''}`.trim());
    }
  };
  sammle('aussetzen', true, out.aussetzen, 'aussetzen (Rest rückt nach)');
  sammle('fortsetzen', false, out.fortsetzen, 'fortsetzen');
  const v = kraft.verschieben && typeof kraft.verschieben === 'object' ? kraft.verschieben : {};
  const ab = String(kraft.verschieben_ab ?? v.ab ?? '').trim();
  if (ab) {
    const tage = Math.round(Number(String(kraft.tage ?? v.tage ?? 1).replace(',', '.')));
    if (!/^\d{4}-\d{2}-\d{2}$/.test(ab)) out.warnungen.push(`kraft: verschieben_ab „${ab}“ ist kein Datum – ignoriert`);
    else if (!isFinite(tage) || tage === 0 || Math.abs(tage) > 14) out.warnungen.push('kraft: tage muss eine ganze Zahl von -14 bis 14 (ohne 0) sein – Verschieben ignoriert');
    else {
      out.verschiebung = kraftVerschieben(termine, vorlagen, ab, tage, { kurEnde: opts.kurEnde });
      if (!out.verschiebung.length) out.warnungen.push(`kraft: ab ${ddmm(ab)} gibt es keine Kraft-Slots – nichts zu verschieben`);
      else {
        out.zeilen.push(`Krafttrainings ab ${ddmm(ab)} um ${tage > 0 ? '+' : ''}${tage} Tag${Math.abs(tage) === 1 ? '' : 'e'} verschieben (${out.verschiebung.length}):`);
        out.zeilen.push(...out.verschiebung.map((i) => '  ' + verschiebeZeile(i)));
        const nk = out.verschiebung.filter((i) => i.konflikte.length).length;
        if (nk) out.warnungen.push(`kraft: ${nk} verschobene${nk === 1 ? 's Training überschneidet' : ' Trainings überschneiden'} sich mit anderen Terminen`);
        if (out.verschiebung.some((i) => i.nachKurende)) out.warnungen.push('kraft: mindestens ein Training liegt danach nach dem Kurende');
      }
    }
  }
  return out;
}

/** Verschiebung ausführen (nur `datum` ändern, id und alle anderen Felder/extra bleiben; db.patch setzt updated_at). rueckwaerts = alte Daten wiederherstellen */
export async function wendeVerschiebungAn(db, items, rueckwaerts = false) {
  let n = 0;
  for (const i of items || []) {
    await db.patch('termine', i.id, { datum: rueckwaerts ? i.alt.datum : i.neu.datum });
    n++;
  }
  return n;
}

/** Aussetzen/Fortsetzen: extra.ausgesetzt mergen (nie das ganze extra ersetzen) */
export async function setzeAusgesetzt(db, id, aus) {
  const alt = await db.get('termine', id);
  if (!alt) return false;
  const extra = { ...(alt.extra || {}) };
  if (aus) extra.ausgesetzt = true; else delete extra.ausgesetzt;
  await db.patch('termine', id, { extra });
  return true;
}

/** Führt ein geprüftes kraft-Objekt (pruefeKraft) aus. Reihenfolge: aussetzen/fortsetzen (per id), dann Verschiebung */
export async function wendeKraftAn(db, geprueft) {
  if (!geprueft) return 0;
  let n = 0;
  for (const id of geprueft.aussetzen || []) if (await setzeAusgesetzt(db, id, true)) n++;
  for (const id of geprueft.fortsetzen || []) if (await setzeAusgesetzt(db, id, false)) n++;
  n += await wendeVerschiebungAn(db, geprueft.verschiebung);
  return n;
}
