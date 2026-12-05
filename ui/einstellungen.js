// "Mehr" (Route #/einstellungen): Ziel der Kur, Profil, Checklisten, Konto; Wartung unter "Daten & Sync" (#/backend)
import * as db from '../db.js';
import * as calc from '../calc.js';
import { icon } from './icons.js';
import { h, toast, fehlerText, kopiere, minZuHhmm } from './util.js';
import { bestaetigen, sheet } from './sheet.js';
import { profilFormular, profilZeile, praeferenzFormular } from './profilform.js';
import { standardChecklisten, slotStarts } from './daten.js';
import { setzeEinst, istAndroid, zeigeAndroidErinnerungen, installierbar, installieren, istInstalliert } from '../plattform.js';
import { bedingungText } from '../statistik.js';
import { diagnoseKarte } from './diagnose.js';

export const keinAutoRender = true;

async function profilJetzt() { return (await db.get('profil', 'me')) || {}; }

async function einstellungenSpeichern(teil) {
  const p = await profilJetzt();
  const einst = { ...(p.einstellungen || {}), ...teil };
  await db.put('profil', { ...p, einstellungen: einst });
  setzeEinst(einst);
}

function karte(titel, ...inhalt) {
  return h('section', { class: 'karte einst' }, h('h2', { class: 'klein-titel' }, titel), ...inhalt);
}

// ---------------------------------------------------------------- Speicher-Hinweis
/** Kleiner "Gespeichert"-Hinweis: zeige() blendet ihn kurz ein */
function speicherHinweis() {
  const el = h('span', { class: 'gespeichert', role: 'status', 'aria-live': 'polite' });
  let timer = null;
  return {
    el,
    zeige(text = 'Gespeichert') {
      el.textContent = text; el.classList.add('an');
      clearTimeout(timer);
      timer = setTimeout(() => { el.classList.remove('an'); }, 2200);
    },
  };
}

// ---------------------------------------------------------------- Profil (einklappbar, Autospeichern)
function profilKarte(profil) {
  const hinweis = speicherHinweis();
  const fb = h('p', { class: 'fehler', role: 'alert', hidden: true });
  let timer = null, kette = Promise.resolve();
  const speichern = () => {
    clearTimeout(timer);
    timer = setTimeout(() => {
      kette = kette.then(async () => {
        const r = form.lesen();
        fb.textContent = r.fehler || ''; fb.hidden = !r.fehler;
        if (r.fehler) return;
        const cur = await profilJetzt();           // frisch lesen: einstellungen werden gemergt, nichts geht verloren
        await db.put('profil', profilZeile(cur, r.werte));
        hinweis.zeige();
      }).catch((e) => { toast('Profil nicht gespeichert: ' + fehlerText(e)); });
    }, 350);
  };
  const form = profilFormular(profil, { onAenderung: speichern });
  return h('details', { class: 'karte einst einst-details' },
    h('summary', null, h('span', { class: 'klein-titel' }, 'Profil bearbeiten'), hinweis.el, h('span', { class: 'sum-pfeil', html: icon('down', 20) })),
    h('div', { class: 'einst-body' }, form.koerper, form.kur, fb,
      h('p', { class: 'muted klein-text' }, 'Änderungen werden automatisch gespeichert.')));
}

// ---------------------------------------------------------------- Ziel der Kur
const MODUS_TEXT = {
  fettabbau: 'Fett abbauen, Muskeln halten',
  rekomposition: 'Muskeln aufbauen, Fett leicht senken',
  aufbau: 'Muskeln aufbauen, kleiner Überschuss',
  abnehmen: 'Moderates Defizit (ca. 20 %), viel Eiweiß',
  fitness: 'Gewicht halten, fit bleiben',
};

function zielKarte(profil) {
  let aktiv = calc.modus(profil);
  const hinweis = speicherHinweis();
  const chips = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Ziel der Kur' });
  const text = h('p', { class: 'muted' });
  const zeichne = () => {
    chips.replaceChildren(...Object.entries(calc.ZIEL_MODI).map(([key, M]) =>
      h('button', {
        type: 'button', role: 'radio', class: key === aktiv ? 'chip aktiv' : 'chip', 'aria-checked': String(key === aktiv),
        onclick: async () => {
          if (key === aktiv) return;
          try {
            const p = (await db.get('profil', 'me')) || {};
            await db.patch('profil', 'me', { einstellungen: { ...(p.einstellungen || {}), ziel_modus: key } });
            aktiv = key; zeichne(); hinweis.zeige(`Gespeichert: ${M.name}`);
          } catch (e) { toast('Ziel nicht gespeichert: ' + fehlerText(e)); }
        },
      }, M.name)));
    text.textContent = MODUS_TEXT[aktiv] || '';
  };
  zeichne();
  return karte('Ziel der Kur', chips, text, hinweis.el);
}

