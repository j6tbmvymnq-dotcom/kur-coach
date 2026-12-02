// Karte "Diagnose für Claude Code" (in Mehr): sammelt KURDIAG v1 und kopiert ihn. Format: docs/diagnose.md
import * as db from '../db.js';
import * as calc from '../calc.js';
import { icon } from './icons.js';
import { h, toast, kopiere, APP_VERSION } from './util.js';
import { istInstalliert } from '../plattform.js';
import { baueKurdiag, leseProtokoll, geraetKurz, swVersionAusText, logFehlerArt, datumMinus } from '../diagnose.js';

async function swVersion() {
  try {
    const r = await fetch('./sw.js');
    if (r.ok) return swVersionAusText(await r.text());
  } catch { /* offline */ }
  return null;
}

/** Sammelt alle Daten; jeder Teil darf einzeln scheitern, der Block entsteht trotzdem */
export async function sammleDiagnose(tage) {
  const heute = calc.isoDatum();
  const von = datumMinus(heute, tage - 1);
  const e = { heute, tage, jetzt: new Date().toISOString(), version: { sw: await swVersion(), app: APP_VERSION } };
  try { e.tz = Intl.DateTimeFormat().resolvedOptions().timeZone; } catch { e.tz = null; }
  try { e.geraet = geraetKurz(navigator.userAgent, istInstalliert()); } catch { e.geraet = null; }
  try {
    const p = (await db.get('profil', 'me')) || {};
    const einst = p.einstellungen || {};
    e.profil = { wearable: einst.wearable ?? null, ziel_modus: einst.ziel_modus ?? null, schritte_ziel: p.schritte_ziel ?? null };
  } catch { e.profil = {}; }
  const st = db.syncStatus();
  e.sync = { online: st.online, angemeldet: st.angemeldet, offen: st.offen, letzterSync: st.letzterSync, fehler: st.fehler };
  try { const q = await db.queueUebersicht(); e.sync.tot = q.tot; e.sync.queue = q.queue.filter((x) => x.table === 'tageswerte'); } catch { /* optional */ }
  try { e.lokal = await db.allRoh('tageswerte'); } catch { e.lokal = []; }
  e.lokalLog = leseProtokoll();
  e.server = null; e.serverLog = null; e.serverLogStatus = 'offline';
  if (db.istOnlineModus() && st.online && st.angemeldet) {
    try { e.server = await db.serverLesen('tageswerte', von); } catch (x) { e.serverFehler = String(x?.message || x).slice(0, 80); }
    try { e.serverLog = await db.rpc('kc_diag_log', { p_tage: tage }); e.serverLogStatus = 'ok'; } catch (x) {
      e.serverLogStatus = logFehlerArt(x?.message); e.serverLogFehler = String(x?.message || x).slice(0, 80);
    }
  }
  return e;
}

export function diagnoseKarte() {
  let tage = 7;
  const chips = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Zeitraum' });
  const status = h('p', { class: 'muted klein-text', role: 'status' });
  const ausgabe = h('div', null);
  const zeichne = () => chips.replaceChildren(...[3, 7, 14].map((n) => h('button', {
    type: 'button', role: 'radio', 'aria-checked': String(n === tage), class: 'chip' + (n === tage ? ' aktiv' : ''),
    onclick: () => { tage = n; zeichne(); },
  }, `${n} Tage`)));
  zeichne();
  const knopf = h('button', { type: 'button', class: 'btn primaer gross' }, h('span', { html: icon('copy', 20) }), ' Diagnose kopieren');
  knopf.addEventListener('click', async () => {
    knopf.disabled = true; status.textContent = 'Sammle Daten …'; ausgabe.replaceChildren();
    try {
      const text = baueKurdiag(await sammleDiagnose(tage));
      if (await kopiere(text)) { status.textContent = ''; toast('Diagnose kopiert – im Claude-Code-Chat einfügen'); }
      else {
        status.textContent = 'Kopieren nicht möglich. Text unten markieren und kopieren:';
        const ta = h('textarea', { class: 'kurlog-ta', readonly: true, rows: '10' });
        ta.value = text;
        ta.addEventListener('focus', () => ta.select());
        ausgabe.replaceChildren(ta);
      }
    } catch (x) { status.textContent = 'Diagnose nicht möglich: ' + (x?.message || 'Fehler'); }
    knopf.disabled = false;
  });
  return h('details', { class: 'karte einst einst-details' },
    h('summary', null, h('span', { class: 'klein-titel' }, 'Diagnose für Claude Code'), h('span', { class: 'sum-pfeil', html: icon('down', 20) })),
    h('div', { class: 'einst-body' },
      h('p', { class: 'muted' }, 'Kopiert einen Textblock (Tageswerte, Herkunftsprotokoll, Sync-Stand) zur Fehlersuche, z. B. bei falschen Schritten. Enthält keine Zugangsdaten, keine E-Mail, keine Fotos.'),
      chips, knopf, status, ausgabe));
}
