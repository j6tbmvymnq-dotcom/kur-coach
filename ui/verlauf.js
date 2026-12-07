// Screen "Verlauf": Statistik vergangener Tage (Kurkalender, Highlights, Themenkarten, Tagesdetail)
// Rechenlogik in ../statistik.js, Chart-Helfer in charts.js, Plan: docs/statistik-design.md
import * as db from '../db.js';
import * as calc from '../calc.js';
import * as gym from '../gym.js';
import * as st from '../statistik.js';
import { icon } from './icons.js';
import { h, zf, zf1, pad2 } from './util.js';
import { messungenProTag } from './daten.js';
import { sheet } from './sheet.js';
import { oeffneAnalyse } from './analyse.js';
import { videoBlock } from './heute.js';
import { chart, miniRingSvg, ringSvg, sternSvg, schoeneGrenzen, FARBEN } from './charts.js';

// Zustand überlebt das automatische Neuzeichnen nach Datenänderungen
const S = { modus: 'kur', gewaehlt: null, uebung: null, bewegung: 'schritte', thema: null };   // modus: 'kur' (bis heute), '7', 'gesamt' (ab Kurtag 8)
let charts = [];          // Chart-Controller der aktuellen Ansicht
let CTX = null;
let sheetBody = null;     // Inhalt des offenen Tagesdetail-Sheets (iPhone)
let sheetSchliessen = null;
let panel = null;         // feste Detailspalte (iPad)

const breit = () => window.matchMedia('(min-width: 768px)').matches;
if (!window.__verlaufMq) {
  window.__verlaufMq = true;
  window.matchMedia('(min-width: 768px)').addEventListener('change', () => {
    if (sheetSchliessen) sheetSchliessen();
    if (location.hash.startsWith('#/verlauf')) window.dispatchEvent(new HashChangeEvent('hashchange'));
  });
}

