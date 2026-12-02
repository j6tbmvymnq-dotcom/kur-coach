import { parseKurlog, normalisiere, vorschauText, uebernehmen, kurkontext, pruefeVideo, videoAusTermin } from '../kurlog.js';

const BEISPIEL_JSON = `{
  "version": 1,
  "mahlzeiten": [
    {"id":"2026-11-29-fruehstueck","datum":"2026-11-29","zeit":"07:45","typ":"fruehstueck","beschreibung":"3 Rühreier, Magerquark","kcal":640,"protein":52,"kh":48,"fett":26,"konfidenz":"mittel"},
    {"id":"2026-11-29-mittag","datum":"2026-11-29","zeit":"12:30","typ":"mittag","beschreibung":"Linsensuppe, 1 Apfel","kcal":420,"protein":22,"kh":60,"fett":8,"konfidenz":"mittel"},
    {"id":"2026-11-29-abendessen","datum":"2026-11-29","zeit":"18:30","typ":"abendessen","beschreibung":"Hähnchenbrust, Reis","kcal":780,"protein":62,"kh":65,"fett":24,"konfidenz":"mittel"}
  ],
  "messungen": [
    {"id":"2026-11-29-0645","datum":"2026-11-29","zeit":"06:45","bedingung":"nuechtern","gewicht":"87,9","kfa":21.4,"fettmasse":18.8,"muskelmasse":65.1,"viszeralfett":9,"ruhepuls":58,"quelle":"S400-Screenshot"}
  ],
  "trainings": [
    {"id":"2026-11-29-kraft-a","datum":"2026-11-29","start":"14:00","minuten":60,"art":"kraft","titel":"Kraft A","intensitaet":"hart","uebungen":[{"name":"Beinpresse","saetze":3,"wdh":10,"gewicht":140}]},
    {"id":"2026-11-29-ried","datum":"2026-11-29","start":"08:30","minuten":75,"art":"gehen","titel":"Runde Wurzacher Ried","intensitaet":"locker"}
  ],
  "schritte": [{"id":"2026-11-29","datum":"2026-11-29","anzahl":21400}],
  "tag": {"datum":"2026-11-29","alkohol":false,"schlaf_stunden":7.5,"stimmung_1_5":4,"energie_1_5":4,"hunger_1_5":3}
}`;

const MIT_FENCE = 'Hier dein Tagesabschluss für Tag 5:\n\n```\nKURLOG v1\n' + BEISPIEL_JSON + '\n```\n\nMorgen: Protein ist top.';
const OHNE_FENCE = 'KURLOG v1\n' + BEISPIEL_JSON;

function lokalIso(y, mo, d, h, mi) { return new Date(y, mo - 1, d, h, mi, 0).toISOString(); }

