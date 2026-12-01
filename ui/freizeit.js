// Screen "Freizeit": Freie Zeit, Veranstaltungen (Zeitleiste), Orte, AuszeitCard (Daten: data/freizeit.json)
// Reine Logik steht in ../freizeit-logik.js (getestet).
import * as db from '../db.js';
import { icon } from './icons.js';
import { h, toast } from './util.js';
import { sheet, feld } from './sheet.js';
import * as L from '../freizeit-logik.js';
import { nutzeGoogleMaps } from '../plattform.js';

export const keinAutoRender = true;
export const EVENT_ENDE = '2026-12-16';
export const { datumKurz, sicherUrl } = L;

let cache = null;
/** Lädt data/freizeit.json; null, wenn nicht vorhanden/ungültig */
export async function ladeFreizeit() {
  if (cache) return cache;
  try {
    const r = await fetch('./data/freizeit.json', { cache: 'no-cache' });
    if (!r.ok) return null;
    const j = await r.json();
    if (!j || typeof j !== 'object') return null;
    j.orte = Array.isArray(j.orte) ? j.orte : [];
    j.events = Array.isArray(j.events) ? j.events : [];
    j.empfehlungen = Array.isArray(j.empfehlungen) ? j.empfehlungen : [];
    cache = j;
    return j;
  } catch { return null; }
}

/** Ruhetag: kein Termin der Kategorie 'training' an diesem Datum */
export async function istRuhetag(datum) {
  let t = [];
  try { t = await db.byDatum('termine', datum); } catch { t = []; }
  return !t.some((x) => x.kategorie === 'training');
}

/** Für die Heute-Karte (Signatur unverändert): { titel, text } oder null */
export async function tipp() {
  const d = await ladeFreizeit();
  if (!d) return null;
  const jetzt = new Date();
  let termine = [];
  try { termine = await db.byDatum('termine', L.iso(jetzt)); } catch { termine = []; }
  return L.tippFuerHeute(d, jetzt, termine);
}
export { tippFuerHeute } from '../freizeit-logik.js';

// ---------------------------------------------------------------- Zustand (Merkliste, Wetter)
const LS_WETTER = 'kc-fz-wetter', LS_MERK = 'kc-fz-merk';
const lsLesen = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const lsSchreiben = (k, v) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* ignorieren */ } };

function wetterLesen() { const w = lsLesen(LS_WETTER); return w === 'sonne' || w === 'regen' ? w : null; }

async function merkLesen() {
  try {
    const p = await db.get('profil', 'me');
    const m = p?.einstellungen?.freizeit?.merkliste;
    if (Array.isArray(m)) return m;
    if (p) return [];
  } catch { /* lokal weiter */ }
  try { const l = JSON.parse(lsLesen(LS_MERK) || '[]'); return Array.isArray(l) ? l : []; } catch { return []; }
}

async function merkSchreiben(liste) {
  lsSchreiben(LS_MERK, JSON.stringify(liste));
  try {
    const p = await db.get('profil', 'me');
    if (!p) return; // ohne Profil nur lokal (kein halbes Profil anlegen)
    const e = p.einstellungen || {};
    await db.put('profil', { ...p, einstellungen: { ...e, freizeit: { ...(e.freizeit || {}), merkliste: liste } } });
  } catch { /* lokal gespeichert */ }
}

// ---------------------------------------------------------------- Bausteine
function link(url, text, extra = {}) {
  const u = L.sicherUrl(url);
  return u ? h('a', { href: u, class: 'fz-link', rel: 'noopener', target: '_blank', ...extra }, text) : null;
}
function zeile(label, wert) {
  return wert ? h('p', { class: 'fz-zeile' }, h('strong', null, `${label}: `), String(wert)) : null;
}
const kmText = (o) => { const k = L.kmZahl(o); return k == null ? '' : `${String(k).replace('.', ',')} km`; };

/** Fasst Recherche-Sätze aus mehreren Feldern zusammen: { texte: {feld: text}, hinweis } */
function bereinige(x, felder) {
  const texte = {}, hin = [];
  for (const f of felder) {
    const r = L.trenneHinweis(x[f]);
    texte[f] = r.text;
    if (r.hinweis) hin.push(r.hinweis);
  }
  return { texte, hinweis: hin };
}

