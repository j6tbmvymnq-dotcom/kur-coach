// Studio: laufendes Training (Übungsansicht, Satzliste, Tauschen, Beenden)
import * as calc from '../calc.js';
import * as gym from '../gym.js';
import { icon } from './icons.js';
import { sheet, bestaetigen, feld, zahlInput } from './sheet.js';
import { h, toast, zf1, zfEingabe, fehlerText } from './util.js';
import { ladeReadiness } from './daten.js';
import { startPause, stoppe, timerWiederherstellen, wakeLockAn, wakeLockAus, entsperreAudio, piep, trainingsModus } from './studio-timer.js';

const KATEGORIEN = { beine: 'Beine', ruecken: 'Rücken', brust: 'Brust', schulter: 'Schulter', arme: 'Arme', rumpf: 'Rumpf', cardio: 'Cardio' };
const TECHNIK_HINWEIS = 'Erstes Mal: leichter Technik-Satz. Danach Satz für Satz um 5–10 % steigern (Isolation 2,5–5 %), bis 8–12 Wdh. mit 1–2 Wdh. Reserve gehen – ab diesem Gewicht zählen die Arbeitssätze.';
const INFO_SVG = '<svg class="ico" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false"><circle cx="12" cy="12" r="9"/><path d="M12 11v5.5"/><path d="M12 7.6h.01"/></svg>';
const katName = (k) => KATEGORIEN[k] || k || 'Sonstige';

