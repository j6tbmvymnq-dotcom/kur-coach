// Screen "Heute": Ringe, nächster Termin, Zeitleiste, Schnellaktionen
import * as calc from '../calc.js';
import * as gym from '../gym.js';
import { icon } from './icons.js';
import { ki } from '../plattform.js';
import { h, zf, minZuHhmm, hhmm, toast, fehlerText } from './util.js';
import { ladeTag, slotStarts, zuWenigWarnung, ZIEL_TRAINING_MIN, naechsteVorlage, starteVorlage, ladeKraft } from './daten.js';
import * as db from '../db.js';
import { kraftSheet, schritteSheet, wiegenSheet, kurlogSheet, tagesstartKopieren, mahlzeitSheet, checkinSheet, sheet, fuss, feld, zahlInput } from './sheet.js';
import * as freizeit from './freizeit.js';
import { nachKurKarte } from './nachkur.js';
import { videoAusTermin } from '../kurlog.js';
import { protokolliere, stempel } from '../diagnose.js';

/** Ring; mit onclick wird der ganze Ring eine Tipp-Fläche */
function ring({ wert, ziel, farbe, label, gross, klein, onclick }) {
  const r = 42, u = 2 * Math.PI * r;
  const p = ziel > 0 ? Math.min(1, wert / ziel) : 0;
  const inhalt = [
    h('div', { class: 'ring-wrap' },
      h('span', { html: `<svg viewBox="0 0 100 100" class="ring" aria-hidden="true"><circle cx="50" cy="50" r="${r}" class="ring-bg"/><circle cx="50" cy="50" r="${r}" class="ring-fg" stroke="${farbe}" stroke-dasharray="${(p * u).toFixed(1)} ${u.toFixed(1)}" transform="rotate(-90 50 50)"/></svg>` }),
      h('div', { class: 'ring-mitte' }, h('strong', null, gross), h('span', null, klein))),
    h('div', { class: 'ring-label' }, label)];
  return onclick
    ? h('button', { type: 'button', class: 'ring-box ring-btn', onclick, 'aria-label': `${label}: eintragen` }, inhalt)
    : h('div', { class: 'ring-box' }, inhalt);
}

function kopfText(k, profil) {
  if (!profil?.kur_start) return 'Kur-Coach';
  if (k.status === 'vorher') {
    const n = calc.tageZwischen(calc.isoDatum(), profil.kur_start);
    return n === 1 ? 'Kur beginnt morgen' : `Kur beginnt in ${n} Tagen`;
  }
  if (k.status === 'vorbei') return 'Kur beendet';
  return `Tag ${k.tag}/${k.von}`;
}

/** Video-Knopf + Infozeile für Termine mit extra.video; null ohne gültiges Video */
export function videoBlock(t) {
  const v = videoAusTermin(t);
  if (!v) return null;
  const info = [v.titel, v.kanal, v.min ? `${v.min} min` : null].filter(Boolean).join(' · ');
  const a = h('a', { class: 'termin-video-knopf', href: v.url, target: '_blank', rel: 'noopener' }, 'Video starten');
  a.insertAdjacentHTML('afterbegin', icon('play', 20));
  return h('div', { class: 'termin-video' }, a, info ? h('small', { class: 'termin-video-info' }, info) : null);
}

/** Kraft-Slot: Anzeigetitel nach Rotation, Zustand und Knopf zum Aussetzen/Verschieben */
function kraftInfo(t, K) {
  const z = K?.map.get(t.id);
  if (!z) return { titel: t.titel, aus: false, knopf: null };
  const knopf = z.erledigt ? null : h('button', { type: 'button', class: 'btn klein kraft-knopf', onclick: () => kraftSheet(t, K) }, z.ausgesetzt ? 'Ausgesetzt – ändern' : 'Aussetzen / verschieben');
  return { titel: gym.anzeigeTitel(t, K.map), aus: z.ausgesetzt, knopf };
}

