// Wiederverwendbare Dialoge (Bottom-Sheets)
import * as db from '../db.js';
import * as calc from '../calc.js';
import { parseKurlog, normalisiere, vorschauText, uebernehmen } from '../kurlog.js';
import { baueKurkontext, ladeKraft } from './daten.js';
import * as gym from '../gym.js';
import { pruefePlan, speicherePlan } from '../plan.js';
import { icon } from './icons.js';
import { ki } from '../plattform.js';
import { h, toast, kopiere, fehlerText, zfEingabe, hhmm, pad2 } from './util.js';
import { aktiveKorrekturen, korrekturEintraege, pruefeKorrekturWert, setzeKorrektur, hebeKorrekturAuf } from '../korrektur.js';
import { protokolliere, stempel } from '../diagnose.js';

/** Sticky Fußleiste für Speichern-Buttons: bleibt über der iOS-Tastatur erreichbar */
export function fuss(...kinder) {
  return h('div', { class: 'sheet-fuss' }, kinder);
}

/** opts.fokus: erstes Feld sofort fokussieren (nur Schritte/Gewicht; sonst springt die Tastatur unnötig auf) */
export function sheet(titel, bauen, beimSchliessen, opts = {}) {
  const body = h('div', { class: 'sheet-body' });
  const bg = h('div', { class: 'sheet-bg' });
  const esc = (e) => { if (e.key === 'Escape') close(); };
  // iOS: Die Tastatur verkleinert nur den sichtbaren Bereich -> Sheet-Hintergrund an die visuelle Fläche anpassen
  const vv = window.visualViewport;
  const anpassen = () => { if (vv) { bg.style.top = `${vv.offsetTop}px`; bg.style.bottom = 'auto'; bg.style.height = `${vv.height}px`; } };
  if (vv) { vv.addEventListener('resize', anpassen); vv.addEventListener('scroll', anpassen); }
  function close() {
    bg.remove(); document.removeEventListener('keydown', esc);
    if (vv) { vv.removeEventListener('resize', anpassen); vv.removeEventListener('scroll', anpassen); }
    if (beimSchliessen) beimSchliessen();
  }
  const panel = h('div', { class: 'sheet', role: 'dialog', 'aria-modal': 'true', 'aria-label': titel },
    h('div', { class: 'sheet-kopf' },
      h('h2', null, titel),
      h('button', { class: 'icon-btn', type: 'button', 'aria-label': 'Schließen', onclick: close, html: icon('close') })),
    body);
  bg.addEventListener('click', (e) => { if (e.target === bg) close(); });
  document.addEventListener('keydown', esc);
  bg.append(panel);
  document.body.append(bg);
  bauen(body, close);
  if (opts.fokus) {
    const first = body.querySelector('input,textarea');
    if (first) setTimeout(() => first.focus(), 60);
  }
  return close;
}

export function bestaetigen(titel, text, okText = 'Ja') {
  return new Promise((resolve) => {
    let fertig = false;
    const ende = (v) => { if (!fertig) { fertig = true; resolve(v); } };
    sheet(titel, (body, close2) => {
      body.append(
        h('p', { class: 'sheet-text' }, text),
        h('div', { class: 'btn-reihe' },
          h('button', { type: 'button', class: 'btn', onclick: () => { ende(false); close2(); } }, 'Abbrechen'),
          h('button', { type: 'button', class: 'btn gefahr', onclick: () => { ende(true); close2(); } }, okText)));
    }, () => ende(false));
  });
}

export function feld(label, input, hinweis) {
  return h('label', { class: 'feld' }, h('span', { class: 'feld-label' }, label), input,
    hinweis ? h('span', { class: 'feld-hinweis' }, hinweis) : null);
}

export function zahlInput(wert, opts = {}) {
  return h('input', {
    type: 'text', inputmode: opts.ganz ? 'numeric' : 'decimal', autocomplete: 'off',
    enterkeyhint: 'done', value: zfEingabe(wert), placeholder: opts.platzhalter || '',
  });
}

function fehlerBox() { return h('p', { class: 'fehler', role: 'alert', hidden: true }); }
function zeigeFehler(box, text) { box.textContent = text; box.hidden = !text; }