export async function zeigeSession(S, training) {
  const db = S.db;
  let saetze = await db.all('saetze', (s) => s.training_id === training.id);
  let hist = await gym.historieAlle(db, training.id);
  let gymE = (await db.get('profil', 'me'))?.einstellungen?.gym || {};
  let plan = gym.planAus(training, S.vorlagen, saetze);
  let idx = 0;
  const extra = {};              // uebung_id -> zusätzliche Arbeitssätze
  const drafts = {};             // `${uebung_id}|${typ}|${nr}` -> {gewicht, wdh, rir}
  // Entwürfe (nur vom Nutzer geänderte Felder) überleben Neuladen/Hintergrund (iOS verwirft die Seite)
  const entwurfKey = `kc_entwurf_${training.id}`;
  const gespeicherteEntwuerfe = gym.entwurfLesen(entwurfKey);
  const entwurfSichern = () => gym.entwurfSchreiben(entwurfKey, drafts);
  const entwurfWeg = () => gym.entwurfLoeschen(entwurfKey);
  let aktivKey = null;
  const warmOffen = {};          // uebung_id -> erledigte Aufwärmsätze aufgeklappt
  let aufgewaermt = !!training.extra?.aufgewaermt;
  let readiness = null;
  try { readiness = (await ladeReadiness()).ampel; } catch { readiness = null; }

  trainingsModus(true);
  wakeLockAn();
  timerWiederherstellen();

  const uebungVon = (id) => S.katalog.get(id) || { id, name: id, kategorie: null, typ: 'grund', schrittweite_kg: 2.5, wdh_min: 8, wdh_max: 12 };
  const eigene = (id) => saetze.filter((s) => s.uebung_id === id && !s.geloescht);

  function daten(i) {
    const p = plan[i];
    const u = uebungVon(p.uebung_id);
    const einheiten = (hist.get(u.id) || []).map((g) => g.saetze);
    const v = gym.vorschlagFuer(u, einheiten, readiness, p.saetze, { startgewicht: gymE.startgewicht?.[u.id] });
    const rows = gym.zeilen({ uebung: u, vorschlag: v, modus: gym.aufwaermModus(plan, i, S.katalog), erledigt: eigene(u.id), extra: extra[u.id] || 0, aufwaermen: gym.aufwaermSpec(u, gymE) });
    return { p, u, v, rows, einheiten };
  }

  async function planSpeichern() { try { await gym.speicherePlan(db, training, plan); } catch (e) { toast('Plan nicht gespeichert: ' + fehlerText(e)); } }

  // ------------------------------------------------------------ Aktionen
  async function haken(row, d, dr) {
    const { u, v } = d;
    const cardio = gym.istCardio(u), ohne = gym.ohneGewicht(u);
    const kein = row.ohneGewicht === true;
    const gewicht = cardio || kein ? null : ohne ? 0 : calc.zahl(dr.gewicht);
    const wdh = calc.zahl(dr.wdh);
    if (!cardio && !ohne && !kein && (gewicht == null || gewicht < 0)) { toast('Bitte zuerst das Gewicht eingeben.'); return; }
    if (wdh == null || wdh <= 0) { toast(cardio ? 'Bitte die Minuten eingeben.' : 'Bitte die Wiederholungen eingeben.'); return; }
    const pause = cardio ? null : calc.pausenDauer(row.typ, u.typ);
    try {
      const s = await gym.speichereSatz(db, {
        training, uebung_id: u.id, reihenfolge: idx + 1, typ: row.typ, nr: row.nr,
        gewicht, wdh: Math.round(wdh), rir: row.typ === 'arbeit' && !cardio ? dr.rir ?? null : null, pause_s: pause,
      });
      saetze.push(s);
      delete drafts[`${u.id}|${row.typ}|${row.nr}`];
      entwurfSichern();
      aktivKey = null;
      if (pause) startPause(pause);
      zeichne();
    } catch (e) { toast('Satz nicht gespeichert: ' + fehlerText(e)); }
  }

  // Zeit-Übung: Vorlauf + Countdown, danach Satz über den normalen Erledigt-Weg speichern
  function startCountdown(row, d, dr) {
    const dauer = Math.round(calc.zahl(dr.wdh) || 0);
    if (dauer <= 0) { toast('Bitte zuerst die Sekunden eingeben.'); return; }
    entsperreAudio(); wakeLockAn();
    const start = Date.now();
    const titel = h('div', { class: 'pause-label' }, 'Bereit');
    const zeit = h('div', { class: 'pause-zeit countdown-zeit', role: 'timer' }, '3');
    let tick = null;
    const ende = () => { clearInterval(tick); overlay.remove(); };
    const abbrechen = () => {
      const p = gym.zeitPhase(start, dauer, Date.now());
      ende();
      if (p.gehalten > 0) { dr.wdh = p.gehalten; (dr.geaendert ||= {}).wdh = true; entwurfSichern(); zeichne(); }
    };
    const overlay = h('div', { class: 'countdown-overlay', role: 'dialog', 'aria-label': 'Countdown' },
      titel, zeit, h('button', { type: 'button', class: 'btn', onclick: abbrechen }, 'Abbrechen'));
    const aktual = () => {
      const p = gym.zeitPhase(start, dauer, Date.now());
      if (p.phase === 'fertig') { ende(); piep(); dr.wdh = p.gehalten; haken(row, d, dr); return; }
      if (p.phase === 'lauf' && titel.textContent !== 'Halten') piep(); // Startsignal nach dem Vorlauf
      titel.textContent = p.phase === 'vorlauf' ? 'Bereit' : 'Halten';
      zeit.textContent = String(p.rest);
    };
    document.body.append(overlay);
    aktual();
    tick = setInterval(aktual, 200);
  }

  function satzBearbeiten(s, u) {
    const cardio = gym.istCardio(u), ohne = gym.ohneGewicht(u) || (s.typ === 'aufwaermen' && s.gewicht == null && !cardio);
    sheet(`${u.name}: ${s.typ === 'aufwaermen' ? 'Aufwärmen' : 'Satz'} ${s.satz_nr}`, (body, close) => {
      const g = zahlInput(s.gewicht), w = zahlInput(s.wdh, { ganz: true }), r = zahlInput(s.rir, { ganz: true, platzhalter: '0–4' });
      const speichern = async () => {
        const wdh = calc.zahl(w.value);
        const gew = cardio ? null : ohne ? 0 : calc.zahl(g.value);
        if (wdh == null || wdh <= 0 || (!cardio && !ohne && gew == null)) { toast('Bitte Werte prüfen.'); return; }
        const rir = calc.zahl(r.value);
        const neu = await db.put('saetze', { ...s, gewicht: gew, wdh: Math.round(wdh), rir: rir == null ? null : Math.max(0, Math.min(4, Math.round(rir))) });
        saetze = saetze.map((x) => (x.id === s.id ? neu : x));
        close(); zeichne();
      };
      const loeschen = async () => {
        await db.remove('saetze', s.id);
        saetze = saetze.filter((x) => x.id !== s.id);
        close(); zeichne();
      };
      body.append(...[
        (cardio || ohne) ? null : feld('Gewicht (kg)', g),
        feld(cardio ? 'Minuten' : u.einheit === 's' ? 'Sekunden' : 'Wiederholungen', w),
        (cardio || s.typ !== 'arbeit') ? null : feld('RIR (0–4, optional)', r),
        h('div', { class: 'btn-reihe' },
          h('button', { type: 'button', class: 'btn gefahr', onclick: loeschen }, h('span', { html: icon('trash', 20) }), ' Löschen'),
          h('button', { type: 'button', class: 'btn primaer', onclick: speichern }, 'Speichern'))].filter(Boolean));
    });
  }

  function geraetBearbeiten(u) {
    sheet(`${u.name}: Gerät`, (body, close) => {
      const e = h('input', { type: 'text', value: u.einstellung || '', placeholder: 'z. B. Sitz 4, Rückenpolster 3', autocomplete: 'off' });
      const n = h('textarea', { rows: '3', placeholder: 'Notiz zur Übung (optional)' }, u.notiz || '');
      n.value = u.notiz || '';
      const speichern = async () => {
        const basis = (S.basis.get(u.id)) || u;
        const best = await db.get('uebungen', u.id);
        const row = gym.ueberschreibung(basis, best, { einstellung: e.value.trim() || null, notiz: n.value.trim() || null });
        await db.put('uebungen', row);
        S.katalog.set(u.id, { ...u, einstellung: row.einstellung ?? null, notiz: row.notiz ?? null });
        toast('Gespeichert');
        close(); zeichne();
      };
      body.append(feld('Geräteeinstellung', e, 'Sitzhöhe, Polster, Griff … – das nächste Mal siehst du sie hier.'), feld('Notiz', n),
        h('button', { type: 'button', class: 'btn primaer gross', onclick: speichern }, 'Speichern'),
        h('button', { type: 'button', class: 'btn', onclick: geraetGewechselt }, 'Gerät gewechselt – Verlauf ab heute neu'),
        h('p', { class: 'muted klein-text' }, 'Ältere Sätze dieser Übung zählen dann nicht mehr für Vorschlag, Bestwerte und Statistik (bleiben aber gespeichert).'));
      async function geraetGewechselt() {
        if (!(await bestaetigen('Verlauf neu beginnen', `Für „${u.name}“ zählen nur noch Sätze ab heute. Fortfahren?`, 'Ja, ab heute'))) return;
        try {
          gymE = await gym.speichereGymEinstellung(db, { statistik_ab: { [u.id]: calc.isoDatum() } });
          hist = await gym.historieAlle(db, training.id);
          toast('Verlauf ab heute neu'); close(); zeichne();
        } catch (e) { toast('Nicht gespeichert: ' + fehlerText(e)); }
      }
    });
  }

  function saetzeTauschen(u) {
    const andere = plan.map((p) => uebungVon(p.uebung_id)).filter((x) => x.id !== u.id);
    sheet('Sätze mit anderer Übung tauschen', (body, close) => {
      body.append(h('p', { class: 'muted' }, `Alle erfassten Sätze von „${u.name}“ und der gewählten Übung wechseln in diesem Training die Übung (bei Fehlzuordnung).`));
      if (!andere.length) body.append(h('p', { class: 'muted' }, 'Keine andere Übung im Training.'));
      for (const x of andere) {
        body.append(h('button', { type: 'button', class: 'btn liste-btn', onclick: async () => {
          if (!(await bestaetigen('Sätze tauschen', `Sätze von „${u.name}“ und „${x.name}“ vertauschen?`, 'Tauschen'))) return;
          try {
            await gym.tauscheSaetzeImTraining(db, training.id, u.id, x.id);
            saetze = await db.all('saetze', (s) => s.training_id === training.id);
            hist = await gym.historieAlle(db, training.id);
            toast('Sätze getauscht'); close(); aktivKey = null; zeichne();
          } catch (e) { toast('Tauschen fehlgeschlagen: ' + fehlerText(e)); }
        } }, h('span', null, x.name), h('small', { class: 'muted' }, `${eigene(x.id).length} Sätze`)));
      }
    });
  }

  async function tauschen(u) {
    const alt = (u.alternativen || []).map((id) => S.katalog.get(id)).filter(Boolean);
    const gleiche = S.liste.filter((x) => x.kategorie === u.kategorie && x.id !== u.id && !alt.some((a) => a.id === x.id));
    sheet('Übung tauschen', (body, close) => {
      const knopf = (x) => h('button', { type: 'button', class: 'btn liste-btn', onclick: async () => {
        close();
        const vorhanden = plan.findIndex((p) => p.uebung_id === x.id);
        if (vorhanden >= 0) idx = vorhanden;
        else if (eigene(u.id).length) { plan.splice(idx + 1, 0, { uebung_id: x.id, saetze: null }); idx += 1; await planSpeichern(); toast('Neue Übung nach der angefangenen eingefügt'); }
        else { plan[idx] = { uebung_id: x.id, saetze: plan[idx].saetze }; await planSpeichern(); }
        aktivKey = null; zeichne();
      } }, h('span', null, x.name), h('small', { class: 'muted' }, x.geraet || ''));
      body.append(...[
        alt.length ? h('div', { class: 'klein-titel' }, 'Alternativen') : null, ...alt.map(knopf),
        gleiche.length ? h('div', { class: 'klein-titel' }, `Weitere: ${katName(u.kategorie)}`) : null, ...gleiche.map(knopf),
        !alt.length && !gleiche.length ? h('p', { class: 'muted' }, 'Keine Alternativen im Katalog.') : null].filter(Boolean));
    });
  }

  function hinzufuegen() {
    sheet('Übung hinzufügen', (body, close) => {
      const gruppen = new Map();
      for (const x of S.liste) { if (!gruppen.has(x.kategorie)) gruppen.set(x.kategorie, []); gruppen.get(x.kategorie).push(x); }
      for (const [k, arr] of gruppen) {
        body.append(h('div', { class: 'klein-titel' }, katName(k)));
        for (const x of arr) {
          body.append(h('button', { type: 'button', class: 'btn liste-btn', onclick: async () => {
            close();
            let i = plan.findIndex((p) => p.uebung_id === x.id);
            if (i < 0) { plan.push({ uebung_id: x.id, saetze: null }); i = plan.length - 1; await planSpeichern(); }
            idx = i; aktivKey = null; zeichne();
          } }, h('span', null, x.name), h('small', { class: 'muted' }, plan.some((p) => p.uebung_id === x.id) ? 'im Training' : (x.geraet || ''))));
        }
      }
    });
  }

  function uebersicht() {
    sheet('Übersicht', (body, close) => {
      plan.forEach((p, i) => {
        const d = daten(i);
        const arb = d.rows.filter((r) => r.typ === 'arbeit');
        const fertig = arb.filter((r) => r.erledigt).length;
        const komplett = fertig >= arb.length;
        body.append(h('button', { type: 'button', class: 'btn liste-btn' + (i === idx ? ' aktiv' : ''), onclick: () => { idx = i; aktivKey = null; close(); zeichne(); } },
          h('span', { class: 'uebersicht-name' }, komplett ? h('span', { class: 'fertig-haken', html: icon('check', 20) }) : null, d.u.name),
          h('small', { class: 'muted' }, `${fertig} / ${arb.length}`)));
      });
      body.append(h('button', { type: 'button', class: 'btn', onclick: () => { close(); hinzufuegen(); } }, h('span', { html: icon('plus', 20) }), ' Übung hinzufügen'));
    });
  }

  async function beenden() {
    const alle = saetze.filter((s) => !s.geloescht);
    const arbeit = alle.filter((s) => s.typ !== 'aufwaermen').length;
    if (!alle.length) {
      if (!(await bestaetigen('Training verwerfen', 'Es wurden keine Sätze erfasst. Das Training wird gelöscht.', 'Verwerfen'))) return;
      await db.remove('trainings', training.id);
      entwurfWeg();
      stoppe(); wakeLockAus(); trainingsModus(false); S.zumStart();
      return;
    }
    const text = arbeit ? `${arbeit} Arbeitssätze erfasst. Training jetzt beenden?` : 'Nur Aufwärmsätze erfasst. Training jetzt beenden?';
    if (!(await bestaetigen('Training beenden', text, 'Beenden'))) return;
    try {
      await gym.beendeTraining(db, training);
      entwurfWeg();
      stoppe(); wakeLockAus(); trainingsModus(false);
      S.zumEnde(training);
    } catch (e) { toast('Beenden fehlgeschlagen: ' + fehlerText(e)); }
  }

  // Studio verlassen, ohne das Training zu beenden (Hauptnavigation ist im Training ausgeblendet)
  function verlassen() {
    trainingsModus(false);
    toast('Training läuft weiter – im Studio geht es hier weiter');
    location.hash = '#/heute';
  }

  /** "Mehr"-Menü je Übung: seltene Aktionen */
  function mehrMenue(u) {
    sheet(u.name, (body, close) => {
      const eintrag = (text, ico, fn, klasse = '') => h('button', { type: 'button', class: `btn liste-btn ${klasse}`.trim(), onclick: () => { close(); fn(); } },
        h('span', { class: 'uebersicht-name' }, ico ? h('span', { html: icon(ico, 20) }) : null, text));
      body.append(
        eintrag('Übung tauschen', 'sync', () => tauschen(u)),
        eintrag('Übung hinzufügen', 'plus', hinzufuegen),
        eintrag('Sätze mit anderer Übung tauschen', 'sync', () => saetzeTauschen(u)),
        eintrag('Geräteeinstellung, Notiz, Gerät gewechselt', 'gear', () => geraetBearbeiten(u)),
        eintrag('Training beenden', null, beenden, 'gefahr'));
    });
  }

  // ------------------------------------------------------------ Zeichnen
  function stepper(label, wert, aendern, opts = {}) {
    const inp = h('input', { type: 'text', inputmode: opts.ganz ? 'numeric' : 'decimal', autocomplete: 'off', enterkeyhint: 'done', value: zfEingabe(wert), 'aria-label': label });
    inp.addEventListener('input', () => aendern(inp.value, true));
    const knopf = (zeichen, delta, name) => h('button', {
      type: 'button', class: 'step-btn', 'aria-label': `${label} ${name}`,
      onclick: () => { const neu = aendern(delta); inp.value = zfEingabe(neu); },
    }, h('span', { html: icon(zeichen, 28) }));
    return h('div', { class: 'stepper' }, h('span', { class: 'feld-label', 'aria-hidden': 'true' }, opts.kurz || label), h('div', { class: 'stepper-reihe' }, knopf('minus', -1, 'verringern'), inp, knopf('plus', 1, 'erhöhen')));
  }

  function aktiveZeile(row, d) {
    const { u } = d;
    const cardio = gym.istCardio(u), ohne = gym.ohneGewicht(u);
    const key = `${u.id}|${row.typ}|${row.nr}`;
    const dr = drafts[key] || (drafts[key] = gym.entwurfAnwenden({ gewicht: row.gewicht, wdh: row.wdh, rir: null }, gespeicherteEntwuerfe[key]));
    const schritt = u.schrittweite_kg || 2.5;
    const wSchritt = u.einheit === 's' ? 5 : 1;
    const aend = (feldName, st, min) => (x, roh) => {
      if (roh) { dr[feldName] = calc.zahl(x); (dr.geaendert ||= {})[feldName] = true; entwurfSichern(); return dr[feldName]; }
      const alt = calc.zahl(dr[feldName]) ?? (feldName === 'gewicht' ? (d.v.gewicht ?? 0) : 0);
      dr[feldName] = Math.max(min, calc.runde(alt + x * st, 2));
      (dr.geaendert ||= {})[feldName] = true; entwurfSichern();
      return dr[feldName];
    };
    const rir = h('div', { class: 'rir', role: 'radiogroup', 'aria-label': 'RIR (optional)' }, h('span', { class: 'feld-label', 'aria-hidden': 'true' }, 'RIR'),
      h('div', { class: 'rir-reihe' }, ...[0, 1, 2, 3, 4].map((n) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(dr.rir === n), class: 'rir-btn' + (dr.rir === n ? ' aktiv' : ''),
        onclick: (e) => {
          dr.rir = dr.rir === n ? null : n;
          (dr.geaendert ||= {}).rir = true; entwurfSichern();
          e.currentTarget.parentNode.querySelectorAll('.rir-btn').forEach((b, i) => { b.classList.toggle('aktiv', dr.rir === i); b.setAttribute('aria-checked', String(dr.rir === i)); });
        },
      }, String(n)))));
    return h('div', { class: 'satz aktiv-satz' },
      h('div', { class: 'satz-kopf' }, h('strong', null, row.typ === 'aufwaermen' ? `Aufwärmen ${row.nr}` : `Satz ${row.nr}`),
        row.typ === 'aufwaermen' && row.text ? h('span', { class: 'muted' }, gym.kurzText(row.text)) : null),
      (cardio || ohne || row.ohneGewicht) ? null : stepper('Gewicht (kg)', dr.gewicht, aend('gewicht', schritt, 0), { kurz: 'kg' }),
      stepper(cardio ? 'Minuten' : u.einheit === 's' ? 'Sekunden' : 'Wiederholungen', dr.wdh, aend('wdh', wSchritt, 0), { ganz: true, kurz: cardio ? 'min' : u.einheit === 's' ? 'Sek.' : 'Wdh.' }),
      (cardio || row.typ !== 'arbeit') ? null : rir,
      (u.einheit === 's' && !cardio && row.typ === 'arbeit') ? h('button', { type: 'button', class: 'btn haken-btn', onclick: () => startCountdown(row, d, dr) }, h('span', { html: icon('play', 36) }), ' Start') : null,
      h('button', { type: 'button', class: 'btn primaer haken-btn', 'aria-label': 'Satz erledigt', onclick: () => haken(row, d, dr) },
        h('span', { html: icon('check', 36) }), ' Erledigt'));
  }

  function kompakteZeile(row, d) {
    const { u } = d;
    const cardio = gym.istCardio(u), ohne = gym.ohneGewicht(u);
    const name = row.typ === 'aufwaermen' ? `Aufwärmen ${row.nr}` : `Satz ${row.nr}`;
    const wert = cardio ? `${row.wdh ?? '–'} min`
      : row.ohneGewicht ? `${gym.kurzText(row.text)} · ${row.wdh ?? '–'}`
      : `${(ohne ? '' : row.gewicht != null ? zf1(row.gewicht) + ' kg × ' : 'Gewicht? × ')}${row.wdh ?? '–'}${u.einheit === 's' ? ' s' : ''}`;
    if (row.erledigt) {
      const rir = row.erledigt.rir != null ? ` · RIR ${row.erledigt.rir}` : '';
      return h('button', { type: 'button', class: 'satz kompakt erledigt', onclick: () => satzBearbeiten(row.erledigt, u), 'aria-label': `${name} bearbeiten` },
        h('span', { class: 'haken-klein', html: icon('check', 20) }), h('span', { class: 'satz-name' }, name), h('span', { class: 'satz-wert' }, wert + rir));
    }
    return h('button', { type: 'button', class: 'satz kompakt', onclick: () => { aktivKey = `${u.id}|${row.typ}|${row.nr}`; zeichne(); } },
      h('span', { class: 'haken-klein leer' }), h('span', { class: 'satz-name' }, name), h('span', { class: 'satz-wert' }, wert));
  }

  async function aufwaermenAbhaken() {
    aufgewaermt = true;
    try {
      const extra = { ...(training.extra || {}), aufgewaermt: true };
      await db.patch('trainings', training.id, { extra });
      training.extra = extra;
    } catch (e) { toast('Nicht gespeichert: ' + fehlerText(e)); }
    zeichne();
  }

  function aufwaermInfo() {
    const vl = String(training.vorlage || '');
    const ok = vl.startsWith('ok'), uk = vl.startsWith('uk');
    sheet('Allgemein aufwärmen (5 min)', (body) => {
      const zeile = (titel, text) => h('p', null, h('strong', null, titel + ': '), text);
      body.append(h('p', null, '3–5 min Rad oder Crosstrainer locker (leicht schwitzen, gut sprechen können), dann 1–2 min Gelenke mobilisieren:'),
        !uk ? zeile('Oberkörper', 'Schulter- und Armkreisen, Band-Pull-Aparts') : null,
        !ok ? zeile('Unterkörper', 'Hüftkreisen, Beinpendel, 10 Kniebeugen ohne Gewicht') : null);
    });
  }

  /** Eine Zeile: Haken "Aufgewärmt" + Info; verschwindet nach dem Abhaken bzw. mit dem ersten Satz */
  function allgemeinAufwaermen() {
    return h('div', { class: 'aufwaerm-zeile' },
      h('button', { type: 'button', class: 'satz kompakt', onclick: aufwaermenAbhaken, 'aria-label': 'Allgemein aufgewärmt, abhaken' },
        h('span', { class: 'haken-klein leer' }), h('span', { class: 'satz-name' }, 'Aufgewärmt'), h('span', { class: 'satz-wert' }, '5 min')),
      h('button', { type: 'button', class: 'icon-btn info-btn', 'aria-label': 'Hinweise zum Aufwärmen', onclick: aufwaermInfo, html: INFO_SVG }));
  }

  /** Sheet "Hinweise zur Übung": alles, was nicht zum Trainieren selbst nötig ist */
  function uebungInfo(d, letztText, heuteText) {
    const { u, v, rows } = d;
    const cardio = gym.istCardio(u), ohne = gym.ohneGewicht(u);
    const technik = !cardio && !ohne && !v.gewicht;
    const erstesMal = !hist.get(u.id)?.[0] && !u.einstellung;
    const meta = [katName(u.kategorie), u.geraet].filter(Boolean).join(' · ');
    sheet('Hinweise zur Übung', (body, close) => {
      const block = (titel, ...kinder) => h('div', { class: 'info-block' }, h('div', { class: 'klein-titel' }, titel), ...kinder);
      body.append(h('p', { class: 'muted' }, `${u.name}${meta ? ' · ' + meta : ''}`));
      body.append(block('Vorschlag',
        h('p', null, h('span', { class: 'muted' }, 'Letztes Mal: '), letztText || 'noch keine Daten'),
        h('p', null, h('span', { class: 'muted' }, 'Heute: '), heuteText),
        !cardio && v.grund ? h('p', { class: 'muted' }, v.grund) : null,
        v.hinweis ? h('div', { class: 'hinweis' }, v.hinweis) : null));
      if (technik) body.append(block('Gewicht finden', h('div', { class: 'hinweis' }, TECHNIK_HINWEIS)));
      const warm = rows.filter((r) => r.typ === 'aufwaermen' && r.ohneGewicht);
      if (warm.length) body.append(block('Aufwärmen', ...warm.map((r) => h('p', null, `${r.text} · ${r.wdh ?? '–'}`))));
      if (u.notiz) body.append(block('Notiz', h('p', null, u.notiz)));
      if (erstesMal) body.append(h('div', { class: 'hinweis' }, 'Erstes Mal an dieser Übung: Geräteeinstellung notieren und ein Foto machen.'));
      body.append(h('button', { type: 'button', class: 'btn', onclick: () => { close(); geraetBearbeiten(u); } }, h('span', { html: icon('gear', 20) }), ' Geräteeinstellung und Notiz'));
    });
  }

  function zeichne() {
    const d = daten(idx);
    const { u, v, rows } = d;
    const cardio = gym.istCardio(u), ohne = gym.ohneGewicht(u);
    const offen = rows.filter((r) => !r.erledigt);
    const aktivRow = offen.find((r) => `${u.id}|${r.typ}|${r.nr}` === aktivKey) || offen[0] || null;
    const letzte = hist.get(u.id)?.[0];
    const letztText = letzte ? (cardio ? `${letzte.saetze.filter((s) => s.typ === 'arbeit').reduce((a, s) => a + (s.wdh || 0), 0)} min` : calc.letztesMalText(letzte.saetze)) : null;
    const heuteWert = cardio ? `${v.wdhZiel[0]} min`
      : ohne ? `${v.wdhMin}–${v.wdhMax}${u.einheit === 's' ? ' s' : ' Wdh.'}`
        : v.gewicht != null ? `${zf1(v.gewicht)} kg × ${v.wdhMin}–${v.wdhMax}` : null;
    const heuteText = heuteWert || 'Gewicht selbst wählen';
    const zielText = heuteWert ? `Heute ${heuteWert}` : 'Erstes Mal: Gewicht finden';
    const technik = !cardio && !ohne && !v.gewicht;
    const arbeitFertig = rows.filter((r) => r.typ === 'arbeit').every((r) => r.erledigt);
    const letzteUebung = idx >= plan.length - 1;

    const kopf = h('div', { class: 'sess-kopf' },
      h('button', { type: 'button', class: 'icon-btn', 'aria-label': 'Studio verlassen, Training läuft weiter', onclick: verlassen, html: icon('left', 24) }),
      h('button', { type: 'button', class: 'btn klein sess-uebersicht', onclick: uebersicht }, h('span', { html: icon('list', 20) }), ` Übung ${idx + 1} / ${plan.length}`),
      h('button', { type: 'button', class: 'btn klein', onclick: () => mehrMenue(u) }, 'Mehr'));

    // Übungsgrafik: Modul kann fehlen oder nichts liefern -> Slot bleibt leer (und ausgeblendet), nie ein Fehler
    const bild = h('div', { class: 'sess-bild' });
    try {
      import('./uebung-bilder.js').then((m) => {
        const b = m && typeof m.uebungBild === 'function' ? m.uebungBild(u) : null;
        if (!b) return;
        if (typeof b === 'string') bild.innerHTML = b; else if (b.nodeType) bild.append(b);
      }).catch(() => {});
    } catch { /* Modul nicht vorhanden */ }

    const warnung = gym.sicherheitsZeile(u.notiz);
    const hatInfo = !!(v.hinweis || technik || u.notiz || (!letzte && !u.einstellung));
    const karte = h('div', { class: 'karte uebung-karte' },
      h('div', { class: 'uebung-kopfzeile' },
        h('h1', { class: 'titel' }, u.name),
        h('button', { type: 'button', class: 'icon-btn info-btn' + (hatInfo ? ' mit-punkt' : ''), 'aria-label': 'Hinweise zur Übung', onclick: () => uebungInfo(d, letztText, heuteText), html: INFO_SVG })),
      bild,
      h('div', { class: 'ziel-zeile' }, zielText),
      u.einstellung ? h('div', { class: 'chips' }, h('button', { type: 'button', class: 'chip', 'aria-label': `Geräteeinstellung: ${u.einstellung}`, onclick: () => geraetBearbeiten(u) }, u.einstellung)) : null,
      warnung ? h('div', { class: 'warn-zeile' }, h('span', { html: icon('alert', 20) }), h('span', null, warnung)) : null);

    const nochLeer = !saetze.some((s) => !s.geloescht);
    const allg = nochLeer && !aufgewaermt ? allgemeinAufwaermen() : null;

    // Hevy/Strong-Muster: erledigte Aufwärmsätze zu einer Zeile falten, Fokus auf dem nächsten offenen Satz
    const warmRows = rows.filter((r) => r.typ === 'aufwaermen');
    const warmFertig = warmRows.length > 0 && warmRows.every((r) => r.erledigt) && !(aktivRow && aktivRow.typ === 'aufwaermen');
    const zeilenKnoten = [];
    rows.forEach((r) => {
      if (warmFertig && r.typ === 'aufwaermen') {
        if (r === warmRows[0]) {
          zeilenKnoten.push(h('button', { type: 'button', class: 'satz kompakt erledigt warm-falt', 'aria-expanded': String(!!warmOffen[u.id]),
            onclick: () => { warmOffen[u.id] = !warmOffen[u.id]; zeichne(); } },
          h('span', { class: 'haken-klein', html: icon('check', 20) }), h('span', { class: 'satz-name' }, 'Aufwärmen erledigt'), h('span', { class: 'satz-wert' }, String(warmRows.length))));
        }
        if (!warmOffen[u.id]) return;
      }
      zeilenKnoten.push(aktivRow && r === aktivRow ? aktiveZeile(r, d) : kompakteZeile(r, d));
    });
    const liste = h('div', { class: 'saetze' }, ...zeilenKnoten,
      h('button', { type: 'button', class: 'btn klein satz-plus', onclick: () => { extra[u.id] = (extra[u.id] || 0) + 1; aktivKey = null; zeichne(); } }, h('span', { html: icon('plus', 18) }), ' Satz'));

    const unten = h('div', { class: 'sess-unten' },
      h('button', { type: 'button', class: 'btn', disabled: idx === 0, 'aria-label': 'Vorherige Übung', onclick: () => { idx--; aktivKey = null; zeichne(); } }, h('span', { html: icon('left', 24) })),
      !letzteUebung
        ? h('button', { type: 'button', class: 'btn gross ' + (arbeitFertig ? 'primaer' : ''), onclick: () => { idx++; aktivKey = null; zeichne(); } }, 'Nächste Übung')
        : h('button', { type: 'button', class: 'btn gross ' + (arbeitFertig ? 'primaer' : ''), onclick: beenden }, 'Training beenden'));

    // Übungsliste mit Status (nur auf dem iPad sichtbar, per CSS)
    const seitenliste = h('nav', { class: 'sess-liste', 'aria-label': 'Übungen dieses Trainings' },
      ...plan.map((p, i) => {
        const di = i === idx ? d : daten(i);
        const arb = di.rows.filter((r) => r.typ === 'arbeit');
        const fertig = arb.filter((r) => r.erledigt).length;
        const komplett = arb.length > 0 && fertig >= arb.length;
        return h('button', { type: 'button', class: 'sess-eintrag' + (i === idx ? ' aktiv' : '') + (komplett ? ' komplett' : ''),
          'aria-current': i === idx ? 'true' : null, onclick: () => { idx = i; aktivKey = null; zeichne(); } },
        h('span', { class: 'haken-klein' + (komplett ? ' voll' : ''), html: komplett ? icon('check', 18) : '' }),
        h('span', { class: 'sess-eintrag-name' }, di.u.name),
        h('small', { class: 'muted' }, `${fertig} / ${arb.length}`));
      }),
      h('button', { type: 'button', class: 'btn klein', onclick: hinzufuegen }, h('span', { html: icon('plus', 18) }), ' Übung'));

    const haupt = h('div', { class: 'sess-haupt' }, allg, karte, liste, unten);
    const inhalt = h('div', { class: 'studio-sess' }, kopf, h('div', { class: 'sess-grid' }, seitenliste, haupt));

    // Wischen wechselt die Übung – nicht, wenn die Geste in Eingabefeldern, Steppern oder RIR-Leiste beginnt
    let x0 = 0, y0 = 0, gueltig = false;
    inhalt.addEventListener('touchstart', (e) => {
      gueltig = e.touches.length === 1 && !(e.target.closest && e.target.closest('input, textarea, .stepper, .rir, .sess-liste, .pause-leiste'));
      x0 = e.touches[0].clientX; y0 = e.touches[0].clientY;
    }, { passive: true });
    inhalt.addEventListener('touchend', (e) => {
      if (!gueltig) return;
      gueltig = false;
      const t = e.changedTouches[0];
      const dx = t.clientX - x0, dy = t.clientY - y0;
      if (Math.abs(dx) > 90 && Math.abs(dy) < 40) {
        if (dx < 0 && idx < plan.length - 1) { idx++; aktivKey = null; zeichne(); }
        else if (dx > 0 && idx > 0) { idx--; aktivKey = null; zeichne(); }
      }
    }, { passive: true });
    S.zeige(inhalt);

    // Nächsten offenen Satz mittig zeigen (nach Haken, Übungswechsel, Tippen auf einen Satz)
    requestAnimationFrame(() => {
      if (allg) { window.scrollTo(0, 0); return; }
      const ziel = inhalt.querySelector('.aktiv-satz');
      if (ziel) ziel.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      else window.scrollTo({ top: 0, behavior: 'smooth' });
    });
  }

  if (!plan.length) {
    plan = [];
    hinzufuegen();
    S.zeige(h('div', { class: 'studio-sess' }, h('div', { class: 'karte' }, h('p', null, 'Wähle die erste Übung.'),
      h('button', { type: 'button', class: 'btn primaer gross', onclick: hinzufuegen }, 'Übung hinzufügen'),
      h('button', { type: 'button', class: 'btn', onclick: verlassen }, 'Zurück'))));
    return;
  }
  // erste Übung mit offenen Arbeitssätzen
  const erste = plan.findIndex((_, i) => daten(i).rows.some((r) => r.typ === 'arbeit' && !r.erledigt));
  idx = erste >= 0 ? erste : 0;
  zeichne();
}
