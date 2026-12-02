// kurlog.js – KURLOG-Parser/Import und KURKONTEXT-Erzeugung (reine Funktionen, kein DOM, keine DB-Importe)
import { zahl, minutenText } from './calc.js';
import { ki } from './plattform.js';
import { HEALTH_FELDER, protokolliere, stempel } from './diagnose.js';

const DATUM_RE = /^\d{4}-\d{2}-\d{2}$/;

// ---------------------------------------------------------------- Parser

/** Entfernt Kommas vor } oder ] (außerhalb von Strings). */
function ohneTrailingKommas(s) {
  let out = '';
  let inStr = false;
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inStr) {
      out += c;
      if (c === '\\') { out += s[++i] ?? ''; } else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') { inStr = true; out += c; continue; }
    if (c === ',') {
      let j = i + 1;
      while (j < s.length && /\s/.test(s[j])) j++;
      if (s[j] === '}' || s[j] === ']') continue;
    }
    out += c;
  }
  return out;
}

/** Klammerzählung ab erster Klammer nach pos (Strings beachtet). */
function extrahiereJson(text, pos) {
  const start = text.indexOf('{', pos);
  if (start < 0) return { fehler: 'kein' };
  let tiefe = 0, inStr = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (inStr) {
      if (c === '\\') i++;
      else if (c === '"') inStr = false;
      continue;
    }
    if (c === '"') inStr = true;
    else if (c === '{') tiefe++;
    else if (c === '}') {
      tiefe--;
      if (tiefe === 0) return { json: text.slice(start, i + 1), ende: i + 1 };
    }
  }
  return { fehler: 'offen' };
}

function versuche(text, pos) {
  const r = extrahiereJson(text, pos);
  if (r.fehler) return r;
  try {
    return { obj: JSON.parse(ohneTrailingKommas(r.json)), ende: r.ende };
  } catch (e) {
    return { fehler: 'json', meldung: e.message, ende: r.ende };
  }
}

export function parseKurlog(text) {
  const t = String(text ?? '');
  if (!t.trim()) return { ok: false, daten: null, fehler: 'Der Text ist leer. Bitte den KURLOG-Block aus der ' + ki() + '-Antwort einfügen.' };
  // Zeichenweise 1:1-Ersetzung typografischer Anführungszeichen, Indizes bleiben gleich
  const t2 = t.replace(/[„“”‟″«»]/g, '"');
  const re = /KURLOG\s*v1/gi;
  const treffer = [];
  let m;
  while ((m = re.exec(t)) !== null) treffer.push(m.index + m[0].length);
  // Ohne Kopfzeile: reines JSON mit bekannten Listen akzeptieren (Claude lässt „KURLOG v1“ manchmal weg)
  if (!treffer.length && /"(mahlzeiten|messungen|trainings|termine|schritte|tag|plan|loeschen|gym|kraft)"\s*:/.test(t2)) {
    const i = t2.indexOf('{');
    if (i >= 0) treffer.push(i);
  }
  if (!treffer.length) {
    return { ok: false, daten: null, fehler: 'Kein KURLOG-Block gefunden. Der Text muss „KURLOG v1“ enthalten, direkt gefolgt vom JSON in geschweiften Klammern.' };
  }
  const bloecke = [];
  const fehler = [];
  let bis = 0;
  treffer.forEach((pos, i) => {
    if (pos < bis) return; // liegt innerhalb eines bereits gelesenen JSON
    let r = versuche(t, pos);
    if (!r.obj) {
      const r2 = versuche(t2, pos);
      if (r2.obj) r = r2;
    }
    if (r.obj && typeof r.obj === 'object' && !Array.isArray(r.obj)) {
      bloecke.push(r.obj);
      bis = r.ende;
    } else if (r.fehler === 'kein') {
      fehler.push(`Block ${i + 1}: Nach „KURLOG v1“ folgt kein JSON (keine geschweifte Klammer gefunden).`);
    } else if (r.fehler === 'offen') {
      fehler.push(`Block ${i + 1}: Das JSON ist unvollständig (Klammer wird nicht geschlossen). Wurde die Antwort abgeschnitten? Bitte den ganzen Block kopieren.`);
    } else {
      fehler.push(`Block ${i + 1}: Das JSON ist fehlerhaft (${r.meldung || 'ungültige Struktur'}). Bitte ${ki()} bitten, den KURLOG erneut auszugeben.`);
    }
  });
  if (fehler.length) return { ok: false, daten: null, fehler: fehler.join('\n') };
  return { ok: true, daten: mergeBloecke(bloecke), fehler: null };
}