// ---------------------------------------------------------------- Schritte
export async function schritteSheet() {
  const datum = calc.isoDatum();
  const tw = await db.get('tageswerte', datum);
  let roh = null;
  try { roh = (await db.allRoh('tageswerte')).find((r) => r.datum === datum) || null; } catch { roh = null; }
  const kor = aktiveKorrekturen(tw?.extra).schritte;
  const korEintrag = korrekturEintraege(tw?.extra).schritte;
  sheet('Schritte eintragen', (body, close) => {
    const inp = zahlInput(tw?.schritte, { ganz: true, platzhalter: 'z. B. 8500' });
    const fb = fehlerBox();
    const speichern = async () => {
      const n = calc.zahl(inp.value);
      if (n == null || n < 0 || n > 100000) { zeigeFehler(fb, 'Bitte eine Schrittzahl zwischen 0 und 100.000 eingeben.'); return; }
      // Der Server behält je Tag den höchsten Schrittwert – eine kleinere Zahl würde beim nächsten Sync still zurückspringen
      const bisher = roh?.schritte ?? tw?.schritte ?? null;
      if (bisher != null && Math.round(n) < bisher && kor == null) { zeigeFehler(fb, `Kleiner als der bisherige Wert (${bisher}). Zum Senken bitte unten „Wert korrigieren“ nutzen – sonst springt der Wert beim nächsten Sync zurück.`); return; }
      const felder = { schritte: Math.round(n), extra: stempel(tw?.extra, 'manuell') };
      protokolliere('manuell', datum, tw, felder);
      await db.patch('tageswerte', datum, { datum, ...felder });
      toast('Schritte gespeichert');
      close();
    };
    inp.addEventListener('keydown', (e) => { if (e.key === 'Enter') speichern(); });

    // Korrektur: Wert festhalten (z. B. wenn die Health-App weniger zeigt als die App)
    const korInp = zahlInput(null, { ganz: true, platzhalter: 'Zahl aus der Health-App' });
    const korFb = fehlerBox();
    const korrigieren = async () => {
      const w = pruefeKorrekturWert('schritte', calc.zahl(korInp.value));
      if (w == null) { zeigeFehler(korFb, 'Bitte eine Schrittzahl zwischen 0 und 100.000 eingeben.'); return; }
      const vorher = roh?.schritte ?? tw?.schritte ?? null;
      const extra = stempel(setzeKorrektur(tw?.extra, 'schritte', w, new Date().toISOString(), vorher), 'manuell');
      const felder = { schritte: w, extra };
      protokolliere('manuell', datum, tw, felder);
      await db.patch('tageswerte', datum, { datum, ...felder });
      toast('Schritte korrigiert und festgehalten');
      close();
    };
    const aufheben = async () => {
      const extra = stempel(hebeKorrekturAuf(tw?.extra, 'schritte'), 'manuell');
      protokolliere('manuell', datum, tw, { extra });
      await db.patch('tageswerte', datum, { datum, extra });
      toast('Korrektur aufgehoben');
      close();
    };
    const korInhalt = h('div', { class: 'korrektur-inhalt' },
      h('p', { class: 'muted klein-text' }, 'Trage hier die Zahl aus der Health-App ein. Der Wert gilt dann für heute als fest: spätere Werte vom Kurzbefehl werden ihn nicht mehr hochsetzen, bis du die Korrektur aufhebst.'),
      feld('Richtiger Wert (Health-App)', korInp), korFb,
      h('button', { type: 'button', class: 'btn gross', onclick: korrigieren }, 'Korrigieren und festhalten'));
    const [korKnopf, korBox] = klappe('Wert korrigieren (Health-App-Zahl eintragen)', korInhalt, false);
    const aktivBox = kor != null
      ? h('div', { class: 'korrektur-aktiv' },
        h('p', null, `Korrigiert auf ${kor}${korEintrag?.vorher != null ? ` (vorher ${korEintrag.vorher})` : ''}. Gilt für heute, bis du die Korrektur aufhebst. Die normale Eingabe oben ändert den festgehaltenen Wert nicht.`),
        h('button', { type: 'button', class: 'btn', onclick: aufheben }, 'Korrektur aufheben'))
      : null;
    body.append(...[feld('Schritte heute (aktueller Stand)', inp), fb, aktivBox, h('div', { class: 'korrektur-block' }, korKnopf, korBox),
      fuss(h('button', { type: 'button', class: 'btn primaer gross', onclick: speichern }, 'Speichern'))].filter(Boolean));
  }, null, { fokus: true });
}

// ---------------------------------------------------------------- Wiegen
const BEDINGUNGEN = [['nuechtern', 'Nüchtern'], ['nach_sauna', 'Nach Sauna'], ['nach_sport', 'Nach Sport'], ['sonstiges', 'Sonstiges']];
const UMFANG_LABEL = { schulter: 'Schulter (größter Umfang)', brust: 'Brust', taille: 'Taille (Nabel)', arm: 'Oberarm (angespannt)' };
const UMFANG_TAGE = [1, 11, 21];