function sterne(zustand, id) {
  const knopf = h('button', { type: 'button', class: 'fz-stern', 'aria-label': 'Merken', 'aria-pressed': 'false', html: icon('star', 24) });
  const setze = () => {
    const an = zustand.merk.includes(id);
    knopf.classList.toggle('an', an);
    knopf.setAttribute('aria-pressed', String(an));
    knopf.setAttribute('aria-label', an ? 'Von Merkliste entfernen' : 'Auf Merkliste setzen');
  };
  setze();
  knopf.addEventListener('click', async (ev) => {
    ev.stopPropagation();
    zustand.merk = zustand.merk.includes(id) ? zustand.merk.filter((x) => x !== id) : [...zustand.merk, id];
    document.querySelectorAll(`.fz-stern[data-id="${id}"]`).forEach((k) => {
      const an = zustand.merk.includes(id);
      k.classList.toggle('an', an); k.setAttribute('aria-pressed', String(an));
      k.setAttribute('aria-label', an ? 'Von Merkliste entfernen' : 'Auf Merkliste setzen');
    });
    await merkSchreiben(zustand.merk);
    if (zustand.beiMerk) zustand.beiMerk();
  });
  knopf.dataset.id = id;
  return knopf;
}

/** Kompakte, aufklappbare Zeile: kopf = Inhalt links, detail = Knoten (erst beim Aufklappen sichtbar) */
function eintrag(zustand, id, kopf, detail, klasse = '') {
  const pfeil = h('span', { class: 'fz-pfeil', html: icon('down', 20) });
  const knopf = h('button', { type: 'button', class: 'fz-reihe-kopf', 'aria-expanded': 'false' }, kopf, pfeil);
  detail.hidden = true;
  knopf.addEventListener('click', () => {
    const auf = detail.hidden;
    detail.hidden = !auf;
    knopf.setAttribute('aria-expanded', String(auf));
    knopf.classList.toggle('offen', auf);
  });
  return h('div', { class: `fz-eintrag ${klasse}`.trim() },
    h('div', { class: 'fz-reihe' }, knopf, id ? sterne(zustand, id) : null), detail);
}

function aktionen(zustand, x, planFn) {
  const telefon = L.telefonVon(x);
  return h('div', { class: 'fz-aktionen' },
    h('button', { type: 'button', class: 'btn klein', onclick: planFn }, h('span', { html: icon('plus', 18) }), ' In Plan eintragen'),
    link(L.kartenUrl(x, nutzeGoogleMaps()), 'In Karten öffnen'),
    link(x.url, 'Website'),
    telefon ? h('a', { href: L.telUrl(telefon), class: 'fz-link' }, `Anrufen ${telefon}`) : null,
    link(L.fahrplanUrl(x), 'Fahrplan'));
}

function hinweisBlock(liste) {
  const t = liste.filter(Boolean);
  return t.length ? h('p', { class: 'fz-hinweis' }, h('strong', null, 'Hinweis: '), t.join(' ')) : null;
}

// ---------------------------------------------------------------- In Plan eintragen (Sheet)
function planSheet(zustand, { titel, ort, ref, datum, start, ende, dauerMin }) {
  sheet('In Plan eintragen', (body, close) => {
    const heute = L.iso(new Date());
    const fenster = zustand.fenster.find((f) => f.datum === (datum || heute)) || zustand.fenster[0];
    const d0 = datum && datum >= heute ? datum : (fenster?.datum || heute);
    const f0 = zustand.fenster.find((f) => f.datum === d0);
    const s0 = start || f0?.von || '13:00';
    let e0 = ende;
    if (!e0) {
      const a = L.zuMin(s0), bis = f0 ? L.zuMin(f0.bis) : null;
      let b = a + (dauerMin || 120);
      if (bis != null && bis > a) b = Math.min(b, bis);
      e0 = L.minZu(Math.min(b, 23 * 60 + 45));
    }
    const iTitel = h('input', { type: 'text', value: titel, maxlength: '80' });
    const iDatum = h('input', { type: 'date', value: d0, min: heute });
    const iStart = h('input', { type: 'time', value: s0 });
    const iEnde = h('input', { type: 'time', value: e0 });
    const fehler = h('p', { class: 'fz-fehler', hidden: true });
    body.append(
      feld('Titel', iTitel), feld('Tag', iDatum),
      h('div', { class: 'btn-reihe' }, feld('Von', iStart), feld('Bis', iEnde)),
      fehler,
      h('div', { class: 'btn-reihe' },
        h('button', { type: 'button', class: 'btn', onclick: close }, 'Abbrechen'),
        h('button', {
          type: 'button', class: 'btn primaer', onclick: async () => {
            const t = iTitel.value.trim();
            const a = L.zuMin(iStart.value), b = L.zuMin(iEnde.value);
            const fehl = !t ? 'Bitte einen Titel angeben.' : !iDatum.value ? 'Bitte einen Tag wählen.'
              : a == null || b == null || b <= a ? 'Die Endzeit muss nach dem Start liegen.' : '';
            if (fehl) { fehler.textContent = fehl; fehler.hidden = false; return; }
            try {
              await db.put('termine', L.planTermin({ datum: iDatum.value, start: iStart.value, ende: iEnde.value, titel: t, ort, ref }));
            } catch { fehler.textContent = 'Konnte nicht gespeichert werden.'; fehler.hidden = false; return; }
            close();
            toast('Im Plan eingetragen');
            if (zustand.beiPlan) zustand.beiPlan();
          },
        }, 'Eintragen')));
  });
}