function mergeBloecke(bloecke) {
  const d = { version: 1 };
  const listen = ['mahlzeiten', 'messungen', 'trainings', 'termine', 'schritte'];
  listen.forEach(k => { d[k] = []; });
  d.tag = [];
  for (const b of bloecke) {
    for (const [k, v] of Object.entries(b)) {
      if (listen.includes(k)) d[k].push(...(Array.isArray(v) ? v : [v]));
      else if (k === 'tag') d.tag.push(...(Array.isArray(v) ? v : [v]));
      else if (k !== 'version') d[k] = v;
    }
  }
  return d;
}

// ---------------------------------------------------------------- Normalisieren

const slug = s => String(s ?? '').toLowerCase()
  .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');

const istObj = o => o && typeof o === 'object' && !Array.isArray(o);
const txt = v => (v == null || v === '' ? undefined : String(v));
const ZEIT_RE = /^(\d{1,2}):(\d{2})/;

function zeitNorm(v) {
  const m = ZEIT_RE.exec(String(v ?? '').trim());
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : undefined;
}

/** Lokales datum + 'HH:MM' -> ISO-Zeitstempel (UTC-Darstellung der lokalen Zeit). */
function lokalIso(datum, hhmm, plusMin = 0) {
  const [y, mo, d] = datum.split('-').map(Number);
  const [h, mi] = hhmm.split(':').map(Number);
  return new Date(y, mo - 1, d, h, mi + plusMin, 0).toISOString();
}

/** Baut Zeile: bekannte Felder typisiert, Rest -> extra. */
function baueZeile(roh, spec, ausschluss = []) {
  const row = {};
  const extra = {};
  for (const [k, v] of Object.entries(roh)) {
    if (ausschluss.includes(k)) continue;
    const typ = spec[k];
    if (!typ) { extra[k] = v; continue; }
    if (typ === 'z') { const n = zahl(v); if (n != null) row[k] = n; }
    else if (typ === 't') { const s = txt(v); if (s !== undefined) row[k] = s; }
    else if (typ === 'raw') { if (v != null) row[k] = v; }
  }
  return { row, extra };
}

const SPEC = {
  mahlzeiten: { id: 't', datum: 't', zeit: 't', typ: 't', beschreibung: 't', komponenten: 'raw', kcal: 'z', protein: 'z', kh: 'z', fett: 'z', konfidenz: 't', notiz: 't' },
  messungen: { id: 't', datum: 't', zeit: 't', bedingung: 't', gewicht: 'z', kfa: 'z', fettmasse: 'z', muskelmasse: 'z', koerperwasser: 'z', viszeralfett: 'z', ruhepuls: 'z', quelle: 't', notiz: 't' },
  trainings: { id: 't', datum: 't', minuten: 'z', art: 't', titel: 't', vorlage: 't', intensitaet: 't', kcal_watch: 'z', puls_avg: 'z', quelle: 't', notiz: 't' },
  termine: { id: 't', datum: 't', start: 't', ende: 't', titel: 't', kategorie: 't', ort: 't', notiz: 't' },
  tageswerte: { datum: 't', schritte: 'z', aktive_kcal: 'z', ruhepuls: 'z', hrv_ms: 'z', schlaf_min: 'z', wasser_ml: 'z', stimmung_1_5: 'z', energie_1_5: 'z', hunger_1_5: 'z', alkohol: 'raw', notiz: 't' },
};

const VIDEO_HOSTS = ['youtube.com', 'www.youtube.com', 'm.youtube.com', 'youtu.be'];

/** Prüft ein Termin-Video { url, titel?, kanal?, min? }. Nur https + YouTube-Host. -> { ok, video, fehler } */
export function pruefeVideo(v) {
  if (!istObj(v)) return { ok: false, video: null, fehler: 'kein Objekt' };
  let u;
  try { u = new URL(String(v.url ?? '').trim()); } catch { return { ok: false, video: null, fehler: 'URL nicht lesbar' }; }
  if (u.protocol !== 'https:') return { ok: false, video: null, fehler: 'nur https erlaubt' };
  if (!VIDEO_HOSTS.includes(u.hostname.toLowerCase())) return { ok: false, video: null, fehler: `Host „${u.hostname}“ nicht erlaubt` };
  const video = { url: u.href };
  const titel = txt(v.titel), kanal = txt(v.kanal), min = zahl(v.min);
  if (titel) video.titel = titel;
  if (kanal) video.kanal = kanal;
  if (min != null && min > 0) video.min = Math.round(min);
  return { ok: true, video, fehler: null };
}