/** Klappbarer Bereich: Knopf (44 px) + Inhalt; gibt [knopf, inhalt] zurück */
function klappe(label, inhalt, offen = false) {
  inhalt.hidden = !offen;
  const pfeil = h('span', { html: icon(offen ? 'up' : 'down', 18) });
  const knopf = h('button', { type: 'button', class: 'btn klein klappe-knopf', 'aria-expanded': String(offen) }, label, ' ', pfeil);
  knopf.addEventListener('click', () => {
    inhalt.hidden = !inhalt.hidden;
    knopf.setAttribute('aria-expanded', String(!inhalt.hidden));
    pfeil.innerHTML = icon(inhalt.hidden ? 'down' : 'up', 18);
  });
  return [knopf, inhalt];
}

export async function wiegenSheet() {
  const datumHeute = calc.isoDatum();
  let umfAlt = null, kurtag = null;
  try {
    umfAlt = await db.get('messungen', `${datumHeute}-umfang`);
    const p = await db.get('profil', 'me');
    kurtag = calc.kurTag(p?.kur_start, datumHeute, p?.kur_tage || 21);
  } catch { /* Vorbelegung optional */ }
  const messTag = kurtag?.status === 'laeuft' && UMFANG_TAGE.includes(kurtag.tag);
  sheet('Wiegen eintragen', (body, close) => {
    let bedingung = calc.bedingungNachUhrzeit(new Date());
    const gew = zahlInput(null, { platzhalter: 'kg' });
    const kfa = zahlInput(null, { platzhalter: '%' });
    const musk = zahlInput(null, { platzhalter: 'kg' });
    const visz = zahlInput(null, { platzhalter: 'Stufe' });
    const puls = zahlInput(null, { platzhalter: 'Schläge/min', ganz: true });
    const umf = {};
    for (const k of calc.UMFANG_FELDER) umf[k] = zahlInput(umfAlt?.extra?.umfaenge?.[k] ?? null, { platzhalter: 'cm' });
    const fb = fehlerBox();
    const chips = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Bedingung' });
    const zeichne = () => {
      chips.replaceChildren(...BEDINGUNGEN.map(([k, t]) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(k === bedingung),
        class: 'chip' + (k === bedingung ? ' aktiv' : ''), onclick: () => { bedingung = k; zeichne(); },
      }, t)));
    };
    zeichne();
    const speichern = async () => {
      zeigeFehler(fb, '');
      const gtxt = String(gew.value).trim();
      const g = calc.zahl(gew.value);
      const umfWerte = {};
      for (const k of calc.UMFANG_FELDER) {
        const n = calc.zahl(umf[k].value);
        if (String(umf[k].value).trim() && (n == null || n < 10 || n > 250)) { zeigeFehler(fb, `${UMFANG_LABEL[k]}: bitte einen Wert in cm (10 bis 250).`); return; }
        if (n != null) umfWerte[k] = n;
      }
      const hatUmfang = Object.keys(umfWerte).length > 0;
      if (gtxt && (g == null || g < 30 || g > 300)) { zeigeFehler(fb, 'Bitte ein Gewicht zwischen 30 und 300 kg eingeben.'); return; }
      if (!gtxt && !hatUmfang) { zeigeFehler(fb, 'Bitte ein Gewicht oder Umfänge eingeben.'); return; }
      const jetzt = new Date();
      if (g != null) {
        const row = {
          id: `${calc.isoDatum(jetzt)}-${pad2(jetzt.getHours())}${pad2(jetzt.getMinutes())}`,
          datum: calc.isoDatum(jetzt), zeit: hhmm(jetzt), bedingung, gewicht: g, quelle: 'manuell',
        };
        for (const [k, inp] of [['kfa', kfa], ['muskelmasse', musk], ['viszeralfett', visz], ['ruhepuls', puls]]) {
          const n = calc.zahl(inp.value);
          if (n != null) row[k] = n;
        }
        await db.put('messungen', row);
      }
      if (hatUmfang) {
        const dat = calc.isoDatum(jetzt);
        const alt = await db.get('messungen', `${dat}-umfang`);
        await db.put('messungen', calc.umfangZeile(dat, umfWerte, hhmm(jetzt), alt));
      }
      toast(g != null && hatUmfang ? 'Messung und Umfänge gespeichert' : hatUmfang ? 'Umfänge gespeichert' : 'Messung gespeichert');
      close();
    };
    const mehr = h('div', { class: 'klappe-inhalt' },
      feld('Muskelmasse (kg)  – optional', musk), feld('Viszeralfett  – optional', visz), feld('Ruhepuls  – optional', puls),
      h('div', { class: 'feld' }, h('span', { class: 'feld-label' }, 'Bedingung'), chips));
    const umfBox = h('div', { class: 'klappe-inhalt' },
      h('p', { class: 'muted klein-text' }, 'Tag 1, 11 und 21 messen – Schulter/Taille-Verhältnis zeigt Breite besser als die Waage'),
      h('div', { class: 'umfang-raster' }, calc.UMFANG_FELDER.map((k) => feld(UMFANG_LABEL[k], umf[k]))));
    const [kMehr] = klappe('Mehr', mehr);
    const [kUmf] = klappe('Umfänge (cm)', umfBox, messTag || !!umfAlt);
    body.append(
      feld('Gewicht (kg)', gew), feld('Körperfett (%)  – optional', kfa),
      h('div', { class: 'klappe-knoepfe' }, kMehr, kUmf), mehr, umfBox,
      fb, fuss(h('button', { type: 'button', class: 'btn primaer gross', onclick: speichern }, 'Speichern')));
  }, null, { fokus: true });
}