// ---------------------------------------------------------------- Formate
const WT = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });
const wt = (iso) => WT.format(new Date(`${iso}T12:00:00`)).replace('.', '');
const dk = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const dkw = (iso) => `${wt(iso)} ${dk(iso)}`;
const vz = (n, f = zf) => (n == null ? '–' : `${n > 0 ? '+' : n < 0 ? '−' : ''}${f(Math.abs(n))}`);
const zf2 = (n) => (n == null || !isFinite(n) ? '–' : n.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
const stdText = (min) => (min == null ? '–' : `${Math.floor(min / 60)} h ${pad2(Math.round(min % 60))} min`);
const mittel = (a) => { const w = a.filter((x) => x != null); return w.length ? w.reduce((s, x) => s + x, 0) / w.length : null; };
const summe = (a) => a.reduce((s, x) => s + (x || 0), 0);
const KAT_NAMEN = { beine: 'Beine', brust: 'Brust', ruecken: 'Rücken', schulter: 'Schultern', arme: 'Arme', rumpf: 'Rumpf' };
const ART_FARBE = (art) => (art === 'kraft' ? 'var(--violett)' : /gehen|walking/.test(art || '') ? 'var(--blau)' : /rad/.test(art || '') ? 'var(--orange)' : 'var(--grau)');
const ZIEL_FARBEN = [FARBEN.kcal, FARBEN.protein, FARBEN.schritte, FARBEN.training];
const ZIEL_NAMEN = ['Kalorien', 'Protein', 'Schritte', 'Training'];

function xLabels(tage) {
  if (tage.length <= 7) return tage.map(wt);
  return tage.map((d, i) => (i === 0 || (i + 1) % 7 === 0 ? dk(d) : ''));
}

// ---------------------------------------------------------------- Laden
async function lade() {
  const [profil, tageswerte, mahlzeiten, messungen, trainings, termine, checks] = await Promise.all([
    db.get('profil', 'me'), db.all('tageswerte'), db.all('mahlzeiten'), db.all('messungen'),
    db.all('trainings'), db.all('termine'), db.all('checklisten_status'),
  ]);
  let katalog = new Map(), hist = new Map();
  try {
    const u = await gym.ladeUebungen(db);
    katalog = u.map;
    hist = await gym.historieAlle(db);
  } catch { /* ohne Katalog keine Kraftkarte */ }
  let kz = new Map();
  try { kz = gym.krafSlotsZuordnen(termine, await gym.rotationsTrainings(db), (await gym.ladeUebungen(db)).vorlagen, calc.isoDatum()); } catch { /* ohne Rotationsnamen: gespeicherte Titel */ }
  return { profil: profil || {}, tageswerte, mahlzeiten, messungen, trainings, termine, checks, katalog, hist, kz };
}

// ---------------------------------------------------------------- Auswahl
function waehle(datum, detail = false) {
  if (!CTX) return;
  S.gewaehlt = datum;
  charts = charts.filter((c) => c.el.isConnected);
  charts.forEach((c) => c.setSel(datum));
  document.querySelectorAll('.kal-zelle').forEach((b) => {
    const an = b.dataset.datum === datum;
    b.classList.toggle('gewaehlt', an);
    b.setAttribute('aria-pressed', String(an));
  });
  if (breit()) zeigePanel();
  else if (sheetBody) fuelleSheet();
  else if (detail) oeffneSheet();
}

function erreichbar(datum) {
  return datum >= CTX.zr.von && datum <= CTX.letzterTag;
}

function gehe(delta) {
  const ziel = calc.addTage(S.gewaehlt || CTX.letzterTag, delta);
  if (erreichbar(ziel)) waehle(ziel);
}

function oeffneSheet() {
  sheet('Tagesdetail', (body, close) => {
    sheetBody = body;
    sheetSchliessen = close;
    fuelleSheet();
  }, () => { sheetBody = null; sheetSchliessen = null; });
}
function fuelleSheet() { if (sheetBody && S.gewaehlt) sheetBody.replaceChildren(detail(S.gewaehlt)); }
function zeigePanel() { if (panel && S.gewaehlt) panel.replaceChildren(detail(S.gewaehlt)); }

// ---------------------------------------------------------------- Bausteine
function karte(titel, kz, inhalt, satz) {
  return h('section', { class: 'karte v-karte' },
    h('h2', { class: 'klein-titel' }, titel),
    CTX.fenster ? h('p', { class: 'v-fenster muted' }, CTX.fenster) : null,
    kz && kz.length ? h('div', { class: 'kz-reihe' }, kz.map(([wert, label]) => h('div', { class: 'kz' }, h('strong', null, wert), h('span', null, label)))) : null,
    inhalt,
    satz ? h('p', { class: 'einordnung muted' }, satz) : null);
}
const legende = (eintraege) => h('div', { class: 'legende' }, eintraege.map(([farbe, text]) => h('span', null, h('i', { style: `background:${farbe}` }), text)));

function mkChart(opt) {
  const c = chart({
    datums: CTX.ax, labels: xLabels(CTX.ax), ...opt,
    onWahl: (d) => waehle(d),
    onTap: (d) => waehle(d, true),
  });
  charts.push(c);
  return c.el;
}

const T = () => CTX.tage;       // Tage des Zeitraums (mit Zukunft)
const hatWerte = (key) => T().some((t) => t[key] != null);
function tabelle(kopf, fn) { return { kopf: ['Datum', ...kopf], zeilen: T().map((t) => [dkw(t.datum), ...fn(t)]) }; }

// ---------------------------------------------------------------- Kalender
function kalenderKarte() {
  const { zr, tageMap, heute, msTage, kurtag } = CTX;
  const tref = st.trefferTage(T());
  let kopf;
  if (zr.modus === 'kur') {
    let n = 0, text;
    if (kurtag.status === 'vorher') { const d = calc.tageZwischen(heute, zr.kurStart); text = d === 1 ? 'Kur beginnt morgen' : `Kur beginnt in ${d} Tagen`; }
    else if (kurtag.status === 'vorbei') { n = zr.kurTage; text = 'Kur beendet'; }
    else { n = kurtag.tag; text = `Tag ${n} von ${zr.kurTage}`; }
    const proz = Math.min(100, (n / zr.kurTage) * 100);
    kopf = h('div', { class: 'kur-kopf' },
      h('div', { class: 'kur-text' }, h('strong', null, text)),
      h('div', { class: 'kur-balken', role: 'progressbar', 'aria-valuemin': '0', 'aria-valuemax': String(zr.kurTage), 'aria-valuenow': String(n), 'aria-label': text },
        h('div', { class: 'kur-fuell', style: `width:${proz}%` }),
        [7, 14, 21].filter((m) => m <= zr.kurTage).map((m) => h('span', { class: 'kur-marke' + (n >= m ? ' erreicht' : ''), style: `left:${(m / zr.kurTage) * 100}%` }, h('i'))),
      ),
      h('div', { class: 'kur-skala' }, [7, 14, 21].filter((m) => m <= zr.kurTage).map((m) => h('span', { style: `left:${(m / zr.kurTage) * 100}%` }, String(m)))));
  } else kopf = h('div', { class: 'kur-kopf' }, h('strong', null, 'Letzte 7 Tage'));

  const kurz = zr.tage.length <= 7;
  const koepfe = kurz ? zr.tage.map(wt) : ['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So'];
  const pad = kurz ? 0 : (new Date(`${zr.tage[0]}T12:00:00`).getDay() + 6) % 7;
  const zellen = [...Array(pad).fill(null), ...zr.tage];
  const raster = h('div', { class: 'kal', role: 'group', 'aria-label': 'Kalender der Kurtage' },
    koepfe.map((k) => h('span', { class: 'kal-kopf' }, k)),
    zellen.map((d) => {
      if (!d) return h('span', { class: 'kal-leer' });
      const t = tageMap.get(d);
      const zustand = t.zukunft ? 'zukunft' : t.hatDaten ? 'normal' : 'leer';
      const svg = miniRingSvg(st.ZIEL_KEYS.map((k, i) => ({ anteil: t.anteil[k], farbe: ZIEL_FARBEN[i] })),
        { zahl: String(Number(d.slice(8))), heute: t.heute, zustand });
      const label = `${dkw(d)}, ${t.zukunft ? 'noch nicht erreicht' : t.hatDaten ? `${t.anzahl} von 4 Zielen` : 'keine Daten'}`;
      return h('button', {
        type: 'button', class: 'kal-zelle' + (t.heute ? ' heute' : '') + (S.gewaehlt === d ? ' gewaehlt' : ''), 'data-datum': d,
        'aria-label': label, 'aria-pressed': String(S.gewaehlt === d), disabled: t.zukunft || !erreichbar(d),
        onclick: () => waehle(d, true),
      }, h('span', { html: svg }), msTage.get(d) ? h('span', { class: 'kal-punkt', 'aria-hidden': 'true' }) : null);
    }));

  return h('section', { class: 'karte v-karte' },
    kopf, raster,
    legende(ZIEL_NAMEN.map((n, i) => [ZIEL_FARBEN[i], n])),
    h('p', { class: 'einordnung muted' }, tref.von ? `Tage mit mindestens ${st.TREFFER_MIN} Zielen: ${tref.treffer} von ${tref.von}` : 'Noch keine Tage mit Daten.'));
}

// ---------------------------------------------------------------- Highlights
function highlights() {
  const { heute, kraft, ms } = CTX;
  const tref = st.trefferTage(T());
  const karten = [];
  if (tref.von) {
    const streak = st.streakTage(T(), heute);
    karten.push(h('div', { class: 'hl' },
      h('span', { class: 'hl-titel' }, 'Tage mit Treffer'),
      h('strong', { class: 'hl-gross' }, `${tref.treffer} von ${tref.von}`),
      h('span', { class: 'hl-sub muted' }, `mind. ${st.TREFFER_MIN} Ziele erreicht`),
      streak >= 2 ? h('span', { class: 'hl-sub' }, `aktuell ${streak} Tage in Folge`) : null));
  }
  const bt = st.besterTag(T());
  if (bt) {
    karten.push(h('button', { type: 'button', class: 'hl hl-tipp', onclick: () => waehle(bt.datum, true), 'aria-label': `Bester Tag ${dkw(bt.datum)}, Details öffnen` },
      h('span', { class: 'hl-titel' }, 'Bester Tag'),
      h('span', { class: 'hl-ring', html: miniRingSvg(st.ZIEL_KEYS.map((k, i) => ({ anteil: bt.anteil[k], farbe: ZIEL_FARBEN[i] })), { groesse: 56 }) }),
      h('strong', null, dkw(bt.datum)),
      h('span', { class: 'hl-sub muted' }, `${bt.anzahl} von 4 Zielen`)));
  }
  for (const r of st.rekorde(T(), kraft, heute).slice(0, 4)) {
    let wert, sub;
    if (r.typ === 'schritte') { wert = `${zf(r.wert)} Schritte`; sub = dkw(r.datum); }
    else if (r.typ === 'schlaf') { wert = stdText(r.wert); sub = dkw(r.datum); }
    else if (r.typ === 'hrv') { wert = `${zf(r.wert)} ms`; sub = dkw(r.datum); }
    else { wert = `${vz(r.wert, zf1)} kg`; sub = `${r.name}, e1RM jetzt ${zf1(r.e1rm)} kg`; }
    karten.push(h('button', { type: 'button', class: 'hl hl-tipp', onclick: () => waehle(r.datum, true) },
      h('span', { class: 'hl-titel hl-rekord' }, h('span', { html: sternSvg(16) }), r.neu ? ' Neuer Rekord' : ' Rekord'),
      h('strong', { class: 'hl-gross' }, wert),
      h('span', { class: 'hl-sub muted' }, r.typ === 'kraft' ? sub : `${r.label}, ${sub}`)));
  }
  const wv = st.wochenvergleich(CTX.alle, heute).filter((w) => w.aktuell != null && w.vorher != null);
  if (wv.length) {
    karten.push(h('div', { class: 'hl hl-breit' },
      h('span', { class: 'hl-titel' }, `Letzte 7 Tage (${dk(calc.addTage(heute, -6))}–${dk(heute)}) gegen die 7 davor`),
      wv.map((w) => h('div', { class: 'wv-zeile' },
        h('span', null, w.label),
        h('strong', null, w.aktuell == null ? '–' : `${zf(w.aktuell)}${w.einheit ? ' ' + w.einheit : ''}`),
        h('span', { class: 'wv-diff' + (w.diffProzent != null && w.diffProzent >= 0 ? ' plus' : ' minus') },
          w.diffProzent == null ? '–' : [h('span', { html: icon(w.diffProzent >= 0 ? 'up' : 'down', 16) }), `${zf(Math.abs(w.diffProzent))} %`])))));
  }
  if (ms.length) {
    karten.push(h('div', { class: 'hl hl-breit' },
      h('span', { class: 'hl-titel' }, 'Meilensteine'),
      ms.slice(-5).reverse().map((m) => h('div', { class: 'ms-zeile' }, h('span', { class: 'ms-ico', html: icon('trophy', 20) }), h('span', null, m.label), h('span', { class: 'muted ms-datum' }, dk(m.datum))))));
  }
  return h('section', { class: 'v-highlights' },
    h('h2', { class: 'klein-titel' }, 'Highlights'),
    karten.length ? h('div', { class: 'chips scroll strip' }, karten) : h('p', { class: 'leer' }, 'Sobald Daten da sind, erscheinen hier Rekorde und Meilensteine.'));
}

// ---------------------------------------------------------------- Ernährung
function ernaehrung() {
  const t = T();
  const mitMz = t.filter((x) => x.kcal != null);
  const proteinTage = mitMz.filter((x) => x.erreicht.protein === true).length;
  const proteinBasis = mitMz.filter((x) => x.erreicht.protein != null).length;
  if (!mitMz.length) return null;
  const maxK = Math.max(0, ...t.map((x) => Math.max(x.kcal || 0, (x.kcalZiel || 0) * 1.1)));
  const maxP = Math.max(0, ...t.map((x) => Math.max(x.protein || 0, x.proteinZiel || 0)));
  const cK = mkChart({
    y: { ...schoeneGrenzen(0, maxK || 2500, 4, true), fmt: zf },
    ebenen: [
      { art: 'stufenband', lo: t.map((x) => (x.kcalZiel ? x.kcalZiel * (1 - st.KCAL_TOLERANZ) : null)), hi: t.map((x) => (x.kcalZiel ? x.kcalZiel * (1 + st.KCAL_TOLERANZ) : null)), farbe: 'var(--accent)', deckkraft: 0.2 },
      { art: 'saeulen', werte: t.map((x) => x.kcal), farben: t.map((x) => (x.anteil.kcal != null && x.anteil.kcal > 1 + st.KCAL_TOLERANZ ? 'var(--orange)' : 'var(--grau)')) },
    ],
    tafel: (i) => {
      const x = t[i];
      return { titel: dkw(x.datum), text: x.kcal == null ? 'keine Mahlzeiten' : `${zf(x.kcal)} kcal${x.kcalZiel ? ` · Ziel ${zf(x.kcalZiel)} (${vz(x.kcal - x.kcalZiel)})` : ''}` };
    },
    aria: `Kalorien pro Tag, Durchschnitt ${zf(mittel(t.map((x) => x.kcal)))} kcal`,
    tabelle: tabelle(['kcal', 'Ziel'], (x) => [x.kcal == null ? null : zf(x.kcal), x.kcalZiel ? zf(x.kcalZiel) : null]),
  });
  const cP = mkChart({
    y: { ...schoeneGrenzen(0, maxP || 200, 4, true), fmt: zf },
    ebenen: [
      { art: 'saeulen', werte: t.map((x) => x.protein), farbe: 'var(--accent)' },
      { art: 'ziel', werte: t.map((x) => x.proteinZiel), farbe: 'var(--text)' },
    ],
    tafel: (i) => {
      const x = t[i];
      return { titel: dkw(x.datum), text: x.protein == null ? 'keine Mahlzeiten' : `${zf(x.protein)} g${x.proteinZiel ? ` · Ziel ${zf(x.proteinZiel)} g (${vz(x.protein - x.proteinZiel)})` : ''}` };
    },
    aria: `Protein pro Tag, Durchschnitt ${zf(mittel(t.map((x) => x.protein)))} g`,
    tabelle: tabelle(['Protein g', 'Ziel'], (x) => [x.protein == null ? null : zf(x.protein), x.proteinZiel ? zf(x.proteinZiel) : null]),
  });
  const satz = proteinBasis ? `Protein-Ziel an ${proteinTage} von ${proteinBasis} Tagen erreicht.` : 'Für Ziele fehlt noch ein Gewicht.';
  return karte('Ernährung', [
    [zf(mittel(t.map((x) => x.kcal))), 'Ø kcal/Tag'], [zf(mittel(t.map((x) => x.protein))), 'Ø Protein (g)'], [proteinBasis ? `${proteinTage}/${proteinBasis}` : '–', 'Protein-Ziel'],
  ], [h('h3', { class: 'chart-titel' }, 'Kalorien'), cK, legende([['var(--accent)', 'Zielband ±10 %'], ['var(--orange)', 'über dem Band']]), h('h3', { class: 'chart-titel' }, 'Protein'), cP], satz);
}

// ---------------------------------------------------------------- Bewegung
function bewegung() {
  const t = T();
  const modi = { schritte: 'Schritte', aktiv: 'Aktive kcal', training: 'Training' };
  const m = S.bewegung;
  const werte = t.map((x) => (m === 'schritte' ? x.schritte : m === 'aktiv' ? x.aktiveKcal : x.trainingMin));
  const ziele = t.map((x) => (m === 'schritte' ? x.schritteZiel : m === 'training' && x.hatDaten ? st.ZIEL_TRAINING_MIN : null));
  const farbe = m === 'schritte' ? 'var(--blau)' : m === 'aktiv' ? 'var(--blau)' : 'var(--violett)';
  const max = Math.max(0, ...werte.map((v) => v || 0), ...ziele.map((v) => v || 0));
  const einheit = m === 'schritte' ? 'Schritte' : m === 'aktiv' ? 'kcal aktiv' : 'min';
  const el = h('div', { class: 'chart-block' });
  const c = mkChart({
    y: { ...schoeneGrenzen(0, max || 10, 4, true), fmt: zf }, hoehe: 164,
    ebenen: [
      { art: 'saeulen', werte, farben: werte.map((v, i) => (ziele[i] && v != null && v >= ziele[i] ? 'var(--accent)' : farbe)) },
      { art: 'ziel', werte: ziele, farbe: 'var(--text)' },
    ],
    strip: t.map((x) => x.trainings.slice(0, 3).map((tr) => ART_FARBE(tr.art))),
    tafel: (i) => {
      const x = t[i];
      const tr = x.trainings.length ? `${x.trainings.length} Training${x.trainings.length > 1 ? 's' : ''}` : '';
      return { titel: dkw(x.datum), text: `${werte[i] == null ? '–' : zf(werte[i])} ${einheit}${ziele[i] ? ` · Ziel ${zf(ziele[i])}` : ''}${tr ? ` · ${tr}` : ''}` };
    },
    aria: `${modi[m]} pro Tag`,
    tabelle: tabelle([modi[m], 'Training'], (x, i) => [werte[t.indexOf(x)] == null ? null : zf(werte[t.indexOf(x)]), x.trainings.map((q) => q.art).join(', ') || null]),
  });
  el.append(c);
  const chips = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Kennzahl' }, Object.entries(modi).map(([k, text]) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(k === m), class: 'chip' + (k === m ? ' aktiv' : ''),
    onclick: () => { S.bewegung = k; k0.replaceWith(bewegung()); },
  }, text)));
  const trTage = t.filter((x) => x.hatDaten && (x.trainings.length || (x.trainingMin || 0) > 0)).length;
  const basis = t.filter((x) => x.hatDaten).length;
  const sch = st.vergleich(CTX.alle, CTX.heute, (x) => x.schritte);
  if (!basis) return null;
  const dist = summe(t.map((x) => x.distanz));
  const k0 = karte('Bewegung', [
    [zf(summe(t.map((x) => x.schritte))), 'Schritte gesamt'], [dist > 0 ? `${zf1(dist)} km` : '–', 'Distanz'], [`${trTage}`, 'Trainingstage'],
  ], [chips, el, legende([['var(--violett)', 'Kraft'], ['var(--blau)', 'Gehen'], ['var(--orange)', 'Rad'], ['var(--grau)', 'andere']])],
  `Training an ${trTage} von ${basis} Tagen.${sch.diffProzent != null ? ` Schritte der letzten 7 Tage: ${vz(Math.round(sch.diffProzent))} % zu den 7 Tagen davor.` : ''}`);
  return k0;
}