/** Gültiges Video eines Termins (extra.video) oder null. */
export function videoAusTermin(t) {
  const r = pruefeVideo(t?.extra?.video);
  return r.ok ? r.video : null;
}

export function normalisiere(daten) {
  const out = { mahlzeiten: [], messungen: [], trainings: [], termine: [], tageswerte: [], warnungen: [] };
  const d = istObj(daten) ? daten : {};
  const liste = v => (v == null ? [] : Array.isArray(v) ? v : [v]);
  const warn = (s) => out.warnungen.push(s);
  const labels = { mahlzeiten: 'Mahlzeit', messungen: 'Messung', trainings: 'Training', termine: 'Termin' };
  const genutzt = {};

  function gemeinsam(tab, roh, i) {
    const label = `${labels[tab]} ${i + 1}`;
    if (!istObj(roh)) { warn(`${label}: kein gültiger Eintrag – übersprungen.`); return null; }
    const datum = txt(roh.datum);
    if (!datum) { warn(`${label}: ohne Datum – übersprungen.`); return null; }
    if (!DATUM_RE.test(datum)) { warn(`${label}: Datum „${datum}“ ist nicht im Format JJJJ-MM-TT – übersprungen.`); return null; }
    return { label, datum };
  }

  function idFinal(tab, roh, basis) {
    let id = txt(roh.id);
    const set = (genutzt[tab] ||= new Set());
    if (!id) {
      // Doppelte automatisch erzeugte IDs im selben Import deterministisch nach Reihenfolge unterscheiden
      let n = 2, kand = basis;
      while (set.has(kand)) kand = `${basis}-${n++}`;
      id = kand;
    }
    set.add(id);
    return id;
  }

  const ersetzeOderAnhaengen = (arr, row, key) => {
    const i = arr.findIndex(r => r[key] === row[key]);
    if (i >= 0) arr[i] = row; else arr.push(row);
  };

  liste(d.mahlzeiten).forEach((roh, i) => {
    const g = gemeinsam('mahlzeiten', roh, i); if (!g) return;
    const { row, extra } = baueZeile(roh, SPEC.mahlzeiten, ['extra']);
    if (istObj(roh.extra)) Object.assign(extra, roh.extra);
    if (row.zeit) row.zeit = zeitNorm(row.zeit) ?? row.zeit;
    row.id = idFinal('mahlzeiten', roh, [g.datum, slug(roh.typ) || 'mahlzeit', (zeitNorm(roh.zeit) || '').replace(':', '')].filter(Boolean).join('-'));
    if (Object.keys(extra).length) row.extra = extra;
    ersetzeOderAnhaengen(out.mahlzeiten, row, 'id');
  });

  liste(d.messungen).forEach((roh, i) => {
    const g = gemeinsam('messungen', roh, i); if (!g) return;
    const { row, extra } = baueZeile(roh, SPEC.messungen);
    if (row.zeit) row.zeit = zeitNorm(row.zeit) ?? row.zeit;
    row.id = idFinal('messungen', roh, [g.datum, (zeitNorm(roh.zeit) || '').replace(':', '') || slug(roh.bedingung) || 'messung'].join('-'));
    if (Object.keys(extra).length) row.extra = extra;
    ersetzeOderAnhaengen(out.messungen, row, 'id');
  });

  liste(d.trainings).forEach((roh, i) => {
    const g = gemeinsam('trainings', roh, i); if (!g) return;
    const { row, extra } = baueZeile(roh, SPEC.trainings, ['start', 'ende', 'uebungen']);
    if (roh.uebungen != null) extra.uebungen = roh.uebungen;
    const st = zeitNorm(roh.start);
    if (st) {
      row.start = lokalIso(g.datum, st);
      const en = zeitNorm(roh.ende);
      if (en) row.ende = lokalIso(g.datum, en);
      else if (row.minuten != null) row.ende = lokalIso(g.datum, st, row.minuten);
    } else if (roh.start != null && roh.start !== '') {
      const dt = new Date(roh.start);
      if (!isNaN(dt)) row.start = dt.toISOString();
      else warn(`${g.label}: Startzeit „${roh.start}“ nicht lesbar – ohne Startzeit übernommen.`);
      if (roh.ende != null && !isNaN(new Date(roh.ende))) row.ende = new Date(roh.ende).toISOString();
    }
    row.id = idFinal('trainings', roh, [g.datum, slug(roh.titel) || slug(roh.art) || 'training'].join('-'));
    if (Object.keys(extra).length) row.extra = extra;
    ersetzeOderAnhaengen(out.trainings, row, 'id');
  });

  liste(d.termine).forEach((roh, i) => {
    const g = gemeinsam('termine', roh, i); if (!g) return;
    const { row, extra } = baueZeile(roh, SPEC.termine, ['extra']);
    if (istObj(roh.extra)) Object.assign(extra, roh.extra);
    if (extra.video !== undefined) {
      const pv = pruefeVideo(extra.video);
      if (pv.ok) extra.video = pv.video;
      else { delete extra.video; warn(`${g.label}: Video verworfen (${pv.fehler}).`); }
    }
    if (row.start) row.start = zeitNorm(row.start) ?? row.start;
    if (row.ende) row.ende = zeitNorm(row.ende) ?? row.ende;
    row.id = idFinal('termine', roh, [g.datum, (zeitNorm(roh.start) || '').replace(':', ''), slug(roh.titel) || 'termin'].filter(Boolean).join('-'));
    if (Object.keys(extra).length) row.extra = extra;
    ersetzeOderAnhaengen(out.termine, row, 'id');
  });

  // Tageswerte (tag + schritte), pro Datum zusammenführen
  const tw = new Map();
  const mische = (datum, felder, extra) => {
    const cur = tw.get(datum) || { datum };
    Object.assign(cur, felder);
    if (extra && Object.keys(extra).length) cur.extra = { ...(cur.extra || {}), ...extra };
    tw.set(datum, cur);
  };
  liste(d.tag).forEach((roh, i) => {
    if (!istObj(roh)) { warn(`Tag ${i + 1}: kein gültiger Eintrag – übersprungen.`); return; }
    const datum = txt(roh.datum);
    if (!datum || !DATUM_RE.test(datum)) { warn(`Tag ${i + 1}: ohne gültiges Datum – übersprungen.`); return; }
    const { row, extra } = baueZeile(roh, SPEC.tageswerte, ['datum']);
    if (roh.schlaf_stunden != null && row.schlaf_min == null) {
      const h = zahl(roh.schlaf_stunden);
      if (h != null) row.schlaf_min = Math.round(h * 60);
    }
    delete extra.schlaf_stunden;
    mische(datum, row, extra);
  });
  liste(d.schritte).forEach((roh, i) => {
    if (!istObj(roh)) { warn(`Schritte ${i + 1}: kein gültiger Eintrag – übersprungen.`); return; }
    const datum = txt(roh.datum);
    if (!datum || !DATUM_RE.test(datum)) { warn(`Schritte ${i + 1}: ohne gültiges Datum – übersprungen.`); return; }
    const n = zahl(roh.anzahl ?? roh.schritte);
    if (n == null) { warn(`Schritte ${i + 1}: keine Anzahl – übersprungen.`); return; }
    mische(datum, { schritte: n }, null);
  });
  out.tageswerte = [...tw.values()];
  if (istObj(d.plan)) out.plan = d.plan; // wird in der Oberfläche gegen den Katalog geprüft (plan.js)
  if (istObj(d.gym)) {
    const bekannt = ['aufwaermen', 'tauschen', 'statistik_ab', 'startgewicht', 'notiz'];
    for (const k of Object.keys(d.gym)) if (!bekannt.includes(k)) warn(`gym: unbekannter Schlüssel „${k}“ ignoriert`);
    out.gym = d.gym; // wird in der Oberfläche gegen den Katalog geprüft (gym.pruefeGym)
  }
  if (istObj(d.kraft)) out.kraft = d.kraft; // wird in der Oberfläche gegen die Termine geprüft (gym.pruefeKraft)
  // loeschen: { termine: ['id', ...], mahlzeiten: [...], trainings: [...], messungen: [...] } -> weich löschen
  if (istObj(d.loeschen)) {
    const del = {};
    for (const tab of ['mahlzeiten', 'messungen', 'trainings', 'termine']) {
      const ids = liste(d.loeschen[tab]).map((x) => String(x ?? '').trim()).filter(Boolean);
      if (ids.length) del[tab] = [...new Set(ids)];
    }
    for (const k of Object.keys(d.loeschen)) if (!['mahlzeiten', 'messungen', 'trainings', 'termine'].includes(k)) warn(`loeschen: unbekannte Tabelle „${k}“ ignoriert`);
    if (Object.keys(del).length) out.loeschen = del;
  }
  return out;
}

