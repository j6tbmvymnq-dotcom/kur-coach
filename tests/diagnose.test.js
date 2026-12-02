import { pruefeKorrekturWert, aktiveKorrekturen, mitKorrektur, setzeKorrektur, hebeKorrekturAuf, mergeKorrektur, korrekturEintraege } from '../korrektur.js';
import { aenderungen, protokolliere, leseProtokoll, stempel, baueKurdiag, geraetKurz, swVersionAusText, logFehlerArt, datumMinus, LOG_MAX, wertText } from '../diagnose.js';

function fakeSpeicher() { const m = {}; return { getItem: (k) => (k in m ? m[k] : null), setItem: (k, v) => { m[k] = String(v); } }; }

export default function (t) {
  t.gruppe('Korrektur');
  t.gleich(pruefeKorrekturWert('schritte', '12.345'), 12, 'Punkt als Dezimalzeichen, gerundet');
  t.gleich(pruefeKorrekturWert('schritte', 12000.4), 12000, 'rundet');
  t.gleich(pruefeKorrekturWert('schritte', '12000,6'), 12001, 'Komma');
  t.gleich(pruefeKorrekturWert('schritte', 100001), null, 'über Grenze');
  t.gleich(pruefeKorrekturWert('schritte', -1), null, 'negativ');
  t.gleich(pruefeKorrekturWert('ruhepuls', 10), null, 'Ruhepuls zu klein');
  t.gleich(pruefeKorrekturWert('foo', 5), null, 'unbekanntes Feld');
  t.gleich(pruefeKorrekturWert('schritte', NaN), null, 'NaN');

  const e1 = setzeKorrektur({ muskelkater: 'leicht' }, 'schritte', 12000, '2026-12-02T10:00:00Z', 20310);
  t.gleich(e1.muskelkater, 'leicht', 'setzeKorrektur erhält anderes extra');
  t.gleich(e1.korrektur.schritte, { wert: 12000, at: '2026-12-02T10:00:00Z', vorher: 20310 }, 'Eintrag');
  t.gleich(aktiveKorrekturen(e1), { schritte: 12000 }, 'aktiv');
  const zeile = { datum: 'd', schritte: 20310, ruhepuls: 55, extra: e1 };
  const m = mitKorrektur(zeile);
  t.gleich([m.schritte, m.ruhepuls, zeile.schritte], [12000, 55, 20310], 'mitKorrektur überlagert Kopie, Original bleibt');
  t.wahr(mitKorrektur({ datum: 'd', schritte: 5 }).schritte === 5, 'ohne extra unverändert');
  t.wahr(mitKorrektur(null) === null, 'null bleibt null');
  const e2 = hebeKorrekturAuf(e1, 'schritte', '2026-12-02T11:00:00Z');
  t.gleich(aktiveKorrekturen(e2), {}, 'aufgehoben -> nicht aktiv');
  t.gleich(e2.korrektur.schritte, { wert: null, at: '2026-12-02T11:00:00Z' }, 'Grabstein');
  t.gleich(mitKorrektur({ schritte: 20310, extra: e2 }).schritte, 20310, 'nach Aufheben wieder Rohwert');
  let warf = false; try { setzeKorrektur({}, 'schritte', 999999); } catch { warf = true; }
  t.wahr(warf, 'unplausibler Wert wirft');

  // Offline-Konflikt: Gerät A korrigiert 10:00, Gerät B hebt 11:00 auf -> Aufhebung gewinnt (Reihenfolge egal)
  t.gleich(aktiveKorrekturen({ korrektur: mergeKorrektur(e1.korrektur, e2.korrektur) }), {}, 'neuerer Grabstein gewinnt');
  t.gleich(aktiveKorrekturen({ korrektur: mergeKorrektur(e2.korrektur, e1.korrektur) }), {}, 'Reihenfolge egal');
  const e3 = setzeKorrektur(e2, 'schritte', 9000, '2026-12-02T12:00:00Z');
  t.gleich(aktiveKorrekturen({ korrektur: mergeKorrektur(e2.korrektur, e3.korrektur) }), { schritte: 9000 }, 'neuere Korrektur gewinnt');
  t.gleich(Object.keys(korrekturEintraege({ korrektur: { schritte: 5, hrv_ms: { wert: 40, at: 'x' } } })), ['hrv_ms'], 'ungültige Einträge ignoriert');
  t.gleich(korrekturEintraege(null), {}, 'null-extra');

  t.gruppe('Protokoll');
  t.gleich(aenderungen({ schritte: 8000 }, { schritte: 8000, datum: 'x' }), [], 'gleicher Wert: nichts');
  t.gleich(aenderungen({ schritte: 8000 }, { schritte: 20000 }), [{ feld: 'schritte', alt: 8000, neu: 20000 }], 'Änderung');
  t.gleich(aenderungen(null, { ruhepuls: 55, stimmung_1_5: 3 }).map((a) => a.feld), ['ruhepuls'], 'nur Gesundheitsfelder');
  t.gleich(aenderungen({ extra: {} }, { extra: setzeKorrektur({}, 'schritte', 5000, 'a') }).map((a) => a.feld), ['korrektur:schritte'], 'Korrektur wird erfasst');
  const sp = fakeSpeicher();
  const jetzt = new Date(2026, 11, 2, 14, 1, 0);
  const n = protokolliere('manuell', '2026-12-02', { schritte: 20310 }, { schritte: 12000 }, { speicher: sp, jetzt });
  t.gleich(n.length, 1, 'ein Eintrag');
  t.gleich(leseProtokoll({ speicher: sp }).map((e) => [e.q, e.d, e.f, e.a, e.n]), [['manuell', '2026-12-02', 'schritte', 20310, 12000]], 'gelesen');
  for (let i = 0; i < LOG_MAX + 20; i++) protokolliere('sync', '2026-12-02', { schritte: i }, { schritte: i + 1 }, { speicher: sp, jetzt });
  t.gleich(leseProtokoll({ speicher: sp }).length, LOG_MAX, 'Ringpuffer begrenzt');
  t.gleich(protokolliere('app', 'd', null, { schritte: 1 }, { speicher: null }).length, 1, 'ohne Speicher: kein Fehler');
  const kaputt = { getItem: () => '{kaputt', setItem: () => { throw new Error('voll'); } };
  t.wahr(Array.isArray(protokolliere('app', 'd', null, { schritte: 1 }, { speicher: kaputt })), 'kaputter Speicher wirft nicht');
  t.gleich(leseProtokoll({ speicher: kaputt }), [], 'kaputtes JSON -> leer');
  t.gleich(stempel({ a: 1 }, 'kurlog', 'Z'), { a: 1, _quelle: { q: 'kurlog', at: 'Z' } }, 'Stempel erhält extra');

  t.gruppe('KURDIAG-Block');
  t.gleich(datumMinus('2026-12-02', 6), '2026-11-26', 'datumMinus');
  t.gleich(datumMinus('2026-03-01', 1), '2026-02-28', 'datumMinus Monatsgrenze');
  t.gleich(wertText('6.676'), '"6.676"', 'Text in Anführungszeichen');
  const extraKor = setzeKorrektur({}, 'schritte', 12000, new Date(2026, 11, 2, 14, 1).toISOString(), 20310);
  const text = baueKurdiag({
    heute: '2026-12-02', tage: 7, jetzt: '2026-12-02T14:05:00+01:00', version: { sw: 'v46', app: '1.0.0' }, geraet: 'iPhone iOS 27.2 Safari', tz: 'Europe/Berlin',
    profil: { wearable: 'apple_watch', ziel_modus: 'rekomposition', schritte_ziel: 10000 },
    sync: { online: true, angemeldet: true, offen: 0, tot: 0, letzterSync: new Date(2026, 11, 2, 14, 3).toISOString(), fehler: null, queue: [] },
    lokal: [{ datum: '2026-12-02', schritte: 12000, aktive_kcal: 410, updated_at: new Date(2026, 11, 2, 14, 1).toISOString(), extra: extraKor }, { datum: '2026-11-01', schritte: 1 }],
    server: [{ datum: '2026-12-02', schritte: 20310, aktive_kcal: 410, server_at: new Date(2026, 11, 2, 14, 2).toISOString() }],
    serverLog: [
      { at: new Date(2026, 11, 2, 9, 15).toISOString(), datum: '2026-12-02', quelle: 'kurzbefehl', werte: { schritte: '8.100' }, ergebnis: { schritte: 8100 } },
      { at: new Date(2026, 11, 2, 12, 0).toISOString(), datum: '2026-12-02', quelle: 'kurzbefehl', werte: { schritte: '20310' }, ergebnis: { schritte: 20310, stimmung: 3 } }],
    serverLogStatus: 'ok',
    lokalLog: [{ t: new Date(2026, 11, 2, 14, 1).toISOString(), q: 'manuell', d: '2026-12-02', f: 'schritte', a: 20310, n: 12000 }],
  });
  t.wahr(text.startsWith('KURDIAG v1\n'), 'Kopfzeile');
  t.wahr(text.endsWith('-- ende KURDIAG --'), 'Endzeile');
  t.wahr(text.includes('wearable=apple_watch ziel_modus=rekomposition schritte_ziel=10000'), 'Profil');
  t.wahr(text.includes('ABWEICHUNG schritte lokal=12000 srv=20310'), 'Abweichung markiert');
  t.wahr(text.includes('KORREKTUR schritte=12000@14:01 (vorher 20310)'), 'Korrektur sichtbar');
  t.wahr(text.includes('12-02 09:15 | kurzbefehl | 2026-12-02 | schritte="8.100" -> schritte=8100'), 'Server-Log roh mit Text-Anführungszeichen');
  t.wahr(!text.includes('stimmung'), 'Ergebnis nur Gesundheitsfelder');
  t.wahr(!text.includes('2026-11-01'), 'Tag außerhalb des Zeitraums fehlt');
  t.wahr(text.includes('12-02 14:01 | manuell | 2026-12-02 | schritte 20310->12000'), 'lokales Protokoll');
  t.wahr(!/token|@|password/i.test(text.replace(/@14:01/g, '')), 'keine Zugangsdaten/E-Mail im Block');
  const ohneSql = baueKurdiag({ heute: '2026-12-02', tage: 3, jetzt: 'x', serverLog: null, serverLogStatus: 'fehlt', lokal: [], server: null, lokalLog: [] });
  t.wahr(ohneSql.includes('ingest_log=SQL 2026-12-02 noch nicht ausgefuehrt'), 'Hinweis SQL fehlt');
  t.wahr(ohneSql.includes('tageswerte=nicht gelesen'), 'Server nicht gelesen');
  t.wahr(baueKurdiag({ heute: '2026-12-02', tage: 3 }).includes('KURDIAG v1'), 'robust gegen fehlende Felder');
  t.wahr(baueKurdiag({ heute: '2026-12-02', tage: 3, lokal: [], server: [{ datum: '2026-12-01', schritte: 5 }] }).includes('(nur auf Server)'), 'Tag nur auf Server');
  t.wahr(baueKurdiag({ heute: '2026-12-02', tage: 3, lokal: [{ datum: '2026-12-02', schritte: 5 }], server: [] }).includes('SRV: Zeile fehlt'), 'Zeile fehlt auf Server');

  t.gruppe('Diagnose-Helfer');
  t.gleich(geraetKurz('Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605 Version/17.5 Mobile/15E148 Safari/604.1', true), 'iPhone iOS 17.5 Safari (Home-Bildschirm-App)', 'iPhone UA');
  t.wahr(geraetKurz('Mozilla/5.0 (Linux; Android 14; Pixel) Chrome/120 Mobile Safari/537').startsWith('Android 14 Chrome'), 'Android UA');
  t.gleich(swVersionAusText("const CACHE_VERSION = 'v46';\nconst CACHE"), 'v46', 'sw-Version');
  t.gleich(swVersionAusText('nix'), null, 'keine Version');
  t.gleich(logFehlerArt('Serverfehler: Could not find the function public.kc_diag_log'), 'fehlt', 'RPC fehlt');
  t.gleich(logFehlerArt('Serverfehler: permission denied'), 'fehler', 'anderer Fehler');
}
