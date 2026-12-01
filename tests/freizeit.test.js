import * as L from '../freizeit-logik.js';

const D = new Date(2026, 10, 28, 7, 0); // Sa 28.11.2026 07:00
const paare = (f) => f.map((x) => [x.von, x.bis]);

export default function (t) {
  t.gruppe('Freie Zeit');
  let f = L.freieFenster([], '2026-11-29', D);
  t.gleich(paare(f), [['08:00', '16:30']], 'leerer Tag: 08:00-16:30');
  f = L.freieFenster([{ start: '09:00', ende: '10:00' }, { start: '12:00', ende: '13:30' }], '2026-11-29', D);
  t.gleich(paare(f), [['10:00', '12:00'], ['13:30', '16:30']], 'Lücken >= 2h');
  f = L.freieFenster([{ start: '09:00', ende: '10:00' }, { start: '11:00', ende: '12:00' }], '2026-11-29', D);
  t.gleich(paare(f), [['12:00', '16:30']], 'Lücken < 2h entfallen');
  t.gleich(L.freieFenster([{ start: '08:00', ende: '16:30' }], '2026-11-29', D), [], 'voller Tag: keine Fenster');
  f = L.freieFenster([{ start: '07:00', ende: '09:00' }, { start: '08:30', ende: '11:00' }], '2026-11-29', D);
  t.gleich(paare(f), [['11:00', '16:30']], 'überlappende Termine');
  f = L.freieFenster([{ start: '15:00' }], '2026-11-29', D);
  t.gleich(paare(f), [['08:00', '15:00']], 'ohne Ende = 60 min');
  t.gleich(L.freieFenster([{ titel: 'ganztägig' }], '2026-11-29', D).length, 1, 'Termin ohne Startzeit blockiert nichts');
  f = L.freieFenster([], '2026-11-28', new Date(2026, 10, 28, 10, 7));
  t.gleich(f.map((x) => x.von), ['10:15'], 'heute ab jetzt, auf 15 min aufgerundet');
  t.gleich(L.freieFenster([], '2026-11-28', new Date(2026, 10, 28, 15, 0)), [], 'heute zu spät: nichts');
  t.gleich(L.freieFenster([], '2026-11-27', D), [], 'Vergangenheit: nichts');
  const z = L.freieZeit({ '2026-11-29': [{ start: '08:00', ende: '12:00' }] }, D, 3);
  t.gleich(z.map((x) => x.datum + ' ' + x.von), ['2026-11-28 08:00', '2026-11-29 12:00', '2026-11-30 08:00'], 'freieZeit über 3 Tage');
  t.gleich(L.fensterText(z[1], '2026-11-28'), 'Morgen 12:00–16:30 frei', 'Fenstertext morgen');
  t.gleich(L.fensterText({ datum: '2026-11-30', von: '13:00', bis: '16:30' }, '2026-11-28'), 'Mo 13:00–16:30 frei', 'Fenstertext Wochentag');

  t.gruppe('Orte: Sortierung und Filter');
  const orte = [
    { id: 'a', name: 'Weit', kategorie: 'bad', entfernung_km: 35, auszeitcard: true },
    { id: 'b', name: 'Nah B', kategorie: 'natur', entfernung_km: 1 },
    { id: 'c', name: 'Nah A', kategorie: 'kultur', entfernung_km: 1 },
    { id: 'd', name: 'Ohne', kategorie: 'stadt' },
    { id: 'e', name: 'Eis', kategorie: 'freizeit', entfernung_km: '25' },
    { id: 'f', name: 'Fünf', kategorie: 'bad', entfernung_km: 5 },
  ];
  const ids = (l) => l.map((o) => o.id);
  t.gleich(ids(L.sortiereOrte(orte)), ['c', 'b', 'f', 'e', 'a', 'd'], 'nach Entfernung, Gleichstand nach Name, ohne km zuletzt');
  t.gleich(ids(L.filtereOrte(orte, 'nah')), ['c', 'b', 'f'], 'Nah <= 5 km');
  t.gleich(ids(L.filtereOrte(orte, 'kultur')), ['c', 'e', 'd'], 'Kultur/Regen enthält freizeit und stadt');
  t.gleich(ids(L.filtereOrte(orte, 'bad')), ['f', 'a'], 'Bad');
  t.gleich(ids(L.filtereOrte(orte, 'card')), ['a'], 'AuszeitCard');
  t.gleich(ids(L.filtereOrte(orte, 'merk', ['b', 'd'])), ['b', 'd'], 'Merkliste');
  t.gleich(L.filtereOrte(orte, 'alle').length, 6, 'Alle');
  const v = L.vorschlaege({ minuten: 210 }, [{ id: 'x', name: 'Weit', entfernung_km: 35, dauer_h: 2 }, { id: 'y', name: 'Nah', entfernung_km: 1, dauer_h: 2 }]);
  t.gleich(ids(v), ['y'], 'Vorschlag berücksichtigt Anfahrt');
  const vr = L.vorschlaege({ minuten: 300 }, orte.map((o) => ({ ...o, dauer_h: 1 })), { wetter: 'regen', n: 10 });
  t.wahr(vr.length > 0 && vr.every((o) => o.kategorie !== 'natur' && o.kategorie !== 'stadt'), 'Regen: kein Natur/Stadt');

  t.gruppe('Empfehlungen: Tagesbindung');
  const wo = { titel: 'Markt', wann: 'wochenende', wochentage: [6], gueltig_bis: '2026-12-19' };
  t.wahr(L.empfehlungGilt(wo, '2026-11-28', {}), 'Samstag gilt');
  t.wahr(!L.empfehlungGilt(wo, '2026-11-29', {}), 'Sonntag gilt nicht bei nur Samstag');
  t.wahr(!L.empfehlungGilt(wo, '2026-12-26', {}), 'nach gueltig_bis nicht mehr');
  t.wahr(L.empfehlungGilt({ titel: 'x', wann: 'wochenende' }, '2026-11-29', {}), 'Standard Sa+So');
  t.wahr(!L.empfehlungGilt({ titel: 'x', wann: 'wochenende' }, '2026-11-30', {}), 'Montag nie');
  t.wahr(L.empfehlungGilt({ titel: 'r', wann: 'ruhetag' }, '2026-11-30', { ruhetag: true }), 'Ruhetag');
  t.wahr(!L.empfehlungGilt({ titel: 'r', wann: 'ruhetag' }, '2026-11-30', { ruhetag: false }), 'kein Ruhetag');
  const abend = { heute: '2026-11-28', jetzt: new Date(2026, 10, 28, 18) };
  t.wahr(L.empfehlungGilt({ titel: 'a', wann: 'abend' }, '2026-11-28', abend), 'Abend ab 17');
  t.wahr(!L.empfehlungGilt({ titel: 'a', wann: 'abend' }, '2026-11-29', abend), 'Abend nur heute');
  t.wahr(L.empfehlungGilt({ titel: 's', wann: 'sonne' }, '2026-11-28', { heute: '2026-11-28', wetter: 'sonne' }), 'Sonne per Schalter');
  t.wahr(!L.empfehlungGilt({ titel: 's', wann: 'sonne' }, '2026-11-28', { heute: '2026-11-28', wetter: 'regen' }), 'Sonne nicht bei Regen');
  t.wahr(!L.empfehlungGilt({ titel: 's', wann: 'regen' }, '2026-11-28', { heute: '2026-11-28', wetter: null }), 'Regen ohne Schalter nicht');
  const daten = { empfehlungen: [wo, { titel: 'Therme', wann: 'ruhetag' }] };
  const plan = L.empfehlungenPlan(daten, new Date(2026, 10, 29, 9), {}, null);
  t.wahr(!plan.some((p) => p.empf.titel === 'Markt' && p.datum === '2026-11-29'), 'Sonntag: Samstagsempfehlung nicht für heute');
  t.wahr(plan.some((p) => p.empf.titel === 'Therme' && p.datum === '2026-11-29'), 'Sonntag: Ruhetag-Empfehlung heute');
  t.gleich(L.empfehlungenPlan(daten, new Date(2026, 10, 27, 9), {}, null).find((p) => p.empf.titel === 'Markt')?.datum, '2026-11-28', 'Freitag: Markt am Samstag');

  t.gruppe('Hinweise, Links, Termin');
  const h = L.trenneHinweis('Laut Listung bestätigt für 26.–29.11.2026. Quellen widersprechen sich beim Wochentag. Eintritt frei.');
  t.wahr(!h.text.includes('Quellen') && h.text.includes('Eintritt frei'), 'Nutztext bleibt');
  t.wahr(h.hinweis.startsWith('Quellen widersprechen'), 'Recherche-Satz im Hinweis');
  t.gleich(L.trenneHinweis('').text, '', 'leer');
  t.wahr(L.unbestaetigt({ bestaetigt: false }) && !L.unbestaetigt({ zu_pruefen: true }), 'Badge nur bei bestaetigt=false');
  t.gleich(L.kartenUrl({ name: 'Schloss', ort: 'Bad Wurzach, Marktstraße' }), 'https://maps.apple.com/?daddr=' + encodeURIComponent('Schloss, Bad Wurzach, Marktstraße'), 'Karten-URL kodiert');
  t.gleich(L.kartenUrl({ name: 'Schloss', ort: 'Bad Wurzach' }, true), 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent('Schloss, Bad Wurzach'), 'Karten-URL Google Maps (Android)');
  t.gleich(L.kartenUrl({}, true), null, 'Karten-URL leer -> null');
  t.gleich(L.telefonVon({ oeffnungszeiten: 'Vor Besuch anrufen: +49 7564 302190' }), '+49 7564 302190', 'Telefon aus Daten');
  t.gleich(L.telUrl('+49 7564 302190'), 'tel:+497564302190', 'tel-Link');
  t.gleich(L.fahrplanUrl({ anreise: 'Fahrplan prüfen' }), null, 'kein erfundener Fahrplan-Link');
  t.gleich(L.fahrplanUrl({ fahrplan: 'https://www.bahn.de/x' }), 'https://www.bahn.de/x', 'Fahrplan-Link aus Daten');
  t.gleich(L.ortKurz('Leutkirch im Allgäu, Marktplatz'), 'Leutkirch im Allgäu', 'ortKurz');
  const pt = L.planTermin({ datum: '2026-11-28', start: '13:00', ende: '16:30', titel: 'Schloss Bad Wurzach', ort: 'Bad Wurzach', ref: 'schloss' });
  t.gleich([pt.id, pt.kategorie, pt.extra.quelle], ['fz-2026-11-28-schloss-bad-wurzach', 'freizeit', 'freizeit'], 'Termin-Datensatz');
  t.gleich(L.slug('Café Ärger & Co.'), 'caf-aerger-co', 'slug');

  t.gruppe('Events und Heute-Tipp');
  const ev = [
    { name: 'Alt', von: '2026-11-20', bis: '2026-11-22' },
    { name: 'Lang', von: '2026-11-27', bis: '2026-12-23' },
    { name: 'Heute', von: '2026-11-28', bis: '2026-11-28' },
    { name: 'Zu spät', von: '2027-01-02', bis: '2027-01-03' },
  ];
  t.gleich(L.kommendeEvents(ev, '2026-11-28').map((e) => e.name), ['Lang', 'Heute'], 'vergangene und zu späte Events raus');
  const dat = {
    events: [
      { name: 'Markt', ort: 'Leutkirch, Marktplatz', von: '2026-11-26', bis: '2026-11-29', bestaetigt: true, uhrzeit: '' },
      { name: 'Unsicher', von: '2026-11-28', bis: '2026-11-29', bestaetigt: false },
    ],
    empfehlungen: [{ titel: 'Moor', wann: 'ruhetag' }],
  };
  let tp = L.tippFuerHeute(dat, new Date(2026, 10, 28, 9), []);
  t.gleich(tp?.titel, 'Markt', 'Tipp: bestätigtes Event heute, unbestätigtes nie');
  t.wahr(tp.text.includes('Leutkirch') && tp.text.includes('frei'), 'Tipp nennt Ort und freie Zeit');
  t.gleich(L.tippFuerHeute(dat, new Date(2026, 10, 28, 15), []), null, 'Tipp: kein Fenster mehr -> null');
  t.gleich(L.tippFuerHeute(dat, new Date(2026, 10, 28, 9), [{ start: '08:00', ende: '16:30', kategorie: 'therapie' }]), null, 'Tipp: voller Plan -> null');
  const nurEmp = { events: [], empfehlungen: dat.empfehlungen };
  t.gleich(L.tippFuerHeute(nurEmp, new Date(2026, 10, 28, 9), [])?.titel, 'Moor', 'Tipp: Ruhetag-Empfehlung');
  t.gleich(L.tippFuerHeute(nurEmp, new Date(2026, 10, 28, 9), [{ start: '09:00', ende: '10:00', kategorie: 'training' }]), null, 'Tipp: Trainingstag keine Ruhetag-Empfehlung');
  t.gleich(L.tippFuerHeute(null), null, 'Tipp: keine Daten');
}