function zeitleiste(d, starts, K) {
  const jetzt = new Date();
  const nowMin = jetzt.getHours() * 60 + jetzt.getMinutes();
  const eintraege = [];
  for (const t of d.termine) {
    // geplantes Training grün, Therapie/Arzt/Kurs grau
    const art = t.kategorie === 'training' || t.kategorie === 'bewegung' ? 'training' : 'termin';
    const ki2 = kraftInfo(t, K);
    eintraege.push({ min: calc.zeitZuMin(t.start), art, titel: ki2.titel, aus: ki2.aus, knopf: ki2.knopf, sub: [ki2.aus ? 'ausgesetzt, Rest rückt nach' : null, t.ende ? `bis ${t.ende.slice(0, 5)}` : null, t.ort].filter(Boolean).join(' · '), zeit: t.start?.slice(0, 5), video: videoBlock(t) });
  }
  for (const t of d.trainings) {
    let min = null, zeit = null;
    if (t.start) { const dt = new Date(t.start); if (!isNaN(dt)) { min = dt.getHours() * 60 + dt.getMinutes(); zeit = hhmm(dt); } }
    eintraege.push({ min, art: t.art === 'sauna' ? 'sauna' : 'training', titel: t.titel || t.art || 'Training', sub: [calc.trainingNichtBeendet(t) ? 'nicht beendet' : calc.trainingMinuten(t) ? `${calc.trainingMinuten(t)} min` : null, t.kcal_watch ? `${t.kcal_watch} kcal` : null, t.quelle === 'apple-health' ? 'Health' : null].filter(Boolean).join(' · '), zeit });
  }
  for (const m of d.mahlzeiten) {
    eintraege.push({ min: calc.zeitZuMin(m.zeit), art: 'essen', titel: m.beschreibung || m.typ || 'Mahlzeit', sub: m.kcal != null ? `${zf(calc.zahl(m.kcal))} kcal` : '', zeit: m.zeit?.slice(0, 5) });
  }
  let n = 0;
  for (const s of calc.SLOTS) {
    if (starts[s] > nowMin && n < 3) { n++; eintraege.push({ min: starts[s], art: 'slot', titel: `Checkliste ${calc.SLOT_NAMEN[s]}`, sub: '', zeit: minZuHhmm(starts[s]), href: `#/checkliste/${s}` }); }
  }
  eintraege.sort((a, b) => (a.min ?? 9999) - (b.min ?? 9999));
  if (!eintraege.length) return h('p', { class: 'leer' }, 'Heute ist noch nichts eingetragen.');
  return h('ul', { class: 'zeit' }, eintraege.map((e) => {
    const inh = [h('span', { class: 'zeit-uhr' }, e.zeit || ''), h('span', { class: 'zeit-punkt' }),
      h('span', { class: 'zeit-text' }, h('strong', null, e.titel), e.sub ? h('small', null, e.sub) : null, e.video || null, e.knopf || null)];
    const vorbei = e.min != null && e.min < nowMin && e.art !== 'slot';
    return h('li', { class: `zeit-eintrag ${e.art}` + (vorbei ? ' vorbei' : '') + (e.aus ? ' ausgesetzt' : '') },
      e.href ? h('a', { href: e.href, class: 'zeit-zeile' }, inh) : h('div', { class: 'zeit-zeile' }, inh));
  }));
}

function werteSheet(d) {
  sheet('Werte manuell', (body, close) => {
    const t = d.tag || {};
    const schlaf = zahlInput(t.schlaf_min != null ? calc.runde(t.schlaf_min / 60, 1) : null, { platzhalter: 'z. B. 7,5' });
    const puls = zahlInput(t.ruhepuls, { ganz: true, platzhalter: 'Schläge/min' });
    const hrv = zahlInput(t.hrv_ms != null ? Math.round(t.hrv_ms) : null, { ganz: true, platzhalter: 'ms' });
    const energie = zahlInput(t.energie_1_5, { ganz: true, platzhalter: '1 bis 5' });
    const fb = h('p', { class: 'fehler', role: 'alert', hidden: true });
    const speichern = async () => {
      const f = {};
      const s = calc.zahl(schlaf.value), p = calc.zahl(puls.value), v = calc.zahl(hrv.value), e = calc.zahl(energie.value);
      if (s != null) { if (s < 0 || s > 24) { fb.textContent = 'Schlaf bitte in Stunden (0 bis 24).'; fb.hidden = false; return; } f.schlaf_min = Math.round(s * 60); }
      if (p != null) { if (p < 20 || p > 220) { fb.textContent = 'Ruhepuls bitte zwischen 20 und 220.'; fb.hidden = false; return; } f.ruhepuls = Math.round(p); }
      if (v != null) { if (v < 1 || v > 400) { fb.textContent = 'HRV bitte zwischen 1 und 400 ms.'; fb.hidden = false; return; } f.hrv_ms = Math.round(v); }
      if (e != null) { if (e < 1 || e > 5) { fb.textContent = 'Energie bitte von 1 bis 5.'; fb.hidden = false; return; } f.energie_1_5 = Math.round(e); }
      if (!Object.keys(f).length) { fb.textContent = 'Bitte mindestens einen Wert eintragen.'; fb.hidden = false; return; }
      const altTw = await db.get('tageswerte', d.datum);
      if (f.schlaf_min != null || f.ruhepuls != null || f.hrv_ms != null) { protokolliere('manuell', d.datum, altTw, f); f.extra = stempel(altTw?.extra, 'manuell'); }
      await db.patch('tageswerte', d.datum, { datum: d.datum, ...f });
      close();
      window.dispatchEvent(new HashChangeEvent('hashchange'));
    };
    body.append(feld('Schlaf (Stunden)', schlaf), feld('Ruhepuls', puls), feld('HRV (ms)', hrv), feld('Energie (1 bis 5)', energie), fb,
      fuss(h('button', { type: 'button', class: 'btn primaer gross', onclick: speichern }, 'Speichern')));
  });
}