// ---------------------------------------------------------------- Körper
/** Umfänge (Schulter, Brust, Taille, Arm): erster vs. letzter Messtag und Schulter/Taille-Verhältnis; nur Anzeige */
function umfangBloecke() {
  const uk = CTX.umfang;
  if (!uk) return null;
  const zeilen = uk.werte.map((w) => h('div', { class: 'um-zeile' },
    h('span', { class: 'muted' }, w.name),
    h('strong', null, `${zf1(w.bis)} cm`),
    h('span', { class: 'um-diff muted' }, w.diff == null ? 'erste Messung' : `${vz(w.diff, zf1)} cm seit ${dk(w.vonDatum)}`)));
  const v = uk.verhaeltnis;
  return [
    h('h3', { class: 'chart-titel' }, 'Umfänge'),
    h('div', { class: 'um-liste' }, zeilen),
    v ? h('div', { class: 'um-ver' },
      h('strong', null, zf2(v.bis)),
      h('span', { class: 'muted' }, 'Schulter ÷ Taille (größer = breiter wirkend)'),
      h('span', { class: 'um-diff' }, v.diff == null ? 'erste Messung' : `${vz(v.diff, zf2)} seit der ersten Messung`)) : null,
  ];
}

// ---------------------------------------------------------------- Analyse im Vollbild
/** Tage erst beim Klick berechnen: vom ersten Tag mit Daten (höchstens 90 Tage zurück) bis heute */
function analyseTage() {
  const { D, roh, saetzeTag, heute } = CTX;
  const datums = [];
  for (const arr of [D.tageswerte, D.mahlzeiten, D.trainings, D.messungen]) for (const r of arr) if (r && !r.geloescht && r.datum) datums.push(r.datum);
  const fruehest = calc.addTage(heute, -90);
  const erster = datums.length ? datums.reduce((a, b) => (a < b ? a : b)) : heute;
  const von = erster < fruehest ? fruehest : (erster > heute ? heute : erster);
  const tageAlle = st.baueTage(roh, st.datenListe(von, heute), heute);
  tageAlle.forEach((t) => { t.saetze = saetzeTag.get(t.datum) || 0; });
  let tageKur = [];
  const ks = D.profil.kur_start;
  if (ks) {
    const bis = st.zeitraum(D.profil, heute, 'kur').bis;
    const ende = bis < heute ? bis : heute;
    tageKur = tageAlle.filter((t) => t.datum >= ks && t.datum <= ende);
  }
  return { tageKur, tageAlle, heute };
}

