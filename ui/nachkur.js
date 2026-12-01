// Heute: einklappbare Karte "Nach der Kur" (ab Kurtag 17): Heimplan, Alltagsanker, Erhaltung, KURABSCHLUSS kopieren
import * as calc from '../calc.js';
import * as gym from '../gym.js';
import * as db from '../db.js';
import { icon } from './icons.js';
import { ki } from '../plattform.js';
import { h, toast, kopiere, fehlerText } from './util.js';
import { baueKurabschluss } from './daten.js';
import { nachKurSichtbar, ANKER, proteinHeim, heimplanListe, WOCHEN_VORSCHLAG, erhaltungText } from '../nachkur.js';

/** d = ladeTag()-Ergebnis; null, solange die Karte noch nicht sichtbar ist */
export async function nachKurKarte(d) {
  if (!nachKurSichtbar(d.profil?.kur_start, d.datum, d.profil?.kur_tage || 21)) return null;
  let heim = [];
  try {
    const [k, u] = await Promise.all([gym.ladeKatalog(), gym.ladeUebungen(db)]);
    heim = heimplanListe(k.heimplan || {}, u.map);
  } catch { heim = []; }
  const gewicht = d.messung?.gewicht ?? null;
  const protein = proteinHeim(gewicht);
  const kopieren = async () => {
    try { toast((await kopiere(await baueKurabschluss(d.datum))) ? `KURABSCHLUSS kopiert – im ${ki()}-${ki() === 'Claude' ? 'Projekt' : 'Chat'} einfügen` : 'Kopieren nicht möglich'); }
    catch (e) { toast('Kopieren fehlgeschlagen: ' + fehlerText(e)); }
  };
  return h('details', { class: 'karte einst einst-details nachkur' },
    h('summary', null, h('span', { class: 'klein-titel' }, 'Nach der Kur'), h('span', { class: 'sum-pfeil', html: icon('down', 20) })),
    h('div', { class: 'einst-body' },
      h('h3', { class: 'chart-titel' }, 'Heimplan'),
      h('p', { class: 'muted klein-text' }, WOCHEN_VORSCHLAG),
      ...heim.map((v) => h('div', { class: 'nk-plan' }, h('strong', null, v.name), h('ul', { class: 'nk-liste' }, v.zeilen.map((z) => h('li', null, z))))),
      h('h3', { class: 'chart-titel' }, 'Fünf Anker für den Alltag'),
      h('ul', { class: 'nk-anker' }, ANKER.map((a, i) => h('li', null, h('span', { html: icon('check', 18) }), i === 0 && protein ? `${a} (etwa ${protein} g)` : a))),
      h('h3', { class: 'chart-titel' }, 'Essen'),
      h('p', { class: 'muted klein-text' }, erhaltungText(d.ziele?.umsatz?.wert, d.ziele?.kcal)),
      h('button', { type: 'button', class: 'btn', onclick: kopieren }, h('span', { html: icon('copy', 22) }), ' KURABSCHLUSS kopieren')));
}