// ---------------------------------------------------------------- Vorschau / Übernahme

export function vorschauText(norm) {
  const defs = [['mahlzeiten', 'Mahlzeit', 'Mahlzeiten'], ['messungen', 'Messung', 'Messungen'],
    ['trainings', 'Training', 'Trainings'], ['termine', 'Termin', 'Termine'], ['tageswerte', 'Tageswert', 'Tageswerte']];
  const teile = [];
  let summe = 0;
  for (const [k, s, p] of defs) {
    const n = norm?.[k]?.length || 0;
    if (n > 0) { teile.push(`${n} ${n === 1 ? s : p}`); summe += n; }
  }
  if (norm?.plan) { teile.push('Planänderung'); summe += 1; }
  const gymZeilen = norm?.gymGeprueft?.zeilen;
  if (norm?.gym && !gymZeilen) { teile.push('Gym-Einstellungen'); summe += 1; }
  const kraftZeilen = norm?.kraftGeprueft?.zeilen;
  if (norm?.kraft && !kraftZeilen) { teile.push('Krafttraining-Änderung'); summe += 1; }
  const zusatz = [...(gymZeilen || []), ...(kraftZeilen || [])];
  const mitGym = (t) => (zusatz.length ? [t, ...zusatz].join('\n') : t);
  const nDel = Object.values(norm?.loeschen || {}).reduce((a, l) => a + l.length, 0);
  if (!teile.length && nDel) return mitGym(`${nDel} ${nDel === 1 ? 'Eintrag wird' : 'Einträge werden'} gelöscht`);
  if (nDel) return mitGym(`${teile.join(', ')} ${summe === 1 ? 'wird' : 'werden'} übernommen, ${nDel} gelöscht`);
  if (!teile.length) return zusatz.length ? zusatz.join('\n') : 'Nichts zu übernehmen';
  return mitGym(`${teile.join(', ')} ${summe === 1 ? 'wird' : 'werden'} übernommen`);
}

