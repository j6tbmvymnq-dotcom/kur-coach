// Studio: Zusammenfassung nach "Training beenden"
import * as gym from '../gym.js';
import * as calc from '../calc.js';
import { icon } from './icons.js';
import { ki } from '../plattform.js';
import { h, zf, zf1, toast, kopiere, fehlerText } from './util.js';
import { sheet } from './sheet.js';
import { trainingsModus } from './studio-timer.js';

function vergleich(u) {
  if (u.uebung.typ === 'cardio') {
    const a = u.heute?.minuten ?? 0, b = u.letzte?.minuten;
    return b == null ? `${a} min` : `${a} min (zuletzt ${b} min)`;
  }
  if (!u.heute) return 'keine Arbeitssätze';
  const top = `${zf1(u.heute.topGewicht)} kg × ${u.heute.topWdh}`;
  if (!u.letzte) return `${top} · erste Einheit`;
  return `${top} (zuletzt ${zf1(u.letzte.topGewicht)} kg × ${u.letzte.topWdh})`;
}

const KURS_RE = /yoga|faszien|rücken|ruecken|stretch|mobil|pilates/i;

/** Karte "Abdehnen"; null, wenn die Daten fehlen (Fehler still ignoriert) */
async function dehnKarte(S, training) {
  let dd, kurs = null;
  try { const r = await fetch('./data/dehnen.json'); if (!r.ok) return null; dd = await r.json(); } catch { return null; }
  try {
    const termine = await S.db.byDatum('termine', calc.isoDatum());
    kurs = termine.find((t) => KURS_RE.test(`${t.titel || ''} ${t.kategorie || ''}`)) || null;
  } catch { kurs = null; }
  const vl = String(training.vorlage || '');
  const gruppen = vl.startsWith('ok') ? ['oberkoerper'] : vl.startsWith('uk') ? ['unterkoerper'] : ['oberkoerper', 'unterkoerper'];
  const zeile = (e) => {
    const li = h('li', { class: 'dehn-zeile' }, h('strong', null, e.name), h('span', { class: 'muted' }, ` ${e.ziel} · ${e.dauer}`));
    li.setAttribute('role', 'button'); li.tabIndex = 0;
    const tog = () => li.classList.toggle('erledigt');
    li.addEventListener('click', tog);
    li.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); tog(); } });
    return li;
  };
  const liste = (nurKurz) => h('ul', { class: 'edit-liste' }, ...gruppen.flatMap((g) => (dd[g] || [])
    .filter((_, i) => !nurKurz || (dd.kurz?.[g] || []).includes(i)).map(zeile)));
  const karte = h('details', { class: 'karte dehn-karte' }, h('summary', null, 'Abdehnen (ca. 5 min)'));
  if (kurs) {
    const box = h('div', null, liste(true));
    const knopf = h('button', { type: 'button', class: 'btn klein', onclick: () => { box.replaceChildren(liste(false)); knopf.remove(); } }, 'Alle anzeigen');
    karte.append(h('p', null, `${kurs.titel || 'Ein Kurs'} steht noch an – hier reicht:`), box, knopf);
  } else karte.append(liste(false));
  karte.append(h('p', { class: 'muted klein-text' }, dd.hinweis || ''));
  return karte;
}

/** Feedback-Karte: je Zeile ein Tipp, nochmal tippen nimmt die Auswahl zurück; speichert sofort in trainings.extra.feedback */
function feedbackKarte(db, training) {
  let fb = gym.feedbackBereinigt(training.extra?.feedback);
  const zeilen = gym.FEEDBACK.map((f) => {
    const chips = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': f.label });
    const zeichne = () => chips.replaceChildren(...f.werte.map(([wert, label]) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(fb[f.key] === wert), class: 'chip' + (fb[f.key] === wert ? ' aktiv' : ''),
      onclick: async () => {
        const neu = { ...fb };
        if (neu[f.key] === wert) delete neu[f.key]; else neu[f.key] = wert;
        try { await gym.speichereFeedback(db, training, neu); fb = neu; zeichne(); } catch (e) { toast('Feedback nicht gespeichert: ' + fehlerText(e)); }
      },
    }, label)));
    zeichne();
    return h('div', { class: 'fb-zeile' }, h('span', { class: 'feld-label' }, f.label), chips);
  });
  return h('div', { class: 'karte' }, h('div', { class: 'klein-titel' }, 'Wie war es? (optional)'), ...zeilen);
}

export async function zeigeEnde(S, training) {
  trainingsModus(false);
  const db = S.db;
  let z;
  try {
    const saetze = await db.all('saetze', (s) => s.training_id === training.id);
    const hist = await gym.historieAlle(db, training.id);
    const plan = gym.planAus(training, S.vorlagen, saetze);
    z = gym.zusammenfassung(training, saetze, hist, S.katalog, plan);
  } catch (e) {
    S.zeige(h('div', { class: 'karte' }, h('p', { class: 'fehler' }, 'Zusammenfassung nicht möglich: ' + fehlerText(e)),
      h('button', { type: 'button', class: 'btn', onclick: S.zumStart }, 'Zur Übersicht')));
    return;
  }

  const kopieren = async () => {
    const text = gym.trainingsText(training, z); // zum Klickzeitpunkt, damit das Feedback enthalten ist
    if (await kopiere(text)) { toast(`Kopiert – im ${ki()}-Chat einfügen`); return; }
    sheet('Text manuell kopieren', (body) => {
      const ta = h('textarea', { rows: '10', readonly: true, class: 'kurlog-ta' });
      ta.value = text;
      body.append(ta);
      setTimeout(() => { ta.focus(); ta.select(); }, 80);
    });
  };

  const dehnen = await dehnKarte(S, training);
  const kachel = (wert, label) => h('div', { class: 'kachel' }, h('strong', null, wert), h('span', { class: 'muted' }, label));
  const hl = gym.highlights(z);
  S.zeige(h('div', { class: 'spalte ende-seite' },
    h('h1', { class: 'titel gross' }, 'Geschafft'),
    h('div', { class: 'muted' }, training.titel || 'Krafttraining'),
    h('div', { class: 'kacheln' }, kachel(z.minuten ? `${z.minuten} min` : '–', 'Dauer'), kachel(zf(z.anzahlSaetze), 'Arbeitssätze'), kachel(`${zf(z.volumen)} kg`, 'Volumen')),
    h('div', { class: 'karte' },
      h('div', { class: 'klein-titel' }, 'Highlights'),
      hl.length
        ? h('ul', { class: 'edit-liste' }, ...hl.map((x) => h('li', { class: 'vgl-zeile' }, h('strong', null, x.name), h('span', { class: 'muted' }, x.text))))
        : h('p', { class: 'leer' }, 'Diesmal kein neuer Bestwert – Konstanz zählt.'),
      z.uebungen.length ? h('details', { class: 'kopf-info' }, h('summary', null, 'Alle Übungen'),
        h('ul', { class: 'edit-liste' }, ...z.uebungen.map((u) => h('li', { class: 'vgl-zeile' }, h('strong', null, u.name), h('span', { class: 'muted' }, vergleich(u)))))) : null),
    feedbackKarte(db, training),
    dehnen,
    h('div', { class: 'ende-leiste' },
      h('button', { type: 'button', class: 'btn gross', onclick: kopieren }, h('span', { html: icon('copy', 22) }), ' Als Text kopieren'),
      h('button', { type: 'button', class: 'btn primaer gross', onclick: S.zumStart }, 'Zur Übersicht'))));
  window.scrollTo(0, 0);
}
