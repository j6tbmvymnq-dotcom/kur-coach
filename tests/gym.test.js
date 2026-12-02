import { mergeKatalog, ueberschreibung, baueHistorie, historie, aufwaermModus, planAus, zeilen, vorschlagFuer,
  laufendesTraining, startTraining, beendeTraining, speichereSatz, zusammenfassung, trainingsText, bestwerteListe, zeitPhase, aufwaermSpec, pruefeGym, wendeGymAn,
  muskelnFuer, offenesFruehereTraining, dauerBisLetztemSatz, wochenVolumen, feedbackBereinigt, feedbackText, speichereFeedback, highlights, kurzText, sicherheitsZeile,
  naechsteVorlageKey, rotationsTrainings, vorlageAusTitel, istKraftSlot, krafSlotsZuordnen, anzeigeTitel, kraftVerschieben, pruefeKraft, wendeKraftAn, wendeVerschiebungAn, setzeAusgesetzt, entwurfKompakt, entwurfAnwenden, entwurfSchreiben, entwurfLesen, entwurfLoeschen } from '../gym.js';

function fakeDb(start = {}) {
  const t = { uebungen: [], trainings: [], saetze: [], profil: [], ...start };
  let n = 0;
  return {
    t,
    neueId: (p) => `${p}-${++n}`,
    async all(tab, f) { return t[tab].filter((r) => !r.geloescht && (!f || f(r))); },
    async get(tab, id) { return (t[tab] || []).find((r) => r.id === id) || null; },
    async byDatum(tab, d) { return t[tab].filter((r) => !r.geloescht && r.datum === d); },
    async put(tab, row) { const i = t[tab].findIndex((r) => r.id === row.id); const r = { ...row, geloescht: false }; if (i >= 0) t[tab][i] = r; else t[tab].push(r); return r; },
    async patch(tab, id, f) { let r = t[tab].find((x) => x.id === id); if (!r) { r = { id }; t[tab].push(r); } Object.assign(r, f); return r; },
    async remove(tab, id) { const r = t[tab].find((x) => x.id === id); if (r) r.geloescht = true; },
  };
}

const KAT = [
  { id: 'a', name: 'A', kategorie: 'beine', typ: 'grund', schrittweite_kg: 5, wdh_min: 8, wdh_max: 12 },
  { id: 'b', name: 'B', kategorie: 'beine', typ: 'isolation', schrittweite_kg: 5, wdh_min: 10, wdh_max: 15 },
  { id: 'c', name: 'C', kategorie: 'beine', typ: 'grund', schrittweite_kg: 5, wdh_min: 8, wdh_max: 12 },
  { id: 'd', name: 'D', kategorie: 'brust', typ: 'grund', schrittweite_kg: 5, wdh_min: 8, wdh_max: 12 },
  { id: 'plank', name: 'Plank', kategorie: 'rumpf', typ: 'isolation', schrittweite_kg: 0, wdh_min: 30, wdh_max: 60, einheit: 's' },
  { id: 'erg', name: 'Ergometer', kategorie: 'cardio', typ: 'cardio', schrittweite_kg: 0, einheit: 'min' },
];
const sz = (id, tr, u, typ, nr, g, w, rir, at) => ({ id, training_id: tr, uebung_id: u, typ, satz_nr: nr, gewicht: g, wdh: w, rir, erledigt_at: at });