export async function uebernehmen(norm, db) {
  let n = 0;
  for (const tab of ['mahlzeiten', 'messungen', 'trainings', 'termine']) {
    for (const row of norm[tab] || []) {
      // Termin mit extra (z. B. video): bestehendes extra der gleichen id erhalten und mergen
      if (tab === 'termine' && row.extra && typeof db.get === 'function') {
        try { const alt = await db.get('termine', row.id); if (alt?.extra) row.extra = { ...alt.extra, ...row.extra }; } catch { /* ohne Merge weiter */ }
      }
      await db.put(tab, row); n++;
    }
  }
  for (const row of norm.tageswerte || []) {
    const { datum, ...felder } = row;
    let alt = null;
    if (typeof db.get === 'function') { try { alt = await db.get('tageswerte', datum); } catch { alt = null; } }
    // extra ersetzt beim Patch das ganze Objekt: vorher lokal lesen und mergen
    if (felder.extra && alt) felder.extra = { ...(alt.extra || {}), ...felder.extra };
    // Herkunft für das Protokoll (Server-ingest_log liest extra._quelle); nur bei Gesundheitswerten
    if (HEALTH_FELDER.some((f) => f in felder)) felder.extra = stempel({ ...(alt?.extra || {}), ...(felder.extra || {}) }, 'kurlog');
    protokolliere('kurlog', datum, alt, felder);
    await db.patch('tageswerte', datum, { datum, ...felder });
    n++;
  }
  for (const [tab, ids] of Object.entries(norm.loeschen || {})) {
    for (const id of ids) { await db.remove(tab, id); n++; }
  }
  return n;
}

// ---------------------------------------------------------------- KURKONTEXT