// ---------------------------------------------------------------- Freie Zeit
function freieZeitSektion(zustand, d) {
  const kopfZeile = h('div', { class: 'fz-kopfzeile' },
    h('h2', { class: 'klein-titel fz-h2' }, 'Freie Zeit'),
    h('div', { class: 'chips fz-wetter', role: 'group', 'aria-label': 'Wetter' },
      ['sonne', 'regen'].map((w) => h('button', {
        type: 'button', class: `chip${zustand.wetter === w ? ' aktiv' : ''}`, 'aria-pressed': String(zustand.wetter === w), 'data-w': w,
        onclick: () => {
          zustand.wetter = zustand.wetter === w ? null : w;
          lsSchreiben(LS_WETTER, zustand.wetter);
          zustand.beiWetter();
        },
      }, w === 'sonne' ? 'Sonne' : 'Regen'))));
  const heute = L.iso(zustand.jetzt);
  const karte = h('div', { class: 'karte fz-block' });
  const fenster = zustand.fenster.slice(0, 4);
  if (!fenster.length) karte.append(h('p', { class: 'leer' }, 'Keine freie Zeit von 2 Stunden oder mehr in den nächsten Tagen.'));
  for (const f of fenster) {
    const vor = L.vorschlaege(f, d.orte, { n: 2, wetter: zustand.wetter, merkliste: zustand.merk });
    karte.append(h('div', { class: 'fz-fenster' },
      h('strong', null, L.fensterText(f, heute)),
      vor.length ? h('div', { class: 'fz-vorschlaege' }, vor.map((o) => h('button', {
        type: 'button', class: 'chip', onclick: () => planSheet(zustand, { titel: o.name, ort: L.ortKurz(o.ort), ref: o.id, datum: f.datum, start: f.von, dauerMin: (Number(o.dauer_h) || 1) * 60 }),
      }, [o.name, kmText(o)].filter(Boolean).join(' · ')))) : null));
  }
  const tipps = L.empfehlungenPlan(d, zustand.jetzt, zustand.termineProTag, zustand.wetter).slice(0, 3);
  if (tipps.length) {
    karte.append(h('div', { class: 'fz-tipps' }, tipps.map(({ datum, empf }) => {
      const ortNamen = (empf.orte || []).map((id) => d.orte.find((o) => o.id === id)?.name).filter(Boolean);
      const det = h('div', { class: 'fz-detail' }, empf.text ? h('p', null, L.trenneHinweis(empf.text).text) : null,
        ortNamen.length ? h('p', { class: 'muted' }, ortNamen.join(', ')) : null,
        hinweisBlock([L.trenneHinweis(empf.text).hinweis]));
      return eintrag(zustand, null, h('span', { class: 'fz-reihe-text' },
        h('span', { class: 'muted fz-klein' }, L.tagLabel(datum, heute)), h('strong', null, empf.titel)), det);
    })));
  }
  return h('section', { class: 'spalte' }, kopfZeile, karte);
}