const tageZw = (a, b) => Math.round((Date.parse(b + 'T12:00:00Z') - Date.parse(a + 'T12:00:00Z')) / 86400000);
export default async function (t) {
  t.gruppe('Gym: Katalog-Merge');
  const m = mergeKatalog(KAT, [{ id: 'a', name: 'A', einstellung: 'Sitz 4', schrittweite_kg: 2.5 }, { id: 'x', name: 'Eigene' }, { id: 'b', name: 'B', geloescht: true, einstellung: 'nein' }]);
  t.gleich(m.length, KAT.length + 1, 'eigene Übung wird angehängt');
  t.gleich(m[0].einstellung, 'Sitz 4', 'Override ergänzt Feld');
  t.gleich(m[0].schrittweite_kg, 2.5, 'Override überschreibt Feld');
  t.gleich(m[0].wdh_max, 12, 'nicht überschriebene Felder bleiben');
  t.gleich(m[1].einstellung, undefined, 'gelöschter Override wird ignoriert');
  const ue = ueberschreibung({ ...KAT[4] }, null, { einstellung: 'x' });
  t.gleich(ue.einheit, undefined, 'ueberschreibung enthält nur Tabellenspalten');
  t.gleich(ue.einstellung, 'x', 'ueberschreibung setzt Feld');

  t.gruppe('Gym: Historie');
  const trs = [
    { id: 't1', datum: '2026-11-20', start: '2026-11-20T08:00:00.000Z' },
    { id: 't2', datum: '2026-11-22', start: '2026-11-22T08:00:00.000Z' },
    { id: 't3', datum: '2026-11-23', start: '2026-11-23T08:00:00.000Z' },
  ];
  const ss = [
    sz('1', 't1', 'a', 'arbeit', 1, 100, 10, 2, '2026-11-20T08:10:00Z'),
    sz('2', 't2', 'a', 'arbeit', 2, 105, 8, 1, '2026-11-22T08:20:00Z'),
    sz('3', 't2', 'a', 'arbeit', 1, 105, 9, 1, '2026-11-22T08:10:00Z'),
    { ...sz('4', 't2', 'a', 'arbeit', 3, 105, 7, 0, '2026-11-22T08:30:00Z'), geloescht: true },
    sz('5', 't3', 'a', 'arbeit', 1, 110, 8, 1, '2026-11-23T08:10:00Z'),
    sz('6', 't2', 'b', 'arbeit', 1, 40, 12, null, '2026-11-22T08:40:00Z'),
  ];
  const h1 = baueHistorie(ss, trs, 't3').get('a');
  t.gleich(h1.map((g) => g.training_id), ['t2', 't1'], 'neueste Einheit zuerst, aktuelles Training ausgeschlossen');
  t.gleich(h1[0].saetze.map((s) => s.id), ['3', '2'], 'Sätze innerhalb der Einheit chronologisch, Gelöschte fehlen');
  t.gleich(h1[0].datum, '2026-11-22', 'Datum aus Training');
  t.gleich(baueHistorie(ss, trs, null).get('a').length, 3, 'ohne Ausschluss alle Einheiten');
  t.gleich(baueHistorie(ss, trs).get('b').length, 1, 'andere Übung getrennt');
  const dbH = fakeDb({ trainings: trs, saetze: ss });
  t.gleich((await historie(dbH, 'a', 't3')).length, 2, 'historie() über Fake-db');
  t.gleich((await historie(dbH, 'zzz')).length, 0, 'unbekannte Übung leer');

  t.gruppe('Gym: Aufwärm-Modus');
  const km = new Map([...KAT, { id: 'lat', kategorie: 'ruecken', typ: 'grund' }, { id: 'rud', kategorie: 'ruecken', typ: 'grund' }, { id: 'seit', kategorie: 'schulter', typ: 'isolation' }].map((u) => [u.id, u]));
  const plan = [{ uebung_id: 'lat' }, { uebung_id: 'rud' }, { uebung_id: 'seit' }];
  t.gleich([0, 1, 2].map((i) => aufwaermModus(plan, i, km)), ['grund-erst', 'grund-folge', 'iso-erst'], 'Modus je Übung im Plan');
  t.gleich(aufwaermModus([{ uebung_id: 'a' }, { uebung_id: 'b' }], 1, km), 'iso-folge', 'Isolation, Kategorie schon vorher');
  t.gleich(aufwaermModus([{ uebung_id: 'zzz' }], 0, km), 'grund-erst', 'unbekannte Übung');

  t.gruppe('Gym: Plan und Zeilen');
  const vorl = { 'kraft-a': { name: 'Kraft A', uebungen: [{ id: 'a', saetze: 3 }, { id: 'd', saetze: 2 }] } };
  const tr = { id: 'tx', vorlage: 'kraft-a' };
  t.gleich(planAus(tr, vorl, []).map((p) => p.uebung_id), ['a', 'd'], 'Plan aus Vorlage');
  t.gleich(planAus(tr, vorl, [sz('9', 'tx', 'b', 'arbeit', 1, 1, 1)]).map((p) => p.uebung_id), ['a', 'd', 'b'], 'getauschte/zusätzliche Übung aus Sätzen');
  t.gleich(planAus({ id: 'tx', extra: { plan: [{ uebung_id: 'c' }] } }, vorl, []).map((p) => p.uebung_id), ['c'], 'gespeicherter Plan hat Vorrang');

  const vErst = vorschlagFuer(KAT[0], [], null, 3);
  t.gleich(vErst.gewicht, null, 'erstes Mal: kein Gewicht');
  const zErst = zeilen({ uebung: KAT[0], vorschlag: vErst });
  t.gleich(zErst.length, 4, 'erstes Mal: 1 Technik-Zeile + 3 Arbeitssätze');
  t.gleich([zErst[0].typ, zErst[0].gewicht, zErst[0].wdh], ['aufwaermen', null, 10], 'erstes Mal ohne Gewicht: Aufwärmzeile gewicht null, 10 Wdh.');
  const einh = [[sz('1', 'x', 'a', 'arbeit', 1, 100, 12, 1), sz('2', 'x', 'a', 'arbeit', 2, 100, 12, 1), sz('3', 'x', 'a', 'arbeit', 3, 100, 12, 2)]];
  const v2 = vorschlagFuer(KAT[0], einh, null, 3);
  t.gleich(v2.gewicht, 105, 'Vorschlag: alle oben -> +Schritt');
  const z2 = zeilen({ uebung: KAT[0], vorschlag: v2 });
  t.gleich(z2.filter((r) => r.typ === 'aufwaermen').length, 3, 'drei Aufwärmsätze (grund-erst)');
  t.gleich(z2.filter((r) => r.typ === 'arbeit').length, 3, 'drei Arbeitssätze');
  t.gleich(zeilen({ uebung: KAT[0], vorschlag: v2, modus: 'grund-folge' }).filter((r) => r.typ === 'aufwaermen').length, 1, 'grund-folge: 1 Aufwärmsatz');
  const z3 = zeilen({ uebung: KAT[0], vorschlag: v2, erledigt: [sz('s', 'tx', 'a', 'arbeit', 1, 107.5, 8, null)], extra: 1 });
  t.gleich(z3.filter((r) => r.typ === 'arbeit').length, 4, '+ Satz erhöht Anzahl');
  t.wahr(z3.find((r) => r.typ === 'arbeit' && r.nr === 1).erledigt, 'erledigter Satz verknüpft');
  t.gleich(z3.find((r) => r.typ === 'arbeit' && r.nr === 2).gewicht, 107.5, 'Folgesatz übernimmt tatsächliches Gewicht');
  const zp = zeilen({ uebung: KAT[4], vorschlag: vorschlagFuer(KAT[4], [], null, 2) });
  t.gleich(zp.length, 2, 'Plank: 2 Arbeitssätze, kein Aufwärmen');
  const zc = zeilen({ uebung: KAT[5], vorschlag: vorschlagFuer(KAT[5], [], null) });
  t.gleich([zc.length, zc[0].wdh], [1, 20], 'Cardio: eine Zeile, Standard 20 min');

  t.gruppe('Gym: Training anlegen/beenden');
  const db = fakeDb();
  t.gleich(await laufendesTraining(db, '2026-11-23'), null, 'kein laufendes Training');
  const tn = await startTraining(db, 'kraft-a', vorl, new Date('2026-11-23T10:00:00'));
  t.gleich([tn.art, tn.titel, tn.quelle, tn.vorlage], ['kraft', 'Kraft A', 'app', 'kraft-a'], 'Training angelegt');
  t.gleich(tn.extra.plan.length, 2, 'Plan im Training gespeichert');
  t.gleich((await laufendesTraining(db, tn.datum))?.id, tn.id, 'laufendes Training gefunden');
  const frei = await startTraining(db, null, vorl, new Date('2026-11-24T10:00:00'));
  t.gleich([frei.titel, frei.vorlage], ['Freies Training', 'frei'], 'freies Training');
  await speichereSatz(db, { training: tn, uebung_id: 'a', reihenfolge: 1, typ: 'arbeit', nr: 1, gewicht: 100, wdh: 10, rir: 1, pause_s: 150, jetzt: new Date('2026-11-23T10:05:00') });
  await speichereSatz(db, { training: tn, uebung_id: 'a', reihenfolge: 1, typ: 'aufwaermen', nr: 1, gewicht: 50, wdh: 10, jetzt: new Date('2026-11-23T10:02:00') });
  await beendeTraining(db, tn, new Date(Date.parse(tn.start) + 62 * 60000));
  t.gleich(db.t.trainings[0].minuten, 62, 'Minuten berechnet');
  t.gleich(await laufendesTraining(db, tn.datum), null, 'beendet ist nicht mehr laufend');

  t.gruppe('Gym: Zusammenfassung');
  const vorher = baueHistorie([sz('o1', 'alt', 'a', 'arbeit', 1, 90, 10, 2, '2026-11-01T08:00:00Z')], [{ id: 'alt', datum: '2026-11-01', start: '2026-11-01T08:00:00Z', minuten: 50 }]);
  const heuteS = db.t.saetze;
  const z = zusammenfassung(db.t.trainings[0], heuteS, vorher, km, planAus(db.t.trainings[0], vorl, heuteS));
  t.gleich([z.minuten, z.anzahlSaetze, z.volumen], [62, 1, 1000], 'Dauer, Sätze (ohne Aufwärmen), Volumen');
  t.gleich(z.bestwerte.map((b) => b.uebung_id), ['a'], 'neuer Bestwert gegen Historie');
  t.gleich(z.uebungen.length, 1, 'nur Übungen mit Sätzen');
  t.gleich(z.uebungen[0].letzte.topGewicht, 90, 'Vergleich mit letzter Einheit');
  t.gleich(trainingsText(db.t.trainings[0], z).split('\n')[1], 'A: 100×10 (RIR 1)', 'Text für Claude');
  const bw = bestwerteListe(baueHistorie(ss, trs), km);
  t.gleich(bw.find((b) => b.id === 'a').verlauf.map((v) => v.datum), ['2026-11-20', '2026-11-22', '2026-11-23'], 'Bestwerte-Verlauf älteste zuerst');
  t.gleich(bw.find((b) => b.id === 'a').best, 139.3, 'bester e1RM');
  t.gruppe('Gym: Zeit-Countdown');
  t.gleich([zeitPhase(1000, 30, 1000).phase, zeitPhase(1000, 30, 1000).rest], ['vorlauf', 3], 'Vorlauf startet bei 3');
  t.gleich([zeitPhase(0, 30, 3000).phase, zeitPhase(0, 30, 3000).rest], ['lauf', 30], 'Lauf beginnt nach dem Vorlauf');
  t.gleich(zeitPhase(0, 30, 3000 + 12500), { phase: 'lauf', rest: 18, gehalten: 12 }, 'Restzeit aufgerundet, gehalten abgerundet');
  t.gleich(zeitPhase(0, 30, 40000), { phase: 'fertig', rest: 0, gehalten: 30 }, 'fertig nach Ablauf (auch bei Drift)');

  t.gruppe('Gym: Aufwärmen Körpergewicht/assistiert');
  const KZ = { id: 'klimmzug-assistiert', name: 'Klimmzug assistiert', kategorie: 'ruecken', typ: 'grund', schrittweite_kg: 5, wdh_min: 8, wdh_max: 12 };
  const sp = aufwaermSpec(KZ);
  t.gleich(sp.map((x) => [x.saetze, x.wdh]), [[2, 8], [1, 3]], 'Klimmzug assistiert: 2x8 + 1x3');
  t.wahr(sp[1].text.includes('Unterstützung'), 'assistiert: mehr Unterstützung');
  t.wahr(aufwaermSpec({ id: 'klimmzug', name: 'Klimmzug' })[1].text.includes('Reserve'), 'Klimmzug frei: Reserve');
  t.gleich(aufwaermSpec({ id: 'x', name: 'Handstand-Liegestütz' }).length, 2, 'Handstand-Liegestütz Standard');
  t.gleich(aufwaermSpec(KAT[0]), null, 'normale Übung: kein Spezial-Aufwärmen');
  t.gleich(aufwaermSpec(KAT[0], { aufwaermen: { a: [{ text: 'X', saetze: 2, wdh: 5 }] } })[0].saetze, 2, 'Überschreibung per einstellungen.gym.aufwaermen');
  const zk = zeilen({ uebung: KZ, vorschlag: vorschlagFuer(KZ, [], null, 3), aufwaermen: aufwaermSpec(KZ) });
  const wk = zk.filter((r) => r.typ === 'aufwaermen');
  t.gleich(wk.length, 3, 'Aufwärmzeilen: 2 + 1');
  t.wahr(wk.every((r) => r.gewicht === null && r.ohneGewicht && r.text), 'ohne Gewicht, mit Text');
  const zk2 = zeilen({ uebung: KZ, vorschlag: { ...vorschlagFuer(KZ, [], null, 3), gewicht: 40 } });
  t.wahr(zk2.filter((r) => r.typ === 'aufwaermen').every((r) => r.ohneGewicht), 'assistiert: nie prozentuale Aufwärmsätze');
  const hk = baueHistorie([sz('w1', 'tx', 'klimmzug-assistiert', 'aufwaermen', 1, null, 8, null, '2026-11-20T10:00:00Z'), sz('w2', 'tx', 'klimmzug-assistiert', 'arbeit', 1, 40, 8, 1, '2026-11-20T10:05:00Z')], [{ id: 'tx', datum: '2026-11-20' }]);
  t.gleich(vorschlagFuer(KZ, hk.get('klimmzug-assistiert').map((g) => g.saetze), null).gewicht, 40, 'Aufwärmsätze ohne Gewicht stören den Vorschlag nicht');

  t.gruppe('Gym: statistik_ab');
  const ss0 = [sz('o1', 't1', 'a', 'arbeit', 1, 50, 10, null, '2026-11-20T10:00:00Z'), sz('o2', 't2', 'a', 'arbeit', 1, 80, 10, null, '2026-11-29T10:00:00Z'), sz('o3', 't1', 'b', 'arbeit', 1, 20, 10, null, '2026-11-20T10:00:00Z')];
  const tr0 = [{ id: 't1', datum: '2026-11-20' }, { id: 't2', datum: '2026-11-29' }];
  const h0 = baueHistorie(ss0, tr0, null, { a: '2026-11-29' });
  t.gleich(h0.get('a').map((g) => g.datum), ['2026-11-29'], 'ältere Sätze der Übung ausgeblendet');
  t.gleich(h0.get('b').length, 1, 'andere Übungen unberührt');
  t.gleich(ss0.length, 3, 'Rohsätze bleiben');

  t.gruppe('Gym: Startgewicht');
  const BZ = { id: 'bizeps-kabel', name: 'Bizeps Kabel', typ: 'isolation', schrittweite_kg: 1.25, wdh_min: 10, wdh_max: 15 };
  const alt = [[sz('q1', 'tz', 'bizeps-kabel', 'arbeit', 1, 10, 12, null, '2026-11-20T10:00:00Z')]];
  const sg = { kg: 15, gesetzt_at: '2026-11-29T08:00:00Z' };
  const vs = vorschlagFuer(BZ, alt, null, null, { startgewicht: sg });
  t.gleich(vs.gewicht, 15, 'Startgewicht ersetzt Vorschlag');
  t.wahr(vs.grund.includes('Startgewicht vom Coach: 15 kg'), 'Grund-Text');
  const alt2 = [[sz('q2', 'tz2', 'bizeps-kabel', 'arbeit', 1, 15, 12, null, '2026-11-29T12:00:00Z')], ...alt];
  t.wahr(!vorschlagFuer(BZ, alt2, null, null, { startgewicht: { kg: 99, gesetzt_at: sg.gesetzt_at } }).grund.includes('Startgewicht'), 'Startgewicht verfällt nach Einheit');

  t.gruppe('Gym: KURLOG gym (prüfen/tauschen/anwenden)');
  const LST = [{ id: 'brustpresse-maschine', name: 'Brustpresse' }, { id: 'butterfly', name: 'Butterfly' }, { id: 'bizeps-kabel', name: 'Bizeps Kabel' }];
  const pg = pruefeGym({ tauschen: [{ datum: '2026-11-29', a: 'Brustpresse', b: 'butterfly' }, { datum: '2026-11-29', a: 'nix', b: 'butterfly' }],
    statistik_ab: { 'bizeps-kabel': '2026-11-29' }, startgewicht: { 'bizeps-kabel': 15 }, notiz: { 'bizeps-kabel': 'Maschine vom 29.11. verwenden' } }, LST, new Date('2026-11-29T09:00:00Z'));
  t.gleich(pg.tauschen.length, 1, 'Name case-insensitive aufgelöst, Unbekanntes übersprungen');
  t.gleich(pg.warnungen.length, 1, 'Warnung für unbekannte Übung');
  t.wahr(pg.zeilen.includes('29.11.: Sätze Brustpresse ↔ Butterfly getauscht') && pg.zeilen.includes('Startgewicht Bizeps Kabel 15 kg') && pg.zeilen.includes('Bizeps Kabel: Statistik ab 29.11.'), 'Vorschau-Zeilen');
  t.gleich(pg.startgewicht['bizeps-kabel'].gesetzt_at, '2026-11-29T09:00:00.000Z', 'Zahl -> gesetzt_at jetzt');
  const gdb = fakeDb({ trainings: [{ id: 'tg', datum: '2026-11-29', art: 'kraft' }, { id: 'th', datum: '2026-11-28', art: 'kraft' }],
    saetze: [{ id: 's1', training_id: 'tg', uebung_id: 'brustpresse-maschine', reihenfolge: 2 }, { id: 's2', training_id: 'tg', uebung_id: 'butterfly', reihenfolge: 3 },
      { id: 's3', training_id: 'th', uebung_id: 'butterfly', reihenfolge: 3 }], profil: [{ id: 'me', einstellungen: { plan: { x: 1 } } }] });
  gdb.get = async (tab, id) => gdb.t[tab].find((r) => r.id === id) || null;
  const nW = await wendeGymAn(gdb, pg, { basis: new Map() });
  t.gleich(gdb.t.saetze.map((x) => x.uebung_id), ['butterfly', 'brustpresse-maschine', 'butterfly'], 'Tausch nur am angegebenen Datum');
  t.gleich(gdb.t.saetze.slice(0, 2).map((x) => x.reihenfolge), [3, 2], 'Reihenfolge mitgetauscht');
  const pr = gdb.t.profil[0].einstellungen;
  t.gleich([pr.plan.x, pr.gym.statistik_ab['bizeps-kabel'], pr.gym.startgewicht['bizeps-kabel'].kg], [1, '2026-11-29', 15], 'einstellungen.gym gemerged, plan bleibt');
  t.gleich(gdb.t.uebungen[0].notiz, 'Maschine vom 29.11. verwenden', 'Notiz als Übungs-Override');
  t.wahr(nW > 0, 'wendeGymAn zählt');

  t.gruppe('Gym: Wochenvolumen je Muskelziel');
  t.gleich(muskelnFuer({ kategorie: 'brust', muskeln: ['brust', 'trizeps'] }), ['brust', 'trizeps'], 'muskeln-Feld');
  t.gleich(muskelnFuer({ kategorie: 'schulter' }), ['schulter-seitlich'], 'eigene Übung über Kategorie');
  t.gleich(muskelnFuer({ kategorie: 'cardio', typ: 'cardio' }), [], 'Cardio ohne Muskeln');
  t.gleich(muskelnFuer({ kategorie: 'beine', muskeln: ['unsinn'] }), ['quadrizeps'], 'unbekannte Muskeln -> Kategorie');
  const KM = new Map([
    ['sh', { id: 'sh', typ: 'isolation', kategorie: 'schulter', muskeln: ['schulter-seitlich'] }],
    ['bp', { id: 'bp', typ: 'grund', kategorie: 'brust', muskeln: ['brust', 'trizeps'] }],
    ['eig', { id: 'eig', typ: 'isolation', kategorie: 'arme' }],
    ['erg', { id: 'erg', typ: 'cardio', kategorie: 'cardio', muskeln: [] }]]);
  const VT = [{ id: 'w1', datum: '2026-11-30' }, { id: 'w0', datum: '2026-11-29' }, { id: 'w2', datum: '2026-12-06' }, { id: 'w3', datum: '2026-12-07' }];
  const VS = [
    sz('v1', 'w1', 'sh', 'arbeit', 1, 10, 12), sz('v2', 'w1', 'sh', 'arbeit', 2, 10, 12), sz('v3', 'w1', 'sh', 'aufwaermen', 1, 5, 12),
    sz('v4', 'w1', 'bp', 'arbeit', 1, 50, 10), sz('v5', 'w1', 'bp', 'arbeit', 2, 50, 10), sz('v6', 'w1', 'eig', 'arbeit', 1, 10, 10),
    sz('v7', 'w0', 'sh', 'arbeit', 1, 10, 12), sz('v8', 'w3', 'sh', 'arbeit', 1, 10, 12), sz('v9', 'w2', 'erg', 'arbeit', 1, null, 20),
    { ...sz('v10', 'w1', 'sh', 'arbeit', 4, 10, 12), geloescht: true }];
  const VV = { a: { uebungen: [{ id: 'sh', saetze: 4 }, { id: 'bp', saetze: 3 }] } };
  const wv = wochenVolumen({ saetze: VS, trainings: VT, katalogMap: KM, vorlagen: VV, heute: '2026-12-02' });
  const g = (id) => wv.find((x) => x.id === id);
  t.gleich(g('schulter-seitlich').ist, 2, 'Woche Mo-So: Aufwärmen, gelöscht, Vorwoche (Sonntag) und Folgewoche zählen nicht');
  t.gleich([g('schulter-seitlich').soll, g('schulter-seitlich').quelle], [4, 'plan'], 'Soll aus Plan');
  t.gleich([g('brust').ist, g('trizeps').ist], [2, 1], 'Primär volle Sätze, Sekundär 0,5');
  t.gleich(g('trizeps').soll, 1.5, 'Sekundär im Soll 0,5 je Satz');
  t.gleich(g('bizeps').ist, 1, 'eigene Übung ohne muskeln über Kategorie');
  t.gleich(g('bizeps').quelle, 'richtwert', 'ohne Plan: Richtwert 10');
  t.wahr(!g('waden') && !g('lat'), 'Muskeln ohne Ist und Plan fehlen');
  t.gleich(wochenVolumen({ saetze: VS, trainings: VT, katalogMap: KM, vorlagen: VV, heute: '2026-11-29' }).find((x) => x.id === 'schulter-seitlich').ist, 1, 'Sonntag gehört zur Woche davor');

  t.gruppe('Gym: Feedback');
  t.gleich(feedbackBereinigt({ pump: 'gut', gelenke: 'kaputt', kater: 'leicht', x: 1 }), { pump: 'gut', kater: 'leicht' }, 'nur gültige Werte');
  t.gleich(feedbackText({ pump: 'gut', gelenke: 'zwickt', kater: 'stark' }), 'Feedback: Pump gut, Gelenke zwickt, Muskelkater vom letzten Mal stark', 'Text');
  t.gleich(feedbackText({}), '', 'leer');
  const fdb = fakeDb({ trainings: [{ id: 'tf', datum: '2026-11-29', art: 'kraft', extra: { plan: [{ uebung_id: 'a', saetze: 3 }], readiness: 'gelb' } }] });
  const trf = fdb.t.trainings[0];
  await speichereFeedback(fdb, trf, { pump: 'stark' });
  t.gleich(fdb.t.trainings[0].extra, { plan: [{ uebung_id: 'a', saetze: 3 }], readiness: 'gelb', feedback: { pump: 'stark' } }, 'extra gemerged, plan bleibt');
  await speichereFeedback(fdb, trf, { pump: 'stark', kater: 'keiner' });
  t.gleich(fdb.t.trainings[0].extra.feedback, { pump: 'stark', kater: 'keiner' }, 'zweiter Tap ergänzt');
  await speichereFeedback(fdb, trf, {});
  t.wahr(!('feedback' in fdb.t.trainings[0].extra) && fdb.t.trainings[0].extra.plan.length === 1, 'leer entfernt nur feedback');
  const zt = { minuten: 50, anzahlSaetze: 6, volumen: 1000, bestwerte: [], uebungen: [] };
  t.wahr(trainingsText({ datum: '2026-11-29', titel: 'X', extra: { feedback: { pump: 'gut' } } }, zt).endsWith('Feedback: Pump gut'), 'Feedback im Text');
  t.wahr(!trainingsText({ datum: '2026-11-29', titel: 'X' }, zt).includes('Feedback'), 'ohne Feedback keine Zeile');

  t.gruppe('Gym: Highlights');
  const U = (n, h, l) => ({ name: n, uebung: { typ: 'grund' }, heute: h, letzte: l });
  const hz = highlights({
    bestwerte: [{ name: 'A', e1rm: 110, vorher: 100 }, { name: 'B', e1rm: 70, vorher: 50 }, { name: 'C', e1rm: 60, vorher: null }, { name: 'D', e1rm: 90, vorher: 89 }],
    uebungen: [] });
  t.gleich(hz.map((x) => x.name), ['B', 'A', 'D'], 'max. 3, größter relativer Sprung zuerst, Erstwerte zuletzt');
  const hz2 = highlights({ bestwerte: [], uebungen: [U('E', { topGewicht: 50, topWdh: 10 }, { topGewicht: 47.5, topWdh: 12 }), U('F', { topGewicht: 20, topWdh: 12 }, { topGewicht: 20, topWdh: 10 }), U('G', { topGewicht: 20, topWdh: 8 }, { topGewicht: 20, topWdh: 10 })] });
  t.gleich(hz2.map((x) => x.name), ['E', 'F'], 'Steigerungen statt Bestwerte, Rückgang nicht');
  t.gleich(highlights({ bestwerte: [], uebungen: [] }), [], 'keine Highlights');

  {
    // nachträgliches Beenden eines offenen Trainings von gestern
    const db = fakeDb();
    const st = new Date(2026, 10, 28, 18, 0);
    const tr = await startTraining(db, null, {}, st);
    await speichereSatz(db, { training: tr, uebung_id: 'a', reihenfolge: 0, typ: 'arbeit', nr: 1, gewicht: 50, wdh: 10, jetzt: new Date(2026, 10, 28, 18, 40) });
    const heute = new Date(2026, 10, 29, 9, 0);
    const o = await offenesFruehereTraining(db, '2026-11-29', heute);
    t.gleich([o?.training.id === tr.id, o?.dauerMin], [true, 40], 'offen von gestern: Dauer = letzter Satz − Start');
    await beendeTraining(db, tr, heute, o.dauerMin);
    t.gleich([tr.minuten, new Date(tr.ende).getHours(), new Date(tr.ende).getMinutes()], [40, 18, 40], 'beendet mit fester Dauer, Ende = Start + Dauer');
    t.gleich(await offenesFruehereTraining(db, '2026-11-29', heute), null, 'danach nichts mehr offen');
    t.gleich(dauerBisLetztemSatz(tr, []), 1, 'ohne Sätze mind. 1 min');
    const tr2 = await startTraining(db, null, {}, new Date(2026, 10, 29, 9, 0));
    await beendeTraining(db, tr2, new Date(2026, 10, 29, 16, 0));
    t.gleich(tr2.minuten, 120, 'normales Beenden: Deckel 120');
  }
  {
    t.gleich(kurzText('Schulterblatt-Züge am Hang (1/2)'), 'Schulterblatt-Züge', 'Kurztext: Zusatz und Zähler weg');
    t.gleich(kurzText('Lockere Klimmzüge mit deutlich mehr Unterstützung'), 'Lockere Klimmzüge', 'Kurztext: bei mit gekappt');
    t.gleich(kurzText(''), '', 'Kurztext leer');
    t.gleich(sicherheitsZeile('Sitz 4\nVorsicht: Schulter schmerzt bei Tiefe'), 'Vorsicht: Schulter schmerzt bei Tiefe', 'Warnzeile erkannt');
    t.gleich(sicherheitsZeile('Griff weit, Sitz 3'), null, 'normale Notiz keine Warnung');
  }
  {
    // Rotation nach dem tatsächlich zuletzt absolvierten Training
    const K = ['ok-a', 'uk-a', 'ok-b', 'uk-b'];
    const tr = (vorlage, datum, absolviert = true) => ({ vorlage, datum, start: datum + 'T18:00:00', absolviert });
    t.gleich(naechsteVorlageKey(K, [], '2026-12-02'), 'ok-a', 'Rotation: ohne Historie die erste');
    t.gleich(naechsteVorlageKey(K, [tr('uk-b', '2026-11-28'), tr('ok-a', '2026-12-01')], '2026-12-02'), 'uk-a', 'vorgezogen: nach OK-A heute folgt UK-A, nicht wieder OK-A');
    t.gleich(naechsteVorlageKey(K, [tr('ok-a', '2026-12-01', false)], '2026-12-02'), 'ok-a', 'nicht absolviert zählt nicht');
    t.gleich(naechsteVorlageKey(K, [tr('uk-b', '2026-11-28')], '2026-12-02'), 'ok-a', 'Rotation läuft um');
    t.gleich(naechsteVorlageKey(K, [tr('ok-b', '2026-12-01')], '2026-12-02'), 'uk-b', 'nach OK-B folgt UK-B');
    t.gleich(naechsteVorlageKey(['ok-a', 'ok-b', 'uk-a'], [tr('ok-a', '2026-12-01')], '2026-12-02'), 'uk-a', 'gleiche Muskelgruppe am Folgetag wird übersprungen');
    t.gleich(naechsteVorlageKey(['ok-a', 'ok-b', 'uk-a'], [tr('ok-a', '2026-11-29')], '2026-12-02'), 'ok-b', 'nach Ruhetagen normale Rotation');
    t.gleich(naechsteVorlageKey(['x'], [tr('x', '2026-12-01')], '2026-12-02'), 'x', 'einzelne Vorlage');
    t.gleich(naechsteVorlageKey([], [], '2026-12-02'), null, 'ohne Vorlagen null');
    // aus der DB: nicht beendetes Training mit Arbeitssatz zählt
    const db = fakeDb();
    const a = await startTraining(db, 'ok-a', { 'ok-a': { name: 'OK A', uebungen: [] } }, new Date(2026, 11, 1, 18, 0));
    t.gleich((await rotationsTrainings(db)).map((x) => x.absolviert), [false], 'ohne Satz nicht absolviert');
    await speichereSatz(db, { training: a, uebung_id: 'a', reihenfolge: 1, typ: 'arbeit', nr: 1, gewicht: 50, wdh: 10 });
    t.gleich((await rotationsTrainings(db)).map((x) => x.absolviert), [true], 'mit Arbeitssatz absolviert, auch ohne Beenden');
  }
  {
    // Entwürfe überleben Neuladen
    const mem = new Map();
    const st = { getItem: (k) => (mem.has(k) ? mem.get(k) : null), setItem: (k, v) => mem.set(k, String(v)), removeItem: (k) => mem.delete(k) };
    const drafts = { 'a|arbeit|1': { gewicht: 62.5, wdh: 8, rir: null, geaendert: { gewicht: true } }, 'a|arbeit|2': { gewicht: 60, wdh: 8, rir: null } };
    t.gleich(entwurfKompakt(drafts), { 'a|arbeit|1': { gewicht: 62.5 } }, 'nur geänderte Felder');
    entwurfSchreiben('k', drafts, st, 1000);
    const g = entwurfLesen('k', st, 2000);
    t.gleich(entwurfAnwenden({ gewicht: 60, wdh: 8, rir: null }, g['a|arbeit|1']).gewicht, 62.5, 'Entwurf schlägt Vorschlag');
    t.gleich(entwurfAnwenden({ gewicht: 60, wdh: 8, rir: null }, g['a|arbeit|1']).wdh, 8, 'ungeänderte Felder bleiben Vorschlag');
    t.gleich(entwurfAnwenden({ gewicht: 60, wdh: 8, rir: null }, undefined).gewicht, 60, 'ohne Entwurf Vorschlag');
    t.gleich(entwurfLesen('k', st, 1000 + 4 * 24 * 3600 * 1000), {}, 'alte Entwürfe verfallen');
    entwurfSchreiben('k', {}, st, 3000);
    t.gleich(entwurfLesen('k', st, 3000), {}, 'leer räumt auf');
    entwurfSchreiben('k', drafts, st, 1000); entwurfLoeschen('k', st);
    t.gleich(entwurfLesen('k', st, 1000), {}, 'gelöscht');
    t.gleich(entwurfLesen('k', null), {}, 'ohne Speicher kein Fehler');
  }
  {
    // Kraft-Slots folgen der Rotation
    const V = { 'ok-a': { name: 'Oberkörper A' }, 'uk-a': { name: 'Unterkörper A' }, 'ok-b': { name: 'Oberkörper B' }, 'uk-b': { name: 'Unterkörper B' } };
    const slot = (datum, start, titel = 'Krafttraining Oberkörper A', extra) => ({ id: `${datum}-${start.replace(':', '')}-kraft`, datum, start, ende: null, titel, kategorie: 'training', ...(extra ? { extra } : {}) });
    const S = [['2026-12-02', '10:30'], ['2026-12-03', '11:00'], ['2026-12-05', '10:00'], ['2026-12-06', '10:00'], ['2026-12-08', '13:00'], ['2026-12-09', '10:30'], ['2026-12-11', '10:00'], ['2026-12-12', '10:00'], ['2026-12-14', '10:00'], ['2026-12-15', '10:00']];
    const trn = (vorlage, datum) => ({ vorlage, datum, start: datum + 'T18:00:00', absolviert: true });
    const erledigt = [trn('uk-b', '2026-11-30'), trn('ok-a', '2026-12-01')];
    t.gleich(vorlageAusTitel('Krafttraining Unterkörper A', V), 'uk-a', 'Titel: Name mit Präfix');
    t.gleich(vorlageAusTitel('unterkoerper b', V), 'uk-b', 'Titel: ohne Umlaute, klein');
    t.gleich(vorlageAusTitel('Yoga', V), null, 'Titel ohne Vorlage');
    t.gleich(istKraftSlot({ titel: 'Oberkörper A', kategorie: 'therapie' }, V), false, 'nur Kategorie training');
    const namen = (map, termine) => termine.map((x) => map.get(x.id)?.name ?? '-');
    {
      const termine = S.map(([d, s]) => slot(d, s));
      const m = krafSlotsZuordnen(termine, erledigt, V, '2026-12-02');
      t.gleich(namen(m, termine), ['Unterkörper A', 'Oberkörper B', 'Unterkörper B', 'Oberkörper A', 'Unterkörper A', 'Oberkörper B', 'Unterkörper B', 'Oberkörper A', 'Unterkörper A', 'Oberkörper B'], 'ohne Aussetzen: 02.12. UK-A, danach durch');
      t.gleich(anzeigeTitel(termine[0], m), 'Krafttraining Unterkörper A', 'Anzeigetitel');
      t.gleich(anzeigeTitel({ id: 'x', titel: 'Yoga' }, m), 'Yoga', 'Fremder Termin unverändert');
    }
    {
      const termine = S.map(([d, s], i) => slot(d, s, 'Krafttraining Oberkörper A', i === 0 ? { ausgesetzt: true } : undefined));
      const m = krafSlotsZuordnen(termine, erledigt, V, '2026-12-02');
      t.gleich(namen(m, termine).slice(1), ['Unterkörper A', 'Oberkörper B', 'Unterkörper B', 'Oberkörper A', 'Unterkörper A', 'Oberkörper B', 'Unterkörper B', 'Oberkörper A', 'Unterkörper A'], 'Slot 02.12. ausgesetzt: 03.12. UK-A ... 15.12. UK-A');
      t.wahr(m.get(termine[0].id).ausgesetzt && m.get(termine[0].id).key === 'ok-a', 'ausgesetzter Slot behält Eigennamen, markiert');
      const folge = termine.slice(1).map((x) => [x.datum, m.get(x.id).key.slice(0, 2)]);
      let ok = true;
      for (let i = 1; i < folge.length; i++) if (folge[i][1] === folge[i - 1][1] && tageZw(folge[i - 1][0], folge[i][0]) <= 1) ok = false;
      t.wahr(ok, 'Muskelgruppen wechseln ab');
    }
    {
      const termine = S.slice(0, 3).map(([d, s]) => slot(d, s));
      const m = krafSlotsZuordnen(termine, [...erledigt, trn('uk-a', '2026-12-02')], V, '2026-12-02');
      t.gleich(namen(m, termine), ['Unterkörper A', 'Oberkörper B', 'Unterkörper B'], 'heutiges Training absolviert: Slot erledigt, Folge richtig');
      t.wahr(m.get(termine[0].id).erledigt, 'erledigt-Flag');
      const m2 = krafSlotsZuordnen(termine, erledigt, V, '2026-12-03');
      t.wahr(!m2.has(termine[0].id), 'Slot in der Vergangenheit nicht zugeordnet');
      t.gleich(m2.get(termine[1].id).name, 'Unterkörper A', 'ab heute 03.12. UK-A');
      t.gleich(krafSlotsZuordnen(termine, [], {}, '2026-12-02').size, 0, 'ohne Vorlagen leer');
      t.gleich(krafSlotsZuordnen(termine, [], V, '2026-12-02').get(termine[0].id).name, 'Oberkörper A', 'ohne Historie: erste Vorlage');
    }
    {
      const termine = [...S.map(([d, s]) => slot(d, s)),
        { id: 'ried-1', datum: '2026-12-04', start: '10:00', ende: '11:30', titel: 'Spaziergang Wurzacher Ried', kategorie: 'bewegung' },
        { id: 'moor', datum: '2026-12-03', start: '08:00', ende: '08:45', titel: 'Moorbad', kategorie: 'therapie' },
        { id: 'geloescht', datum: '2026-12-04', start: '11:00', ende: '12:00', titel: 'Weg', kategorie: 'therapie', geloescht: true }];
      const v = kraftVerschieben(termine, V, '2026-12-02', 1, { kurEnde: '2026-12-15' });
      t.gleich(v.length, 10, 'alle 10 Slots');
      t.gleich(v.map((x) => x.neu.datum), ['2026-12-03', '2026-12-04', '2026-12-06', '2026-12-07', '2026-12-09', '2026-12-10', '2026-12-12', '2026-12-13', '2026-12-15', '2026-12-16'], 'Daten +1 Tag');
      t.gleich(v[1].neu.start, '11:00', 'Uhrzeit bleibt');
      t.gleich(v[1].konflikte.map((k) => k.titel), ['Spaziergang Wurzacher Ried'], 'Überschneidung 04.12. erkannt (gelöschter ignoriert)');
      t.gleich(v[0].konflikte, [], '03.12. 10:30 vs. Moorbad 08:00-08:45 keine Überschneidung');
      t.gleich(v.map((x) => x.nachKurende), [false, false, false, false, false, false, false, false, false, true], 'Slot nach Kurende markiert');
      t.gleich(kraftVerschieben(termine, V, '2026-12-05', 1).length, 8, 'ab 05.12.');
      t.gleich(kraftVerschieben(termine, V, '2026-12-02', 1, { abStart: '11:00' }).length, 9, 'abStart schließt frühere Slots des Tages aus');
      t.gleich(kraftVerschieben(termine, V, '2026-12-02', 0).length, 0, '0 Tage nichts');
      t.gleich(kraftVerschieben(termine, V, '2026-12-02', -1)[1].neu.datum, '2026-12-02', '-1 Tag');
      const sh = termine.map((x) => { const i = v.find((y) => y.id === x.id); return i ? { ...x, datum: i.neu.datum } : x; });
      const m = krafSlotsZuordnen(sh, erledigt, V, '2026-12-02');
      t.gleich(sh.filter((x) => m.has(x.id)).map((x) => m.get(x.id).name), ['Unterkörper A', 'Oberkörper B', 'Unterkörper B', 'Oberkörper A', 'Unterkörper A', 'Oberkörper B', 'Unterkörper B', 'Oberkörper A', 'Unterkörper A', 'Oberkörper B'], 'nach Verschieben: Rotation passt');
    }
    {
      const termine = S.map(([d, s], i) => slot(d, s, 'Krafttraining Oberkörper A', i === 3 ? { ausgesetzt: true } : undefined));
      const p = pruefeKraft({ aussetzen: ['2026-12-02-1030-kraft', '2026-12-05'], fortsetzen: '2026-12-06', verschieben_ab: '2026-12-08', tage: '1' }, termine, V, { kurEnde: '2026-12-15' });
      t.gleich(p.aussetzen, ['2026-12-02-1030-kraft', '2026-12-05-1000-kraft'], 'aussetzen per id und per Datum');
      t.gleich(p.fortsetzen, ['2026-12-06-1000-kraft'], 'fortsetzen per Datum');
      t.gleich(p.verschiebung.length, 6, 'verschieben_ab 08.12.');
      t.wahr(p.zeilen.some((z) => z.includes('08.12. 13:00 -> 09.12. 13:00')), 'Vorschau-Zeile');
      t.wahr(p.warnungen.some((w) => w.includes('nach dem Kurende')), 'Kurende-Warnung');
      const q = pruefeKraft({ aussetzen: ['gibt-es-nicht', '2026-12-06'], fortsetzen: ['2026-12-02-1030-kraft'], unfug: 1 }, termine, V);
      t.gleich(q.aussetzen, [], 'unbekannte id und bereits ausgesetzter Slot: nichts');
      t.gleich(q.warnungen.length >= 3, true, 'Warnungen für Unbekanntes');
      t.gleich(pruefeKraft({ verschieben_ab: '2026-12-02', tage: 0 }, termine, V).verschiebung, [], 'tage 0 ignoriert');
      t.gleich(pruefeKraft({ verschieben_ab: 'morgen' }, termine, V).verschiebung, [], 'ungültiges Datum');
      t.gleich(pruefeKraft({ verschieben: { ab: '2026-12-14', tage: -1 } }, termine, V).verschiebung.map((x) => x.neu.datum), ['2026-12-13', '2026-12-14'], 'verschieben-Objekt, negativ');
      t.gleich(pruefeKraft('x', termine, V).warnungen.length, 1, 'kein Objekt');
    }
    {
      const dbx = fakeDb({ termine: [{ id: 'k1', datum: '2026-12-02', start: '10:30', titel: 'Krafttraining Oberkörper A', kategorie: 'training', ort: 'Studio', extra: { video: { url: 'https://youtu.be/x' } } }] });
      await setzeAusgesetzt(dbx, 'k1', true);
      t.gleich(dbx.t.termine[0].extra, { video: { url: 'https://youtu.be/x' }, ausgesetzt: true }, 'extra gemergt');
      await setzeAusgesetzt(dbx, 'k1', false);
      t.gleich(dbx.t.termine[0].extra, { video: { url: 'https://youtu.be/x' } }, 'fortsetzen entfernt nur das Flag');
      const items = kraftVerschieben(dbx.t.termine, V, '2026-12-02', 1);
      await wendeVerschiebungAn(dbx, items);
      t.gleich([dbx.t.termine[0].datum, dbx.t.termine[0].ort, dbx.t.termine[0].id], ['2026-12-03', 'Studio', 'k1'], 'nur datum geändert');
      await wendeVerschiebungAn(dbx, items, true);
      t.gleich(dbx.t.termine[0].datum, '2026-12-02', 'Rückgängig stellt Datum her');
      t.gleich(await wendeKraftAn(dbx, pruefeKraft({ aussetzen: 'k1' }, dbx.t.termine, V)), 1, 'wendeKraftAn');
      t.wahr(dbx.t.termine[0].extra.ausgesetzt === true, 'ausgesetzt gesetzt');
    }
  }
}