export default function (t) {
  t.gruppe('KURLOG Parser');

  const r1 = parseKurlog(MIT_FENCE);
  t.wahr(r1.ok && r1.fehler == null, 'Beispiel mit Fence und Text davor/danach wird gelesen');
  t.gleich(r1.daten.mahlzeiten.length, 3, 'Beispiel: 3 Mahlzeiten');

  const r2 = parseKurlog(OHNE_FENCE);
  t.wahr(r2.ok, 'Beispiel ohne Fences wird gelesen');

  const r3 = parseKurlog('KURLOG v1\n{"mahlzeiten":[{"id":"a","datum":"2026-11-29","kcal":100,},],}');
  t.wahr(r3.ok && r3.daten.mahlzeiten[0].kcal === 100, 'Trailing Commas werden toleriert');

  const r4 = parseKurlog('KURLOG v1\n{„mahlzeiten“:[{„id“:„a“,„datum“:„2026-11-29“,„kcal“:100}]}');
  t.wahr(r4.ok && r4.daten.mahlzeiten[0].id === 'a', 'Typografische Anführungszeichen werden toleriert');

  const r5 = parseKurlog('KURLOG v1\n{"mahlzeiten":[{"id":"a","datum":"2026-11-29","beschreibung":"Suppe { mit } Klammer"}]} danach { Text');
  t.wahr(r5.ok && r5.daten.mahlzeiten[0].beschreibung === 'Suppe { mit } Klammer', 'Klammern in Strings stören die Klammerzählung nicht');

  const r6 = parseKurlog('Erst:\nKURLOG v1\n{"mahlzeiten":[{"id":"a","datum":"2026-11-29"}]}\nDann:\nKURLOG v1\n{"mahlzeiten":[{"id":"b","datum":"2026-11-29"}],"tag":{"datum":"2026-11-29","notiz":"x"}}');
  t.wahr(r6.ok && r6.daten.mahlzeiten.length === 2 && r6.daten.tag.length === 1, 'Mehrere Blöcke werden gemerged');

  const r7 = parseKurlog('{\n "version": 1,\n "mahlzeiten": [{"id":"a","datum":"2026-11-26","kcal":5}]\n}');
  t.wahr(r7.ok && r7.daten.mahlzeiten[0].id === 'a', 'Reines JSON ohne KURLOG-Kopfzeile wird gelesen');

  const f1 = parseKurlog('Hallo, nichts hier');
  t.wahr(!f1.ok && /KURLOG/.test(f1.fehler), 'Fehler ohne KURLOG-Marker (deutsch)');
  const f2 = parseKurlog('KURLOG v1\n{"mahlzeiten":[{"id":"a"');
  t.wahr(!f2.ok && /unvollständig/.test(f2.fehler), 'Fehler bei abgeschnittenem JSON');
  const f3 = parseKurlog('KURLOG v1\n{"mahlzeiten": [oops]}');
  t.wahr(!f3.ok && /fehlerhaft/.test(f3.fehler), 'Fehler bei kaputtem JSON');

  t.gruppe('KURLOG normalisieren');

  const n = normalisiere(r1.daten);
  t.gleich([n.mahlzeiten.length, n.messungen.length, n.trainings.length, n.termine.length, n.tageswerte.length], [3, 1, 2, 0, 1], 'Beispiel: Anzahl je Tabelle');
  t.gleich(n.warnungen, [], 'Beispiel: keine Warnungen');
  t.gleich(n.messungen[0].gewicht, 87.9, 'Komma-Zahl "87,9" wird zu 87.9');
  t.gleich(n.tageswerte[0].schlaf_min, 450, 'schlaf_stunden 7.5 wird zu schlaf_min 450');
  t.gleich(n.tageswerte[0].schritte, 21400, 'schritte[] landet in tageswerte.schritte (zusammengeführt mit tag)');
  t.gleich(n.tageswerte[0].stimmung_1_5, 4, 'tag-Felder bleiben erhalten');

  const kraft = n.trainings.find(x => x.id === '2026-11-29-kraft-a');
  t.gleich(kraft.start, lokalIso(2026, 11, 29, 14, 0), 'Training start wird lokale ISO-Zeit');
  t.gleich(kraft.minuten, 60, 'Training minuten bleiben');
  t.gleich(kraft.extra.uebungen[0].name, 'Beinpresse', 'uebungen landen in extra');

  const nTagArray = normalisiere({ tag: [{ datum: '2026-11-29', schlaf_stunden: '6,5' }, { datum: '2026-11-30', hunger_1_5: 2 }, { datum: '2026-11-29', energie_1_5: 3 }] });
  t.gleich(nTagArray.tageswerte.length, 2, 'tag als Array: gleiche Daten werden zusammengeführt');
  t.gleich(nTagArray.tageswerte[0].schlaf_min, 390, 'tag-Array: Komma-Stunden "6,5" -> 390 min');
  t.gleich(nTagArray.tageswerte[0].energie_1_5, 3, 'tag-Array: Felder aus beiden Einträgen vereint');

  const nExtra = normalisiere({ mahlzeiten: [{ id: 'x', datum: '2026-11-29', kcal: '1.250,5', wein: 'nein', bewertung: 3 }] });
  t.gleich(nExtra.mahlzeiten[0].extra, { wein: 'nein', bewertung: 3 }, 'Unbekannte Felder landen in extra');
  t.gleich(nExtra.mahlzeiten[0].kcal, 1250.5, 'Zahl mit Tausenderpunkt und Komma');

  const nOhne = normalisiere({ mahlzeiten: [{ id: 'x', kcal: 5 }, { id: 'y', datum: '2026-11-29', kcal: 6 }] });
  t.gleich(nOhne.mahlzeiten.length, 1, 'Eintrag ohne Datum wird verworfen');
  t.wahr(nOhne.warnungen.length === 1 && /Datum/.test(nOhne.warnungen[0]), 'Warnung für fehlendes Datum');

  const ohneId = { mahlzeiten: [{ datum: '2026-11-29', typ: 'Frühstück', kcal: 1 }], trainings: [{ datum: '2026-11-29', titel: 'Kraft A', start: '14:00' }], termine: [{ datum: '2026-11-30', start: '09:30', titel: 'Moorbad' }] };
  const a = normalisiere(ohneId), b = normalisiere(JSON.parse(JSON.stringify(ohneId)));
  t.wahr(!!a.mahlzeiten[0].id && !!a.trainings[0].id && !!a.termine[0].id, 'Einträge ohne id bekommen eine id');
  t.gleich(a.trainings[0].id, b.trainings[0].id, 'Erzeugte IDs sind deterministisch (idempotent)');
  t.gleich([a.mahlzeiten[0].id, a.trainings[0].id, a.termine[0].id], [b.mahlzeiten[0].id, b.trainings[0].id, b.termine[0].id], 'Alle erzeugten IDs stimmen bei Wiederholung überein');
  t.gleich(a.trainings[0].id, '2026-11-29-kraft-a', 'Training-ID aus datum+titel');

  t.gruppe('KURLOG Vorschau und Übernahme');

  t.gleich(vorschauText(n), '3 Mahlzeiten, 1 Messung, 2 Trainings, 1 Tageswert werden übernommen', 'Vorschautext Plural/Singular gemischt');
  t.gleich(vorschauText({ mahlzeiten: [{}], messungen: [], trainings: [], termine: [], tageswerte: [] }), '1 Mahlzeit wird übernommen', 'Vorschautext einzelner Eintrag');
  t.gleich(vorschauText({ mahlzeiten: [], termine: [{}, {}] }), '2 Termine werden übernommen', 'Vorschautext lässt leere Kategorien weg');

  {
    const r = parseKurlog('{"gym": {"startgewicht": {"bizeps-kabel": 15}, "foo": 1}}');
    t.wahr(r.ok, 'gym: ohne Kopfzeile erkannt');
    const ng = normalisiere(r.daten);
    t.gleich(ng.gym.startgewicht['bizeps-kabel'], 15, 'gym: normalisiert');
    t.wahr(ng.warnungen.some((w) => w.includes('foo')), 'gym: unbekannter Schlüssel gewarnt');
    t.gleich(vorschauText(ng), 'Gym-Einstellungen wird übernommen', 'gym: Vorschau ohne Prüfung');
    t.wahr(vorschauText({ gym: {}, gymGeprueft: { zeilen: ['Startgewicht Bizeps Kabel 15 kg'] } }).includes('Startgewicht Bizeps Kabel 15 kg'), 'gym: Vorschau mit Zeilen');
  }
  const log = [];
  const speicher = {};
  const fakeDb = {
    async put(tab, row) { log.push(['put', tab, row.id]); (speicher[tab] ||= {})[row.id] = row; return row; },
    async patch(tab, key, felder) { log.push(['patch', tab, key]); speicher[tab] ||= {}; speicher[tab][key] = { ...(speicher[tab][key] || {}), ...felder }; return speicher[tab][key]; },
  };
  {
    const nd = normalisiere({ loeschen: { termine: ['a', 'a', ' b '], quatsch: ['x'] } });
    t.gleich(nd.loeschen, { termine: ['a', 'b'] }, 'loeschen: IDs bereinigt und eindeutig');
    t.wahr(nd.warnungen.some((w) => w.includes('quatsch')), 'loeschen: unbekannte Tabelle gewarnt');
    t.gleich(vorschauText(nd), '2 Einträge werden gelöscht', 'loeschen: Vorschautext');
    const r = parseKurlog('{"loeschen": {"termine": ["a"]}}');
    t.wahr(r.ok !== false && normalisiere(r.daten).loeschen?.termine?.[0] === 'a', 'loeschen: ohne Kopfzeile erkannt');
  }
  {
    const kk = kurkontext({ tag: 3, kurTage: 21, datum: '2026-11-27', profil: {}, ziele: {}, plan: [{ id: '2026-11-27-1000-kraft', start: '10:00:00', titel: 'Kraft' }], planMorgen: [] });
    t.wahr(kk.includes('plan_heute: 10:00 Kraft [2026-11-27-1000-kraft]'), 'kurkontext: Termin mit id und kurzer Zeit');
    t.wahr(kk.includes('plan_morgen: –'), 'kurkontext: leerer plan_morgen');
  }
  {
    const kk = kurkontext({ tag: 5, kurTage: 21, datum: '2026-11-29', profil: {}, ziele: {}, woche: { tempoKg: -0.35, saetze: [{ label: 'Brust', ist: 8 }], schlafH: 7.5, protein: { ist: 160, ziel: 170, n: 3 }, treffer: { treffer: 2, von: 4 }, stimmung: { wert: 3.5, n: 2 }, energie: null, verhaeltnis: 1.41 } });
    t.wahr(kk.includes('woche (7 Tage):') && kk.includes('- gewichtstrend -0,35 kg/Woche'), 'kurkontext: Wochenblock mit Tempo');
    t.wahr(kk.includes('schlaf Ø 7,5 h | protein Ø 160/170 g | tage_mit_treffer 2/4') && kk.includes('checkin: stimmung Ø 3,5/5 (n=2)') && kk.includes('- schulter/taille 1,41'), 'kurkontext: Schlaf/Protein/Treffer/Check-in/Verhältnis');
    t.wahr(!kurkontext({ tag: 5, datum: '2026-11-29', woche: { tempoKg: null, saetze: [] } }).includes('woche'), 'kurkontext: leere Woche = kein Block');
    t.wahr(kk.split(String.fromCharCode(10)).filter((x) => x.startsWith('- ')).length <= 6, 'Wochenblock kompakt');
  }
  {
    const jetzt = { uhrzeit: '12:50', schritte: { ist: 6420, ziel: 10000, fehlen: 3580, km: 2.72 }, schrittlaengeM: 0.76, kcal: { ist: 1240, ziel: 2058, uebrig: 818 }, protein: { ist: 92, ziel: 153, fehlen: 61 }, aktiveKcal: 420, trainingsMin: 62,
      erledigt: [{ titel: 'Kraft Unterkörper B', von: '10:02', bis: '11:05', min: 63, saetze: 18 }, { titel: 'Gehen', min: 25, health: true }, { titel: 'Kraft', von: '12:40', laeuft: true }],
      gegessen: [{ zeit: '07:45', typ: 'fruehstueck', kcal: 520, protein: 38 }, { zeit: '12:30', typ: 'mittag', kcal: 720, protein: 54 }],
      nacht: { schlafMin: 440, hrv: 52, ruhepuls: 54 }, naechster: { start: '15:00', titel: 'Sporteinheit', inMin: 130 } };
    const kk = kurkontext({ tag: 5, kurTage: 21, datum: '2026-11-30', profil: {}, ziele: {}, plan: [], jetzt, offenCheckliste: ['Kreatin', 'Wasser'], letzteEinheit: { name: 'Unterkörper B', datum: '2026-11-27', uebungen: [{ name: 'Beinpresse', gewicht: 140, wdh: 10, saetze: 3 }] }, sperre: ['sauna'] });
    t.wahr(kk.includes('stand_heute (12:50): schritte 6.420/10.000 (fehlen 3.580 ≈ 2,7 km) | kcal 1.240/2.058 (übrig 818) | protein 92/153 g (fehlen 61) | aktive_kcal 420 | trainingsminuten 62 | schrittlaenge 0,76 m'), 'jetzt: stand_heute');
    t.wahr(kk.includes('erledigt_heute: Kraft Unterkörper B 10:02–11:05 (63 min, 18 Arbeitssätze) | Gehen (25 min) (Health) | Kraft läuft seit 12:40'), 'jetzt: erledigt_heute');
    t.wahr(kk.includes('gegessen_heute (kcal/g protein): 07:45 Frühstück 520/38 | 12:30 Mittag 720/54'), 'jetzt: gegessen_heute');
    t.wahr(kk.includes('letzte_nacht: schlaf 7 h 20 | hrv 52 ms | ruhepuls 54') && kk.includes('naechster_termin: 15:00 Sporteinheit (in 2 h 10)'), 'jetzt: Nacht und nächster Termin');
    t.wahr(kk.includes('offen_checkliste: Kreatin | Wasser') && kk.includes('letzte_einheit Unterkörper B (2026-11-27): Beinpresse 3×140 kg × 10') && kk.includes('aerztliche_sperre: sauna'), 'jetzt: Checkliste, letzte Einheit, Sperre');
    const viele = kurkontext({ tag: 1, datum: '2026-11-30', jetzt: { uhrzeit: '20:00', gegessen: Array.from({ length: 8 }, (_, i) => ({ zeit: '1' + i + ':00', typ: 'snack', kcal: 100, protein: 5 })) } });
    t.wahr(viele.includes('+3 weitere 300/15'), 'jetzt: mehr als 6 Mahlzeiten zusammengefasst');
    t.wahr(!/stand_heute|erledigt_heute|gegessen_heute|letzte_nacht|naechster_termin|offen_checkliste/.test(kurkontext({ tag: 1, datum: '2026-11-30', jetzt: null })), 'jetzt: ohne Daten kein Block');
    t.wahr(kurkontext({ tag: 1, datum: '2026-11-30', jetzt: { uhrzeit: '9:00', schritte: 5, erledigt: 'kaputt' } }).includes('KURKONTEXT v1'), 'jetzt: kaputte Daten werfen nicht');
  }
  return uebernehmen(n, fakeDb).then(async anzahl => {
    t.gleich(anzahl, 7, 'uebernehmen gibt Anzahl zurück');
    t.wahr(log.some(l => l[0] === 'patch' && l[1] === 'tageswerte' && l[2] === '2026-11-29'), 'tageswerte per patch(datum)');
    await uebernehmen(n, fakeDb);
    t.gleich(Object.keys(speicher.mahlzeiten).length, 3, 'Zweiter Import erzeugt keine Duplikate (idempotent)');

    t.gruppe('KURKONTEXT');
    const s = {
      tag: 5, kurTage: 21, datum: '2026-11-29',
      profil: { geschlecht: 'm', alter: 34, groesse_cm: 182 },
      ziele: { kcal: 2150, protein: 180, schritte: 18000, training: 'Kraft A + 60 min Rad' },
      gestern: { kcal: 2230, protein: 171, schritte: 21400, training: 'Tabata, 90 min Gehen' },
      trend: { gewichtVon: 88.4, gewichtBis: 87.6, kfaVon: 21.8, kfaBis: 21.3 },
      plan: [{ start: '08:00', titel: 'Frühstück' }, { start: '09:30', titel: 'Moorbad' }, { start: '20:00', titel: 'Sauna' }],
      hinweise: ['Moorbad heute → keine Sauna direkt danach (falls Arzt so vorgibt)'],
    };
    const soll = [
      'KURKONTEXT v1',
      'tag: 5/21 | datum: 2026-11-29',
      'profil: m, 34 J, 182 cm',
      'ziele_heute: kcal 2150 | protein 180 g | schritte 18.000 | training: Kraft A + 60 min Rad',
      'gestern: kcal 2230 | protein 171 g | schritte 21.400 | training: Tabata, 90 min Gehen',
      'trend_7d: gewicht 88,4 → 87,6 kg (Ø) | kfa 21,8 → 21,3 % (Ø)',
      'plan_heute: 08:00 Frühstück | 09:30 Moorbad | 20:00 Sauna',
      'hinweise: Moorbad heute → keine Sauna direkt danach (falls Arzt so vorgibt)',
    ].join('\n');
    t.gleich(kurkontext(s), soll, 'kurkontext: exaktes Format');

    const leer = kurkontext({ tag: 1, kurTage: 21, datum: '2026-11-25', profil: { geschlecht: 'm', alter: 34, groesse_cm: 182 }, ziele: { kcal: 2000 }, plan: [] });
    t.wahr(/gestern: kcal – \| protein – g \| schritte – \| training: –/.test(leer), 'kurkontext: fehlende Werte als Strich');
    t.wahr(!/trend_7d|hinweise/.test(leer), 'kurkontext: trend und hinweise entfallen, wenn leer');
    t.wahr(/plan_heute: –/.test(leer), 'kurkontext: leerer Plan als Strich');

    t.gruppe('KURKONTEXT Umfänge und Check-in');
    const mitU = kurkontext({ tag: 5, kurTage: 21, datum: '2026-11-29', profil: {}, ziele: {}, plan: [],
      umfaenge: { datum: '2026-11-25', schulter: 120, brust: 104, taille: 84, arm: 38, verhaeltnis: 1.43 },
      checkin: { datum: '2026-11-28', stimmung: 4, energie: 3, hunger: 2, muskelkater: 'leicht', gut: 'Spaziergang im Schnee' } });
    t.wahr(mitU.includes('umfaenge_cm (2026-11-25): schulter 120,0 | brust 104,0 | taille 84,0 | arm 38,0 | schulter/taille 1,43'), 'kurkontext: Umfänge ausgegeben');
    t.wahr(mitU.includes('abend_checkin (2026-11-28): stimmung 4/5 | energie 3/5 | hunger 2/5 | muskelkater leicht | gute_sache: Spaziergang im Schnee'), 'kurkontext: Abend-Check-in ausgegeben');
    t.wahr(!/umfaenge_cm|abend_checkin/.test(kurkontext({ tag: 1, kurTage: 21, datum: '2026-11-25', profil: {}, ziele: {}, plan: [], umfaenge: null, checkin: null })), 'kurkontext: ohne Daten keine Zeilen');

    // tageswerte-extra wird beim Übernehmen mit dem lokalen extra gemergt
    const spei2 = { tageswerte: { '2026-11-29': { datum: '2026-11-29', extra: { muskelkater: 'leicht' } } } };
    const db2 = { async get(tab, key) { return spei2[tab]?.[key]; }, async put() {}, async patch(tab, key, f) { spei2[tab][key] = { ...spei2[tab][key], ...f }; } };
    await uebernehmen({ tageswerte: [{ datum: '2026-11-29', schritte: 100, extra: { quelle_x: 1 } }] }, db2);
    const ex2 = spei2.tageswerte['2026-11-29'].extra;
    t.gleich([ex2.muskelkater, ex2.quelle_x, ex2._quelle?.q], ['leicht', 1, 'kurlog'], 'uebernehmen: tageswerte.extra gemergt statt ersetzt (plus Herkunftsstempel)');
  });

  t.gruppe('Termin-Video');
  const V = { url: 'https://www.youtube.com/watch?v=abc', titel: 'Yoga', kanal: 'K', min: 25 };
  const nv = normalisiere({ termine: [{ datum: '2026-12-01', start: '07:00', titel: 'Yoga', video: V }] });
  t.gleich(nv.termine[0].extra.video.min, 25, 'video landet in extra.video');
  t.gleich(nv.warnungen.length, 0, 'gültiges Video ohne Warnung');
  const ne = normalisiere({ termine: [{ datum: '2026-12-01', start: '07:00', titel: 'Yoga', extra: { x: 1, video: V } }] });
  t.wahr(ne.termine[0].extra.x === 1 && ne.termine[0].extra.video.titel === 'Yoga' && !ne.termine[0].extra.extra, 'extra.video direkt akzeptiert, extra gemergt');
  const nb = normalisiere({ termine: [{ datum: '2026-12-01', titel: 'X', video: { url: 'http://youtube.com/watch?v=1' } }, { datum: '2026-12-01', titel: 'Y', video: { url: 'https://evil.com/watch?v=1' } }] });
  t.wahr(nb.termine.every(x => !x.extra?.video) && nb.warnungen.length === 2, 'http/fremder Host: verworfen mit Warnung');
  t.wahr(pruefeVideo({ url: 'https://youtu.be/abc' }).ok && pruefeVideo({ url: 'https://m.youtube.com/watch?v=1' }).ok, 'youtu.be und m.youtube.com erlaubt');
  t.wahr(!pruefeVideo({ url: 'https://youtube.com.evil.com/x' }).ok && !pruefeVideo(null).ok && !pruefeVideo({ url: 'javascript:alert(1)' }).ok, 'Look-alike, null, javascript: abgelehnt');
  t.gleich(videoAusTermin({ extra: { video: V } })?.min, 25, 'videoAusTermin liest extra.video');
  t.gleich(videoAusTermin({ extra: { video: { url: 'http://x' } } }), null, 'videoAusTermin: ungültig -> null');
  const kv = kurkontext({ tag: 1, kurTage: 21, datum: '2026-12-01', profil: {}, ziele: {}, plan: [{ id: 'a', start: '07:00', titel: 'Yoga', video: V }, { id: 'b', start: '08:00', titel: 'Frühstück' }], planMorgen: [{ start: '07:00', titel: 'Y2', video: { url: 'https://youtu.be/a' } }] });
  t.wahr(kv.includes('plan_heute: 07:00 Yoga [a] [Video 25 min] | 08:00 Frühstück [b]'), 'kurkontext: Video-Marker nur beim Termin mit Video');
  t.wahr(kv.includes('plan_morgen: 07:00 Y2 [Video]'), 'kurkontext: Video ohne Minuten');

  // Krafttraining: KURLOG "kraft" + KURKONTEXT kraft_slots
  {
    const r = parseKurlog('{"kraft": {"aussetzen": "2026-12-02", "verschieben_ab": "2026-12-03", "tage": 1}}');
    t.wahr(r.ok, 'kraft: ohne Kopfzeile erkannt');
    const nk = normalisiere(r.daten);
    t.gleich(nk.kraft.aussetzen, '2026-12-02', 'kraft: normalisiert');
    t.gleich(vorschauText(nk), 'Krafttraining-Änderung wird übernommen', 'kraft: Vorschau ohne Prüfung');
    const vz = vorschauText({ kraft: {}, kraftGeprueft: { zeilen: ['Krafttraining aussetzen: 02.12. 10:30'] }, termine: [{}] });
    t.wahr(vz.includes('1 Termin') && vz.includes('Krafttraining aussetzen: 02.12. 10:30'), 'kraft: Vorschau mit Zeilen');
    t.gleich(vorschauText({ kraft: {}, kraftGeprueft: { zeilen: ['Zeile'] } }), 'Zeile', 'kraft: nur Zeilen');
    const kx = kurkontext({ tag: 2, kurTage: 21, datum: '2026-12-02', profil: {}, ziele: {},
      plan: [{ id: 'k1', start: '10:30', titel: 'Krafttraining Oberkörper A', ausgesetzt: true }],
      kraftSlots: [{ id: 'k1', datum: '2026-12-02', start: '10:30', name: 'Oberkörper A', ausgesetzt: true }, { id: 'k2', datum: '2026-12-03', start: '11:00:00', name: 'Unterkörper A' }] });
    t.wahr(kx.includes('10:30 Krafttraining Oberkörper A [k1] [ausgesetzt]'), 'kurkontext: ausgesetzt markiert');
    t.wahr(kx.includes('kraft_slots: 02.12. 10:30 Oberkörper A (ausgesetzt) [k1]; 03.12. 11:00 Unterkörper A [k2]'), 'kurkontext: kraft_slots-Zeile');
    t.wahr(!kurkontext({ tag: 1, kurTage: 21, datum: '2026-12-01', profil: {}, ziele: {} }).includes('kraft_slots'), 'kurkontext: ohne Slots keine Zeile');
  }
}