function analyseKnopf() {
  return h('button', { type: 'button', class: 'an-start', onclick: () => oeffneAnalyse(analyseTage()) },
    h('span', { class: 'an-start-ico', html: icon('vollbild', 24) }),
    h('span', { class: 'an-start-text' }, h('strong', null, 'Analyse im Vollbild'), h('span', { class: 'muted' }, 'Werte vergleichen und Zusammenhänge entdecken')),
    h('span', { class: 'an-start-pfeil', html: icon('right', 20) }));
}

function koerper() {
  const { trendAll, zr, alleMess } = CTX;
  const t = T();
  const imZeitraum = trendAll.filter((p) => p.datum >= zr.von && p.datum <= zr.bis);
  const um = umfangBloecke();
  if (!imZeitraum.length && !um) return null;
  const bloecke = [];
  let kz = null, satz = null;
  if (imZeitraum.length) {
    const trendMap = new Map(trendAll.map((p) => [p.datum, p]));
    const vor = [...trendAll].reverse().find((p) => p.datum <= zr.von) || imZeitraum[0];
    const jetzt = imZeitraum[imZeitraum.length - 1];
    const aenderung = jetzt.trend - vor.trend;
    const tempo = st.tempoProWoche(trendAll);
    // Nur der Abschnitt mit Messwerten (X) und eng um die Werte (Y), damit Details erkennbar sind
    const ausschnitt = (map) => { const f = st.datenFenster(t.map((x) => map.get(x.datum)?.wert ?? null)); return f ? t.slice(...f) : t; };
    const achse = (tage) => { const d = tage.map((x) => x.datum); return { datums: d, labels: xLabels(d) }; };
    const tg = ausschnitt(trendMap);
    const g = st.engeGrenzen(imZeitraum.flatMap((p) => [p.wert, p.trend]), 1.5);
    const cG = mkChart({
      ...achse(tg), hoehe: 190,
      y: { ...g, fmt: (v) => zf1(v) },
      ebenen: [
        { art: 'linie', werte: tg.map((x) => trendMap.get(x.datum)?.wert ?? null), farbe: 'var(--accent)', ohneLinie: true, punkte: 'blass' },
        { art: 'linie', werte: tg.map((x) => trendMap.get(x.datum)?.trend ?? null), farbe: 'var(--accent)', breite: 2.5, verbinde: true, punkte: 'keine' },
      ],
      marker: { werte: tg.map((x) => trendMap.get(x.datum)?.trend ?? null), farbe: 'var(--accent)' },
      tafel: (i) => {
        const p = trendMap.get(tg[i].datum);
        return { titel: dkw(tg[i].datum), text: p ? `${zf1(p.wert)} kg · Trend ${zf1(p.trend)} kg` : 'keine Messung' };
      },
      aria: `Gewicht: Trend ${zf1(jetzt.trend)} kg, ${vz(aenderung, zf1)} kg seit Beginn des Zeitraums`,
      tabelle: tabelle(['Gewicht kg', 'Trend kg'], (x) => [trendMap.get(x.datum) ? zf1(trendMap.get(x.datum).wert) : null, trendMap.get(x.datum) ? zf1(trendMap.get(x.datum).trend) : null]),
    });
    bloecke.push(cG, legende([['var(--accent)', 'Trend'], ['var(--accent)', 'Einzelmessung (blass)']]));
    const kfaAll = st.ewma(alleMess.kfa.map((m) => ({ datum: m.datum, wert: m.kfa })), 0.3);
    const kfaMap = new Map(kfaAll.map((p) => [p.datum, p]));
    const kfaIn = kfaAll.filter((p) => p.datum >= zr.von && p.datum <= zr.bis);
    if (kfaIn.length) {
      const tk = ausschnitt(kfaMap);
      bloecke.push(h('h3', { class: 'chart-titel' }, 'Körperfett (%)'), mkChart({
        ...achse(tk),
        y: { ...st.engeGrenzen(kfaIn.flatMap((p) => [p.wert, p.trend]), 1.5), fmt: (v) => zf1(v) },
        ebenen: [
          { art: 'linie', werte: tk.map((x) => kfaMap.get(x.datum)?.wert ?? null), farbe: 'var(--orange)', ohneLinie: true, punkte: 'blass' },
          { art: 'linie', werte: tk.map((x) => kfaMap.get(x.datum)?.trend ?? null), farbe: 'var(--orange)', breite: 2, verbinde: true, punkte: 'keine' },
        ],
        marker: { werte: tk.map((x) => kfaMap.get(x.datum)?.trend ?? null), farbe: 'var(--orange)' }, hoehe: 170,
        tafel: (i) => { const p = kfaMap.get(tk[i].datum); return { titel: dkw(tk[i].datum), text: p ? `${zf1(p.wert)} % · Trend ${zf1(p.trend)} %` : 'keine Messung' }; },
        aria: `Körperfett: Trend ${zf1(kfaIn[kfaIn.length - 1].trend)} Prozent`,
        tabelle: tabelle(['KFA %'], (x) => [kfaMap.get(x.datum) ? zf1(kfaMap.get(x.datum).wert) : null]),
      }));
    }
    satz = imZeitraum.length < 4 ? 'Trend wird ab 4 Messungen aussagekräftig.'
      : `Trend ${vz(aenderung, zf1)} kg ${zr.modus === 'kur' ? 'seit Kurstart' : 'in 7 Tagen'}.`;
    kz = [[`${zf1(jetzt.trend)} kg`, 'Trend jetzt'], [`${vz(aenderung, zf1)} kg`, zr.modus === 'kur' ? 'seit Kurstart' : 'in 7 Tagen'], [tempo == null ? '–' : `${vz(tempo, (x) => zf1(x))} kg`, 'pro Woche']];
  }
  if (um) bloecke.push(...um.filter(Boolean));
  return karte('Körper', kz, bloecke, satz);
}