// ---------------------------------------------------------------- KURLOG
function alsListe(x) { return Array.isArray(x) ? x : x ? [x] : []; }

export function kurlogSheet() {
  // Zwischenablage MUSS synchron im Klick-Kontext angefragt werden (iOS verlangt die Nutzergeste)
  let clipPromise = null;
  try { if (navigator.clipboard?.readText) clipPromise = navigator.clipboard.readText(); } catch { clipPromise = null; }
  sheet('KURLOG importieren', (body, close) => {
    const ta = h('textarea', {
      rows: '5', placeholder: `KURLOG-Block aus dem ${ki()}-Chat hier einfügen`, autocapitalize: 'off',
      autocorrect: 'off', spellcheck: 'false', class: 'kurlog-ta',
    });
    const fb = fehlerBox();
    const vorschau = h('div', { class: 'vorschau', hidden: true });
    const aktion = h('div', { class: 'btn-reihe' });
    let norm = null;

    const pruefen = async (still = false) => {
      zeigeFehler(fb, '');
      vorschau.hidden = true;
      norm = null;
      const text = ta.value.trim();
      if (!text) { if (!still) zeigeFehler(fb, 'Bitte zuerst den KURLOG-Text einfügen.'); return; }
      let res;
      try { res = parseKurlog(text); } catch (e) { res = { ok: false, fehler: fehlerText(e) }; }
      if (!res.ok) {
        zeigeFehler(fb, 'KURLOG konnte nicht gelesen werden: ' + alsListe(res.fehler).join(' ') );
        return;
      }
      try { norm = normalisiere(res.daten); } catch (e) { zeigeFehler(fb, 'KURLOG ist unvollständig: ' + fehlerText(e)); return; }
      const warn = alsListe(norm.warnungen);
      let planTeile = [];
      if (norm.plan) {
        try {
          const k = await gym.ladeUebungen(db);
          norm.planGeprueft = pruefePlan(norm.plan, k.map, k.vorlagen, k.zusatz);
          warn.push(...norm.planGeprueft.warnungen);
          planTeile = [h('p', null, h('strong', null, 'Planänderung')),
            h('ul', { class: 'plan-aenderungen' }, ...norm.planGeprueft.aenderungen.map((a) => h('li', null, a))),
            norm.planGeprueft.begruendung ? h('p', { class: 'muted' }, norm.planGeprueft.begruendung) : null].filter(Boolean);
        } catch (e) { zeigeFehler(fb, 'Planänderung konnte nicht geprüft werden: ' + fehlerText(e)); norm = null; return; }
      }
      if (norm.gym) {
        try {
          const k = await gym.ladeUebungen(db);
          norm.gymGeprueft = gym.pruefeGym(norm.gym, k.liste);
          warn.push(...norm.gymGeprueft.warnungen);
        } catch (e) { zeigeFehler(fb, 'gym-Block konnte nicht geprüft werden: ' + fehlerText(e)); norm = null; return; }
      }
      if (norm.kraft) {
        try {
          const K = await ladeKraft();
          norm.kraftGeprueft = gym.pruefeKraft(norm.kraft, K.termine, K.vorlagen, { kurEnde: K.kurEnde });
          warn.push(...norm.kraftGeprueft.warnungen);
        } catch (e) { zeigeFehler(fb, 'kraft-Block konnte nicht geprüft werden: ' + fehlerText(e)); norm = null; return; }
      }
      vorschau.replaceChildren(
        h('pre', { class: 'vorschau-text' }, vorschauText(norm)),
        ...planTeile,
        ...warn.map((w) => h('p', { class: 'warnung' }, h('span', { html: icon('alert', 18) }), ' ', String(w))));
      vorschau.hidden = false;
      zeichneAktion(true);
    };

    const uebernehmenKlick = async (btn) => {
      btn.disabled = true;
      try {
        await uebernehmen(norm, db);
        if (norm.planGeprueft) await speicherePlan(norm.planGeprueft, db);
        if (norm.gymGeprueft) await gym.wendeGymAn(db, norm.gymGeprueft);
        if (norm.kraftGeprueft) await gym.wendeKraftAn(db, norm.kraftGeprueft);
        toast(norm.planGeprueft ? 'KURLOG und Plan übernommen' : 'KURLOG übernommen');
        close();
      } catch (e) {
        btn.disabled = false;
        zeigeFehler(fb, 'Übernehmen fehlgeschlagen: ' + fehlerText(e));
      }
    };

    // Fallback-Knopf: Zwischenablage jetzt (mit Tipp) lesen
    const einfuegen = async () => {
      try {
        const t = await navigator.clipboard.readText();
        if (!t || !t.trim()) { zeigeFehler(fb, 'Die Zwischenablage ist leer.'); return; }
        ta.value = t;
        await pruefen();
      } catch { zeigeFehler(fb, 'Zugriff auf die Zwischenablage nicht erlaubt. Text bitte lange ins Feld tippen und „Einfügen“ wählen.'); }
    };

    function zeichneAktion(bereit) {
      aktion.replaceChildren(
        ...(bereit
          ? [h('button', { type: 'button', class: 'btn primaer gross', onclick: (e) => uebernehmenKlick(e.currentTarget) }, 'Übernehmen')]
          : [h('button', { type: 'button', class: 'btn', onclick: einfuegen }, h('span', { html: icon('copy', 20) }), ' Aus Zwischenablage einfügen'),
            h('button', { type: 'button', class: 'btn', onclick: () => pruefen() }, 'Prüfen')]));
    }
    ta.addEventListener('input', () => { if (norm) { norm = null; vorschau.hidden = true; } zeichneAktion(false); });
    zeichneAktion(false);
    body.append(ta, fb, vorschau, fuss(aktion));

    // Automatisch: Zwischenablage lesen, nur bei gültigem KURLOG einsetzen und prüfen (Fehler still)
    if (clipPromise) {
      clipPromise.then(async (t) => {
        if (!t || !t.trim() || ta.value.trim()) return;
        let ok = false;
        try { ok = parseKurlog(t).ok; } catch { ok = false; }
        if (!ok) return;
        ta.value = t;
        await pruefen(true);
      }).catch(() => { /* iOS/Browser verweigert: Fallback-Knopf bleibt */ });
    }
  });
}