// ---------------------------------------------------------------- Assistent, Uhr/Band, Installation
function geraeteKarte(profil) {
  const hinweis = speicherHinweis();
  let kette = Promise.resolve();
  const speichern = () => {
    kette = kette.then(async () => { await einstellungenSpeichern(form.lesen()); hinweis.zeige(); })
      .catch((e) => toast('Nicht gespeichert: ' + fehlerText(e)));
  };
  const form = praeferenzFormular(profil.einstellungen, { mitAdvent: true, kurStart: profil.kur_start, onAenderung: speichern });
  const inst = h('div', null);
  if (istAndroid() && !istInstalliert()) {
    if (installierbar()) {
      inst.append(h('button', { type: 'button', class: 'btn', onclick: async () => { if (await installieren()) inst.replaceChildren(); } }, 'App installieren'));
    } else {
      inst.append(h('p', { class: 'muted klein-text' }, 'App installieren: Chrome-Menü (drei Punkte) → „App installieren“ bzw. „Zum Startbildschirm hinzufügen“.'));
    }
  }
  return karte('Assistent & Gerät', form.el, inst, hinweis.el);
}

// ---------------------------------------------------------------- Erinnerungen (Android): ?slot=-Links für MacroDroid & Co.
function erinnerungenKarte(profil) {
  const starts = slotStarts(profil.einstellungen);
  const basis = location.origin + location.pathname;
  const zeilen = calc.SLOTS.map((s) => {
    const url = `${basis}?slot=${s}`;
    const zeit = s === 'morgen' ? 'beim Aufstehen' : s === 'abschluss' ? `ab ${minZuHhmm(starts[s])}` : `um ${minZuHhmm(starts[s])}`;
    return h('li', { class: 'slot-zeile' },
      h('div', { class: 'slot-kopf' }, h('strong', null, calc.SLOT_NAMEN[s]), h('span', { class: 'muted klein-text' }, zeit)),
      h('div', { class: 'url-zeile' }, h('code', null, url),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': `Link ${calc.SLOT_NAMEN[s]} kopieren`, html: icon('copy'),
          onclick: async () => toast((await kopiere(url)) ? 'Link kopiert' : 'Kopieren nicht möglich') })));
  });
  return h('details', { class: 'karte einst einst-details' },
    h('summary', null, h('span', { class: 'klein-titel' }, 'Erinnerungen (Android)'), h('span', { class: 'sum-pfeil', html: icon('down', 20) })),
    h('div', { class: 'einst-body' },
      h('p', { class: 'muted' }, 'Die App kann auf Android nicht selbst erinnern. Eine Automations-App öffnet zur Uhrzeit den Link der passenden Checkliste.'),
      h('ol', { class: 'kb-schritte' },
        h('li', null, 'MacroDroid installieren (Play Store).'),
        h('li', null, 'Neues Makro: Auslöser „Tageszeit“ (Uhrzeit und Wochentage wählen).'),
        h('li', null, 'Aktion „Website öffnen“ (Webseite/URL), den kopierten Link einfügen.'),
        h('li', null, 'In den Android-Einstellungen MacroDroid vom Akku-Sparen ausnehmen, sonst feuern Makros nicht zuverlässig.')),
      h('ul', { class: 'slot-liste' }, zeilen),
      h('p', { class: 'muted klein-text' }, 'Details: docs/android-automationen.md')));
}