// ---------------------------------------------------------------- Erholung
function erholung() {
  const t = T();
  if (!t.some((x) => x.schlaf != null || x.hrv != null || x.ruhepuls != null)) {
    return null;
  }
  const maxS = Math.max(480, ...t.map((x) => x.schlaf || 0));
  const topS = Math.ceil(maxS / 120) * 120;
  const cS = mkChart({
    y: { min: 0, max: topS, ticks: Array.from({ length: topS / 120 + 1 }, (_, i) => i * 120), fmt: (v) => `${v / 60} h` },
    ebenen: [
      { art: 'stapel', stapel: t.map((x) => (x.schlaf == null ? null : (x.tief != null || x.rem != null) ? [x.tief || 0, x.rem || 0, Math.max(0, x.schlaf - (x.tief || 0) - (x.rem || 0))] : [x.schlaf])), farben: ['var(--violett)', 'var(--blau)', 'var(--grau)'] },
      { art: 'hlinie', wert: 420, farbe: 'var(--text)' },
    ],
    strip: t.map((x) => (x.readiness.ampel && x.readiness.ampel !== 'kalibrierung' ? [{ gruen: 'var(--accent)', gelb: 'var(--orange)', rot: 'var(--rot)' }[x.readiness.ampel]] : [])),
    hoehe: 164,
    tafel: (i) => {
      const x = t[i];
      const det = x.tief != null || x.rem != null ? ` (tief ${stdText(x.tief)}, REM ${stdText(x.rem)})` : '';
      return { titel: dkw(x.datum), text: x.schlaf == null ? 'kein Schlaf erfasst' : `${stdText(x.schlaf)}${det}` };
    },
    aria: `Schlaf pro Nacht, Durchschnitt ${stdText(mittel(t.map((x) => x.schlaf)))}`,
    tabelle: tabelle(['Schlaf', 'HRV', 'Ruhepuls'], (x) => [x.schlaf == null ? null : stdText(x.schlaf), x.hrv == null ? null : zf(x.hrv), x.ruhepuls == null ? null : zf(x.ruhepuls)]),
  });
  const linie = (key, basisKey, farbe, titelText, einheit) => {
    const w = t.map((x) => x[key]);
    const lo = t.map((x) => (x[basisKey] ? x[basisKey].mittel - x[basisKey].sd : null));
    const hi = t.map((x) => (x[basisKey] ? x[basisKey].mittel + x[basisKey].sd : null));
    const alle = [...w, ...lo, ...hi].filter((v) => v != null);
    if (!w.some((v) => v != null)) return null;
    return [h('h3', { class: 'chart-titel' }, titelText), mkChart({
      y: { ...schoeneGrenzen(Math.min(...alle) - 1, Math.max(...alle) + 1, 3), fmt: zf }, hoehe: 130,
      ebenen: [{ art: 'band', lo, hi, farbe, deckkraft: 0.22 }, { art: 'linie', werte: w, farbe, breite: 2.5, punkte: 'voll' }],
      marker: { werte: w, farbe },
      tafel: (i) => {
        const x = t[i], b = x[basisKey];
        return { titel: dkw(x.datum), text: x[key] == null ? 'kein Wert' : `${zf(x[key])} ${einheit}${b ? ` · Schnitt ${zf(b.mittel)}` : ''}` };
      },
      aria: `${titelText}, Durchschnitt ${zf(mittel(w))} ${einheit}`,
    })];
  };
  const hrv = linie('hrv', 'hrvBasis', 'var(--blau)', 'HRV (ms) mit Schnittband', 'ms');
  const rp = linie('ruhepuls', 'ruheBasis', 'var(--orange)', 'Ruhepuls mit Schnittband', 'bpm');
  const vS = st.vergleich(CTX.alle, CTX.heute, (x) => x.schlaf), vH = st.vergleich(CTX.alle, CTX.heute, (x) => x.hrv), vR = st.vergleich(CTX.alle, CTX.heute, (x) => x.ruhepuls);
  const satz = vS.aktuell != null && vS.vorher != null
    ? `Letzte 7 Tage (${dk(calc.addTage(CTX.heute, -6))}–${dk(CTX.heute)}): Ø Schlaf ${stdText(vS.aktuell)}, davor ${stdText(vS.vorher)}${vH.aktuell != null && vH.vorher != null ? `. Ø HRV ${zf(vH.aktuell)} ms (davor ${zf(vH.vorher)})` : ''}${vR.aktuell != null && vR.vorher != null ? `, Ø Ruhepuls ${zf(vR.aktuell)} (davor ${zf(vR.vorher)})` : ''}.`
    : null;
  const sk = st.schlafKonsistenz(CTX.alle, CTX.heute);
  return karte('Erholung', [
    [stdText(mittel(t.map((x) => x.schlaf))), 'Ø Schlaf'], [zf(mittel(t.map((x) => x.hrv))), 'Ø HRV (ms)'], [zf(mittel(t.map((x) => x.ruhepuls))), 'Ø Ruhepuls'],
    ...(sk ? [[`± ${sk.sdMin} min`, 'Streuung']] : []),
  ], [h('h3', { class: 'chart-titel' }, 'Schlaf'), cS,
    legende([['var(--violett)', 'tief'], ['var(--blau)', 'REM'], ['var(--grau)', 'übrige'], ['var(--accent)', 'Ampel gut'], ['var(--orange)', 'gebremst'], ['var(--rot)', 'Erholung zuerst']]),
    ...(hrv || []), ...(rp || []),
    ...(sk ? [h('p', { class: 'muted klein-text' }, `Schlafdauer-Streuung der letzten ${sk.n} Nächte: ${sk.sdMin} min, ${sk.text} (unter 30 min = gleichmäßig). Bettzeiten liegen nicht vor, daher nur die Dauer.`)] : [])], satz);
}

