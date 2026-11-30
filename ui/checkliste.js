// Checkliste als Vollbild: große Tipp-Flächen, abhaken, fertig
import * as db from '../db.js';
import * as calc from '../calc.js';
import { icon } from './icons.js';
import { h, zf } from './util.js';
import { ladeTag, punkteFuerSlot } from './daten.js';
import { wiegenSheet, kurlogSheet, tagesstartKopieren } from './sheet.js';

const AKTIONEN = {
  get tagesstart() { return [calc.kontextName() + ' kopieren', 'copy', () => tagesstartKopieren()]; },
  werte_eintragen: ['Wiegen eintragen', 'scale', () => wiegenSheet()],
  kurlog_import: ['KURLOG einfügen', 'upload', () => kurlogSheet()],
};

async function umschalten(d, slot, punkt, erledigt) {
  const key = `${d.datum}|${punkt.id}`;
  if (erledigt) await db.remove('checklisten_status', key);
  else await db.put('checklisten_status', { datum: d.datum, punkt_id: punkt.id, slot, erledigt_at: new Date().toISOString() });
}

/** Eine Textzeile statt Karte: "672 kcal übrig, 93/184 g Protein" */
function standZeile(d) {
  const teile = [];
  const z = d.ziele.kcal;
  if (z != null) { const rest = Math.round(z - d.summe.kcal); teile.push(rest >= 0 ? `${zf(rest)} kcal übrig` : `${zf(-rest)} kcal drüber`); }
  else teile.push(`${zf(d.summe.kcal)} kcal`);
  const pz = d.ziele.makros?.protein;
  teile.push(pz ? `${zf(d.summe.protein)}/${zf(pz)} g Protein` : `${zf(d.summe.protein)} g Protein`);
  return teile.join(', ');
}

export async function render(el, params = {}) {
  const d = await ladeTag();
  const slot = calc.istSlot(params.slot) ? params.slot : calc.slotNachUhrzeit(new Date());
  const [punkte, status] = await Promise.all([punkteFuerSlot(slot, d), db.byDatum('checklisten_status', d.datum)]);
  const erledigtSet = new Set(status.map((s) => s.punkt_id));
  // Reihenfolge fix: Abhaken verschiebt nichts, Erledigtes wird nur abgedunkelt
  const fertigAnz = punkte.filter((p) => erledigtSet.has(p.id)).length;
  const alleFertig = punkte.length > 0 && fertigAnz === punkte.length;

  const kachel = (p) => {
    const erl = erledigtSet.has(p.id);
    const akt = !erl && AKTIONEN[p.id];
    return h('li', { class: 'punkt' + (erl ? ' erledigt' : '') + (p.termin ? ' termin' : '') },
      h('button', {
        type: 'button', class: 'punkt-haupt', role: 'checkbox', 'aria-checked': String(erl),
        onclick: () => umschalten(d, slot, p, erl),
      },
      h('span', { class: 'haken', html: erl ? icon('check', 22) : '' }),
      h('span', { class: 'punkt-text' }, p.text)),
      akt ? h('button', { type: 'button', class: 'btn klein punkt-aktion', onclick: akt[2] },
        h('span', { html: icon(akt[1], 18) }), ' ', akt[0]) : null);
  };

  const slotStarts = Object.keys(calc.SLOT_NAMEN);
  el.append(h('div', { class: 'seite checkseite' },
    h('div', { class: 'check-kopf' },
      h('h1', { class: 'titel gross' }, calc.SLOT_NAMEN[slot]),
      h('div', { class: 'fortschritt', 'aria-label': 'Fortschritt' }, `${fertigAnz}/${punkte.length}`)),
    h('div', { class: 'chips scroll', role: 'tablist', 'aria-label': 'Tageszeit' },
      slotStarts.map((s) => h('a', {
        href: `#/checkliste/${s}`, role: 'tab', 'aria-selected': String(s === slot), class: 'chip' + (s === slot ? ' aktiv' : ''),
      }, calc.SLOT_NAMEN[s]))),
    punkte.length ? h('ul', { class: 'punkte' }, punkte.map(kachel))
      : h('p', { class: 'leer' }, 'Für diese Tageszeit gibt es gerade keine Punkte.'),
    alleFertig ? h('div', { class: 'fertig-box' },
      h('span', { class: 'fertig-haken', html: icon('check', 26) }),
      h('div', null, h('strong', null, 'Fertig'), h('p', { class: 'muted' }, 'Alles erledigt für diese Tageszeit.')),
      h('a', { href: '#/heute', class: 'btn primaer' }, 'Zur Übersicht')) : null,
    h('p', { class: 'muted tagesstand-zeile' }, standZeile(d)),
  ));
}
