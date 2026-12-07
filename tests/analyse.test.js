import { GROESSEN, groesse, normiere, spearman, entdrifte, PAARE, zusammenhang, befundText, krit, wertText } from '../analyse.js';
import { addTage } from '../calc.js';

const START = '2026-10-01';
const paar = (id) => PAARE.find((p) => p.id === id);
// Tage mit Rohfeldern; heute standardmäßig weit in der Zukunft
const baue = (n, fn, heute = '2027-01-01') => Array.from({ length: n }, (_, i) => {
  const datum = addTage(START, i);
  return { datum, heute: datum === heute, hatDaten: true, saetze: 0, ...fn(i) };
});
// Deterministische "Zufallszahlen" ohne Zusammenhang
const rnd = (i, a, b) => { const s = Math.sin(i * a + b) * 10000; return s - Math.floor(s); };

export default async function (t) {
  t.gruppe('Analyse: Größen');
  t.gleich(GROESSEN.length, 14, '14 Größen');
  t.gleich(new Set(GROESSEN.map((g) => g.farbe)).size, 14, 'jede Größe hat eine eigene Farbe');
  const heuteTag = { datum: '2026-12-01', heute: true, kcal: 2000, protein: 150, kh: 200, schritte: 9000, trainingMin: 40, saetze: 12, hatDaten: true, gewicht: 90, schlaf: 450 };
  t.gleich(['kcal', 'protein', 'kh', 'schritte', 'trainingMin', 'saetze'].map((k) => groesse(k).holen(heuteTag)), [null, null, null, null, null, null], 'heute ist unvollständig: null');
  t.gleich([groesse('gewicht').holen(heuteTag), groesse('schlaf').holen(heuteTag)], [90, 450], 'heute zählt bei Gewicht/Schlaf');
  t.gleich([groesse('saetze').holen({ datum: 'x', hatDaten: false, saetze: 0 }), groesse('saetze').holen({ datum: 'x', hatDaten: true, saetze: 0 }), groesse('saetze').holen({ datum: 'x', hatDaten: true, saetze: 9 })], [null, 0, 9], 'Sätze: null ohne Daten, 0 mit Daten');
  t.gleich(wertText('schlaf', 450), '7:30 h', 'Schlaf als h:mm');
  t.gleich(wertText('gewicht', 92.4), '92,4 kg', 'Gewicht mit Komma');
  t.gleich(wertText('hrv', null), '–', 'null -> Strich');

  t.gruppe('Analyse: normiere');
  const z = normiere([1, 2, 3, null, 4, 5]);
  t.gleich(z[3], null, 'null bleibt null');
  t.nahe(z.filter((v) => v != null).reduce((s, v) => s + v, 0), 0, 1e-9, 'Mittel 0');
  t.nahe(Math.sqrt(z.filter((v) => v != null).reduce((s, v) => s + v * v, 0) / 4), 1, 1e-9, 'SD 1');
  t.gleich(normiere([5, 5, 5]), [0, 0, 0], 'SD 0 -> 0');
  t.gleich(normiere([0, 0, 0, 0, 0, 0, 0, 0, 0, 100]).slice(-1)[0], 2.5, 'Ausreißer auf 2,5 begrenzt');

  t.gruppe('Analyse: Spearman');
  t.nahe(spearman([1, 2, 3, 4, 5], [10, 20, 30, 40, 50]), 1, 1e-9, 'perfekt steigend');
  t.nahe(spearman([1, 2, 3, 4, 5], [5, 4, 3, 2, 1]), -1, 1e-9, 'perfekt fallend');
  t.nahe(spearman([1, 2, 3, 4, 5], [1, 4, 9, 16, 25]), 1, 1e-9, 'monoton nichtlinear = 1');
  // mit Bindungen: x ränge 1,2.5,2.5,4,5 ; y ränge 1,2,3,4,5 -> Pearson auf Rängen
  t.nahe(spearman([1, 2, 2, 3, 4], [1, 2, 3, 4, 5]), 0.9746794, 1e-6, 'mittlere Ränge bei Bindungen');
  t.gleich(spearman([3, 3, 3, 3], [1, 2, 3, 4]), null, 'konstante Reihe -> null');
  t.nahe(spearman([1, null, 2, 3, 4], [1, 5, 2, 3, 4]), 1, 1e-9, 'Null-Paare ausgelassen');

  t.gruppe('Analyse: entdrifte');
  const r = entdrifte([2, 4, 6, 8], [0, 1, 2, 3]);
  t.gleich(r.map((v) => Math.round(v * 1e9) / 1e9), [0, 0, 0, 0], 'reiner Trend verschwindet');
  t.nahe(entdrifte([5, 6, 5, 6], [0, 1, 2, 3]).reduce((s, v) => s + v, 0), 0, 1e-9, 'Reste summieren sich zu 0');

  t.gruppe('Analyse: Schwellen');
  t.nahe(krit(20, 1.96), Math.tanh(1.96 * 1.03 / 4), 1e-12, 'krit-Formel');
  t.wahr(krit(30, 2.576) > krit(30, 1.96), '1 % strenger als 5 %');

  t.gruppe('Analyse: Zusammenhang');
  // gemeinsamer Trend, sonst unabhängig: roh stark korreliert, nach Entdriften nicht auffällig
  const trendTage = baue(40, (i) => ({ trainingMin: 10 + i * 2 + rnd(i, 12.9898, 1) * 6, hrv: 40 + i * 1.5 + rnd(i + 1, 78.233, 2) * 6 }));
  const roh = spearman(trendTage.slice(0, 39).map((x) => x.trainingMin), trendTage.slice(1).map((x) => x.hrv));
  t.wahr(roh > 0.8, `Rohkorrelation durch gemeinsamen Trend hoch (${roh})`);
  const e1 = zusammenhang(paar('training-hrv'), trendTage);
  t.gleich(e1.n, 39, 'n bei Versatz +1 (letzter Tag hat keinen Folgetag)');
  t.wahr(e1.stufe !== 'auffaellig', `Trend allein ist nicht auffällig (${e1.stufe}, rho ${e1.rho})`);

  // echter Zusammenhang auf den Resten: wird erkannt
  const echt = baue(40, (i) => { const x = 20 + rnd(i, 12.9898, 3) * 40; return { trainingMin: x, hrv: 80 - x * 0.5 + rnd(i, 4.1, 9) * 2 }; });
  // hrv am Tag D gehört zur Nacht nach D-1; bauen so, dass y(D+1) von x(D) abhängt
  for (let i = 0; i < 39; i++) echt[i + 1].hrv = 80 - echt[i].trainingMin * 0.5 + rnd(i, 4.1, 9) * 2;
  const e2 = zusammenhang(paar('training-hrv'), echt);
  t.gleich(e2.stufe, 'auffaellig', 'echter Zusammenhang wird auffällig');
  t.wahr(e2.rho < -0.8, 'negatives Vorzeichen');
  t.gleich(befundText(paar('training-hrv'), e2), 'Nach Tagen mit mehr Training war deine HRV eher niedriger.', 'Befund negativ');

  // Versatz und Datumslücken
  const luecke = baue(14, (i) => ({ trainingMin: i + 1, hrv: i === 5 ? null : 50 + i }));
  const e3 = zusammenhang(paar('training-hrv'), luecke);
  t.gleich(e3.n, 12, 'Lücke: Tag 4 (Folgetag ohne y) und Tag 13 (kein Folgetag) fallen weg');
  t.gleich(e3.punkte[0], { datum: START, x: 1, y: 51 }, 'Punkt: x am Tag D, y am Tag D+1');
  const mitLoch = luecke.filter((_, i) => i !== 3);
  const e4 = zusammenhang(paar('training-hrv'), mitLoch);
  t.wahr(!e4.punkte.some((p) => p.datum === addTage(START, 2)), 'fehlender Folgetag: kein Paar über die Lücke hinweg');
  const e0 = zusammenhang(paar('schlaf-hrv'), baue(12, (i) => ({ schlaf: 400 + i * 5, hrv: 50 + (i % 4) })));
  t.gleich(e0.n, 12, 'Versatz 0: alle Tage');

  // yDiff
  const gw = baue(12, (i) => ({ kcal: 1800 + i * 100, gewicht: 90 + i * 0.3 + (i % 2 ? 0.5 : 0) }));
  const e5 = zusammenhang(paar('kcal-gewicht'), gw);
  t.gleich(e5.n, 11, 'yDiff: n = Tage - 1');
  t.nahe(e5.punkte[0].y, 90.8 - 90, 1e-9, 'y = Gewicht D+1 minus Gewicht D');
  t.nahe(e5.punkte[1].y, -0.2, 1e-9, 'y der zweiten Zeile (Gewicht sinkt)');

  // n-Grenzen
  const sechs = baue(9, (i) => ({ schlaf: 400 + i * 10, hrv: 40 + i }));
  const e6 = zusammenhang(paar('schlaf-hrv'), sechs);
  t.gleich([e6.stufe, e6.n], ['zuwenig', 9], 'n = 9: zu wenig');
  t.gleich(befundText(paar('schlaf-hrv'), e6), 'Noch zu wenige Tage (9 von 10).', 'Text bei zu wenig');
  const zehn = zusammenhang(paar('schlaf-hrv'), baue(10, (i) => ({ schlaf: 400 + i * 10 + (i % 4) * 8, hrv: 40 + i * 2 + (i % 4) * 5 })));
  t.gleich(zehn.stufe, 'tendenz', 'n = 10 bis 13: höchstens Tendenz, auch bei starkem rho');
  const vierzehn = zusammenhang(paar('schlaf-hrv'), baue(14, (i) => ({ schlaf: 400 + i * 10, hrv: 40 + i * 2 + (i % 3) * 3 })));
  t.wahr(vierzehn.n === 14, 'n = 14');
  const keins = zusammenhang(paar('schlaf-hrv'), baue(30, (i) => ({ schlaf: 400 + rnd(i, 3.3, 1) * 100, hrv: 40 + rnd(i, 9.1, 7) * 20 })));
  t.gleich(befundText(paar('schlaf-hrv'), keins), 'Kein klares Muster in deinen Daten.', 'Befund bei keins');

  // heute ausgeschlossen
  const mitHeute = baue(12, (i) => ({ kcal: 1800 + i * 50, schlaf: 400 + i * 5 }), addTage(START, 11));
  const e7 = zusammenhang(paar('schlaf-kcal'), mitHeute);
  t.gleich(e7.n, 11, 'heutiger Tag zählt bei Kalorien nicht');
  t.wahr(!e7.punkte.some((p) => p.datum === addTage(START, 11)), 'heute nicht in den Punkten');

  t.gruppe('Analyse: Paare');
  t.gleich(PAARE.length, 10, '10 vorab festgelegte Paare');
  t.wahr(PAARE.every((p) => groesse(p.x) && groesse(p.y) && p.positiv && p.negativ && p.titel), 'Paare vollständig');
}