const fehlt = v => v == null || v === '' || (typeof v === 'number' && !isFinite(v));
const dez = (v, stellen) => {
  const n = zahl(v);
  return n == null ? '–' : n.toFixed(stellen).replace('.', ',');
};
const ganz = v => { const n = zahl(v); return n == null ? '–' : String(Math.round(n)); };
const tausend = v => { const n = zahl(v); return n == null ? '–' : String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '.'); };
const txtOderStrich = v => (fehlt(v) ? '–' : String(v));

const TYP_NAMEN = { fruehstueck: 'Frühstück', mittag: 'Mittag', abendessen: 'Abendessen', snack: 'Snack' };

/** Block "jetzt": Ist-Stand von heute (nur vorhandene Werte). Fehler -> leer, der Rest des KURKONTEXT bleibt nutzbar. */
export function jetztZeilen(j, s = {}) {
  const out = [];
  try {
    if (j && typeof j === 'object') {
      const zl = [];
      const sc = j.schritte;
      if (sc && !fehlt(sc.ist ?? sc.ziel)) {
        const ziel = fehlt(sc.ziel) ? '' : `/${tausend(sc.ziel)}`;
        const fe = !fehlt(sc.fehlen) ? (sc.fehlen > 0 ? ` (fehlen ${tausend(sc.fehlen)}${fehlt(sc.km) ? '' : ` ≈ ${dez(sc.km, 1)} km`})` : ' (Ziel erreicht)') : '';
        zl.push(`schritte ${tausend(sc.ist ?? 0)}${ziel}${fe}`);
      }
      if (j.kcal) zl.push(`kcal ${tausend(j.kcal.ist)}${fehlt(j.kcal.ziel) ? '' : `/${tausend(j.kcal.ziel)}`}${fehlt(j.kcal.uebrig) ? '' : ` (${j.kcal.uebrig >= 0 ? 'übrig' : 'drüber'} ${tausend(Math.abs(j.kcal.uebrig))})`}`);
      if (j.protein) zl.push(`protein ${ganz(j.protein.ist)}${fehlt(j.protein.ziel) ? '' : `/${ganz(j.protein.ziel)}`} g${!fehlt(j.protein.fehlen) && j.protein.fehlen > 0 ? ` (fehlen ${ganz(j.protein.fehlen)})` : ''}`);
      if (!fehlt(j.aktiveKcal)) zl.push(`aktive_kcal ${tausend(j.aktiveKcal)}`);
      if (!fehlt(j.trainingsMin)) zl.push(`trainingsminuten ${ganz(j.trainingsMin)}`);
      if (!fehlt(j.wasserMl)) zl.push(`wasser ${dez(j.wasserMl / 1000, 1)} l`);
      if (!fehlt(j.schrittlaengeM)) zl.push(`schrittlaenge ${dez(j.schrittlaengeM, 2)} m`);
      if (zl.length) out.push(`stand_heute (${txtOderStrich(j.uhrzeit)}): ${zl.join(' | ')}`);
      const er = (Array.isArray(j.erledigt) ? j.erledigt : []).map((e) => {
        const dauer = fehlt(e.min) ? null : `${ganz(e.min)} min`;
        if (e.laeuft) return `${e.titel} läuft seit ${txtOderStrich(e.von)}`;
        const zeit = e.von && e.bis ? ` ${e.von}–${e.bis}` : '';
        const det = [dauer, e.saetze ? `${e.saetze} Arbeitssätze` : null].filter(Boolean).join(', ');
        return `${e.titel}${zeit}${det ? ` (${det})` : ''}${e.health ? ' (Health)' : ''}`;
      });
      if (er.length) out.push(`erledigt_heute: ${er.join(' | ')}`);
      const ge = Array.isArray(j.gegessen) ? j.gegessen : [];
      if (ge.length) {
        const f = (m) => `${m.zeit ? m.zeit + ' ' : ''}${TYP_NAMEN[m.typ] || m.typ || 'Essen'} ${tausend(m.kcal)}/${ganz(m.protein)}`;
        let teile = ge.map(f);
        if (ge.length > 6) {
          const rest = ge.slice(5);
          teile = [...ge.slice(0, 5).map(f), `+${rest.length} weitere ${tausend(rest.reduce((a, m) => a + (zahl(m.kcal) || 0), 0))}/${ganz(rest.reduce((a, m) => a + (zahl(m.protein) || 0), 0))}`];
        }
        out.push(`gegessen_heute (kcal/g protein): ${teile.join(' | ')}`);
      }
      const n = j.nacht;
      if (n) {
        const nl = [];
        if (!fehlt(n.schlafMin)) nl.push(`schlaf ${Math.floor(n.schlafMin / 60)} h ${String(Math.round(n.schlafMin % 60)).padStart(2, '0')}`);
        if (!fehlt(n.hrv)) nl.push(`hrv ${ganz(n.hrv)} ms`);
        if (!fehlt(n.ruhepuls)) nl.push(`ruhepuls ${ganz(n.ruhepuls)}`);
        if (nl.length) out.push(`letzte_nacht: ${nl.join(' | ')}`);
      }
      const nt = j.naechster;
      if (nt && nt.start) out.push(`naechster_termin: ${nt.start} ${txtOderStrich(nt.titel)}${fehlt(nt.inMin) ? '' : ` (in ${minutenText(nt.inMin)})`}`);
    }
    const off = Array.isArray(s.offenCheckliste) ? s.offenCheckliste.filter((x) => !fehlt(x)) : [];
    if (off.length) out.push(`offen_checkliste: ${off.slice(0, 4).join(' | ')}${off.length > 4 ? ` | +${off.length - 4}` : ''}`);
    const le = s.letzteEinheit;
    if (le && Array.isArray(le.uebungen) && le.uebungen.length) {
      out.push(`letzte_einheit ${txtOderStrich(le.name)} (${txtOderStrich(le.datum)}): ${le.uebungen.slice(0, 5).map((u) => `${u.name} ${u.saetze ? u.saetze + '×' : ''}${dez(u.gewicht, 1).replace(',0', '')} kg × ${ganz(u.wdh)}`).join(' | ')}`);
    }
    const sp = Array.isArray(s.sperre) ? s.sperre.filter((x) => !fehlt(x)) : [];
    if (sp.length) out.push(`aerztliche_sperre: ${sp.join(', ')}`);
  } catch { return []; }
  return out;
}