// ---------------------------------------------------------------- Schnell-Mahlzeit
export function mahlzeitSheet() {
  sheet('Mahlzeit eintragen', (body, close) => {
    const name = h('input', { type: 'text', autocomplete: 'off', enterkeyhint: 'next', placeholder: 'z. B. Skyr mit Nüssen' });
    const kcal = zahlInput(null, { ganz: true, platzhalter: 'kcal' });
    const prot = zahlInput(null, { platzhalter: 'g Protein' });
    const kh = zahlInput(null, { platzhalter: 'g' });
    const fett = zahlInput(null, { platzhalter: 'g' });
    const zeit = h('input', { type: 'time', value: hhmm(new Date()) });
    const fb = fehlerBox();
    const liste = h('div', { class: 'vorschlag-liste' });

    const speichere = async (werte) => {
      const jetzt = new Date();
      const datum = calc.isoDatum(jetzt);
      const vorh = (await db.byDatum('mahlzeiten', datum)).map((m) => m.id);
      const row = calc.mahlzeitZeile({ ...werte, datum, zeit: werte.zeit || hhmm(jetzt) }, vorh);
      if (!row) return false;
      await db.put('mahlzeiten', row);
      toast('Mahlzeit gespeichert');
      close();
      return true;
    };
    const speichern = async () => {
      const k = calc.zahl(kcal.value);
      if (!name.value.trim()) { zeigeFehler(fb, 'Bitte einen Namen eingeben.'); return; }
      if (k == null || k < 0 || k > 5000) { zeigeFehler(fb, 'Bitte kcal zwischen 0 und 5.000 eingeben.'); return; }
      await speichere({ name: name.value, kcal: k, protein: prot.value, kh: kh.value, fett: fett.value, zeit: zeit.value || null });
    };
    const mehr = h('div', { class: 'klappe-inhalt' }, feld('Kohlenhydrate (g)  – optional', kh), feld('Fett (g)  – optional', fett), feld('Uhrzeit', zeit));
    const [kMehr] = klappe('Mehr', mehr);
    body.append(
      feld('Name', name),
      h('div', { class: 'umfang-raster' }, feld('Kalorien', kcal), feld('Protein (g)', prot)),
      h('div', { class: 'klappe-knoepfe' }, kMehr), mehr, fb,
      h('div', null, h('h3', { class: 'klein-titel' }, 'Wie gestern / zuletzt'), liste),
      fuss(h('button', { type: 'button', class: 'btn primaer gross', onclick: speichern }, 'Speichern')));

    db.all('mahlzeiten').then((alle) => {
      const v = calc.mahlzeitVorschlaege(alle, 8);
      if (!v.length) { liste.append(h('p', { class: 'leer' }, 'Noch keine früheren Mahlzeiten.')); return; }
      liste.replaceChildren(...v.map((m) => h('button', {
        type: 'button', class: 'vorschlag',
        onclick: () => speichere({ name: m.beschreibung, kcal: m.kcal, protein: m.protein, kh: m.kh, fett: m.fett }),
      }, h('span', { class: 'vorschlag-name' }, m.beschreibung),
      h('span', { class: 'muted' }, `${Math.round(m.kcal)} kcal` + (m.protein != null ? ` · ${Math.round(m.protein)} g P` : '')))));
    }).catch(() => { liste.replaceChildren(); });
  });
}