// ---------------------------------------------------------------- Veranstaltungen
function eventZeile(zustand, e) {
  const heute = L.iso(zustand.jetzt);
  const label = (e.von || '') > heute ? L.tagLabel(e.von, heute) : 'Heute';
  const hervor = label === 'Heute' || label === 'Morgen';
  const { texte, hinweis } = bereinige(e, ['uhrzeit', 'beschreibung', 'tage']);
  const bisText = e.bis && e.bis !== e.von ? `bis ${L.datumMini(e.bis).slice(3)}` : '';
  const kopf = h('span', { class: 'fz-ev' },
    h('span', { class: `fz-datum${hervor ? ' hervor' : ''}` }, label),
    h('span', { class: 'fz-reihe-text' },
      h('strong', null, e.name),
      h('span', { class: 'muted fz-klein' }, [L.ortKurz(e.ort), bisText, texte.uhrzeit].filter(Boolean).join(' · ')),
      L.unbestaetigt(e) ? h('span', { class: 'fz-badges' }, h('span', { class: 'badge' }, 'Termin prüfen')) : null));
  const det = h('div', { class: 'fz-detail' },
    zeile('Zeitraum', [L.datumKurz(e.von), e.bis && e.bis !== e.von ? `bis ${L.datumKurz(e.bis)}` : ''].filter(Boolean).join(' ')),
    zeile('Tage', texte.tage), zeile('Uhrzeit', texte.uhrzeit),
    texte.beschreibung ? h('p', null, texte.beschreibung) : null,
    zeile('Anreise', e.anreise), zeile('Ort', e.ort),
    hinweisBlock([...hinweis, e.zu_pruefen && !hinweis.length ? 'Angaben nicht vollständig geprüft.' : '']),
    aktionen(zustand, e, () => planSheet(zustand, { titel: e.name, ort: L.ortKurz(e.ort), ref: e.id, datum: (e.von || '') > heute ? e.von : heute })));
  return eintrag(zustand, e.id, kopf, det, hervor ? 'hervor' : '');
}

function eventSektion(zustand, d) {
  const heute = L.iso(zustand.jetzt);
  const liste = L.kommendeEvents(d.events, heute, EVENT_ENDE);
  const karte = h('div', { class: 'karte fz-block' },
    liste.length ? liste.map((e) => eventZeile(zustand, e)) : h('p', { class: 'leer' }, 'Keine kommenden Veranstaltungen.'));
  return h('section', { class: 'spalte' }, h('h2', { class: 'klein-titel fz-h2' }, 'Veranstaltungen'), karte);
}

// ---------------------------------------------------------------- Orte
function ortZeile(zustand, o) {
  const { texte, hinweis } = bereinige(o, ['warum', 'leistung']);
  const dauer = o.dauer_h != null && o.dauer_h !== '' ? `${String(o.dauer_h).replace('.', ',')} h` : '';
  const kopf = h('span', { class: 'fz-reihe-text' },
    h('strong', null, o.name),
    h('span', { class: 'muted fz-klein' }, [kmText(o), L.KATEGORIE_NAME[o.kategorie] || o.kategorie, L.ortKurz(o.ort)].filter(Boolean).join(' · ')),
    o.auszeitcard ? h('span', { class: 'fz-badges' }, h('span', { class: 'badge akzent' }, 'AuszeitCard')) : null);
  const eintritt = [o.eintritt, texte.leistung].filter(Boolean).join(' – ');
  const det = h('div', { class: 'fz-detail' },
    texte.warum ? h('p', null, texte.warum) : null,
    zeile('Eintritt/Leistung', eintritt), zeile('Öffnungszeiten', o.oeffnungszeiten), zeile('Dauer', dauer),
    zeile('Anreise', o.anreise), zeile('Beste Zeit', o.beste_zeit), zeile('Adresse', o.ort),
    hinweisBlock([...hinweis, o.zu_pruefen ? 'Angaben nicht vollständig geprüft, vor dem Besuch kurz nachfragen.' : '']),
    aktionen(zustand, o, () => planSheet(zustand, { titel: o.name, ort: L.ortKurz(o.ort), ref: o.id, dauerMin: (Number(o.dauer_h) || 1) * 60 })));
  return eintrag(zustand, o.id, kopf, det);
}

function ortSektion(zustand, d) {
  const liste = h('div', { class: 'karte fz-block' });
  const chips = h('div', { class: 'chips scroll', role: 'group', 'aria-label': 'Orte filtern' });
  const zeichne = () => {
    const sicht = L.filtereOrte(d.orte, zustand.filter, zustand.merk);
    liste.replaceChildren(...(sicht.length ? sicht.map((o) => ortZeile(zustand, o))
      : [h('p', { class: 'leer' }, zustand.filter === 'merk' ? 'Noch nichts gemerkt. Tippe den Stern an einem Ort.' : 'Keine Orte in dieser Auswahl.')]));
    [...chips.children].forEach((c) => { const a = c.dataset.f === zustand.filter; c.classList.toggle('aktiv', a); c.setAttribute('aria-pressed', String(a)); });
  };
  L.FILTER.forEach(([k, t]) => chips.append(h('button', { type: 'button', class: 'chip', 'data-f': k, onclick: () => { zustand.filter = k; zeichne(); } }, t)));
  zeichne();
  return h('section', { class: 'spalte' }, h('h2', { class: 'klein-titel fz-h2' }, 'Orte'), chips, liste);
}

