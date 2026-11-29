// Tests für nachkur.js (Übergang nach der Kur)
import { nachKurSichtbar, proteinHeim, heimplanListe, erhaltungText, kurabschlussText, ANKER } from '../nachkur.js';

export default function (t) {
  t.gleich([nachKurSichtbar('2026-11-25', '2026-12-10'), nachKurSichtbar('2026-11-25', '2026-12-11')], [false, true], 'sichtbar ab Kurtag 17 (11.12.), Tag 16 noch nicht');
  t.gleich([nachKurSichtbar('2026-11-25', '2026-12-16'), nachKurSichtbar('2026-11-25', '2026-12-20'), nachKurSichtbar(null, '2026-12-20'), nachKurSichtbar('2026-11-25', '2026-11-20')], [true, true, false, false], 'sichtbar am Ende und danach, ohne Kurstart/vor Beginn nie');
  t.gleich(ANKER.length, 5, '5 Alltagsanker');
  t.gleich([proteinHeim(80), proteinHeim(82.4), proteinHeim(null)], [160, 165, null], 'Protein 2 g/kg auf 5 g gerundet');
  const kat = new Map([['a', { name: 'Beinpresse' }], ['b', { name: 'Latzug' }]]);
  t.gleich(heimplanListe({ 'heim-a': { name: 'Ganzkörper A', uebungen: [{ id: 'a', saetze: 3 }, { id: 'x', saetze: 2 }, { id: 'b', saetze: 2 }] } }, kat),
    [{ key: 'heim-a', name: 'Ganzkörper A', zeilen: ['Beinpresse, 3 Sätze', 'Latzug, 2 Sätze'] }], 'Heimplan: unbekannte Übungen fallen weg');
  t.wahr(erhaltungText(2603, 2200).includes('etwa 2600 kcal') && erhaltungText(null).includes('so viel, wie du verbrauchst'), 'Erhaltungstext mit/ohne Umsatz');

  const ms = [
    { id: 'm1', datum: '2026-11-25', zeit: '07:00', gewicht: 82, kfa: 20, bedingung: 'nuechtern' },
    { id: 'm2', datum: '2026-12-15', zeit: '07:00', gewicht: 81, kfa: 18.5, bedingung: 'nuechtern' },
    { id: 'u1', datum: '2026-11-25', gewicht: null, bedingung: 'umfang', extra: { umfaenge: { schulter: 110, taille: 90 } } },
    { id: 'u2', datum: '2026-12-15', gewicht: null, bedingung: 'umfang', extra: { umfaenge: { schulter: 113, taille: 88 } } },
    { id: 'alt', datum: '2026-10-01', gewicht: 90, kfa: 30 },
  ];
  const text = kurabschlussText({
    messungen: ms, kurStart: '2026-11-25', kurTage: 21, datum: '2026-12-16',
    tageswerte: [{ datum: '2026-11-26', schritte: 10000 }, { datum: '2026-11-27', schritte: 12000 }, { datum: '2026-10-01', schritte: 99999 }],
    trainings: [{ datum: '2026-11-26', art: 'kraft', minuten: 60, quelle: 'app' }, { datum: '2026-11-27', art: 'rad', minuten: 30 }, { datum: '2026-10-01', art: 'kraft', minuten: 60 }],
    kraft: [{ name: 'Beinpresse', verlauf: [{ e1rm: 120 }, { e1rm: 140 }] }, { name: 'Einmal', verlauf: [{ e1rm: 50 }] }],
  });
  t.wahr(text.startsWith('KURABSCHLUSS v1') && text.includes('kur: 25.11.2026 bis 15.12.2026'), 'Text: Kopf mit Kurfenster (letzter Kurtag 15.12.)');
  t.wahr(text.includes('gewicht_kg: 82 (25.11.2026) → 81 (15.12.2026) (-1)'), 'Text: Gewicht Start/Ende, alte Messung außerhalb ignoriert');
  t.wahr(text.includes('kfa_%: 20 → 18,5 (-1,5)'), 'Text: KFA');
  t.wahr(text.includes('Schulter 110 → 113 (+3)') && text.includes('Taille 90 → 88 (-2)') && text.includes('schulter/taille 1,22 → 1,28'), 'Text: Umfänge und Verhältnis');
  t.wahr(text.includes('Beinpresse 120 → 140 (+20)') && !text.includes('Einmal'), 'Text: Kraft erste vs. letzte Einheit, Einzelwerte weggelassen');
  t.wahr(text.includes('trainings 2 (davon Kraft 1, 90 min)') && text.includes('2 Tage') && !text.includes('99'), 'Text: Summen nur im Kurfenster');
  const leer = kurabschlussText({ kurStart: '2026-11-25', datum: '2026-12-16' });
  t.wahr(leer.includes('KURABSCHLUSS v1') && !leer.includes('gewicht_kg') && !leer.includes('umfaenge'), 'Text ohne Daten bricht nicht');
}