// ---------------------------------------------------------------- Abend-Check-in
const KATER_LABEL = { keiner: 'Keiner', leicht: 'Leicht', stark: 'Stark' };

export async function checkinSheet() {
  const datum = calc.isoDatum();
  const tw = (await db.get('tageswerte', datum)) || {};
  sheet('Abend-Check-in', (body, close) => {
    const w = { stimmung: tw.stimmung_1_5 ?? null, energie: tw.extra?.energie_abend ?? null, hunger: tw.hunger_1_5 ?? null, muskelkater: tw.extra?.muskelkater ?? null };
    const gut = h('textarea', { rows: '2', placeholder: 'Eine gute Sache heute', maxlength: '300', class: 'kurlog-ta' });
    gut.value = tw.notiz || '';
    const skala = (label, key) => {
      const reihe = h('div', { class: 'skala', role: 'radiogroup', 'aria-label': label });
      const zeichne = () => reihe.replaceChildren(...[1, 2, 3, 4, 5].map((n) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(w[key] === n), class: 'chip' + (w[key] === n ? ' aktiv' : ''),
        onclick: () => { w[key] = n; zeichne(); },
      }, String(n))));
      zeichne();
      return h('div', { class: 'feld' }, h('span', { class: 'feld-label' }, label), reihe);
    };
    const kater = h('div', { class: 'chips', role: 'radiogroup', 'aria-label': 'Muskelkater' });
    const zeichneKater = () => kater.replaceChildren(...Object.entries(KATER_LABEL).map(([k, t]) => h('button', {
      type: 'button', role: 'radio', 'aria-checked': String(w.muskelkater === k), class: 'chip' + (w.muskelkater === k ? ' aktiv' : ''),
      onclick: () => { w.muskelkater = k; zeichneKater(); },
    }, t)));
    zeichneKater();
    const speichern = async () => {
      const alt = await db.get('tageswerte', datum);
      const f = calc.checkinFelder({ ...w, gut: gut.value }, alt?.extra);
      if (!Object.keys(f).length) { toast('Nichts eingetragen'); return; }
      await db.patch('tageswerte', datum, { datum, ...f });
      toast('Check-in gespeichert');
      close();
    };
    body.append(skala('Stimmung (1 schlecht, 5 sehr gut)', 'stimmung'), skala('Energie (1 leer, 5 voll)', 'energie'),
      skala('Hunger (1 keiner, 5 sehr groß)', 'hunger'),
      h('div', { class: 'feld' }, h('span', { class: 'feld-label' }, 'Muskelkater'), kater),
      feld('Eine gute Sache heute', gut),
      fuss(h('button', { type: 'button', class: 'btn primaer gross', onclick: speichern }, 'Speichern')));
  });
}