// ---------------------------------------------------------------- Kraft
function kraftKarte() {
  const { kraft, hist, katalog, zr, heute } = CTX;
  if (!kraft.length) return null;
  const auswahl = kraft.slice(0, 8);
  if (!auswahl.some((k) => k.id === S.uebung)) S.uebung = auswahl[0].id;
  const k = kraft.find((x) => x.id === S.uebung);
  const t = T();
  const map = new Map(k.verlauf.map((p) => [p.datum, p]));
  const imZeit = k.verlauf.filter((p) => p.datum >= zr.von && p.datum <= zr.bis);
  const werte = t.map((x) => map.get(x.datum)?.e1rm ?? null);
  const inhalt = [];
  const chips = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Übung' }, auswahl.map((x) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(x.id === S.uebung), class: 'chip' + (x.id === S.uebung ? ' aktiv' : ''),
    onclick: () => { S.uebung = x.id; kk.replaceWith(kraftKarte()); },
  }, x.name)));
  inhalt.push(chips);
  if (imZeit.length) {
    const alle = imZeit.map((p) => p.e1rm);
    inhalt.push(mkChart({
      y: { ...schoeneGrenzen(Math.min(...alle) - 2, Math.max(...alle) + 2, 4), fmt: zf },
      ebenen: [{ art: 'linie', werte, farbe: 'var(--violett)', breite: 2.5, verbinde: true, punkte: 'voll', sterne: t.map((x) => !!map.get(x.datum)?.pr) }],
      marker: { werte, farbe: 'var(--violett)' },
      tafel: (i) => { const p = map.get(t[i].datum); return { titel: dkw(t[i].datum), text: p ? `e1RM ${zf1(p.e1rm)} kg${p.pr ? ' · Rekord' : ''}` : 'kein Training dieser Übung' }; },
      aria: `${k.name}: e1RM, bestes ${zf1(k.best)} kg`,
      tabelle: tabelle(['e1RM kg'], (x) => [map.get(x.datum) ? zf1(map.get(x.datum).e1rm) : null]),
    }), legende([['var(--violett)', 'e1RM (Epley)'], ['var(--gelb)', 'Rekord']]));
  } else inhalt.push(h('p', { class: 'leer' }, 'Im gewählten Zeitraum kein Training dieser Übung.'));

  const ws = st.wochenSaetze(hist, katalog, zr.bis < heute ? zr.bis : heute);
  if (ws.length) {
    const max = Math.max(1, ...ws.flatMap((w) => [w.aktuell, w.vorher]));
    inhalt.push(h('h3', { class: 'chart-titel' }, 'Sätze pro Muskelgruppe (7 Tage)'),
      h('div', { class: 'bal-liste' }, ws.map((w) => h('div', { class: 'bal-zeile' },
        h('span', { class: 'bal-name' }, KAT_NAMEN[w.kategorie] || w.kategorie),
        h('div', { class: 'bal-spur' },
          h('div', { class: 'bal-fuell', style: `width:${(w.aktuell / max) * 100}%;background:var(--violett)` }),
          h('div', { class: 'bal-fuell duenn', style: `width:${(w.vorher / max) * 100}%;background:var(--grau)` })),
        h('strong', { class: 'bal-zahl' }, String(w.aktuell)),
        h('span', { class: 'bal-vor muted' }, `(${w.vorher})`)))),
      legende([['var(--violett)', 'letzte 7 Tage'], ['var(--grau)', 'Woche davor']]));
  }
  const zuwachs = imZeit.length >= 2 ? imZeit[imZeit.length - 1].e1rm - imZeit[0].e1rm : null;
  const kk = karte('Kraft', [[`${zf1(k.best)} kg`, 'Bestes e1RM'], [zuwachs == null ? '–' : `${vz(zuwachs, zf1)} kg`, 'im Zeitraum'], [String(imZeit.length), 'Einheiten']], inhalt,
    zuwachs != null ? `${k.name}: e1RM ${zuwachs >= 0 ? 'plus' : 'minus'} ${zf1(Math.abs(zuwachs))} kg gegenüber der ersten Einheit im Zeitraum.` : null);
  return kk;
}

// ---------------------------------------------------------------- Tagesdetail
function sek(titel, ...inhalt) { return h('section', { class: 'd-sek' }, h('h3', null, titel), inhalt); }
const zeile = (label, wert) => h('div', { class: 'wert-zeile' }, h('span', { class: 'muted' }, label), h('strong', null, wert));

function pfeilText(ist, basis, einheit) {
  if (ist == null || !basis) return null;
  const d = ist - basis.mittel;
  return h('span', { class: 'muted d-basis' }, h('span', { html: icon(d >= 0 ? 'up' : 'down', 14) }), `${vz(Math.round(d * 10) / 10, zf1)} ${einheit} zum Schnitt`);
}