export function kurkontext(s = {}) {
  const p = s.profil || {}, z = s.ziele || {}, g = s.gestern || {}, tr = s.trend;
  const zeilen = ['KURKONTEXT v1'];
  zeilen.push(`tag: ${txtOderStrich(s.tag)}/${txtOderStrich(s.kurTage)} | datum: ${txtOderStrich(s.datum)}`);
  zeilen.push(`profil: ${txtOderStrich(p.geschlecht)}, ${ganz(p.alter)} J, ${ganz(p.groesse_cm)} cm`);
  zeilen.push(`ziele_heute: kcal ${ganz(z.kcal)} | protein ${ganz(z.protein)} g | schritte ${tausend(z.schritte)} | training: ${txtOderStrich(z.training)}`);
  zeilen.push(`gestern: kcal ${ganz(g.kcal)} | protein ${ganz(g.protein)} g | schritte ${tausend(g.schritte)} | training: ${txtOderStrich(g.training)}`);
  if (tr && [tr.gewichtVon, tr.gewichtBis, tr.kfaVon, tr.kfaBis].some(v => !fehlt(v))) {
    zeilen.push(`trend_7d: gewicht ${dez(tr.gewichtVon, 1)} → ${dez(tr.gewichtBis, 1)} kg (Ø) | kfa ${dez(tr.kfaVon, 1)} → ${dez(tr.kfaBis, 1)} % (Ø)`);
  }
  // Termine mit id in eckigen Klammern -> der Projekt-Chat kann sie per id ersetzen oder löschen
  const planZeile = (liste) => {
    const p = Array.isArray(liste) ? liste.filter(x => x && (x.start || x.titel)) : [];
    return p.length ? p.map(x => `${fehlt(x.start) ? '–' : String(x.start).slice(0, 5)} ${txtOderStrich(x.titel)}${x.id ? ` [${x.id}]` : ''}${x.ausgesetzt ? ' [ausgesetzt]' : ''}${x.video ? (x.video.min ? ` [Video ${ganz(x.video.min)} min]` : ' [Video]') : ''}`).join(' | ') : '–';
  };
  zeilen.push(`plan_heute: ${planZeile(s.plan)}`);
  if (s.planMorgen !== undefined) zeilen.push(`plan_morgen: ${planZeile(s.planMorgen)}`);
  zeilen.push(...jetztZeilen(s.jetzt, s));
  // Kraft-Slots (Name nach Rotation berechnet) bis Kurende: der Coach schiebt sie nur per KURLOG "kraft", nie per Umbenennen
  const ks = Array.isArray(s.kraftSlots) ? s.kraftSlots.filter((k) => k && k.datum && k.name) : [];
  if (ks.length) {
    zeilen.push(`kraft_slots: ${ks.map((k) => `${String(k.datum).slice(8, 10)}.${String(k.datum).slice(5, 7)}. ${fehlt(k.start) ? '–' : String(k.start).slice(0, 5)} ${k.name}${k.ausgesetzt ? ' (ausgesetzt)' : ''}${k.id ? ` [${k.id}]` : ''}`).join('; ')}`);
  }
  const u = s.umfaenge;
  if (u && ['schulter', 'brust', 'taille', 'arm'].some(k => !fehlt(u[k]))) {
    const vh = !fehlt(u.verhaeltnis) ? ` | schulter/taille ${dez(u.verhaeltnis, 2)}` : '';
    zeilen.push(`umfaenge_cm (${txtOderStrich(u.datum)}): schulter ${dez(u.schulter, 1)} | brust ${dez(u.brust, 1)} | taille ${dez(u.taille, 1)} | arm ${dez(u.arm, 1)}${vh}`);
  }
  const wo = s.woche;
  if (wo) {
    const zl = [];
    if (!fehlt(wo.tempoKg)) zl.push(`gewichtstrend ${wo.tempoKg > 0 ? '+' : ''}${dez(wo.tempoKg, 2)} kg/Woche (EWMA)`);
    if (Array.isArray(wo.saetze) && wo.saetze.length) zl.push(`harte_saetze (Kalenderwoche, Richtwert 10-20): ${wo.saetze.map(m => `${m.label} ${dez(m.ist, 1)}`).join(' | ')}`);
    const k1 = [];
    if (!fehlt(wo.schlafH)) k1.push(`schlaf Ø ${dez(wo.schlafH, 1)} h`);
    if (wo.protein && !fehlt(wo.protein.ist)) k1.push(`protein Ø ${ganz(wo.protein.ist)}${fehlt(wo.protein.ziel) ? '' : `/${ganz(wo.protein.ziel)}`} g`);
    if (wo.treffer) k1.push(`tage_mit_treffer ${ganz(wo.treffer.treffer)}/${ganz(wo.treffer.von)}`);
    if (k1.length) zl.push(k1.join(' | '));
    const k2 = [];
    if (wo.stimmung) k2.push(`stimmung Ø ${dez(wo.stimmung.wert, 1)}/5 (n=${wo.stimmung.n})`);
    if (wo.energie) k2.push(`energie Ø ${dez(wo.energie.wert, 1)}/5 (n=${wo.energie.n})`);
    if (k2.length) zl.push('checkin: ' + k2.join(' | '));
    if (!fehlt(wo.verhaeltnis)) zl.push(`schulter/taille ${dez(wo.verhaeltnis, 2)}`);
    if (zl.length) zeilen.push('woche (7 Tage):', ...zl.map(x => '- ' + x));
  }
  const c = s.checkin;
  if (c && ['stimmung', 'energie', 'hunger', 'muskelkater', 'gut'].some(k => !fehlt(c[k]))) {
    zeilen.push(`abend_checkin (${txtOderStrich(c.datum)}): stimmung ${ganz(c.stimmung)}/5 | energie ${ganz(c.energie)}/5 | hunger ${ganz(c.hunger)}/5 | muskelkater ${txtOderStrich(c.muskelkater)} | gute_sache: ${txtOderStrich(c.gut)}`);
  }
  if (!fehlt(s.readiness)) {
    const r = typeof s.readiness === 'object' ? [s.readiness.ampel, s.readiness.text].filter(x => !fehlt(x)).join(' – ') : s.readiness;
    if (r) zeilen.push(`readiness: ${r}`);
  }
  const hin = Array.isArray(s.hinweise) ? s.hinweise.filter(h => !fehlt(h)) : [];
  if (hin.length) zeilen.push(`hinweise: ${hin.join(' | ')}`);
  return zeilen.join('\n');
}
