// Tests für calc.js. Erwartungswerte von Hand nachgerechnet (nicht aus dem Code abgeleitet).
import * as C from '../calc.js';
import * as P from '../plattform.js';

const PROFIL_M = { geschlecht: 'm', groesse_cm: 182, geburtsjahr: 1992 };
const U = { schrittweite_kg: 2.5, wdh_min: 8, wdh_max: 12 };
const satz = (gewicht, wdh, rir = 1) => ({ typ: 'arbeit', gewicht, wdh, rir });
const dt = (j, m, t, h = 0, min = 0) => new Date(j, m - 1, t, h, min);

export default function (t) {
  {
    t.wahr(C.adventPunkt('2026-11-30') === null && C.adventPunkt('2026-12-25') === null, 'Advent: außerhalb 1.-24.12. kein Punkt');
    t.gleich(C.adventPunkt('2026-12-01').id, 'adventskalender', 'Advent: id');
    t.wahr(C.adventPunkt('2026-12-07').text.includes('Türchen 7 ') && C.adventPunkt('2026-12-24').text.includes('Türchen 24 '), 'Advent: Türchen-Nummer');
  }
  {
    const g = C.gesamtumsatz({ bmr: 1700, aktiveKcal: 6400, schritte: 0, gewicht: 74 });
    t.wahr(g.quelle === 'schaetzung' && g.wert < 3000, 'unplausible aktive kcal (6400) ignoriert');
  }

  // ------------------------------------------------------------ FFM-Median und Ruheenergie-Vergleich
  t.gruppe('FFM-Median, Ruheenergie');
  {
    const ms = [
      { datum: '2026-11-25', gewicht: 74, kfa: 20 },          // FFM 59,2 (zu alt für 2.12.: Fenster ab 26.11.)
      { datum: '2026-11-27', gewicht: 73, kfa: 17 },          // FFM 60,59
      { datum: '2026-11-30', gewicht: 72.5, kfa: 22 },        // Moorbad-Ausreißer: FFM 56,55
      { datum: '2026-12-01', gewicht: 72.2, kfa: 18 },        // FFM 59,204
      { datum: '2026-12-02', gewicht: 72, fettmasse: 13.2 },  // FFM 58,8
    ];
    // Fenster 26.11.-02.12.: 60,59 | 56,55 | 59,204 | 58,8 -> sortiert 56,55 58,8 59,204 60,59 -> Median (58,8+59,204)/2 = 59,002
    t.nahe(C.fettfreieMasseMedian(ms, '2026-12-02'), 59.002, 0.001, 'FFM-Median über 7 Tage, Ausreißer wirkt kaum');
    t.nahe(C.fettfreieMasseMedian(ms, '2026-12-02', ms[4]), 59.002, 0.001, 'FFM-Median: Fallback unbenutzt, wenn Messungen im Fenster');
    t.nahe(C.fettfreieMasseMedian(ms, '2026-12-20', ms[4]), 58.8, 0.001, 'FFM-Median: Fallback auf letzte Messung ohne Messung im Fenster');
    t.gleich(C.fettfreieMasseMedian([], '2026-12-02', null), null, 'FFM-Median: leer = null');
    t.gleich(C.fettfreieMasseMedian([{ datum: '2026-12-02', gewicht: null, bedingung: 'umfang' }, { datum: '2026-12-02', gewicht: 72 }], '2026-12-02'), null, 'FFM-Median: Umfang-Zeile und Zeile ohne KFA zählen nicht');
    const prof = { geschlecht: 'm', groesse_cm: 182, geburtsjahr: 1992 };
    const gm = C.grundumsatz(prof, ms[4], '2026-12-02', ms);
    t.gleich(gm.katch, Math.round(370 + 21.6 * 59.002), 'grundumsatz: Katch mit FFM-Median');
    const g0 = C.grundumsatz(prof, ms[4], '2026-12-02');
    t.gleich(g0.katch, Math.round(370 + 21.6 * 58.8), 'grundumsatz ohne Messungsliste: unverändert (letzte Messung)');
    t.gleich(C.grundumsatz(prof, { gewicht: 72 }, '2026-12-02', [{ datum: '2026-12-01', gewicht: 72 }]).katch, null, 'grundumsatz: ohne KFA weiterhin kein Katch');
    const tz = C.tagesziele({ profil: prof, messung: ms[4], tag: { aktive_kcal: 800 }, trainings: [], datum: '2026-12-02', messungen: ms });
    t.gleich(tz.umsatz.quelle, 'watch', 'tagesziele reicht messungen durch (Watch-Umsatz)');
    t.gleich(tz.grundumsatz.katch, gm.katch, 'tagesziele: Katch aus FFM-Median');
  }
  {
    const liste = [
      { datum: '2026-12-02', ruhe_kcal: 900 },    // heute: ignoriert (unvollständig)
      { datum: '2026-12-01', ruhe_kcal: 1850 }, { datum: '2026-11-30', ruhe_kcal: 1802 }, { datum: '2026-11-29', ruhe_kcal: 1876 },
      { datum: '2026-11-28', ruhe_kcal: 300 },    // unplausibel
      { datum: '2026-11-27', ruhe_kcal: null },
    ];
    const r = C.ruheCheck(1667, liste, '2026-12-02');
    t.gleich(r.apple_median, 1850, 'ruheCheck: Median 1850 (heute, <800 und null ignoriert)');
    t.gleich(r.tage, 3, 'ruheCheck: 3 Tage');
    t.gleich(r.abweichung_prozent, 11, 'ruheCheck: (1850-1667)/1667 = +11,0 %');
    t.gleich(r.hinweis, null, 'ruheCheck: 11 % -> kein Hinweis');
    const r2 = C.ruheCheck(1500, liste, '2026-12-02');
    t.wahr(r2.abweichung_prozent > 15 && /über/.test(r2.hinweis), 'ruheCheck: > 15 % -> Hinweis (über)');
    t.wahr(/unter/.test(C.ruheCheck(2300, liste, '2026-12-02').hinweis), 'ruheCheck: < -15 % -> Hinweis (unter)');
    const viele = Array.from({ length: 10 }, (_, i) => ({ datum: C.addTage('2026-12-01', -i), ruhe_kcal: i < 7 ? 1800 : 4000 }));
    t.gleich(C.ruheCheck(1700, viele, '2026-12-02').tage, 7, 'ruheCheck: höchstens 7 Tage (neueste)');
    t.gleich(C.ruheCheck(1700, [], '2026-12-02'), { apple_median: null, abweichung_prozent: null, hinweis: null, tage: 0 }, 'ruheCheck: ohne Daten alles null');
    t.gleich(C.ruheCheck(1700, [{ datum: '2026-12-01', ruhe_kcal: '1800' }], '2026-12-02').apple_median, 1800, 'ruheCheck: Text-Zahl wird akzeptiert');
  }

  // ------------------------------------------------------------ Zahlen und Datum
  t.gruppe('Zahlen und Datum');
  t.gleich(C.zahl('87,9'), 87.9, 'zahl("87,9") = 87.9');
  t.gleich(C.zahl('1.234,5'), 1234.5, 'zahl("1.234,5") = 1234.5');
  t.gleich(C.zahl(''), null, 'zahl("") = null');
  t.gleich(C.zahl(null), null, 'zahl(null) = null');
  t.gleich(C.zahl(12), 12, 'zahl(12) = 12');
  t.gleich(C.zahl('2,5 kg'), 2.5, 'zahl("2,5 kg") = 2.5 (Einheit entfernt)');
  t.gleich(C.zahl('abc'), null, 'zahl("abc") = null');
  t.gleich(C.isoDatum(dt(2026, 11, 25)), '2026-11-25', 'isoDatum lokal');
  t.gleich(C.isoDatum(dt(2026, 1, 5)), '2026-01-05', 'isoDatum mit führenden Nullen');
  t.gleich(C.tageZwischen('2026-11-25', '2026-12-16'), 21, 'tageZwischen 25.11. -> 16.12. = 21');
  t.gleich(C.tageZwischen('2026-11-25', '2026-11-25'), 0, 'tageZwischen gleicher Tag = 0');
  t.gleich(C.tageZwischen('2026-11-24', '2026-11-25'), 1, 'tageZwischen +1 Tag');
  t.gleich(C.addTage('2026-11-25', 6), '2026-12-01', 'addTage +6 über Monatsgrenze');
  t.gleich(C.addTage('2026-02-28', 1), '2026-03-01', 'addTage 28.02.2026 +1 = 01.03.');
  t.gleich(C.alter(1992, '2026-11-23'), 34, 'alter 1992 bei 2026 = 34');
  t.gleich(C.alter(null), null, 'alter ohne Geburtsjahr = null');

  // ------------------------------------------------------------ Kurtag
  t.gruppe('Kurtag');
  t.gleich(C.kurTag('2026-11-25', '2026-11-25'), { tag: 1, status: 'laeuft', von: 21 }, 'Starttag = Tag 1, läuft');
  t.gleich(C.kurTag('2026-11-25', '2026-11-24'), { tag: 0, status: 'vorher', von: 21 }, 'Tag vor Start = vorher');
  t.gleich(C.kurTag('2026-11-25', '2026-12-15'), { tag: 21, status: 'laeuft', von: 21 }, 'Tag 21 läuft noch');
  t.gleich(C.kurTag('2026-11-25', '2026-12-16'), { tag: 22, status: 'vorbei', von: 21 }, 'Tag 22 = vorbei');
  t.gleich(C.kurTag(null, '2026-11-25').status, 'unbekannt', 'ohne Kurstart = unbekannt');

  // ------------------------------------------------------------ Grundumsatz
  t.gruppe('Grundumsatz');
  t.nahe(C.bmrMifflin({ geschlecht: 'm', gewicht: 88, groesse_cm: 182, alter: 34 }), 1852.5, 0.001, 'Mifflin m: 880+1137,5-170+5 = 1852,5');
  t.nahe(C.bmrMifflin({ geschlecht: 'w', gewicht: 88, groesse_cm: 182, alter: 34 }), 1686.5, 0.001, 'Mifflin w: 1852,5 - 166 = 1686,5');
  t.gleich(C.bmrMifflin({ geschlecht: 'm', gewicht: null, groesse_cm: 182, alter: 34 }), null, 'Mifflin ohne Gewicht = null');
  t.nahe(C.bmrKatch(70), 1882, 0.001, 'Katch-McArdle bei 70 kg FFM = 1882');
  t.nahe(C.fettfreieMasse({ gewicht: 88, fettmasse: 20 }), 68, 0.001, 'FFM aus Fettmasse = 68');
  t.nahe(C.fettfreieMasse({ gewicht: 88, kfa: 25 }), 66, 0.001, 'FFM aus KFA 25 % = 66');
  const gu = C.grundumsatz(PROFIL_M, { gewicht: 88, fettmasse: 20 }, '2026-11-23');
  t.gleich(gu.mifflin, 1853, 'grundumsatz: Mifflin gerundet 1853');
  t.gleich(gu.katch, 1839, 'grundumsatz: Katch gerundet 1839 (1838,8)');
  t.gleich(gu.wert, 1846, 'grundumsatz mit Fettmasse = Mittelwert (1845,65 -> 1846)');
  const gu2 = C.grundumsatz(PROFIL_M, { gewicht: 88 }, '2026-11-23');
  t.gleich(gu2.katch, null, 'grundumsatz ohne Fettmasse: kein Katch');
  t.gleich(gu2.wert, 1853, 'grundumsatz ohne Fettmasse = Mifflin');

  // ------------------------------------------------------------ Umsatz
  t.gruppe('Umsatz');
  t.nahe(C.trainingKcal('kraft', 60, 70), 280, 0.001, 'Kraft 60 min, 70 kg: (5-1)*70*1 = 280');
  t.nahe(C.trainingKcal('gehen', 30, 80), 100, 0.001, 'Gehen 30 min, 80 kg: (3,5-1)*80*0,5 = 100');
  t.nahe(C.trainingKcal('sauna', 60, 80), 0, 0.001, 'Sauna (MET 0) = 0 kcal');
  t.nahe(C.trainingKcal('unbekannt', 60, 70), 140, 0.001, 'Unbekannte Art = sonstiges (MET 3) -> 140');
  t.nahe(C.schritteKcal(10000, 70), 400, 0.001, '10000 Schritte bei 70 kg = 400 kcal');
  t.nahe(C.schritteKcal(5000, 140), 400, 0.001, '5000 Schritte bei 140 kg = 400 kcal');
  t.nahe(C.schritteKcal(0, 70), 0, 0.001, '0 Schritte = 0 kcal');
  const uw = C.gesamtumsatz({ bmr: 1850, aktiveKcal: 600, schritte: 9000, gewicht: 88 });
  t.gleich(uw.wert, 2533, 'Watch: (1850 + 600*0,8) / 0,92 = 2532,6 -> 2533');
  t.gleich([uw.bmr, uw.aktiv, uw.tef], [1850, 480, 203], 'Watch: Teilwerte bmr 1850, aktiv 480, TEF 202,6 -> 203');
  t.nahe(uw.bmr + uw.aktiv + uw.tef, uw.wert, 1, 'Watch: Teilwerte summieren auf den Umsatz');
  t.nahe(uw.tef / uw.wert, 0.08, 0.001, 'Watch: TEF = 8 % des Umsatzes (Energiegleichgewicht)');
  t.gleich(C.EVIDENZ.faktorAktiv, 0.8, 'EVIDENZ.faktorAktiv 0,8');
  const un = C.gesamtumsatz({ bmr: 1667, aktiveKcal: 800, gewicht: 72 });
  t.gleich(un.wert, 2508, 'Nutzerfall: (1667 + 640) / 0,92 = 2507,6 -> 2508');
  t.gleich(C.gesamtumsatz({ bmr: 1800, aktiveKcal: 3600, gewicht: 70 }).tef, null, 'über 3500 aktive kcal: Schätzzweig ohne TEF-Aufschlag');
  t.gleich(uw.quelle, 'watch', 'Watch: quelle watch');
  const us = C.gesamtumsatz({ bmr: 1800, aktiveKcal: null, schritte: 8000, gewicht: 70, trainings: [{ art: 'kraft', minuten: 60 }] });
  t.gleich(us.wert, 3030, 'ohne Watch: 1800*1,35 + 320 + 280 = 3030');
  t.gleich(us.quelle, 'schaetzung', 'ohne Watch: quelle schaetzung');
  t.gleich([us.aktiv, us.tef], [null, null], 'ohne Watch: kein separater TEF (steckt im Faktor 1,35)');
  t.gleich(C.gesamtumsatz({ bmr: 1800, aktiveKcal: 0, schritte: 0, gewicht: 70 }).quelle, 'schaetzung', 'aktive kcal 0 zählt nicht als Watch');
  t.gleich(C.gesamtumsatz({ bmr: 1800, aktiveKcal: 0, schritte: 0, gewicht: 70 }).wert, 2430, 'aktive kcal 0: 1800*1,35 = 2430');
  t.gleich(C.gesamtumsatz({ bmr: null, aktiveKcal: 600 }).quelle, 'fehlt', 'ohne BMR: quelle fehlt');

  // ------------------------------------------------------------ Kalorien und Makros
  t.gruppe('Kalorienziel und Makros');
  t.gleich(C.kcalZiel(3000, 1850, 25), 2250, 'kcalZiel 3000, 25 % Defizit = 2250');
  t.gleich(C.kcalZiel(2000, 1850, 30), 1850, 'kcalZiel Untergrenze: nie unter Grundumsatz');
  t.gleich(C.kcalZiel(3000, 1000, 10), 2550, 'Defizit 10 % wird auf 15 % geklemmt -> 2550');
  t.gleich(C.kcalZiel(3000, 1000, 50), 2100, 'Defizit 50 % wird auf 30 % geklemmt -> 2100');
  t.gleich(C.kcalZiel(3000, 1000, null), 2250, 'Defizit fehlt -> 25 % Standard');
  t.gleich(C.kcalZiel(null, 1850, 25), null, 'ohne Umsatz = null');
  const m = C.makros(2250, 88, 2.0);
  t.gleich(m.protein, 176, 'Protein 2,0 g/kg * 88 = 176');
  t.gleich(m.fett, 62, 'Fett 0,7 g/kg = 61,6 -> 62');
  t.gleich(m.kh, 247, 'KH = (2250 - 704 - 558) / 4 = 247');
  t.gleich(C.makros(2250, 88, 1.0).protein, 158, 'Protein-Faktor auf 1,8 geklemmt: 158');
  t.gleich(C.makros(2250, 88, 3.0).protein, 211, 'Protein-Faktor auf 2,4 geklemmt: 211');
  t.gleich(C.makros(1000, 88, 2.0).kh, 0, 'KH nie negativ');
  t.gleich(C.makros(null, 88, 2.0), null, 'Makros ohne kcal = null');
  const tz = C.tagesziele({
    profil: { geschlecht: 'm', groesse_cm: 182, geburtsjahr: 1992, defizit_prozent: 25, protein_g_pro_kg: 2.0, schritte_ziel: 15000 },
    messung: { gewicht: 88, fettmasse: 20 }, tag: {}, trainings: [], datum: '2026-11-23',
  });
  t.gleich(tz.grundumsatz.wert, 1846, 'tagesziele: Grundumsatz 1846');
  t.gleich(tz.umsatz.wert, 2492, 'tagesziele: Umsatz 1846*1,35 = 2492');
  // Standard-Modus Rekomposition: Defizit 88*0,25%*7700/7 = 242 -> 2492-242 = 2250
  t.gleich(tz.modus, 'rekomposition', 'tagesziele: Standard-Modus Rekomposition');
  t.gleich(tz.kcal, 2250, 'tagesziele Rekomp: 2492-242 = 2250');
  t.gleich(tz.makros.protein, 177, 'tagesziele: Protein 68 kg FFM * 2,6 = 176,8 -> 177');
  t.gleich(tz.makros.kh, 246, 'tagesziele: KH (2250-708-558)/4 = 246');
  const tzF = C.tagesziele({
    profil: { geschlecht: 'm', groesse_cm: 182, geburtsjahr: 1992, einstellungen: { ziel_modus: 'fettabbau' } },
    messung: { gewicht: 88, fettmasse: 20 }, tag: {}, trainings: [], datum: '2026-11-23',
  });
  // Fettabbau: 2492-774 = 1718 < Grundumsatz -> 1846
  t.gleich(tzF.kcal, 1846, 'tagesziele Fettabbau: nie unter Grundumsatz (1846)');
  t.gleich(tzF.schritte, 20000, 'tagesziele Fettabbau: wenig Training -> 20000');
  const tzA = C.tagesziele({
    profil: { geschlecht: 'm', groesse_cm: 182, geburtsjahr: 1992, einstellungen: { ziel_modus: 'aufbau' } },
    messung: { gewicht: 88, fettmasse: 20 }, tag: {}, trainings: [], datum: '2026-11-23',
  });
  t.gleich(tzA.kcal, 2734, 'tagesziele Aufbau: 2492+242 = 2734');
  t.gleich(tzA.makros.protein, 150, 'tagesziele Aufbau: Protein 68*2,2 = 149,6 -> 150');
  t.gleich(C.kcalZielEvidenz(2000, 1500, 200, null, -0.25), 2200, 'Überschuss max +10 %');
  const mProfil = (ziel) => ({ geschlecht: 'm', groesse_cm: 182, geburtsjahr: 1992, einstellungen: ziel ? { ziel_modus: ziel } : {} });
  const mZiel = (ziel) => C.tagesziele({ profil: mProfil(ziel), messung: { gewicht: 88, fettmasse: 20 }, tag: {}, trainings: [], datum: '2026-11-23' });
  t.gleich(mZiel('abnehmen').kcal, 2008, 'Abnehmen: Defizit 88*0,5%*7700/7 = 484 -> 2492-484 = 2008 (ca. 19 %)');
  t.gleich(mZiel('abnehmen').makros.protein, 177, 'Abnehmen: Protein 68*2,6 = 177 (2 g/kg)');
  t.gleich(mZiel('fitness').kcal, 2492, 'Fitness: Erhaltung = Umsatz');
  t.gleich(mZiel('fitness').makros.protein, 141, 'Fitness: Protein 68*2,0 = 136, Untergrenze 1,6*88 = 140,8 -> 141');
  t.gleich(mZiel(undefined).kcal, 2250, 'ohne ziel_modus unverändert Rekomposition 2250');
  t.gleich(C.modus({ einstellungen: { ziel_modus: 'unbekannt' } }), 'rekomposition', 'unbekannter Modus -> Rekomposition');

  t.gruppe('Adventskalender-Schalter, KI-Name');
  t.wahr(C.adventAktiv({ kur_start: '2026-11-25' }) && C.adventAktiv({ kur_start: '2026-11-25', einstellungen: {} }), 'Advent: Altbestand (Kurstart 25.11., keine Einstellung) bleibt an');
  t.wahr(!C.adventAktiv({ kur_start: '2026-11-25', einstellungen: { adventskalender: false } }), 'Advent: explizit aus');
  t.wahr(C.adventAktiv({ kur_start: '2027-01-10', einstellungen: { adventskalender: true } }), 'Advent: explizit an');
  t.wahr(!C.adventAktiv({ kur_start: '2027-01-10' }) && !C.adventAktiv({}) && !C.adventAktiv(null), 'Advent: andere Profile aus');
  t.gleich([undefined, {}, { ki_anbieter: 'claude' }, { ki_anbieter: 'chatgpt' }, { ki_anbieter: 'gemini' }, { ki_anbieter: 'andere' }, { ki_anbieter: 'x' }].map(C.kiName),
    ['Claude', 'Claude', 'Claude', 'ChatGPT', 'Gemini', 'KI', 'Claude'], 'kiName');

  t.gruppe('Plattform');
  const AND = { userAgent: 'Mozilla/5.0 (Linux; Android 14; Pixel 8) Chrome/126', userAgentData: { platform: 'Android' } };
  const IPH = { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) Safari', platform: 'iPhone', maxTouchPoints: 5 };
  const IPAD = { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) Safari', platform: 'MacIntel', maxTouchPoints: 5 };
  const WIN = { userAgent: 'Mozilla/5.0 (Windows NT 10.0) Chrome', platform: 'Win32', maxTouchPoints: 0 };
  t.wahr(P.istAndroid(AND) && !P.istIOS(AND), 'Android erkannt');
  t.wahr(P.istIOS(IPH) && P.istIOS(IPAD) && !P.istAndroid(IPH), 'iPhone/iPad erkannt');
  t.wahr(!P.istIOS(WIN) && !P.istAndroid(WIN), 'Desktop weder noch');
  t.wahr(P.zeigeIOSHinweise({}, IPH) && P.zeigeIOSHinweise(undefined, WIN) && P.zeigeIOSHinweise({}, IPAD), 'iOS-Hinweise: Altprofil wie bisher');
  t.wahr(!P.zeigeIOSHinweise({}, AND) && !P.zeigeIOSHinweise({ wearable: 'android_band' }, IPH) && P.zeigeIOSHinweise({ wearable: 'apple_watch' }, AND), 'iOS-Hinweise: Android/Band aus, Apple Watch an');
  t.wahr(P.zeigeAndroidErinnerungen({ wearable: 'android_band' }, WIN) && P.zeigeAndroidErinnerungen({}, AND) && !P.zeigeAndroidErinnerungen({}, IPH), 'Android-Erinnerungen');
  P.setzeEinst({ ki_anbieter: 'gemini' });
  t.gleich(P.ki(), 'Gemini', 'ki() aus gesetzten Einstellungen');
  P.setzeEinst(null);
  t.gleich(P.ki(), 'Claude', 'ki() ohne Einstellungen = Claude');

  t.gruppe('Readiness');
  const vt = [50, 52, 48, 50].map((h, i) => ({ datum: `2026-11-2${i}`, hrv_ms: h, ruhepuls: 55 }));
  t.gleich(C.readiness({}, vt).ampel, null, 'keine Werte heute -> null');
  t.gleich(C.readiness({ hrv_ms: 50, ruhepuls: 55, schlaf_min: 480 }, vt).ampel, 'gruen', 'alles normal -> grün');
  t.gleich(C.readiness({ hrv_ms: 44, ruhepuls: 58, schlaf_min: 480 }, vt).ampel, 'gelb', 'HRV 88 % (−1) + Puls +3 (−1) -> gelb');
  t.gleich(C.readiness({ hrv_ms: 38, ruhepuls: 61, schlaf_min: 400 }, vt).ampel, 'rot', 'HRV 76 % (−2) + Puls +6 (−2) + 6,7 h (−1) -> rot');
  t.gleich(C.readiness({ schlaf_min: 300 }, vt.slice(0, 2)).ampel, 'kalibrierung', 'weniger als 3 Vortage -> Kalibrierung');
  t.gleich(C.readiness({ schlaf_min: 300 }, vt.slice(0, 2)).gruende.length, 1, 'Kalibrierung nennt trotzdem Gründe');
  t.gleich(C.readiness({ hrv_ms: 50, energie_1_5: 2, schlaf_min: 410 }, vt).ampel, 'gelb', 'Energie 2 (−1) + 6,8 h (−1) -> gelb');

  t.gruppe('Schritte relativ zum Ziel');
  t.gleich(C.bedingungErfuellt('steps<ziel', { schritte: 9000, schritteZiel: 10000 }), true, 'steps<ziel: 9000 < 10000');
  t.gleich(C.bedingungErfuellt('steps<ziel', { schritte: 10500, schritteZiel: 10000 }), false, 'steps<ziel: Ziel erreicht');
  t.gleich(C.bedingungErfuellt('steps<ziel*0.5', { schritte: 4000, schritteZiel: 10000 }), true, 'steps<ziel*0.5: 4000 < 5000');
  t.gleich(C.bedingungErfuellt('steps<ziel*0.5', { schritte: 6000, schritteZiel: 10000 }), false, 'steps<ziel*0.5: 6000 >= 5000');
  t.gleich(C.bedingungErfuellt('steps<ziel', { schritte: 0 }), true, 'ohne Ziel: anzeigen');

  t.gruppe('Evidenzbasierte Ziele');
  t.gleich(C.defizitKcal(88), 774, 'defizitKcal: 88*0,008*7700/7 = 774,4 -> 774');
  t.gleich(C.defizitKcal(88, 'rot'), 387, 'defizitKcal rot: halbe Rate -> 387');
  t.gleich(C.kcalZielEvidenz(3000, 1850, 88), 2226, 'kcalZielEvidenz: 3000-774 = 2226');
  t.gleich(C.kcalZielEvidenz(2000, 1300, 88), 1400, 'kcalZielEvidenz: Defizit max 30 % -> 1400');
  t.gleich(C.proteinZiel({ gewicht: 88.4, kfa: 21.8 }), 180, 'proteinZiel: FFM 69,13*2,6 = 179,7 -> 180');
  t.gleich(C.proteinZiel({ gewicht: 88 }), 176, 'proteinZiel ohne KFA: 2,0 g/kg -> 176');
  t.gleich(C.proteinZiel({ gewicht: 100, kfa: 5 }), 240, 'proteinZiel: Obergrenze 2,4 g/kg');
  t.gleich(C.makrosEvidenz(2200, { gewicht: 88, fettmasse: 20 }).fett, 62, 'makrosEvidenz: Fett max(61,6; 48,9) -> 62');
  t.gleich(C.proteinPlan({ gewicht: 88.4, kfa: 21.8 }).mahlzeiten.reduce((s, m) => s + m.g, 0), 180, 'proteinPlan: Portionen ergeben Tagesziel');
  t.gleich(tz.schritte, 12000, 'tagesziele Rekomp: wenig Training -> 12000 Schritte');

  // ------------------------------------------------------------ Summen, Warnung, Schritte
  t.gruppe('Summen und Warnung');
  t.gleich(C.schritteZiel(15000, 0), 20000, 'schritteZiel: < 45 min Training -> 20000');
  t.gleich(C.schritteZiel(15000, 60), 15000, 'schritteZiel: >= 45 min -> Basis');
  t.gleich(C.summeMahlzeiten([
    { kcal: 500, protein: 30, kh: 50, fett: 20 },
    { kcal: 300, protein: 20, kh: 10, fett: 5, geloescht: true },
    { kcal: '200', protein: '10', kh: 25, fett: 5 },
  ]), { kcal: 700, protein: 40, kh: 75, fett: 25 }, 'summeMahlzeiten ohne gelöschte');
  t.wahr(C.warnungZuWenig([{ kcalIst: 1000, kcalZiel: 2500 }, { kcalIst: 1200, kcalZiel: 2400 }]), 'Warnung: 2 Tage je > 1000 kcal unter Ziel');
  t.wahr(!C.warnungZuWenig([{ kcalIst: 2000, kcalZiel: 2500 }, { kcalIst: 1000, kcalZiel: 2400 }]), 'keine Warnung: nur ein Tag mit > 1000 unter Ziel');
  t.wahr(!C.warnungZuWenig([{ kcalIst: 1000, kcalZiel: 2500 }]), 'keine Warnung bei nur einem Tag');
  t.gleich(C.streak([true, true, false, true], (x) => x), 2, 'streak zählt ab neuestem Tag bis zum ersten Bruch');
  t.gleich(C.streak([], (x) => x), 0, 'streak leer = 0');

  // ------------------------------------------------------------ Slots und Zeit
  t.gruppe('Slots und Uhrzeit');
  t.gleich(C.slotNachUhrzeit(dt(2026, 11, 23, 6, 0)), 'morgen', 'slot 06:00 = morgen');
  t.gleich(C.slotNachUhrzeit(dt(2026, 11, 23, 7, 30)), 'fruehstueck', 'slot 07:30 = fruehstueck');
  t.gleich(C.slotNachUhrzeit(dt(2026, 11, 23, 12, 5)), 'mittag', 'slot 12:05 = mittag');
  t.gleich(C.slotNachUhrzeit(dt(2026, 11, 23, 21, 40)), 'abschluss', 'slot 21:40 = abschluss');
  t.gleich(C.slotNachUhrzeit(dt(2026, 11, 23, 2, 0)), 'abschluss', 'slot 02:00 = abschluss (Vortag)');
  t.gleich(C.slotNachUhrzeit(dt(2026, 11, 23, 3, 59)), 'abschluss', 'slot 03:59 = abschluss');
  t.gleich(C.slotNachUhrzeit(dt(2026, 11, 23, 4, 0)), 'morgen', 'slot 04:00 = morgen');
  t.gleich(C.zeitZuMin('07:30'), 450, 'zeitZuMin 07:30 = 450');
  t.gleich(C.zeitZuMin(''), null, 'zeitZuMin leer = null');
  t.nahe(C.tagesAnteil(dt(2026, 11, 23, 7, 0)), 0, 0.001, 'tagesAnteil 07:00 = 0');
  t.nahe(C.tagesAnteil(dt(2026, 11, 23, 14, 0)), 0.5, 0.001, 'tagesAnteil 14:00 = 0,5');
  t.nahe(C.tagesAnteil(dt(2026, 11, 23, 21, 0)), 1, 0.001, 'tagesAnteil 21:00 = 1');
  t.wahr(C.istSlot('mittag'), 'istSlot mittag');
  t.wahr(!C.istSlot('xyz'), 'istSlot unbekannt = false');

  // ------------------------------------------------------------ Bedingungen
  t.gruppe('Checklisten-Bedingungen');
  t.wahr(C.bedingungErfuellt('steps<8000', { schritte: 5000 }) === true, 'steps<8000 bei 5000 = true');
  t.wahr(C.bedingungErfuellt('steps<8000', { schritte: 9000 }) === false, 'steps<8000 bei 9000 = false');
  t.wahr(C.bedingungErfuellt('steps<=5000', { schritte: 5000 }) === true, 'steps<=5000 bei 5000 = true');
  t.wahr(C.bedingungErfuellt('kein_termin_vor_08:30', { termine: [{ start: '08:00', titel: 'Arzt' }] }) === false, 'Termin 08:00 verletzt kein_termin_vor_08:30');
  t.wahr(C.bedingungErfuellt('kein_termin_vor_08:30', { termine: [{ start: '09:00', titel: 'Arzt' }] }) === true, 'Termin 09:00 ok');
  t.wahr(C.bedingungErfuellt('unbekannte_bedingung', {}) === true, 'unbekannte Bedingung = true');
  t.wahr(C.bedingungErfuellt(null, {}) === true, 'leere Bedingung = true');
  t.wahr(C.bedingungErfuellt('keine_aerztliche_sperre', { aerztlicheSperre: ['sauna'] }) === false, 'Sauna-Sperre: Punkt ausgeblendet');
  t.wahr(C.bedingungErfuellt('keine_aerztliche_sperre', { aerztlicheSperre: [] }) === true, 'ohne Sperre = true');
  t.wahr(C.bedingungErfuellt('protein_unter_plan', { proteinZiel: 176, proteinIst: 50, jetzt: dt(2026, 11, 23, 14, 0) }) === true, 'Protein 50 g um 14:00 (Soll 88) = unter Plan');
  t.wahr(C.bedingungErfuellt('protein_unter_plan', { proteinZiel: 176, proteinIst: 100, jetzt: dt(2026, 11, 23, 14, 0) }) === false, 'Protein 100 g um 14:00 = im Plan');

  // ------------------------------------------------------------ Termine
  t.gruppe('Termine');
  t.gleich(C.terminPunkte(
    [
      { id: 'a', start: '10:00', titel: 'Therapie', ort: 'Praxis' },
      { id: 'b', start: '07:00', titel: 'Frueh' },
      { id: 'c', start: '15:00', titel: 'Spaet' },
      { id: 'd', start: '09:00', titel: 'Geloescht', geloescht: true },
    ],
    dt(2026, 11, 23, 9, 0), 3,
  ), [{ id: 'termin_a', text: '10:00 Therapie – Praxis', termin: true }], 'terminPunkte: nur Termine im 3-h-Fenster');
  t.gleich(C.terminPunkte(
    [{ id: 'a', start: '10:00', titel: 'A' }, { id: 'b', start: '09:30', titel: 'B' }],
    dt(2026, 11, 23, 9, 0), 3,
  ).map((p) => p.id), ['termin_b', 'termin_a'], 'terminPunkte nach Uhrzeit sortiert');

  // ------------------------------------------------------------ Gym: Rechnen
  t.gruppe('Gym: e1RM und Rundung');
  t.nahe(C.e1rm(100, 10), 133.3, 0.05, 'e1RM 100 kg x 10 = 133,3');
  t.gleich(C.e1rm(100, 0), null, 'e1RM ohne Wdh = null');
  t.gleich(C.aufSchritt(61, 2.5), 60, 'aufSchritt 61 auf 2,5 abrunden = 60');
  t.gleich(C.aufSchritt(61, 2.5, 'auf'), 62.5, 'aufSchritt 61 aufrunden = 62,5');
  t.gleich(C.aufSchritt(62.6, 2.5, 'nah'), 62.5, 'aufSchritt 62,6 nächster Schritt = 62,5');
  t.gleich(C.aufSchritt(null), null, 'aufSchritt ohne Gewicht = null');

  // ------------------------------------------------------------ Gym: Aufwärmen, Pausen
  t.gruppe('Gym: Aufwärmen und Pausen');
  const aw = (g, st, m) => C.aufwaermsaetze(g, st, m).map((x) => [x.gewicht, x.wdh]);
  t.gleich(aw(100, 2.5, 'grund-erst'), [[50, 8], [70, 4], [85, 2]], 'grund-erst 100 kg: 50x8, 70x4, 85x2');
  t.gleich(aw(100, 2.5, 'grund-folge'), [[65, 5]], 'grund-folge 100 kg: 65x5');
  t.gleich(aw(100, 2.5, 'iso-erst'), [[50, 10], [75, 4]], 'iso-erst 100 kg: 50x10, 75x4');
  t.gleich(aw(100, 2.5, 'iso-folge'), [[55, 8]], 'iso-folge 100 kg: 55x8');
  t.gleich(aw(10, 1, 'grund-erst'), [[5, 8], [7, 4], [9, 2]], 'grund-erst 10 kg, Schritt 1');
  t.gleich(aw(10, 1, 'iso-erst'), [[5, 10], [8, 4]], 'iso-erst 10 kg, Schritt 1');
  t.gleich(aw(100, 2.5), aw(100, 2.5, 'grund-erst'), 'Standard = grund-erst');
  t.gleich(aw(100, 2.5, true), aw(100, 2.5, 'grund-folge'), 'true = grund-folge (kompatibel)');
  t.gleich(C.aufwaermsaetze(100, 2.5, 'grund-folge')[0].prozent, 65, 'Prozent im Objekt');
  t.gleich(C.aufwaermsaetze(0), [], 'aufwaermsaetze ohne Gewicht = leer');
  t.gleich(C.pausenDauer('aufwaermen'), 60, 'Pause Aufwärmen 60 s');
  t.gleich(C.pausenDauer('arbeit', 'isolation'), 90, 'Pause Isolation 90 s');
  t.gleich(C.pausenDauer('arbeit'), 150, 'Pause Grundübung 150 s');

  // ------------------------------------------------------------ Gym: Einheit und Text
  t.gruppe('Gym: Einheit und Text');
  const ez = C.einheitZusammenfassung([satz(140, 12), satz(140, 12), satz(140, 11)]);
  t.gleich(ez.topGewicht, 140, 'einheit: Topgewicht 140');
  t.gleich(ez.anzahl, 3, 'einheit: 3 Sätze auf Topgewicht');
  t.gleich(ez.gesamtWdh, 35, 'einheit: 35 Wdh gesamt');
  t.gleich(ez.volumen, 4900, 'einheit: Volumen 140*35 = 4900');
  t.nahe(ez.bestE1rm, 196, 0.05, 'einheit: bestes e1RM 140 x 12 = 196');
  t.gleich(C.einheitZusammenfassung([]), null, 'einheit leer = null');
  t.gleich(C.letztesMalText([satz(140, 12, 1), satz(140, 12, 1), satz(140, 11, 1)]), '140 kg × 12, 12, 11 (RIR 1)', 'letztesMalText Standardformat');
  t.gleich(C.letztesMalText([]), null, 'letztesMalText leer = null');

  // ------------------------------------------------------------ Gym: Vorschlag
  t.gruppe('Gym: Vorschlag (Double Progression)');
  const v0 = C.vorschlag(U, [], null);
  t.gleich(v0.gewicht, null, 'keine Historie: kein Gewicht');
  t.gleich(v0.wdhZiel, [8, 8, 8], 'keine Historie: Ziel 8/8/8');
  t.gleich(v0.saetze, 3, 'keine Historie: 3 Sätze');
  const v1 = C.vorschlag(U, [[satz(50, 12), satz(50, 12), satz(50, 12)]], null);
  t.gleich(v1.gewicht, 52.5, 'alle Sätze 12 (RIR 1): +2,5 kg');
  t.gleich(v1.wdhZiel, [8, 8, 8], 'alle Sätze 12: wdhZiel = wdh_min');
  const v2 = C.vorschlag(U, [[satz(50, 12), satz(50, 11), satz(50, 10)]], null);
  t.gleich(v2.gewicht, 50, '[12,11,10]: gleiches Gewicht');
  t.gleich(v2.wdhZiel, [12, 11, 11], '[12,11,10]: Ziel [12,11,11] (schwächster Satz +1)');
  const rueck = [
    [satz(60, 10), satz(60, 10), satz(60, 10)],
    [satz(60, 11), satz(60, 11), satz(60, 11)],
    [satz(60, 12), satz(60, 12), satz(60, 12)],
  ];
  const v3 = C.vorschlag(U, rueck, null);
  t.gleich(v3.gewicht, 55, 'Rückgang 2x in Folge: 60 * 0,95 = 57 -> abgerundet auf 2,5 = 55');
  t.wahr(typeof v3.hinweis === 'string' && v3.hinweis.length > 0, 'Rückgang: Hinweis gesetzt');
  t.gleich(v3.wdhZiel, [8, 8, 8], 'Rückgang: Ziel = wdh_min');
  const v4 = C.vorschlag(U, [[satz(50, 12), satz(50, 12), satz(50, 12)]], 'rot');
  t.gleich(v4.gewicht, 50, 'readiness rot: kein Gewichtsplus');
  t.gleich(v4.saetze, 2, 'readiness rot: 1 Satz weniger');
  t.gleich(v4.wdhZiel, [8, 8], 'readiness rot: Ziel auf 2 Sätze gekürzt');
  const v5 = C.vorschlag(U, [[satz(50, 12), satz(50, 11), satz(50, 10)]], 'rot');
  t.gleich(v5.gewicht, 50, 'readiness rot bei [12,11,10]: gleiches Gewicht');
  t.gleich(v5.saetze, 2, 'readiness rot bei [12,11,10]: 2 Sätze');
  t.gleich(v5.wdhZiel, [12, 11], 'readiness rot bei [12,11,10]: Ziel [12,11]');
  const v6 = C.vorschlag(U, [[satz(50, 12)]], null);
  t.gleich(v6.saetze, 2, 'ein Satz in der Historie: mindestens 2 Sätze');
  t.gleich(v6.wdhZiel, [8, 8], 'ein Satz: wdhZiel für 2 Sätze');
  t.gleich(C.vorschlag({ wdh_min: 8, wdh_max: 12 }, [[satz(50, 12), satz(50, 12)]], null).gewicht, 52.5, 'ohne Schrittweite: Standard 2,5 kg');
  const v7 = C.vorschlag(U, [[satz(50, 12, 0), satz(50, 12, 0), satz(50, 12, 0)]], null);
  t.gleich(v7.gewicht, 50, 'RIR 0: nicht "alle oben", Gewicht bleibt');
  t.gleich(v7.wdhZiel, [12, 12, 12], 'RIR 0: +1 Wdh. im schwächsten Satz, auf wdh_max gedeckelt');

  // ------------------------------------------------------------ Gym: Bestwerte
  t.gruppe('Gym: neue Bestwerte');
  const bw1 = C.neueBestwerte(
    [{ uebung_id: 'bank', gewicht: 100, wdh: 8, typ: 'arbeit' }],
    [{ uebung_id: 'bank', gewicht: 100, wdh: 5, typ: 'arbeit' }],
  );
  t.gleich(bw1, [{ uebung_id: 'bank', e1rm: 126.7, vorher: 116.7 }], 'höheres e1RM als Bestwert erkannt');
  t.gleich(C.neueBestwerte(
    [{ uebung_id: 'bank', gewicht: 100, wdh: 5, typ: 'arbeit' }],
    [{ uebung_id: 'bank', gewicht: 100, wdh: 5, typ: 'arbeit' }],
  ), [], 'gleiches e1RM ist kein neuer Bestwert');
  t.gleich(C.neueBestwerte(
    [{ uebung_id: 'bank', gewicht: 150, wdh: 10, typ: 'aufwaermen' }],
    [],
  ), [], 'Aufwärmsätze zählen nicht');
  t.gleich(C.neueBestwerte(
    [{ uebung_id: 'x', gewicht: 50, wdh: 10, typ: 'arbeit' }],
    [],
  ), [{ uebung_id: 'x', e1rm: 66.7, vorher: null }], 'erste Einheit einer Übung = Bestwert, vorher null');

  // ------------------------------------------------------------ Umfang, Wiegen-Vorbelegung, Schnell-Mahlzeit, Check-in
  t.gruppe('Umfang-Zeilen, Bedingung, Mahlzeit, Check-in');
  {
    const alle = [
      { id: '2026-11-25-0645', datum: '2026-11-25', zeit: '06:45', bedingung: 'nuechtern', gewicht: 88.4 },
      { id: '2026-11-26-umfang', datum: '2026-11-26', zeit: '07:00', bedingung: 'umfang', gewicht: null, extra: { umfaenge: { schulter: 120, brust: 104, taille: 84, arm: 38 } } },
      { id: '2026-11-26-0700', datum: '2026-11-26', zeit: '07:05', bedingung: 'nuechtern', gewicht: 88.0 },
      { id: '2026-11-27-umfang', datum: '2026-11-27', bedingung: 'umfang', extra: { umfaenge: { schulter: 121, taille: 83 } } },
    ];
    t.gleich(C.messungenAufsteigend(alle).map((m) => m.id), ['2026-11-25-0645', '2026-11-26-0700'], 'Umfang-Zeilen (ohne gewicht) werden bei Gewicht ignoriert');
    t.gleich(C.letzteMessung(alle).id, '2026-11-26-0700', 'letzteMessung nimmt keine Umfang-Zeile, auch wenn sie neuer ist');
    t.gleich(C.messungenProTag(alle).length, 2, 'messungenProTag: Tag ohne Gewicht zählt nicht');
    const u = C.letzteUmfaenge(alle);
    t.gleich([u.datum, u.schulter, u.taille, u.brust, u.verhaeltnis], ['2026-11-27', 121, 83, null, 1.46], 'letzteUmfaenge: neueste Zeile, Schulter/Taille-Verhältnis');
    t.gleich(C.letzteUmfaenge([{ datum: '2026-11-25', gewicht: 88 }]), null, 'letzteUmfaenge ohne Umfang = null');
    // Grundumsatz/Ziele mit Umfang-Zeile als jüngster Zeile unverändert
    const p = { geschlecht: 'm', groesse_cm: 182, geburtsjahr: 1992 };
    t.gleich(C.grundumsatz(p, C.letzteMessung(alle), '2026-11-27').wert, C.grundumsatz(p, alle[2], '2026-11-27').wert, 'BMR ignoriert Umfang-Zeile');

    const z = C.umfangZeile('2026-11-29', { schulter: '120,5', taille: 84, brust: '', arm: null }, '07:10');
    t.gleich([z.id, z.bedingung, z.gewicht, z.extra.umfaenge], ['2026-11-29-umfang', 'umfang', null, { schulter: 120.5, brust: null, taille: 84, arm: null }], 'umfangZeile: Format laut ausbau-regeln');
    const z2 = C.umfangZeile('2026-11-29', { arm: 39 }, '18:00', z);
    t.gleich(z2.extra.umfaenge, { schulter: 120.5, brust: null, taille: 84, arm: 39 }, 'umfangZeile: bisherige Werte desselben Tages bleiben');
    t.gleich(C.umfangZeile('2026-11-29', {}), null, 'umfangZeile ohne Werte = null');

    t.gleich(C.bedingungNachUhrzeit(dt(2026, 11, 29, 6, 45)), 'nuechtern', 'Bedingung 06:45 = nüchtern');
    t.gleich(C.bedingungNachUhrzeit(dt(2026, 11, 29, 9, 59)), 'nuechtern', 'Bedingung 09:59 = nüchtern');
    t.gleich(C.bedingungNachUhrzeit(dt(2026, 11, 29, 10, 0)), 'sonstiges', 'Bedingung 10:00 = sonstiges');
    t.gleich(C.bedingungNachUhrzeit(dt(2026, 11, 29, 16, 0)), 'sonstiges', 'Bedingung 16:00 = sonstiges');

    t.gleich(C.snackId('2026-11-29', []), '2026-11-29-manuell1', 'snackId: erste id');
    t.gleich(C.snackId('2026-11-29', ['2026-11-29-manuell1', '2026-11-29-manuell2', '2026-11-29-snack1']), '2026-11-29-manuell3', 'snackId: nächste freie id');
    const mz = [
      { id: 'a', datum: '2026-11-27', zeit: '08:00', beschreibung: 'Skyr', kcal: 150, protein: 25 },
      { id: 'b', datum: '2026-11-28', zeit: '08:00', beschreibung: 'skyr ', kcal: 150, protein: 25 },
      { id: 'c', datum: '2026-11-28', zeit: '12:00', beschreibung: 'Linsensuppe', kcal: 420, protein: 22, kh: 60, fett: 8 },
      { id: 'd', datum: '2026-11-29', zeit: '07:00', beschreibung: '', kcal: 100 },
      { id: 'e', datum: '2026-11-29', zeit: '09:00', beschreibung: 'Apfel', kcal: 80, geloescht: true },
      { id: 'f', datum: '2026-11-29', zeit: '10:00', beschreibung: 'Skyr', kcal: 200, protein: 25 },
    ];
    const v = C.mahlzeitVorschlaege(mz, 8);
    t.gleich(v.map((x) => x.beschreibung), ['Skyr', 'Linsensuppe', 'skyr'], 'Vorschläge: neueste zuerst, Duplikate/leer/gelöscht raus');
    t.gleich(v[0].kcal, 200, 'Vorschläge: neuester Wert zuerst');
    t.gleich(C.mahlzeitVorschlaege(Array.from({ length: 12 }, (_, i) => ({ datum: '2026-11-2' + (i % 10), zeit: '1' + (i % 10) + ':00', beschreibung: 'M' + i, kcal: 100 + i })), 8).length, 8, 'Vorschläge: höchstens 8');
    const row = C.mahlzeitZeile({ datum: '2026-11-29', zeit: '15:30', name: ' Quark ', kcal: '210', protein: '30,5' }, ['2026-11-29-snack1']);
    t.gleich([row.id, row.typ, row.beschreibung, row.kcal, row.protein, row.konfidenz, row.extra.quelle, 'kh' in row], ['2026-11-29-manuell1', 'snack', 'Quark', 210, 30.5, 'niedrig', 'manuell', false], 'mahlzeitZeile: Felder laut Schema');
    t.gleich(C.mahlzeitZeile({ datum: '2026-11-29', name: '', kcal: 100 }), null, 'mahlzeitZeile ohne Namen = null');

    const f = C.checkinFelder({ stimmung: 4, energie: 3, hunger: 7, muskelkater: 'leicht', gut: ' Sonne ' }, { x: 1 });
    t.gleich(f, { stimmung_1_5: 4, notiz: 'Sonne', extra: { x: 1, energie_abend: 3, muskelkater: 'leicht' } }, 'checkinFelder: gültig, extra gemergt, Hunger 7 verworfen');
    t.gleich(C.checkinFelder({ muskelkater: 'quatsch' }), {}, 'checkinFelder: nichts Gültiges = leer');
  }

  {
    // Trainingsdauer: Deckel, nicht beendet
    const jetzt = new Date(2026, 10, 29, 20, 0);
    const lokal = (d, h, m) => new Date(2026, 10, d, h, m).toISOString();
    const offenHeute = { art: 'kraft', datum: '2026-11-29', start: lokal(29, 15, 0), quelle: 'app' };
    t.gleich(C.trainingMinuten(offenHeute, jetzt), 120, 'laufend heute: Deckel 120 min (5 h seit Start)');
    t.gleich(C.trainingMinuten({ ...offenHeute, start: lokal(29, 19, 30) }, jetzt), 30, 'laufend heute: 30 min');
    const offenGestern = { art: 'kraft', datum: '2026-11-28', start: lokal(28, 18, 0), quelle: 'app' };
    t.gleich(C.trainingMinuten(offenGestern, jetzt), null, 'gestern ohne Ende: null');
    t.wahr(C.trainingNichtBeendet(offenGestern, jetzt) && !C.trainingNichtBeendet(offenHeute, jetzt), 'nicht beendet nur bei früherem Tag');
    t.gleich(C.trainingMinuten({ art: 'kraft', datum: '2026-11-28', minuten: 55, ende: lokal(28, 19, 0), start: lokal(28, 18, 5) }, jetzt), 55, 'beendet: gespeicherte Dauer');
    t.gleich(C.trainingMinuten({ art: 'kraft', datum: '2026-11-28', minuten: 1400, ende: lokal(29, 17, 0), start: lokal(28, 18, 0), quelle: 'app' }, jetzt), 120, 'über Mitternacht beendet: 120');
    t.gleich(C.trainingMinuten({ art: 'kraft', datum: '2026-11-29', minuten: 596, ende: lokal(29, 21, 0), start: lokal(29, 11, 0), quelle: 'app' }, jetzt), 120, 'am selben Tag spät beendet (596 min): 120');
    t.gleich(C.trainingMinuten({ art: 'rad', datum: '2026-11-28', minuten: 200 }, jetzt), 200, 'andere Arten unverändert');
    t.gleich(C.trainingsSumme([offenGestern, { art: 'rad', minuten: 40 }, { minuten: 20 }], jetzt), 60, 'Summe: nicht beendet zählt 0');
  }
  // ------------------------------------------------------------ Tagesstand (KURKONTEXT "jetzt")
  t.gruppe('Tagesstand');
  {
    const tw = [
      { datum: '2026-11-24', schritte: 10000, distanz_km: 7.5 },
      { datum: '2026-11-26', schritte: 20000, distanz_km: 15.2 },
      { datum: '2026-11-28', schritte: 5000, distanz_km: 3.9 },
      { datum: '2026-11-29', schritte: 500, distanz_km: 0.4 },
      { datum: '2026-11-10', schritte: 10000, distanz_km: 5 },
    ];
    const sl = C.schrittlaenge(tw, 179, '2026-11-30');
    t.wahr(sl.quelle === 'gemessen' && Math.abs(sl.m - 0.76) < 1e-9, 'Schrittlänge: Median 0,76 m');
    const fb = C.schrittlaenge([], 180, '2026-11-30');
    t.wahr(fb.quelle === 'groesse' && Math.abs(fb.m - 0.747) < 1e-9, 'Schrittlänge Fallback 0,415 × Größe');
    t.gleich(C.schrittlaenge([], null, '2026-11-30'), null, 'Schrittlänge ohne Daten und Größe: null');
    t.wahr(C.schrittlaenge([{ datum: '2026-11-29', schritte: 10000, distanz_km: 1 }], 180, '2026-11-30').quelle === 'groesse', 'unplausible Schrittlänge (0,1 m) verworfen');
    t.wahr(Math.abs(C.schritteInKm(3580, 0.76) - 2.7208) < 1e-9, 'fehlende km: 3.580 × 0,76 m = 2,72 km');
    t.gleich(C.schritteInKm(null, 0.76), null, 'km ohne Schritte: null');
    t.gleich(C.minutenText(130), '2 h 10', 'minutenText 130 = 2 h 10');
    t.gleich(C.minutenText(45), '45 min', 'minutenText 45');
    t.gleich(C.minutenText(120), '2 h', 'minutenText 120 = 2 h');
    const nt = C.naechsterTermin([{ start: '10:00:00', titel: 'Kraft' }, { start: '15:00:00', titel: 'Sport' }, { start: '20:00:00', titel: 'Runde' }], 12 * 60 + 50);
    t.wahr(nt.titel === 'Sport' && nt.start === '15:00' && nt.inMin === 130, 'nächster Termin 15:00 in 130 min');
    t.gleich(C.naechsterTermin([{ start: '10:00:00', titel: 'Kraft' }], 12 * 60), null, 'kein Termin mehr: null');

    const jetzt = new Date(2026, 10, 30, 12, 50);
    const st = C.tagesstand({
      datum: '2026-11-30', jetzt, tageswerte: tw, profil: { groesse_cm: 179 },
      tag: { schritte: 6420, aktive_kcal: 420 }, gestern: { schlaf_min: 440, hrv_ms: 52, ruhepuls: 54 },
      ziele: { kcal: 2058, schritte: 10000, makros: { protein: 153 } },
      mahlzeiten: [{ zeit: '12:30', typ: 'mittag', kcal: 720, protein: 54 }, { zeit: '07:45:00', typ: 'fruehstueck', kcal: 520, protein: 38 }],
      trainings: [
        { id: 'a', datum: '2026-11-30', start: '10:02', minuten: 63, art: 'kraft', titel: 'Kraft Unterkörper B', quelle: 'app' },
        { id: 'b', datum: '2026-11-30', start: '09:00', minuten: 25, art: 'gehen', quelle: 'apple-health' },
      ],
      termine: [{ start: '15:00:00', titel: 'Sporteinheit' }], saetzeProTraining: { a: 18 },
    });
    t.gleich(st.uhrzeit, '12:50', 'Tagesstand: Uhrzeit');
    t.wahr(st.schritte.fehlen === 3580 && Math.abs(st.schritte.km - 2.7208) < 1e-6, 'Tagesstand: fehlende Schritte und km');
    t.wahr(st.kcal.ist === 1240 && st.kcal.uebrig === 818 && st.protein.ist === 92 && st.protein.fehlen === 61, 'Tagesstand: kcal und Protein');
    t.gleich(st.trainingsMin, 88, 'Tagesstand: Trainingsminuten');
    t.gleich(st.gegessen[0].zeit, '07:45', 'Tagesstand: Mahlzeiten nach Zeit');
    t.wahr(st.erledigt.find((e) => e.titel === 'Kraft Unterkörper B').bis === '11:05' && st.erledigt.find((e) => e.health).titel === 'Gehen', 'Tagesstand: Ende berechnet, Health-Titel aus Art');
    t.wahr(st.nacht.schlafMin === 440 && st.naechster.inMin === 130, 'Tagesstand: Nacht (gestern) und nächster Termin');
    const leer = C.tagesstand({ datum: '2026-11-30', jetzt, ziele: {} });
    t.wahr(!leer.schritte && !leer.kcal && !leer.nacht && !leer.naechster && leer.erledigt.length === 0, 'Tagesstand ohne Daten: nichts erfunden');
  }

}