function detail(datum) {
  const t = CTX.tageMap.get(datum);
  const kt = calc.kurTag(CTX.zr.kurStart, datum, CTX.zr.kurTage);
  const titel = `${wt(datum)}, ${dk(datum)}${kt.status === 'laeuft' ? ` · Kurtag ${kt.tag} von ${kt.von}` : ''}`;
  const kopf = h('div', { class: 'd-kopf' },
    h('button', { type: 'button', class: 'icon-btn d-pfeil', 'aria-label': 'Vorheriger Tag', disabled: !erreichbar(calc.addTage(datum, -1)), onclick: () => gehe(-1), html: icon('left', 26) }),
    h('div', { class: 'd-titel' }, h('strong', null, titel),
      datum !== CTX.letzterTag ? h('button', { type: 'button', class: 'd-heute', onclick: () => waehle(CTX.letzterTag) }, CTX.letzterTag === CTX.heute ? 'Heute' : 'Letzter Tag') : null),
    h('button', { type: 'button', class: 'icon-btn d-pfeil', 'aria-label': 'Nächster Tag', disabled: !erreichbar(calc.addTage(datum, 1)), onclick: () => gehe(1), html: icon('right', 26) }));

  const ring = (anteil, farbe, wert, ziel, label) => h('div', { class: 'd-ring' },
    h('div', { class: 'd-ring-bild', html: ringSvg(anteil, farbe) }),
    h('strong', null, wert), h('span', { class: 'muted' }, ziel ? `/ ${ziel}` : label), ziel ? h('span', { class: 'muted d-ring-label' }, label) : null);
  const ringe = h('div', { class: 'd-ringe' },
    ring(t.anteil.kcal, FARBEN.kcal, t.kcal == null ? '–' : zf(t.kcal), t.kcalZiel ? zf(t.kcalZiel) : null, 'kcal'),
    ring(t.anteil.protein, FARBEN.protein, t.protein == null ? '–' : `${zf(t.protein)} g`, t.proteinZiel ? zf(t.proteinZiel) : null, 'Protein'),
    ring(t.anteil.schritte, FARBEN.schritte, t.schritte == null ? '–' : zf(t.schritte), t.schritteZiel ? zf(t.schritteZiel) : null, 'Schritte'),
    ring(t.anteil.training, FARBEN.training, t.trainingMin == null ? '–' : `${zf(t.trainingMin)}`, String(st.ZIEL_TRAINING_MIN), 'min Training'));
  const amp = t.readiness.ampel;
  const ampFarbe = { gruen: 'var(--accent)', gelb: 'var(--orange)', rot: 'var(--rot)' }[amp] || 'var(--grau)';
  const ampWort = { gruen: 'Gut erholt', gelb: 'Etwas gebremst', rot: 'Erholung zuerst', kalibrierung: 'Sammle Daten' }[amp];
  const ampZeile = ampWort ? h('p', { class: 'd-ampel' }, h('span', { class: 'ampel-punkt', style: `background:${ampFarbe}`, 'aria-hidden': 'true' }), ` ${ampWort}`) : null;

  const teile = [kopf, ringe, ampZeile];
  if (t.zukunft) { teile.push(h('p', { class: 'leer' }, 'Dieser Tag liegt noch vor dir.')); return h('div', { class: 'detail' }, teile); }

  // Mahlzeiten
  const mz = [...t.mahlzeiten].sort((a, b) => String(a.zeit || '').localeCompare(String(b.zeit || '')));
  const kcalMakro = (t.protein || 0) * 4 + (t.kh || 0) * 4 + (t.fett || 0) * 9;
  teile.push(sek('Mahlzeiten', mz.length ? [
    h('ul', { class: 'd-liste' }, mz.map((m) => h('li', null, h('span', { class: 'muted' }, m.zeit ? m.zeit.slice(0, 5) : ''), h('span', { class: 'd-text' }, m.beschreibung || m.typ || 'Mahlzeit'),
      h('span', { class: 'muted d-wert' }, `${m.kcal != null ? zf(calc.zahl(m.kcal)) + ' kcal' : ''}${m.protein != null ? ` · ${zf(calc.zahl(m.protein))} g P` : ''}`)))),
    zeile('Summe', `${zf(t.kcal)} kcal${t.kcalZiel ? ` von ${zf(t.kcalZiel)}` : ''}`),
    kcalMakro > 0 ? h('div', { class: 'makro-balken', role: 'img', 'aria-label': `Protein ${zf(t.protein)} g, Kohlenhydrate ${zf(t.kh)} g, Fett ${zf(t.fett)} g` },
      h('span', { style: `flex:${(t.protein || 0) * 4};background:var(--accent)` }), h('span', { style: `flex:${(t.kh || 0) * 4};background:var(--blau)` }), h('span', { style: `flex:${(t.fett || 0) * 9};background:var(--grau)` })) : null,
    kcalMakro > 0 ? h('p', { class: 'muted klein-text' }, `Protein ${zf(t.protein)} g · Kohlenhydrate ${zf(t.kh)} g · Fett ${zf(t.fett)} g`) : null,
  ] : h('p', { class: 'muted' }, '–')));

  // Bewegung
  const kr = st.kraftTag(CTX.hist, CTX.katalog, CTX.kraft, datum);
  teile.push(sek('Bewegung',
    zeile('Schritte', t.schritte == null ? '–' : zf(t.schritte)),
    t.distanz != null ? zeile('Distanz', `${zf1(t.distanz)} km`) : null,
    t.aktiveKcal != null ? zeile('Aktive kcal', zf(t.aktiveKcal)) : null,
    t.trainings.length ? h('ul', { class: 'd-liste' }, t.trainings.map((tr) => h('li', null, h('span', { class: 'd-punkt', style: `background:${ART_FARBE(tr.art)}` }), h('span', { class: 'd-text' }, tr.titel || tr.art || 'Training'), h('span', { class: 'muted d-wert' }, calc.trainingNichtBeendet(tr) ? 'nicht beendet' : calc.trainingMinuten(tr) ? `${calc.trainingMinuten(tr)} min` : ''),
      (() => { const fb = st.feedbackText(st.extraObj(tr)?.feedback); return fb ? h('span', { class: 'muted d-fb' }, fb) : null; })()))) : null,
    kr.length ? h('ul', { class: 'd-liste' }, kr.map((u) => h('li', null, u.pr ? h('span', { html: sternSvg(16) }) : h('span', { class: 'd-punkt', style: 'background:var(--violett)' }),
      h('span', { class: 'd-text' }, u.name), h('span', { class: 'muted d-wert' }, `${u.saetze} Sätze, bester ${zf1(u.bester.gewicht)} kg x ${u.bester.wdh}`)))) : null));

  // Körper
  const trendBis = [...CTX.trendAll].reverse().find((p) => p.datum <= datum);
  const umTag = CTX.umfangMap.get(datum);
  teile.push(sek('Körper', t.messung ? [
    zeile('Gewicht', `${zf1(t.messung.gewicht)} kg`),
    t.kfa != null ? zeile('Körperfett', `${zf1(t.kfa)} %`) : null,
    zeile('Bedingung', { nuechtern: 'Nüchtern', nach_sauna: 'Nach Sauna', nach_sport: 'Nach Sport', sonstiges: 'Sonstiges' }[t.messung.bedingung] || '–'),
  ] : (umTag ? null : h('p', { class: 'muted' }, 'Keine Messung an diesem Tag')),
  umTag ? st.UMFANG_KEYS.filter((k) => umTag[k] != null).map((k) => zeile(`Umfang ${st.UMFANG_NAMEN[k]}`, `${zf1(umTag[k])} cm`)) : null,
  trendBis ? zeile('Trend', `${zf1(trendBis.trend)} kg`) : null));

  // Erholung
  teile.push(sek('Erholung',
    zeile('Schlaf', t.schlaf == null ? '–' : `${stdText(t.schlaf)}${t.tief != null || t.rem != null ? ` (tief ${stdText(t.tief)}, REM ${stdText(t.rem)})` : ''}`),
    h('div', { class: 'wert-zeile' }, h('span', { class: 'muted' }, 'HRV'), h('span', null, pfeilText(t.hrv, t.hrvBasis, 'ms'), h('strong', null, t.hrv == null ? '–' : `${zf(t.hrv)} ms`))),
    h('div', { class: 'wert-zeile' }, h('span', { class: 'muted' }, 'Ruhepuls'), h('span', null, pfeilText(t.ruhepuls, t.ruheBasis, 'bpm'), h('strong', null, t.ruhepuls == null ? '–' : `${zf(t.ruhepuls)} bpm`))),
    t.atem != null ? zeile('Atemfrequenz', `${zf1(t.atem)} / min`) : null));

  // Termine, Checkliste
  teile.push(sek('Termine und Checkliste',
    t.termine.length ? h('ul', { class: 'd-liste' }, [...t.termine].sort((a, b) => String(a.start || '').localeCompare(String(b.start || ''))).map((x) => h('li', null,
      h('span', { class: 'muted' }, x.start ? x.start.slice(0, 5) : ''), h('span', { class: 'd-text' }, gym.anzeigeTitel(x, CTX.D.kz) || 'Termin', videoBlock(x)), h('span', { class: 'muted d-wert' }, x.ort || '')))) : h('p', { class: 'muted' }, 'Keine Termine'),
    zeile('Checkliste', t.checks ? `${t.checks} Punkte erledigt` : '–')));

  // Notiz, Stimmung
  const mk = st.muskelkaterText(t.muskelkater);
  if (t.notiz || t.stimmung != null || t.energie != null || t.hunger != null || mk) {
    teile.push(sek('Befinden',
      t.stimmung != null ? zeile('Stimmung', `${t.stimmung} von 5`) : null, t.energie != null ? zeile('Energie', `${t.energie} von 5`) : null,
      t.hunger != null ? zeile('Hunger', `${t.hunger} von 5`) : null, mk ? zeile('Muskelkater', mk) : null, t.notiz ? h('p', { class: 'd-notiz' }, t.notiz) : null));
  }
  const el = h('div', { class: 'detail' }, teile);

  // Wischen links/rechts wechselt den Tag
  let sx = null, sy = null;
  el.addEventListener('touchstart', (e) => { const p = e.touches[0]; sx = p.clientX; sy = p.clientY; }, { passive: true });
  el.addEventListener('touchend', (e) => {
    if (sx == null) return;
    const p = e.changedTouches[0], dx = p.clientX - sx, dy = p.clientY - sy;
    sx = null;
    if (Math.abs(dx) > 60 && Math.abs(dy) < 45) gehe(dx < 0 ? 1 : -1);
  }, { passive: true });
  return el;
}