// ---------------------------------------------------------------- Tagesstart
export async function tagesstartKopieren() {
  let text;
  try { text = await baueKurkontext(); } catch (e) { toast(calc.kontextName() + ' nicht möglich: ' + fehlerText(e)); return; }
  if (await kopiere(text)) { toast(calc.kontextName() + ` kopiert – im ${ki()}-Chat einfügen`); return; }
  sheet(calc.kontextName() + ' manuell kopieren', (body) => {
    const ta = h('textarea', { rows: '12', readonly: true, class: 'kurlog-ta', value: text });
    body.append(h('p', { class: 'sheet-text' }, 'Automatisches Kopieren wurde vom Browser blockiert. Text markieren und kopieren:'), ta);
    setTimeout(() => { ta.focus(); ta.select(); }, 80);
  });
}

// ---------------------------------------------------------------- Krafttraining: aussetzen / verschieben
const neuZeichnen = () => window.dispatchEvent(new HashChangeEvent('hashchange'));
const ddmmText = (iso) => `${String(iso).slice(8, 10)}.${String(iso).slice(5, 7)}.`;

/**
 * Sheet für einen Kraft-Slot (Termin). K = Ergebnis von daten.ladeKraft().
 * Aktionen: Aussetzen (Rest rückt nach) / Fortsetzen, Ab hier alle Krafttrainings um 1 Tag verschieben (mit Vorschau), 1 Tag vor.
 */
