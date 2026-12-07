import { schlafKonsistenz, wochenBericht, achsenTage, gesamtAchseMoeglich, umfangReihe, umfangKennzahlen, muskelkaterText, feedbackText, bedingungText, zeitraum, datenListe, baueTage, ewma, tempoProWoche, trefferTage, streakTage, besterTag, vergleich, wochenvergleich,
  datenFenster, engeGrenzen, kraftReihen, saetzeProTag, wochenSaetze, kraftTag, rekorde, meilensteine, meilensteinTage, baseline, nachDatum } from '../statistik.js';
import { baueHistorie } from '../gym.js';

const PROFIL = { geschlecht: 'm', geburtsjahr: 1990, groesse_cm: 180, kur_start: '2026-11-25', kur_tage: 21, einstellungen: {} };
const tag = (datum, o = {}) => ({ datum, hatDaten: true, anzahl: 0, trainings: [], trainingMin: 0, saetze: 0, ...o });

export default async function (t) {
  t.gruppe('Statistik: Zeitraum');
  const z = zeitraum(PROFIL, '2026-11-29', 'kur');
  t.gleich(z.tage.length, 21, 'Kur = 21 Tage');
  t.gleich([z.von, z.bis], ['2026-11-25', '2026-12-15'], 'Kur von/bis');
  const z7 = zeitraum(PROFIL, '2026-11-29', '7');
  t.gleich([z7.von, z7.bis, z7.tage.length], ['2026-11-23', '2026-11-29', 7], '7 Tage bis heute');
  t.gleich(zeitraum({}, '2026-11-29', 'kur').modus, '7', 'ohne kur_start Rückfall auf 7 Tage');
  t.gleich(datenListe('2026-11-30', '2026-12-02'), ['2026-11-30', '2026-12-01', '2026-12-02'], 'datenListe über Monatsgrenze');

  t.gruppe('Statistik: EWMA');
  const e = ewma([{ datum: '2026-11-25', wert: 90 }, { datum: '2026-11-26', wert: 89 }, { datum: '2026-11-27', wert: 91 }], 0.25);
  t.nahe(e[0].trend, 90, 0.001, 'erster Trend = erster Wert');
  t.nahe(e[1].trend, 89.75, 0.001, 'Trend Tag 2 (alpha 0,25)');
  t.nahe(e[2].trend, 90.0625, 0.001, 'Trend Tag 3');
  const g = ewma([{ datum: '2026-11-25', wert: 90 }, { datum: '2026-11-27', wert: 88 }], 0.25);
  t.nahe(g[1].trend, 90 + (1 - 0.75 ** 2) * -2, 0.001, 'Lücke von 2 Tagen: alpha_eff = 1-(1-a)^2');
  t.gleich(ewma([{ datum: '2026-11-25', wert: null }]).length, 0, 'null-Werte werden übersprungen');
  const tr = ewma([0, 1, 2, 3, 4, 5].map((i) => ({ datum: `2026-11-${25 + i}`, wert: 90 - i })), 0.9);
  t.wahr(tempoProWoche(tr) < -5, 'Tempo negativ bei fallendem Gewicht');
  t.gleich(tempoProWoche(ewma([{ datum: '2026-11-25', wert: 90 }, { datum: '2026-11-26', wert: 89 }])), null, 'Tempo erst ab 5 Messungen');

  t.gruppe('Statistik: Tagesreihen');
  const roh = {
    profil: PROFIL,
    tageswerte: [{ datum: '2026-11-25', schritte: 21000, aktive_kcal: 900 }, { datum: '2026-11-26', schritte: 5000 }],
    mahlzeiten: [{ id: 'm1', datum: '2026-11-25', kcal: 2000, protein: 200 }, { id: 'm2', datum: '2026-11-25', kcal: 300, protein: 20, geloescht: true }],
    trainings: [{ id: 't1', datum: '2026-11-25', minuten: 60, art: 'kraft' }],
    messungen: [{ datum: '2026-11-24', gewicht: 90, bedingung: 'nuechtern' }],
    messungenKfa: [], termine: [{ id: 'x', datum: '2026-11-25', titel: 'Therapie' }], checks: [{ datum: '2026-11-25', erledigt_at: 'x' }, { datum: '2026-11-25', erledigt_at: null }],
  };
  const tg = baueTage(roh, datenListe('2026-11-24', '2026-12-02'), '2026-11-29');
  const d25 = tg.find((x) => x.datum === '2026-11-25');
  t.gleich(d25.kcal, 2000, 'gelöschte Mahlzeit zählt nicht');
  t.wahr(d25.kcalZiel > 1500 && d25.kcalZiel < 3500, 'kcal-Ziel berechnet (Messung vom Vortag)');
  t.gleich(d25.erreicht.schritte, true, '21.000 Schritte >= Ziel');
  t.gleich(d25.erreicht.training, true, '60 min >= 45');
  t.gleich(d25.checks, 1, 'nur erledigte Checklistenpunkte');
  t.gleich(d25.termine.length, 1, 'Termine des Tages');
  const d24 = tg.find((x) => x.datum === '2026-11-24');
  t.gleich(d24.hatDaten, true, 'Tag mit Messung hat Daten');
  t.gleich(d24.kcal, null, 'Lücke = null (nicht 0)');
  t.gleich(d24.erreicht.kcal, null, 'ohne Mahlzeiten kein kcal-Ergebnis');
  const d28 = tg.find((x) => x.datum === '2026-11-28');
  t.gleich([d28.hatDaten, d28.kcal, d28.trainingMin, d28.erreicht.training], [false, null, null, null], 'leerer Tag bleibt leer');
  const d30 = tg.find((x) => x.datum === '2026-11-30');
  t.gleich([d30.zukunft, d30.hatDaten], [true, false], 'Zukunft ohne Daten');
  const ohneMess = baueTage({ ...roh, messungen: [] }, ['2026-11-25'], '2026-11-29')[0];
  t.gleich([ohneMess.kcalZiel, ohneMess.erreicht.kcal, ohneMess.erreicht.schritte], [null, null, null], 'ohne Messung keine Ziele');
  const knapp = baueTage({ ...roh, mahlzeiten: [{ id: 'k', datum: '2026-11-25', kcal: 1, protein: 1 }] }, ['2026-11-25'], '2026-11-29')[0];
  t.gleich(knapp.erreicht.kcal, false, 'kcal weit unter Ziel nicht erreicht');
  const nahBei = baueTage({ ...roh, mahlzeiten: [{ id: 'n', datum: '2026-11-25', kcal: d25.kcalZiel * 1.05, protein: 1 }] }, ['2026-11-25'], '2026-11-29')[0];
  t.gleich(nahBei.erreicht.kcal, true, 'kcal innerhalb ±10 % erreicht');

  t.gruppe('Statistik: Baseline');
  const twm = new Map([1, 2, 3, 4].map((i) => [`2026-11-${20 + i}`, { hrv_ms: 50 + i }]));
  t.gleich(baseline(twm, '2026-11-25', 'hrv_ms').n, 4, 'Baseline aus 4 Vortagen');
  t.gleich(baseline(twm, '2026-11-22', 'hrv_ms'), null, 'unter 3 Werte keine Baseline');
  t.gleich(nachDatum([{ datum: 'a' }, { datum: 'a' }, { datum: 'b', geloescht: true }]).get('a').length, 2, 'nachDatum gruppiert');

  t.gruppe('Statistik: Treffer, bester Tag, Vergleich');
  const reihe = [tag('2026-11-25', { anzahl: 3 }), tag('2026-11-26', { anzahl: 4 }), tag('2026-11-27', { anzahl: 4 }), tag('2026-11-28', { anzahl: 1 }),
    tag('2026-11-29', { anzahl: 0 }), tag('2026-11-30', { hatDaten: false })];
  t.gleich(trefferTage(reihe), { treffer: 3, von: 5 }, 'Tage mit Treffer (nur Tage mit Daten)');
  t.gleich(besterTag(reihe).datum, '2026-11-27', 'bester Tag: Gleichstand -> jüngster');
  t.gleich(besterTag([tag('2026-11-25', { anzahl: 0 })]), null, 'kein bester Tag ohne erfüllte Ziele');
  t.gleich(streakTage(reihe, '2026-11-27'), 3, 'Streak 3');
  t.gleich(streakTage(reihe, '2026-11-29'), 0, 'Streak abgerissen -> 0');
  t.gleich(streakTage([tag('2026-11-27', { anzahl: 3 }), tag('2026-11-28', { anzahl: 3 }), tag('2026-11-29', { anzahl: 1 })], '2026-11-29'), 2, 'offener heutiger Tag bricht Streak nicht');
  const v14 = datenListe('2026-11-16', '2026-11-29').map((d, i) => tag(d, { protein: i < 7 ? 100 : 150, trainingMin: i < 7 ? 10 : 30, saetze: i < 7 ? 0 : 5 }));
  const v = vergleich(v14, '2026-11-29', (x) => x.protein);
  t.gleich([v.aktuell, v.vorher, v.diffProzent], [150, 100, 50], 'Wochenvergleich Mittel und Prozent');
  const wv = wochenvergleich(v14, '2026-11-29');
  t.gleich(wv.find((x) => x.key === 'training').aktuell, 210, 'Training als Summe');
  t.gleich(vergleich(v14.slice(7), '2026-11-29', (x) => x.protein).diffProzent, null, 'ohne Vorwoche kein Prozentwert');

  t.gruppe('Statistik: Kraft');
  const KAT = new Map([['bp', { id: 'bp', name: 'Bankdrücken', kategorie: 'brust', typ: 'grund' }], ['bein', { id: 'bein', name: 'Beinpresse', kategorie: 'beine', typ: 'grund' }],
    ['erg', { id: 'erg', name: 'Ergo', kategorie: 'cardio', typ: 'cardio' }]]);
  const trs = [{ id: 't1', datum: '2026-11-25' }, { id: 't2', datum: '2026-11-27' }, { id: 't3', datum: '2026-11-29' }];
  const s = (tid, u, typ, nr, g, w) => ({ id: `${tid}${u}${typ}${nr}`, training_id: tid, uebung_id: u, typ, satz_nr: nr, gewicht: g, wdh: w, erledigt_at: `2026-11-2${tid.slice(1)}T10:00:00Z` });
  const saetze = [s('t1', 'bp', 'aufwaermen', 1, 20, 10), s('t1', 'bp', 'arbeit', 1, 60, 10), s('t2', 'bp', 'arbeit', 1, 60, 8), s('t3', 'bp', 'arbeit', 1, 70, 8), s('t3', 'bp', 'arbeit', 2, 100, 5),
    s('t1', 'bein', 'arbeit', 1, 100, 10), s('t3', 'bein', 'arbeit', 1, 100, 10), s('t1', 'erg', 'arbeit', 1, 0, 20)];
  const hist = baueHistorie(saetze, trs, null, {});
  const kr = kraftReihen(hist, KAT);
  const bp = kr.find((k) => k.id === 'bp');
  t.gleich(bp.sessions, 3, 'drei Trainingstage Bankdrücken');
  t.gleich(bp.verlauf.map((p) => p.pr), [false, false, true], 'PR nur bei neuem Maximum (nicht beim ersten Mal)');
  t.gleich(kr.find((k) => k.id === 'erg'), undefined, 'Cardio ausgeschlossen');
  t.gleich(kr[0].id, 'bp', 'meistgemachte Übung zuerst');
  t.gleich(kr.find((k) => k.id === 'bein').verlauf.map((p) => p.pr), [false, false], 'gleiches e1RM ist kein PR');
  const spt = saetzeProTag(hist, KAT);
  t.gleich(spt.get('2026-11-25'), 2, 'Aufwärmsätze und Cardio nicht gezählt');
  const ws = wochenSaetze(hist, KAT, '2026-11-29');
  t.gleich(ws.find((x) => x.kategorie === 'brust').aktuell, 4, 'Wochen-Sätze Brust (7 Tage)');
  t.gleich(ws.find((x) => x.kategorie === 'beine').aktuell, 2, 'Wochen-Sätze Beine');
  t.gleich(wochenSaetze(hist, KAT, '2026-12-20').length, 0, 'später Woche ohne Sätze leer');
  const kt = kraftTag(hist, KAT, kr, '2026-11-29');
  t.gleich(kt.find((x) => x.id === 'bp').bester, { gewicht: 100, wdh: 5 }, 'bester Satz des Tages nach e1RM');
  t.gleich(kt.find((x) => x.id === 'bp').pr, true, 'PR des Tages markiert');
  const gym2 = baueHistorie(saetze, trs, null, { bp: '2026-11-29' });
  t.gleich(kraftReihen(gym2, KAT).find((k) => k.id === 'bp').sessions, 1, 'statistik_ab wirkt auf Kraftreihen');

  t.gruppe('Statistik: Rekorde und Meilensteine');
  const tg2 = [tag('2026-11-25', { schritte: 8000, schlaf: 400 }), tag('2026-11-26', { schritte: 24310, schlaf: 480, hrv: 71 }), tag('2026-11-27', { schritte: 9000, schlaf: 420, hrv: 60 })];
  const rk = rekorde(tg2, kr, '2026-11-29');
  const rs = rk.find((r) => r.id === 'schritte');
  t.gleich([rs.wert, rs.datum, rs.neu], [24310, '2026-11-26', true], 'Schritte-Rekord');
  t.wahr(rk.find((r) => r.id === 'kraft-bp').wert > 0, 'Kraft-Rekord mit Plus seit Beginn');
  t.gleich(rekorde([tag('2026-11-25', { schritte: 8000 })], [], '2026-11-29').length, 0, 'ein einziger Wert ist noch kein Rekord');
  const trend = ewma([{ datum: '2026-11-25', wert: 90 }, { datum: '2026-11-27', wert: 88 }, { datum: '2026-11-28', wert: 87 }], 0.5);
  const ms = meilensteine({ tage: [tag('2026-11-25', { schritte: 12000 }), tag('2026-11-26', { trainings: [{}], trainingMin: 60 })], trend, hist, kurStart: '2026-11-25', heute: '2026-11-29' });
  const ids = ms.map((m) => m.id);
  t.wahr(ids.includes('schritte10k') && ids.includes('training1') && ids.includes('kurtag7') === false && ids.includes('kg100'), 'Meilensteine: 10k, Training, 100 kg; Kurtag 7 noch nicht');
  t.gleich(ms.find((m) => m.id === 'kg100').datum, '2026-11-25', '100-kg-Datum (früheste)');
  t.wahr(ids.includes('trend-1kg'), '1 kg im Trend');
  t.gleich(meilensteine({ tage: [], kurStart: '2026-11-25', heute: '2026-12-15' }).map((m) => m.id), ['kurtag7', 'kurtag14', 'kurtag21'], 'Kurtage 7/14/21 nach Datum');
  t.gleich(meilensteinTage(ms).get('2026-11-25') >= 1, true, 'Meilenstein-Tage für Kalender');

  t.gruppe('Statistik: Diagramm-Achse');
  const zk = zeitraum(PROFIL, '2026-11-29', 'kur');
  const ax = achsenTage(zk, '2026-11-29');
  t.gleich([ax[0], ax[ax.length - 1], ax.length], ['2026-11-25', '2026-11-30', 6], 'Kurmodus: Achse bis heute + 1 Tag');
  t.gleich(achsenTage(zk, '2026-11-25').length, 5, 'Kurtag 1: mindestens 5 Tage');
  t.gleich(achsenTage(zk, '2026-11-20').length, 5, 'vor Kurstart: mindestens 5 Tage');
  t.gleich(achsenTage(zk, '2026-12-15').length, 21, 'am Kurende nie über Kurende hinaus');
  t.gleich(achsenTage(zk, '2026-12-30').length, 21, 'nach Kurende gedeckelt');
  t.gleich([gesamtAchseMoeglich(zk, '2026-12-01'), gesamtAchseMoeglich(zk, '2026-12-02')], [false, true], 'Gesamtachse erst ab Kurtag 8');
  t.gleich(achsenTage(zk, '2026-11-29', true).length, 6, 'Gesamtachse vor Tag 8 wird ignoriert');
  t.gleich(achsenTage(zk, '2026-12-02', true).length, 21, 'Gesamtachse ab Tag 8: alle 21 Tage');
  t.gleich(achsenTage(zeitraum(PROFIL, '2026-11-29', '7'), '2026-11-29').length, 7, '7-Tage-Modus unverändert');

  t.gruppe('Statistik: Umfänge');
  const um = (datum, u, o = {}) => ({ id: datum + '-umfang', datum, bedingung: 'umfang', gewicht: null, extra: { umfaenge: u }, ...o });
  const mess = [um('2026-11-27', { schulter: '120,5', brust: 100, taille: 90, arm: null }), um('2026-11-25', { schulter: 118, brust: 99, taille: 90, arm: 36 }),
    { datum: '2026-11-26', gewicht: 90, bedingung: 'nuechtern' }, um('2026-11-28', { schulter: 99, taille: 'x' }, { geloescht: true }), { datum: '2026-11-29', bedingung: 'umfang', extra: null }];
  const ur = umfangReihe(mess);
  t.gleich(ur.map((e) => e.datum), ['2026-11-25', '2026-11-27'], 'nur Umfangs-Zeilen, gelöschte/leere ignoriert, aufsteigend');
  t.gleich(ur[1].schulter, 120.5, 'Komma-Zahl als Text wird gelesen');
  const uk = umfangKennzahlen(ur);
  t.gleich(uk.werte.find((w) => w.key === 'schulter').diff, 2.5, 'Schulter +2,5 cm');
  t.gleich(uk.werte.find((w) => w.key === 'arm').diff, null, 'Arm nur ein Messtag: keine Veränderung');
  t.gleich([uk.verhaeltnis.von, uk.verhaeltnis.bis, uk.verhaeltnis.diff], [1.31, 1.34, 0.03], 'Schulter/Taille-Verhältnis erster vs. letzter Tag');
  t.gleich(umfangKennzahlen([]), null, 'ohne Umfänge keine Kennzahlen');
  t.gleich(umfangKennzahlen(umfangReihe([um('2026-11-25', { schulter: 120, taille: 90 })])).verhaeltnis.diff, null, 'ein Messtag: Verhältnis ohne Veränderung');
  t.gleich(umfangKennzahlen(umfangReihe([um('2026-11-25', { brust: 100 })])).verhaeltnis, null, 'ohne Taille kein Verhältnis');

  t.gruppe('Statistik: Anzeige-Texte');
  t.gleich(feedbackText({ pump: 4, gelenke: 2, muskelkater: 3 }), 'Pump 4 · Gelenke 2 · Muskelkater 3', 'Training-Feedback');
  t.gleich(feedbackText({ pump: 4 }), 'Pump 4', 'Feedback teilweise');
  t.gleich([feedbackText(null), feedbackText({}), feedbackText(undefined)], [null, null, null], 'Feedback fehlt');
  t.gleich(muskelkaterText(2), '2', 'Muskelkater Zahl');
  t.gleich(muskelkaterText({ beine: 3, brust: 1 }), 'Beine 3, Brust 1', 'Muskelkater je Gruppe');
  t.gleich(muskelkaterText(null), null, 'Muskelkater fehlt');

  t.gruppe('Statistik: Bedingungstexte');
  t.gleich(bedingungText('kein_termin_vor_08:30'), 'nur ohne Termin vor 8:30', 'kein Termin vor 8:30');
  t.gleich(bedingungText('steps<ziel*0.5'), 'nur unter 50 % des Schritteziels', 'steps<ziel*0.5');
  t.gleich(bedingungText('steps<ziel'), 'nur unter dem Schritteziel', 'steps<ziel');
  t.gleich(bedingungText('steps<8000'), 'nur unter 8.000 Schritten', 'steps<8000');
  t.gleich(bedingungText('protein_unter_plan'), 'nur wenn das Protein unter Plan liegt', 'protein_unter_plan');
  t.gleich(bedingungText('keine_aerztliche_sperre'), 'nur ohne ärztliche Sperre', 'keine_aerztliche_sperre');
  t.gleich(bedingungText('irgendwas_neues'), 'nur unter einer Bedingung', 'unbekannt zeigt keinen Rohschlüssel');
  t.gleich(bedingungText(null), '', 'leer');

  {
    // Wochenbericht und Schlafkonsistenz
    const mk = (datum, o = {}) => ({ datum, hatDaten: true, schlaf: null, protein: null, proteinZiel: null, anzahl: 0, stimmung: null, energie: null, ...o });
    const tg = [mk('2026-11-23', { schlaf: 420, protein: 150, proteinZiel: 170, anzahl: 3 }), mk('2026-11-24', { schlaf: 480, protein: 170, proteinZiel: 170, anzahl: 4, stimmung: 4, energie: 3 }),
      mk('2026-11-25', { schlaf: 450, protein: 160, proteinZiel: 170, anzahl: 2, stimmung: 3, energie: 4 }), mk('2026-11-26', { schlaf: 440 }), mk('2026-11-29', { protein: 20, proteinZiel: 170, anzahl: 0 })];
    const k = schlafKonsistenz(tg, '2026-11-29');
    t.gleich([k.n, k.sdMin, k.einordnung], [4, 25, 'gleichmaessig'], 'Schlafkonsistenz: SD 25 min = gleichmäßig');
    t.gleich(schlafKonsistenz([mk('2026-11-28', { schlaf: 400 }), mk('2026-11-27', { schlaf: 500 })], '2026-11-29'), null, 'unter 4 Nächten keine Kennzahl');
    t.gleich(schlafKonsistenz([300, 480, 400, 520].map((v, i) => mk(`2026-11-2${i + 6}`, { schlaf: v })), '2026-11-29').einordnung, 'unregelmaessig', 'SD ≥ 60 = unregelmäßig');
    const trend = [0, 1, 2, 3, 4, 5].map((i) => ({ datum: `2026-11-2${i + 4}`, wert: 80, trend: 80 - i * 0.1 }));
    const wb = wochenBericht({ tage: tg, trend, volumen: [{ label: 'Brust', ist: 8 }, { label: 'Bizeps', ist: 0 }], umfang: { verhaeltnis: { bis: 1.41 } }, heute: '2026-11-29' });
    t.nahe(wb.tempoKg, -0.7, 0.01, 'Wochenbericht: Tempo kg/Woche');
    t.gleich([wb.schlafH, wb.protein, wb.treffer, wb.saetze, wb.verhaeltnis], [7.5, { ist: 160, ziel: 170, n: 3 }, { treffer: 2, von: 4 }, [{ label: 'Brust', ist: 8 }], 1.41], 'Wochenbericht: Ø Schlaf, Protein ohne heute, Treffer, Sätze, Verhältnis');
    t.gleich([wb.stimmung, wb.energie], [{ wert: 3.5, n: 2 }, { wert: 3.5, n: 2 }], 'Wochenbericht: Check-in-Ø');
    const leer = wochenBericht({ tage: [], trend: [], heute: '2026-11-29' });
    t.gleich([leer.tempoKg, leer.schlafH, leer.protein, leer.treffer, leer.stimmung, leer.verhaeltnis, leer.saetze], [null, null, null, null, null, null, []], 'Wochenbericht ohne Daten: alles leer');
  }
  t.gruppe('Statistik: Datenfenster und enge Grenzen');
  t.gleich(datenFenster([null, 1, null, 2, null]), [1, 4], 'datenFenster: erster bis letzter Wert (für slice)');
  t.gleich(datenFenster([null, null]), null, 'datenFenster ohne Werte');
  t.gleich(datenFenster([5]), [0, 1], 'datenFenster mit einem Wert');
  const eg = engeGrenzen([90.1, 90.9, 90.5], 1, 4);
  t.wahr(eg.min <= 90.1 && eg.max >= 90.9, 'engeGrenzen umschließen die Werte');
  t.wahr(eg.max - eg.min >= 1 - 1e-9, 'engeGrenzen: Mindestspanne');
  t.wahr(eg.ticks.length >= 2 && eg.ticks.every((v) => v >= eg.min - 1e-9 && v <= eg.max + 1e-9), 'engeGrenzen: Ticks im Bereich');
  t.gleich(engeGrenzen([], 1).ticks, [0, 1], 'engeGrenzen ohne Werte');
  t.wahr(engeGrenzen([100, 200]).max - engeGrenzen([100, 200]).min < 130, 'engeGrenzen nicht auf 0 aufgeblasen');
}