// ---------------------------------------------------------------- Weitere Themen (per Chip umschaltbar)
function weitereThemen() {
  const t = T();
  const THEMEN = [
    ['ernaehrung', 'Ernährung', () => t.some((x) => x.kcal != null), ernaehrung],
    ['bewegung', 'Bewegung', () => t.some((x) => x.schritte != null || x.aktiveKcal != null || (x.trainingMin || 0) > 0 || x.trainings.length), bewegung],
    ['erholung', 'Erholung', () => t.some((x) => x.schlaf != null || x.hrv != null || x.ruhepuls != null), erholung],
  ].filter((x) => x[2]());
  if (!THEMEN.length) return null;
  if (S.thema && !THEMEN.some((x) => x[0] === S.thema)) S.thema = null;
  const box = h('section', { class: 'v-weitere' });
  const zeichne = () => {
    const chips = h('div', { class: 'chips', role: 'group', 'aria-label': 'Weitere Themen' }, THEMEN.map(([k, text]) => h('button', {
      type: 'button', class: 'chip' + (S.thema === k ? ' aktiv' : ''), 'aria-pressed': String(S.thema === k),
      onclick: () => {
        S.thema = S.thema === k ? null : k;
        zeichne();
        requestAnimationFrame(() => { charts = charts.filter((c) => c.el.isConnected); charts.forEach((c) => c.setSel(S.gewaehlt)); });
      },
    }, text)));
    const gewaehlt = THEMEN.find((x) => x[0] === S.thema);
    box.replaceChildren(...[h('h2', { class: 'klein-titel' }, 'Weitere Themen'), chips, gewaehlt ? gewaehlt[3]() : null].filter(Boolean));
  };
  zeichne();
  return box;
}

// ---------------------------------------------------------------- Render
export async function render(el) {
  const D = await lade();
  const heute = calc.isoDatum();
  const hatKur = !!D.profil.kur_start;
  if (!hatKur) S.modus = '7';
  const zr = st.zeitraum(D.profil, heute, S.modus === 'gesamt' ? 'kur' : S.modus);
  // „Ganze Kur“ immer am Kur-Zeitraum prüfen, sonst verschwindet der Knopf in der 7-Tage-Ansicht
  const gesamtOk = hatKur && st.gesamtAchseMoeglich(S.modus === '7' ? st.zeitraum(D.profil, heute, 'kur') : zr, heute);
  if (S.modus === 'gesamt' && !gesamtOk) S.modus = 'kur';
  const ax = st.achsenTage(zr, heute, S.modus === 'gesamt');
  const alleDaten = st.datenListe(calc.addTage(zr.von, -14), zr.bis);
  const messProTag = messungenProTag(D.messungen);
  const roh = {
    profil: D.profil, tageswerte: D.tageswerte, mahlzeiten: D.mahlzeiten, trainings: D.trainings, termine: D.termine, checks: D.checks,
    messungen: messProTag, messungenKfa: messungenProTag(D.messungen.filter((m) => m.kfa != null)),
  };
  const alle = st.baueTage(roh, alleDaten, heute);
  const saetzeTag = st.saetzeProTag(D.hist, D.katalog);
  alle.forEach((t) => { t.saetze = saetzeTag.get(t.datum) || 0; });
  const tageMap = new Map(alle.map((t) => [t.datum, t]));
  const tage = ax.map((d) => tageMap.get(d));
  const umReihe = st.umfangReihe(D.messungen);
  const trendAll = st.ewma(messProTag.filter((m) => m.datum <= zr.bis).map((m) => ({ datum: m.datum, wert: m.gewicht })), 0.25);
  const kraft = st.kraftReihen(D.hist, D.katalog);
  const kurtag = calc.kurTag(zr.kurStart, heute, zr.kurTage);
  const ms = st.meilensteine({ tage: alle, trend: trendAll, hist: D.hist, kurStart: zr.modus === 'kur' ? zr.kurStart : null, kurTage: zr.kurTage, heute });
  const letzterTag = zr.bis < heute ? zr.bis : heute;
  CTX = {
    D, heute, zr, alle, tage, tageMap, trendAll, kraft, hist: D.hist, katalog: D.katalog, kurtag, ms, msTage: st.meilensteinTage(ms),
    letzterTag, alleMess: { kfa: messungenProTag(D.messungen.filter((m) => m.kfa != null)) },
    ax, umfang: st.umfangKennzahlen(umReihe), umfangMap: new Map(umReihe.map((e) => [e.datum, e])),
    fenster: null, roh, saetzeTag,
  };
  const bisAnzeige = zr.bis < heute ? zr.bis : heute;
  CTX.fenster = zr.modus === 'kur'
    ? (S.modus === 'gesamt' ? `Ganze Kur: ${dk(zr.von)}–${dk(zr.bis)}` : `Kur bisher: ${dk(zr.von)}–${dk(bisAnzeige < zr.von ? zr.von : bisAnzeige)}`)
    : `Letzte 7 Tage: ${dk(zr.von)}–${dk(zr.bis)}`;
  if (zr.von > letzterTag) CTX.letzterTag = zr.von;
  if (S.gewaehlt && !erreichbar(S.gewaehlt)) S.gewaehlt = null;
  if (breit() && !S.gewaehlt) S.gewaehlt = CTX.letzterTag;
  charts = [];

  const segment = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': 'Zeitraum' }, [['kur', 'Kur'], ['7', '7 Tage'], ...(gesamtOk ? [['gesamt', 'Ganze Kur']] : [])].map(([k, text]) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(S.modus === k), class: 'seg-btn' + (S.modus === k ? ' aktiv' : ''), disabled: k === 'kur' && !hatKur,
    onclick: () => { if (S.modus === k) return; S.modus = k; S.gewaehlt = null; window.dispatchEvent(new HashChangeEvent('hashchange')); },
  }, text)));

  panel = breit() ? h('section', { class: 'karte v-karte detail-panel', 'aria-label': 'Tagesdetail' }) : null;
  const links = h('div', { class: 'spalte v-links' }, kalenderKarte(), highlights(), panel);
  const rechts = h('div', { class: 'spalte v-rechts' }, analyseKnopf(), koerper(), kraftKarte(), weitereThemen());
  el.append(h('div', { class: 'seite verlauf' },
    h('div', { class: 'v-kopf' }, h('h1', { class: 'titel' }, 'Verlauf'), segment),
    hatKur ? null : h('p', { class: 'muted' }, 'Kurstart ist im Profil nicht gesetzt, daher nur die letzten 7 Tage.'),
    h('div', { class: 'v-raster' }, links, rechts)));
  if (panel) zeigePanel();
  requestAnimationFrame(() => { charts.forEach((c) => c.setSel(S.gewaehlt)); });
}

// Pfeiltasten (iPad mit Tastatur) wechseln den Tag
document.addEventListener('keydown', (e) => {
  if (!CTX || !location.hash.startsWith('#/verlauf') || !S.gewaehlt) return;
  if (/input|textarea|select/i.test(document.activeElement?.tagName || '')) return;
  if (e.key === 'ArrowLeft') { gehe(-1); e.preventDefault(); } else if (e.key === 'ArrowRight') { gehe(1); e.preventDefault(); }
});