export function kraftSheet(t, K) {
  const z = K.map.get(t.id);
  const titel = gym.anzeigeTitel(t, K.map) || t.titel || 'Krafttraining';
  sheet('Krafttraining', (body, close) => {
    const kopf = h('div', null,
      h('p', { class: 'sheet-text' }, h('strong', null, titel)),
      h('p', { class: 'muted' }, `${ddmmText(t.datum)} ${String(t.start || '').slice(0, 5)}${z?.ausgesetzt ? ' · ausgesetzt' : z?.erledigt ? ' · erledigt' : ''}`));
    const fb = fehlerBox();
    const inhalt = h('div', { class: 'kraft-sheet' });
    body.append(kopf, inhalt, fb);

    const uebersicht = () => {
      const naechste = K.termine.filter((x) => gym.istKraftSlot(x, K.vorlagen) && String(x.datum) >= K.heute && !K.map.get(x.id)?.erledigt)
        .sort((a, b) => String(a.datum).localeCompare(String(b.datum)) || String(a.start || '').localeCompare(String(b.start || '')));
      if (!naechste.length) return null;
      return h('div', null, h('p', { class: 'muted klein-text' }, 'Kommende Kraft-Slots'),
        h('ul', { class: 'd-liste' }, naechste.map((x) => {
          const m = K.map.get(x.id);
          return h('li', { class: m?.ausgesetzt ? 'ausgesetzt' : '' }, h('span', { class: 'muted' }, `${ddmmText(x.datum)} ${String(x.start || '').slice(0, 5)}`),
            h('span', { class: 'd-text' }, m?.name || x.titel), m?.ausgesetzt ? h('span', { class: 'muted d-wert' }, 'ausgesetzt') : null);
        })));
    };

    const hauptansicht = () => {
      zeigeFehler(fb, '');
      const kinder = [];
      const aktiv = String(t.datum) >= K.heute && !z?.erledigt;
      if (aktiv) {
        if (z?.ausgesetzt) {
          kinder.push(h('p', { class: 'muted' }, 'Dieser Slot wird übersprungen, die folgenden Trainings sind nachgerückt.'),
            h('button', { type: 'button', class: 'btn gross', onclick: async (e) => {
              e.currentTarget.disabled = true;
              try { await gym.setzeAusgesetzt(db, t.id, false); toast('Slot ist wieder aktiv'); close(); neuZeichnen(); } catch (err) { e.currentTarget.disabled = false; zeigeFehler(fb, 'Fehlgeschlagen: ' + fehlerText(err)); }
            } }, 'Rückgängig: Slot wieder aktivieren'));
        } else {
          kinder.push(h('button', { type: 'button', class: 'btn gross', onclick: async () => {
            const ok = await bestaetigen('Training aussetzen?', `${titel} am ${ddmmText(t.datum)} fällt aus. Alle folgenden Krafttrainings rücken in den nächsten Slot (Rotation). Du kannst das jederzeit rückgängig machen.`, 'Aussetzen');
            if (!ok) return;
            try { await gym.setzeAusgesetzt(db, t.id, true); toast('Ausgesetzt, Rest rückt nach'); close(); neuZeichnen(); } catch (err) { zeigeFehler(fb, 'Fehlgeschlagen: ' + fehlerText(err)); }
          } }, 'Aussetzen – Rest rückt nach'));
        }
      }
      if (String(t.datum) >= K.heute) {
        kinder.push(
          h('button', { type: 'button', class: 'btn gross', onclick: () => vorschau(1) }, h('span', { html: icon('right', 22) }), ' Ab hier alle Krafttrainings um 1 Tag verschieben'),
          h('button', { type: 'button', class: 'btn', onclick: () => vorschau(-1) }, h('span', { html: icon('left', 22) }), ' Ab hier alle 1 Tag früher'));
      }
      kinder.push(uebersicht());
      inhalt.replaceChildren(...kinder.filter(Boolean));
    };

    const vorschau = (tage) => {
      const items = gym.kraftVerschieben(K.termine, K.vorlagen, t.datum, tage, { abStart: t.start, kurEnde: K.kurEnde });
      if (!items.length) { zeigeFehler(fb, 'Keine Krafttrainings zum Verschieben gefunden.'); return; }
      const nk = items.filter((i) => i.konflikte.length).length;
      const nachEnde = items.some((i) => i.nachKurende);
      const heuteDavor = tage < 0 && items.some((i) => i.neu.datum < K.heute);
      const liste = h('ul', { class: 'd-liste kraft-vorschau' }, items.map((i) => h('li', null,
        h('span', { class: 'd-text' }, `${ddmmText(i.alt.datum)} ${String(i.alt.start || '').slice(0, 5)} → ${ddmmText(i.neu.datum)} ${String(i.neu.start || '').slice(0, 5)}`),
        i.konflikte.length ? h('span', { class: 'warnung' }, h('span', { html: icon('alert', 18) }), ` Überschneidung: ${i.konflikte.map((x) => `${x.titel} ${x.start}${x.ende ? '–' + x.ende : ''}`).join(', ')}`) : null,
        i.nachKurende ? h('span', { class: 'warnung' }, h('span', { html: icon('alert', 18) }), ' Nach dem Kurende') : null)));
      const bestaetigt = async (btn) => {
        btn.disabled = true;
        try {
          await gym.wendeVerschiebungAn(db, items);
          neuZeichnen();
          fertig(items);
        } catch (err) { btn.disabled = false; zeigeFehler(fb, 'Verschieben fehlgeschlagen: ' + fehlerText(err)); }
      };
      inhalt.replaceChildren(...[
        h('p', { class: 'sheet-text' }, `${items.length} Krafttraining${items.length === 1 ? '' : 's'} ${Math.abs(tage) === 1 ? (tage > 0 ? 'um 1 Tag nach hinten' : 'um 1 Tag nach vorn') : `um ${tage} Tage`}. Die Namen richten sich danach automatisch nach der Rotation.`),
        liste,
        nk ? h('p', { class: 'warnung' }, h('span', { html: icon('alert', 18) }), ` ${nk} Überschneidung${nk === 1 ? '' : 'en'} mit anderen Terminen. Du kannst trotzdem verschieben.`) : null,
        nachEnde ? h('p', { class: 'warnung' }, h('span', { html: icon('alert', 18) }), ' Mindestens ein Training läge nach dem Kurende. Trotzdem möglich.') : null,
        heuteDavor ? h('p', { class: 'warnung' }, h('span', { html: icon('alert', 18) }), ' Mindestens ein Training läge in der Vergangenheit.') : null,
        h('div', { class: 'btn-reihe' },
          h('button', { type: 'button', class: 'btn', onclick: hauptansicht }, 'Abbrechen'),
          h('button', { type: 'button', class: 'btn primaer', onclick: (e) => bestaetigt(e.currentTarget) }, 'Verschieben')),
      ].filter(Boolean));
    };

    const fertig = (items) => {
      inhalt.replaceChildren(
        h('p', { class: 'sheet-text' }, `${items.length} Krafttraining${items.length === 1 ? '' : 's'} verschoben.`),
        h('div', { class: 'btn-reihe' },
          h('button', { type: 'button', class: 'btn', onclick: async (e) => {
            e.currentTarget.disabled = true;
            try { await gym.wendeVerschiebungAn(db, items, true); toast('Verschieben rückgängig gemacht'); close(); neuZeichnen(); } catch (err) { e.currentTarget.disabled = false; zeigeFehler(fb, 'Rückgängig fehlgeschlagen: ' + fehlerText(err)); }
          } }, 'Rückgängig'),
          h('button', { type: 'button', class: 'btn primaer', onclick: close }, 'Fertig')));
    };

    hauptansicht();
  });
}