/** Ampel als kleine Pille neben dem Datum; Tipp öffnet das Werte-Sheet */
function ampelPille(d) {
  const r = d.readiness || { ampel: null, gruende: [] };
  const farbe = { gruen: 'var(--accent)', gelb: 'var(--orange)', rot: '#e5534b', kalibrierung: 'var(--muted, #8a8f98)' }[r.ampel] || 'var(--muted, #8a8f98)';
  const wort = { gruen: 'Gut erholt', gelb: 'Etwas gebremst', rot: 'Erholung zuerst', kalibrierung: 'Sammle Daten' }[r.ampel] || 'Keine Watch-Daten';
  return h('button', { type: 'button', class: 'ampel-pille', 'aria-label': `${wort} – Werte eintragen`, onclick: () => werteSheet(d) },
    h('span', { class: 'ampel-punkt', style: `background:${farbe}`, 'aria-hidden': 'true' }), wort);
}

/** Nächster Termin ab jetzt (Therapieplan/Training), sonst nächste Checkliste; null, wenn nichts mehr ansteht */
function naechsterTerminZeile(d, starts) {
  const jetzt = new Date();
  const nowMin = jetzt.getHours() * 60 + jetzt.getMinutes();
  const kommend = d.termine.map((t) => ({ t, min: calc.zeitZuMin(t.start) })).filter((x) => x.min != null && x.min > nowMin).sort((a, b) => a.min - b.min)[0];
  if (kommend) {
    const t = kommend.t;
    const sub = [t.ende ? `bis ${t.ende.slice(0, 5)}` : null, t.ort].filter(Boolean).join(' · ');
    return h('div', { class: 'karte naechster' }, h('span', { class: 'naechster-uhr' }, t.start.slice(0, 5)),
      h('span', { class: 'naechster-text' }, h('small', { class: 'muted' }, 'Nächster Termin'), h('strong', null, t.titel || 'Termin'), sub ? h('small', { class: 'muted' }, sub) : null, videoBlock(t)));
  }
  const slot = calc.SLOTS.find((s) => starts[s] > nowMin);
  if (!slot) return null;
  return h('a', { href: `#/checkliste/${slot}`, class: 'karte naechster' }, h('span', { class: 'naechster-uhr' }, minZuHhmm(starts[slot])),
    h('span', { class: 'naechster-text' }, h('small', { class: 'muted' }, 'Als Nächstes'), h('strong', null, `Checkliste ${calc.SLOT_NAMEN[slot]}`)));
}