// ---------------------------------------------------------------- Checklisten
function checklistenEditor(profil) {
  let slot = 'morgen';
  let arbeit = null;   // Kopie der Punkte des gewählten Slots
  const wrap = h('div', { class: 'edit-wrap' });
  const hinweis = speicherHinweis();
  const gespeichert = () => profil.einstellungen?.checklisten || {};

  async function laden() {
    const std = await standardChecklisten();
    arbeit = JSON.parse(JSON.stringify(gespeichert()[slot] ?? std[slot] ?? []));
    zeichne();
  }

  // Autospeichern: leere Zeilen werden nicht mitgespeichert, bleiben aber im Editor stehen
  let kette = Promise.resolve();
  function speichern() {
    const sauber = arbeit.map((p) => ({ ...p, text: (p.text || '').trim() })).filter((p) => p.text);
    const mein = slot;
    kette = kette.then(async () => {
      const neu = { ...gespeichert(), [mein]: sauber };
      await einstellungenSpeichern({ checklisten: neu });
      profil.einstellungen = { ...(profil.einstellungen || {}), checklisten: neu };
      hinweis.zeige(`${calc.SLOT_NAMEN[mein]} gespeichert`);
    }).catch((e) => toast('Nicht gespeichert: ' + fehlerText(e)));
    return kette;
  }

  function zeichne() {
    const chips = h('div', { class: 'chips scroll' }, calc.SLOTS.map((s) => h('button', {
      type: 'button', class: 'chip' + (s === slot ? ' aktiv' : ''), onclick: () => { slot = s; laden(); },
    }, calc.SLOT_NAMEN[s])));
    const zeilen = arbeit.map((p, i) => {
      const inp = h('input', { type: 'text', value: p.text, 'aria-label': 'Text des Punkts' });
      inp.addEventListener('input', () => { p.text = inp.value; });
      inp.addEventListener('change', () => { p.text = inp.value; speichern(); });
      const tausch = (j) => { [arbeit[i], arbeit[j]] = [arbeit[j], arbeit[i]]; zeichne(); speichern(); };
      return h('li', { class: 'edit-zeile' },
        h('div', { class: 'edit-text' }, inp, p.wenn ? h('span', { class: 'bedingung' }, bedingungText(p.wenn)) : null),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Nach oben', disabled: i === 0, onclick: () => tausch(i - 1), html: icon('up') }),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Nach unten', disabled: i === arbeit.length - 1, onclick: () => tausch(i + 1), html: icon('down') }),
        h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Löschen', onclick: () => { arbeit.splice(i, 1); zeichne(); speichern(); }, html: icon('trash') }));
    });
    const eigene = !!gespeichert()[slot];
    wrap.replaceChildren(chips,
      h('ul', { class: 'edit-liste' }, zeilen),
      h('button', {
        type: 'button', class: 'btn',
        onclick: () => { arbeit.push({ id: db.neueId('cl'), text: '' }); zeichne(); const l = wrap.querySelectorAll('.edit-zeile input'); l[l.length - 1]?.focus(); },
      }, h('span', { html: icon('plus', 20) }), ' Punkt hinzufügen'),
      h('div', { class: 'btn-reihe' },
        h('button', { type: 'button', class: 'btn', disabled: !eigene, onclick: zuruecksetzen }, 'Auf Standard zurücksetzen')),
      h('p', { class: 'muted klein-text' }, 'Änderungen werden automatisch gespeichert. ', hinweis.el));
  }

  async function zuruecksetzen() {
    if (!(await bestaetigen('Auf Standard zurücksetzen', `Eigene Änderungen für „${calc.SLOT_NAMEN[slot]}“ gehen verloren.`, 'Zurücksetzen'))) return;
    const neu = { ...gespeichert() };
    delete neu[slot];
    await einstellungenSpeichern({ checklisten: neu });
    profil.einstellungen = { ...(profil.einstellungen || {}), checklisten: neu };
    toast('Standard wiederhergestellt');
    laden();
  }

  laden();
  return wrap;
}

function checklistenKarte() {
  return karte('Checklisten',
    h('button', {
      type: 'button', class: 'btn',
      onclick: async () => {
        const p = await profilJetzt();
        p.einstellungen = p.einstellungen || {};
        sheet('Checklisten bearbeiten', (body) => body.append(checklistenEditor(p)));
      },
    }, 'Checklisten bearbeiten'));
}

// ---------------------------------------------------------------- Konto
async function kontoKarte(params) {
  let email = null;
  try { const s = await db.session(); email = s?.demo ? null : (s?.user?.email || null); } catch { email = null; }
  const abmelden = async () => {
    if (!(await bestaetigen('Abmelden', 'Nicht synchronisierte Änderungen bleiben lokal, bis du dich wieder anmeldest.', 'Abmelden'))) return;
    try { await db.logout(); } catch (e) { toast(fehlerText(e)); }
    params.weiter?.();
  };
  // Bewusst zugeklappt und ganz unten: Abmelden braucht man praktisch nie (Schutz vor Fehltipps)
  const online = db.istOnlineModus();
  return h('details', { class: 'karte einst einst-details' },
    h('summary', null, h('span', { class: 'klein-titel' }, 'Konto'), h('span', { class: 'sum-pfeil', html: icon('down', 20) })),
    h('div', { class: 'einst-body' }, ...[
      h('p', null, online ? `Angemeldet als ${email || 'unbekannt'}` : 'Demo-Modus – Daten nur auf diesem Gerät'),
      online ? h('p', { class: 'muted klein-text' }, 'Abmelden ist nur nötig, wenn ein anderes Konto dieses Gerät nutzen soll. Läuft die Anmeldung ab, bleibt die App nutzbar und meldet sich oben in der Statusleiste.') : null,
      online ? h('button', { type: 'button', class: 'btn', onclick: abmelden }, 'Abmelden') : null,
    ].filter(Boolean)));
}

export async function render(el, params = {}) {
  const profil = await profilJetzt();
  profil.einstellungen = profil.einstellungen || {};
  const konto = await kontoKarte(params);
  el.append(h('div', { class: 'seite einstellungen' },
    h('h1', { class: 'titel gross' }, 'Mehr'),
    h('div', { class: 'spalten' },
      h('div', { class: 'spalte' }, zielKarte(profil), profilKarte(profil)),
      h('div', { class: 'spalte' }, geraeteKarte(profil), zeigeAndroidErinnerungen(profil.einstellungen) ? erinnerungenKarte(profil) : null, checklistenKarte(), diagnoseKarte(),
        h('a', { href: '#/backend', class: 'zeilen-link' }, h('span', null, 'Daten & Sync'), h('span', { html: icon('right', 22) })), konto))));
}