// ---------------------------------------------------------------- AuszeitCard (Referenzwissen, am Ende)
function auszeitKarte(a) {
  if (!a || typeof a !== 'object') return null;
  const offen = h('div', { class: 'fz-detail', hidden: true });
  const leist = Array.isArray(a.leistungen) ? a.leistungen : [];
  const beschr = L.trenneHinweis(a.beschreibung);
  if (beschr.text) offen.append(h('p', null, beschr.text));
  if (leist.length) offen.append(h('ul', { class: 'fz-liste' }, leist.map((l) => h('li', null, String(l)))));
  const hb = hinweisBlock([beschr.hinweis, a.hinweise, a.zu_pruefen ? 'Angaben nicht vollständig geprüft.' : '']);
  if (hb) offen.append(hb);
  const q = link(a.quelle, 'Quelle');
  if (q) offen.append(q);
  const knopf = h('button', { type: 'button', class: 'fz-kopf', 'aria-expanded': 'false' },
    h('span', { class: 'fz-kopf-text fz-spalte' }, h('strong', null, `${a.name || 'AuszeitCard'}: Was bringt sie?`)),
    h('span', { class: 'fz-pfeil', html: icon('down', 22) }));
  knopf.addEventListener('click', () => {
    const auf = offen.hidden;
    offen.hidden = !auf;
    knopf.setAttribute('aria-expanded', String(auf));
    knopf.classList.toggle('offen', auf);
  });
  return h('div', { class: 'karte fz-karte' }, knopf, offen);
}

// ---------------------------------------------------------------- Seite
export async function render(el) {
  const d = await ladeFreizeit();
  const seite = h('div', { class: 'seite freizeit' }, h('h1', { class: 'titel gross' }, 'Freizeit'));
  if (!d) {
    seite.append(h('div', { class: 'karte leer-karte' }, h('span', { html: icon('compass', 32) }),
      h('p', null, 'Die Freizeit-Infos konnten nicht geladen werden.'),
      h('p', { class: 'muted' }, 'Prüfe die Verbindung und versuche es noch einmal.'),
      h('button', { type: 'button', class: 'btn', onclick: () => { el.replaceChildren(); render(el); } }, 'Erneut versuchen')));
    el.append(seite);
    return;
  }
  const jetzt = new Date(), heute = L.iso(jetzt);
  const termineProTag = {};
  for (let i = 0; i < 4; i++) {
    const tag = L.plusTage(heute, i);
    try { termineProTag[tag] = await db.byDatum('termine', tag); } catch { termineProTag[tag] = []; }
  }
  const zustand = {
    jetzt, termineProTag, fenster: L.freieZeit(termineProTag, jetzt, 4),
    merk: await merkLesen(), wetter: wetterLesen(), filter: 'nah',
  };

  const links = h('div', { class: 'spalte fz-links' });
  const rechts = h('div', { class: 'spalte fz-rechts' });
  const zeichneFrei = () => {
    zustand.fenster = L.freieZeit(zustand.termineProTag, zustand.jetzt, 4);
    const neu = freieZeitSektion(zustand, d);
    const alt = links.querySelector('.fz-frei-sektion');
    neu.classList.add('fz-frei-sektion');
    if (alt) alt.replaceWith(neu); else links.prepend(neu);
  };
  zustand.beiWetter = zeichneFrei;
  zustand.beiMerk = zeichneFrei;
  zustand.beiPlan = async () => {
    for (const tag of Object.keys(zustand.termineProTag)) {
      try { zustand.termineProTag[tag] = await db.byDatum('termine', tag); } catch { /* alter Stand */ }
    }
    zeichneFrei();
  };
  zeichneFrei();
  links.append(eventSektion(zustand, d));
  rechts.append(ortSektion(zustand, d));

  seite.append(h('div', { class: 'fz-spalten' }, links, rechts));
  const ac = auszeitKarte(d.auszeitcard);
  if (ac) seite.append(ac);
  seite.append(h('p', { class: 'muted fz-fuss' }, d.stand ? `Stand: ${d.stand}` : null, d.stand ? h('br') : null, 'Angaben ohne Gewähr, Öffnungszeiten vorher prüfen'));
  el.append(seite);
}