// Ausblick: Termine des nächsten Tages (Therapieplan + geplantes Training); bei leerem Plan keine Karte
async function morgenKarte(d, K) {
  const morgen = calc.addTage(d.datum, 1);
  const kt = calc.kurTag(d.profil?.kur_start, morgen, d.profil?.kur_tage || 21);
  if (d.profil?.kur_start && kt.status === 'vorbei') return null;
  let termine = [];
  try { termine = await db.byDatum('termine', morgen); } catch { termine = []; }
  if (!termine.length) return null;
  termine.sort((a, b) => (a.start || '').localeCompare(b.start || ''));
  const datumText = new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date(morgen + 'T12:00:00'));
  const titel = 'Morgen' + (kt?.status === 'laeuft' ? ` · Tag ${kt.tag}` : '') + ` · ${datumText}`;
  const inhalt = h('ul', { class: 'zeit' }, termine.map((t) => {
    const art = t.kategorie === 'training' || t.kategorie === 'bewegung' ? 'training' : 'termin';
    const ki2 = kraftInfo(t, K);
    const sub = [ki2.aus ? 'ausgesetzt, Rest rückt nach' : null, t.ende ? `bis ${t.ende.slice(0, 5)}` : null, t.ort].filter(Boolean).join(' · ');
    return h('li', { class: `zeit-eintrag ${art}` + (ki2.aus ? ' ausgesetzt' : '') }, h('div', { class: 'zeit-zeile' },
      h('span', { class: 'zeit-uhr' }, t.start?.slice(0, 5) || ''), h('span', { class: 'zeit-punkt' }),
      h('span', { class: 'zeit-text' }, h('strong', null, ki2.titel || 'Termin'), sub ? h('small', null, sub) : null, videoBlock(t), ki2.knopf)));
  }));
  // Hinweis nur, wenn morgen ein Training ohne Rotationsnamen steht (Kraft-Slots heißen schon richtig)
  let rot = null;
  try {
    if (termine.some((t) => t.kategorie === 'training') && !termine.some((t) => K?.map.has(t.id))) {
      const k = await gym.ladeUebungen(db);
      const key = gym.naechsteVorlageKey(Object.keys(k.vorlagen), await gym.rotationsTrainings(db), morgen);
      if (key) rot = h('p', { class: 'muted klein-text' }, `Nächstes Krafttraining nach Rotation: ${k.vorlagen[key].name}`);
    }
  } catch { rot = null; }
  return h('div', { class: 'karte' }, h('h2', { class: 'klein-titel' }, titel), inhalt, rot);
}

/** Hauptknopf: nächste Vorlage direkt starten, laufendes Training fortsetzen */
function trainingKnopf(nv) {
  if (nv?.laufend) {
    return h('a', { href: '#/studio', class: 'btn primaer gross training-btn' }, h('span', { html: icon('dumbbell', 24) }), ' Training fortsetzen');
  }
  if (!nv?.key) {
    return h('a', { href: '#/studio', class: 'btn primaer gross training-btn' }, h('span', { html: icon('dumbbell', 24) }), ' Training starten');
  }
  const knopf = h('button', { type: 'button', class: 'btn primaer gross training-btn' }, h('span', { html: icon('dumbbell', 24) }), ` ${nv.name} starten`);
  knopf.addEventListener('click', async () => {
    knopf.disabled = true;
    try {
      await starteVorlage(nv.key, nv.vorlagen);
      location.hash = '#/studio';
    } catch (e) { knopf.disabled = false; toast('Start fehlgeschlagen: ' + fehlerText(e)); }
  });
  return knopf;
}

export async function render(el) {
  const d = await ladeTag();
  const warn = await zuWenigWarnung(d);
  const { ziele, summe, tag } = d;
  const starts = slotStarts(d.einst);
  const kcalZiel = ziele.kcal;
  const proteinZiel = ziele.makros?.protein ?? null;

  let nv = null;
  try { nv = await naechsteVorlage(); } catch { nv = null; }
  let K = null;
  try { K = await ladeKraft(d.datum); } catch { K = null; }

  const kcalRest = kcalZiel != null ? kcalZiel - summe.kcal : null;
  const hinweise = [];
  if (!d.messung) hinweise.push('Trage zuerst dein Gewicht ein (Wiegen eintragen). Dann kann ich dein Kalorienziel berechnen.');
  else if (kcalZiel == null) hinweise.push('Das Kalorienziel kann noch nicht berechnet werden. Bitte Profil in den Einstellungen prüfen.');

  const ringe = h('div', { class: 'ringe' },
    ring({
      wert: summe.kcal, ziel: kcalZiel, farbe: 'var(--orange)', label: 'Kalorien', onclick: () => mahlzeitSheet(),
      gross: kcalZiel != null ? zf(Math.abs(kcalRest)) : zf(summe.kcal),
      klein: kcalZiel == null ? 'kcal gegessen' : kcalRest >= 0 ? 'kcal übrig' : 'kcal drüber',
    }),
    ring({ wert: summe.protein, ziel: proteinZiel, farbe: 'var(--accent)', label: 'Protein', gross: zf(summe.protein), klein: proteinZiel ? `von ${zf(proteinZiel)} g` : 'g (Ziel offen)' }),
    ring({ wert: tag.schritte || 0, ziel: ziele.schritte, farbe: 'var(--blau)', label: 'Schritte', gross: zf(tag.schritte || 0), klein: `von ${zf(ziele.schritte)}`, onclick: () => schritteSheet() }),
    ring({ wert: d.trainingMin, ziel: ZIEL_TRAINING_MIN, farbe: '#9be07a', label: 'Training', gross: zf(d.trainingMin), klein: `von ${ZIEL_TRAINING_MIN} min` }));

  const empf = d.readiness?.ampel === 'gelb' || d.readiness?.ampel === 'rot' ? calc.READINESS_TEXT[d.readiness.ampel] : null;
  const kopf = h('div', { class: 'heute-voll heute-kopf-block' },
    h('div', { class: 'heute-kopf' },
      h('h1', { class: 'titel gross' }, kopfText(d.kurtag, d.profil)),
      h('div', { class: 'heute-datum-zeile' },
        h('span', { class: 'muted' }, new Intl.DateTimeFormat('de-DE', { weekday: 'long', day: 'numeric', month: 'long' }).format(new Date())),
        ampelPille(d))),
    empf ? h('p', { class: 'muted klein-text' }, empf) : null,
    warn ? h('div', { class: 'warnung-box', role: 'alert' }, h('span', { html: icon('alert', 22) }),
      h('p', null, 'Seit zwei Tagen liegst du deutlich unter deinem Kalorienziel (mehr als 1.000 kcal). Iss ausreichend, Muskeln und Energie brauchen das.')) : null,
    hinweise.map((t) => h('div', { class: 'info-box' }, h('span', { html: icon('scale', 22) }), h('p', null, t))));

  const naechster = naechsterTerminZeile(d, starts);
  const ringeBlock = h('div', { class: 'heute-voll spalte' }, h('div', { class: 'karte' }, ringe), naechster);

  const links = h('div', { class: 'spalte' },
    trainingKnopf(nv),
    h('div', { class: 'aktionen-zeile' },
      h('button', { type: 'button', class: 'btn klein', onclick: () => wiegenSheet() }, h('span', { html: icon('scale', 18) }), ' Wiegen'),
      h('button', { type: 'button', class: 'btn klein', onclick: () => mahlzeitSheet() }, h('span', { html: icon('food', 18) }), ' Mahlzeit'),
      h('button', { type: 'button', class: 'btn klein', onclick: () => checkinSheet() }, h('span', { html: icon('check', 18) }), ' Check-in')),
    h('div', { class: 'bruecke' },
      h('span', { class: 'muted klein-text' }, `${ki()}-Brücke`),
      h('div', { class: 'aktionen-zeile' },
        h('button', { type: 'button', class: 'btn klein', onclick: () => tagesstartKopieren() }, h('span', { html: icon('copy', 18) }), ' ' + calc.kontextName()),
        h('button', { type: 'button', class: 'btn klein', onclick: () => kurlogSheet() }, h('span', { html: icon('upload', 18) }), ' KURLOG'))));

  const rechts = h('div', { class: 'spalte' });
  // Abend-Check-in als kleine Karte ab 18 Uhr, solange noch nichts erfasst ist
  const eingetragen = tag.stimmung_1_5 != null || tag.hunger_1_5 != null || tag.extra?.muskelkater != null;
  if (new Date().getHours() >= 18 && !eingetragen) {
    rechts.append(h('button', { type: 'button', class: 'karte checkin-karte', onclick: () => checkinSheet() },
      h('span', { html: icon('check', 24) }), h('span', { class: 'checkin-text' }, h('strong', null, 'Abend-Check-in'), h('small', { class: 'muted' }, 'Stimmung, Energie, Hunger – 30 Sekunden'))));
  }
  rechts.append(h('div', { class: 'karte' }, h('h2', { class: 'klein-titel' }, 'Zeitleiste heute'), zeitleiste(d, starts, K)));

  try { const m = await morgenKarte(d, K); if (m) rechts.append(m); } catch { /* Ausblick optional */ }

  try { const nk = await nachKurKarte(d); if (nk) rechts.append(nk); } catch { /* optional */ }

  // Freizeit-Tipp nur, wenn die Logik etwas Zukünftiges liefert (tippFuerHeute bevorzugt, sonst tipp)
  let tipp = null;
  try {
    const fn = freizeit.tippFuerHeute || freizeit.tipp;
    tipp = fn ? await fn(new Date()) : null;
  } catch { tipp = null; }
  if (tipp && tipp.titel) {
    rechts.append(h('a', { href: '#/freizeit', class: 'karte fz-tipp' }, h('span', { html: icon('compass', 26) }),
      h('span', { class: 'fz-kopf-text fz-spalte' }, h('span', { class: 'muted' }, 'Freizeit-Tipp'), h('strong', null, tipp.titel), tipp.text ? h('span', null, tipp.text) : null)));
  }
  el.append(h('div', { class: 'seite heute' }, kopf, ringeBlock, links, rechts));
}
