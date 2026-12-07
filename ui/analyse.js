// Vollbild-Analyse für den Verlauf: mehrere Größen übereinander (normiert) oder untereinander (echte Skala),
// Fadenkreuz mit Wertetafel, Zusammenhänge mit Punktwolke. Logik in ../analyse.js. Kein Netz, keine Bibliothek.
import { h } from './util.js';
import { icon } from './icons.js';
import { GROESSEN, groesse, normiere, PAARE, zusammenhang, befundText, ETIKETT, wertText } from '../analyse.js';
import { engeGrenzen } from '../statistik.js';

const SPEICHER = 'kc_analyse_auswahl';
const START_AUSWAHL = ['gewicht', 'kcal', 'schlaf'];
const NS = 'http://www.w3.org/2000/svg';
const WT = new Intl.DateTimeFormat('de-DE', { weekday: 'short' });
const wt = (iso) => WT.format(new Date(`${iso}T12:00:00`)).replace('.', '');
const dk = (iso) => `${iso.slice(8, 10)}.${iso.slice(5, 7)}.`;
const dkw = (iso) => `${wt(iso)} ${dk(iso)}`;
const nfTick = new Intl.NumberFormat('de-DE', { maximumFractionDigits: 1 });
const hmm = (min) => { const m = Math.round(min); return `${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')}`; };
const esc = (t) => String(t).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/"/g, '&quot;');

// Schlaf wird in Minuten gespeichert, in Achsen aber in Stunden gezeichnet
const plotWert = (key, v) => (key === 'schlaf' ? v / 60 : v);
const tickText = (key, v) => (key === 'schlaf' ? hmm(v * 60) : nfTick.format(v));
const MIN_SPANNE = { gewicht: 1, kfa: 1, kcal: 300, protein: 30, kh: 60, schritte: 3000, trainingMin: 30, saetze: 4, schlaf: 1.5, hrv: 10, ruhepuls: 6 };
const FEST_1_BIS_5 = ['stimmung', 'energie', 'hunger'];

let offen = false;

function ladeAuswahl() {
  try {
    const a = JSON.parse(localStorage.getItem(SPEICHER));
    if (Array.isArray(a)) return new Set(a.filter((k) => groesse(k)));
  } catch { /* ohne Speicher: Standard */ }
  return null;
}
function speichereAuswahl(sel) {
  try { localStorage.setItem(SPEICHER, JSON.stringify([...sel])); } catch { /* egal */ }
}

/** Streckenzug mit Punkten; Lücken bis 2 Tage dünn gepunktet, größere nicht verbinden. pts: [{i, x, y}] */
function kurveSvg(pts, g, breite, r, gedimmt) {
  let s = '';
  let lauf = [];
  const dash = g.strich ? ` stroke-dasharray="${g.strich}" stroke-linecap="butt"` : ' stroke-linecap="round"';
  const flush = () => {
    if (lauf.length > 1) s += `<polyline points="${lauf.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ')}" fill="none" stroke="${g.farbe}" stroke-width="${breite}" stroke-linejoin="round"${dash}/>`;
    lauf = [];
  };
  for (let k = 1; k < pts.length; k++) {
    const q = pts[k - 1], p = pts[k], d = p.i - q.i;
    if (d === 1) { if (!lauf.length) lauf.push(q); lauf.push(p); }
    else {
      flush();
      if (d <= 3) s += `<line x1="${q.x.toFixed(1)}" y1="${q.y.toFixed(1)}" x2="${p.x.toFixed(1)}" y2="${p.y.toFixed(1)}" stroke="${g.farbe}" stroke-width="${Math.max(1, breite * 0.6).toFixed(1)}" stroke-dasharray="1 4" stroke-linecap="round" opacity=".7"/>`;
    }
  }
  flush();
  for (const p of pts) s += `<circle cx="${p.x.toFixed(1)}" cy="${p.y.toFixed(1)}" r="${r}" fill="${g.farbe}"/>`;
  return `<g data-key="${g.key}" opacity="${gedimmt ? 0.16 : 1}">${s}</g>`;
}

/**
 * tageKur, tageAlle: Tagesobjekte aus statistik.baueTage (aufsteigend); heute: ISO-Datum.
 */
export function oeffneAnalyse({ tageKur = [], tageAlle = [], heute } = {}) {
  if (offen) return;
  offen = true;
  const hatKur = tageKur.length > 0;
  const gespeichert = ladeAuswahl();
  const S = {
    zeitraum: hatKur ? 'kur' : 'alles', layout: 'ueber', sel: new Set(), fokus: null, aufgeklappt: null, hervor: null, cur: null,
  };
  const quelle = () => (S.zeitraum === 'kur' && hatKur ? tageKur : tageAlle);
  const hatDaten = (key) => { const g = groesse(key); return quelle().some((t) => g.holen(t) != null); };
  const verfuegbar = () => GROESSEN.filter((g) => hatDaten(g.key));

  // Startauswahl
  {
    const verf = verfuegbar().map((g) => g.key);
    let a = (gespeichert ? [...gespeichert] : START_AUSWAHL).filter((k) => verf.includes(k));
    if (!a.length) a = verf.slice(0, 3);
    S.sel = new Set(a);
  }

  const vorherFokus = document.activeElement;
  const bodyOverflow = document.body.style.overflow;
  const htmlOverflow = document.documentElement.style.overflow;
  const hashStart = location.hash;
  document.body.style.overflow = 'hidden';
  document.documentElement.style.overflow = 'hidden';

  // ------------------------------------------------------------ Gerüst
  const titel = h('h2', { class: 'an-titel' }, 'Analyse');
  const zu = h('button', { type: 'button', class: 'an-x', 'aria-label': 'Analyse schließen', html: icon('close') });
  const segZeit = h('div', { class: 'seg an-seg', role: 'radiogroup', 'aria-label': 'Zeitraum' });
  const segLayout = h('div', { class: 'seg an-seg', role: 'radiogroup', 'aria-label': 'Darstellung' });
  const chips = h('div', { class: 'an-chips', role: 'group', 'aria-label': 'Größen' });
  const hinweis = h('p', { class: 'an-hint', hidden: true }, 'Mit 2 bis 4 Werten erkennst du am meisten.');
  const banner = h('div', { class: 'an-fokus', hidden: true });
  const tafelBox = h('div', { class: 'an-tafel-box' });
  const plotWrap = h('div', { class: 'an-plot' });
  const chartBox = h('div', { class: 'an-chartbox' }, tafelBox, plotWrap);
  const rest = h('div', { class: 'an-rest' });
  const kopf = h('div', { class: 'an-kopf' }, titel, zu);
  const ctrl = h('div', { class: 'an-ctrl' }, segZeit, segLayout);
  const oben = h('div', { class: 'an-oben' }, kopf, ctrl, chips, hinweis, banner);
  const ov = h('div', { class: 'an-overlay', role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Analyse' }, oben, chartBox, rest);
  document.body.append(ov);

  // ------------------------------------------------------------ Schließen / Listener
  function schliesse() {
    if (!offen) return;
    offen = false;
    document.removeEventListener('keydown', taste, true);
    window.removeEventListener('hashchange', beiHash);
    window.removeEventListener('resize', beiResize);
    ro.disconnect();
    ov.remove();
    document.body.style.overflow = bodyOverflow;
    document.documentElement.style.overflow = htmlOverflow;
    try { if (vorherFokus && vorherFokus.isConnected) vorherFokus.focus(); } catch { /* egal */ }
  }
  function taste(e) {
    if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); schliesse(); return; }
    if (e.key !== 'Tab') return;
    const f = [...ov.querySelectorAll('button:not([disabled]), summary, [tabindex="0"]')].filter((x) => x.offsetParent !== null);
    if (!f.length) return;
    const erst = f[0], letzt = f[f.length - 1];
    if (!ov.contains(document.activeElement)) { e.preventDefault(); erst.focus(); }
    else if (e.shiftKey && document.activeElement === erst) { e.preventDefault(); letzt.focus(); }
    else if (!e.shiftKey && document.activeElement === letzt) { e.preventDefault(); erst.focus(); }
  }
  // Nur ein echter Seitenwechsel schließt; das künstliche hashchange beim Neuzeichnen der Seite dahinter nicht
  function beiHash() { if (location.hash !== hashStart) schliesse(); }
  zu.addEventListener('click', schliesse);
  document.addEventListener('keydown', taste, true);
  window.addEventListener('hashchange', beiHash);

  // ------------------------------------------------------------ Daten für die Anzeige
  const reihe = (tage, key, off = 0) => { const g = groesse(key); return tage.map((_, i) => { const t = tage[i + off]; return t ? g.holen(t) : null; }); };
  function berechne() {
    const tage = quelle();
    const paar = S.fokus ? PAARE.find((p) => p.id === S.fokus) : null;
    const offs = {};
    if (paar) offs[paar.y] = paar.versatz;
    let keys = paar ? [paar.x, paar.y] : GROESSEN.map((g) => g.key).filter((k) => S.sel.has(k));
    const voll = {};
    keys = keys.filter((k) => { voll[k] = reihe(tage, k, offs[k] || 0); return voll[k].some((v) => v != null); });
    let von = Infinity, bis = -1;
    for (const k of keys) voll[k].forEach((v, i) => { if (v != null) { if (i < von) von = i; if (i > bis) bis = i; } });
    if (bis < 0) return { keys: [], leer: true, paar, offs, tage: [], reihen: {}, alle: tage, von: 0 };
    const reihen = {};
    keys.forEach((k) => { reihen[k] = voll[k].slice(von, bis + 1); });
    return { keys, leer: false, paar, offs, tage: tage.slice(von, bis + 1), reihen, alle: tage, von };
  }

  // ------------------------------------------------------------ Kopf: Segmente, Chips
  function baueSegmente() {
    const seg = (box, eintraege, aktiv, wahl) => {
      box.replaceChildren(...eintraege.map(([k, text]) => h('button', {
        type: 'button', role: 'radio', 'aria-checked': String(aktiv === k), class: 'seg-btn' + (aktiv === k ? ' aktiv' : ''),
        onclick: () => { if (aktiv !== k) wahl(k); },
      }, text)));
    };
    if (hatKur) seg(segZeit, [['kur', 'Kur'], ['alles', 'Alles']], S.zeitraum, (k) => { S.zeitraum = k; S.fokus = null; S.aufgeklappt = null; S.hervor = null; S.cur = null; alles(); });
    else segZeit.replaceChildren(h('span', { class: 'an-nur' }, 'Alle Tage'));
    seg(segLayout, [['ueber', 'Übereinander'], ['unter', 'Untereinander']], S.layout, (k) => { S.layout = k; S.hervor = null; baueSegmente(); zeichne(); });
  }
  function baueChips() {
    const verf = verfuegbar();
    const alleAn = verf.length > 0 && verf.every((g) => S.sel.has(g.key));
    chips.classList.toggle('gedimmt', !!S.fokus);
    chips.replaceChildren(h('button', {
      type: 'button', class: 'an-chip an-chip-alle',
      onclick: () => { S.fokus = null; S.aufgeklappt = null; if (alleAn) verf.forEach((g) => S.sel.delete(g.key)); else verf.forEach((g) => S.sel.add(g.key)); aenderung(); },
    }, alleAn ? 'Keine' : 'Alle'), ...verf.map((g) => {
      const an = S.sel.has(g.key);
      return h('button', {
        type: 'button', class: 'an-chip' + (an ? ' aktiv' : ''), 'aria-pressed': String(an),
        onclick: () => { S.fokus = null; S.aufgeklappt = null; if (an) S.sel.delete(g.key); else S.sel.add(g.key); aenderung(); },
      }, h('span', { class: 'an-punkt', style: `background:${g.farbe}` }), g.name);
    }));
  }
  function aenderung() { speichereAuswahl(S.sel); S.hervor = null; baueChips(); baueBanner(); zeichne(); baueZusammen(); }

  function baueBanner() {
    const paar = S.fokus ? PAARE.find((p) => p.id === S.fokus) : null;
    banner.hidden = !paar;
    if (!paar) { banner.replaceChildren(); return; }
    const gx = groesse(paar.x), gy = groesse(paar.y);
    const text = paar.versatz
      ? `Zeigt nur ${gx.name} und ${gy.name}. ${gy.name} ist um einen Tag nach links verschoben: Über jedem Tag siehst du den Wert vom Folgetag.`
      : `Zeigt nur ${gx.name} und ${gy.name}.`;
    banner.replaceChildren(h('p', { class: 'an-fokus-text' }, text),
      h('button', { type: 'button', class: 'an-knopf', onclick: () => { S.fokus = null; S.aufgeklappt = null; baueChips(); baueBanner(); zeichne(); baueZusammen(); } }, 'Zurücksetzen'));
  }

  // ------------------------------------------------------------ Diagramm
  let geo = null;       // { W, L, pw, m, datums, xs(i) }
  let tafelRef = null;  // { kopfEl, eintraege: [{key, wert, datumEl}] , D }
  let D = null;

  function baueTafel(d) {
    const w = chartBox.clientWidth || 340;
    const spalten = w >= 700 ? 4 : w >= 520 ? 3 : 2;
    const zeilen = Math.ceil(d.keys.length / spalten);
    const maxZ = window.innerHeight < 500 ? 2 : 3;
    const hoehe = 26 + Math.min(zeilen, maxZ) * 46;
    tafelBox.style.height = `${hoehe}px`;
    const kopfEl = h('div', { class: 'an-tafel-kopf' }, 'Tippen oder wischen');
    const eintraege = d.keys.map((k) => {
      const g = groesse(k);
      const wert = h('span', { class: 'an-te-wert' }, '–');
      const datumEl = h('span', { class: 'an-te-datum' }, '');
      const btn = h('button', {
        type: 'button', class: 'an-te' + (S.hervor === k ? ' aktiv' : ''), 'aria-pressed': String(S.hervor === k),
        'aria-label': `${g.name} hervorheben`,
        onclick: () => { S.hervor = S.hervor === k ? null : k; baueTafelNeu(); zeichnePlot(); },
      }, h('span', { class: 'an-punkt', style: `background:${g.farbe}` }), h('span', { class: 'an-te-text' }, h('span', { class: 'an-te-name' }, g.name), wert, datumEl));
      return { key: k, wert, datumEl, btn };
    });
    tafelBox.replaceChildren(kopfEl, h('div', { class: 'an-tafel', style: `grid-template-columns:repeat(${spalten}, minmax(0, 1fr))` }, eintraege.map((e) => e.btn)));
    tafelRef = { kopfEl, eintraege };
  }
  function baueTafelNeu() { if (D && !D.leer) { baueTafel(D); setzeCursor(geo ? indexVonDatum(S.cur) : -1, false); } }
  const indexVonDatum = (datum) => (datum && geo ? geo.datums.indexOf(datum) : -1);

  function setzeCursor(i, merken = true) {
    if (!geo || !tafelRef || !D) return;
    if (i < 0 || i >= geo.m) i = geo.m - 1;
    if (merken) S.cur = geo.datums[i];
    const x = geo.xs(i).toFixed(1);
    plotWrap.querySelectorAll('.an-fl').forEach((l) => { l.setAttribute('x1', x); l.setAttribute('x2', x); l.setAttribute('visibility', 'visible'); });
    tafelRef.kopfEl.textContent = dkw(geo.datums[i]);
    for (const e of tafelRef.eintraege) {
      const v = D.reihen[e.key][i];
      e.wert.textContent = wertText(e.key, v);
      const off = D.offs[e.key] || 0;
      const t2 = off && v != null ? D.alle[D.von + i + off] : null;
      e.datumEl.textContent = t2 ? `am ${dkw(t2.datum)}` : '';
    }
  }

  function indexAusPointer(e) {
    const svg = plotWrap.querySelector('svg');
    if (!svg || !geo) return -1;
    const r = svg.getBoundingClientRect();
    const vx = ((e.clientX - r.left) / (r.width || 1)) * geo.W;
    if (geo.m <= 1) return 0;
    return Math.max(0, Math.min(geo.m - 1, Math.round(((vx - geo.L) / geo.pw) * (geo.m - 1))));
  }
  let drag = false;
  plotWrap.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag = true;
    try { plotWrap.setPointerCapture(e.pointerId); } catch { /* egal */ }
    const i = indexAusPointer(e); if (i >= 0) setzeCursor(i);
  });
  plotWrap.addEventListener('pointermove', (e) => { if (!drag && e.pointerType !== 'mouse') return; const i = indexAusPointer(e); if (i >= 0 && (drag || e.pointerType === 'mouse')) setzeCursor(i); });
  const ende = () => { drag = false; };
  plotWrap.addEventListener('pointerup', ende);
  plotWrap.addEventListener('pointercancel', ende);

  const xTicks = (m, pw) => {
    const n = Math.max(2, Math.min(m, Math.floor(pw / 62)));
    const idx = new Set();
    for (let k = 0; k < n; k++) idx.add(m === 1 ? 0 : Math.round((k / (n - 1)) * (m - 1)));
    return [...idx];
  };

  function zeichnePlot() {
    if (!D) return;
    if (D.leer) {
      plotWrap.classList.remove('an-plot-unter');
      plotWrap.replaceChildren(h('p', { class: 'an-leer muted' }, 'Für diese Auswahl gibt es noch keine Werte. Wähle oben eine Größe mit Daten.'));
      geo = null;
      return;
    }
    const W = Math.max(240, Math.round(plotWrap.clientWidth || 340));
    const m = D.tage.length;
    const datums = D.tage.map((t) => t.datum);
    const L = 48, R = 12;
    const pw = W - L - R;
    const xs = (i) => L + (m > 1 ? (i / (m - 1)) * pw : pw / 2);
    const viele = D.keys.length >= 5;
    const breite = viele ? 1.5 : 2.5, r = viele ? 2.2 : 3.2;
    const ticksIdx = xTicks(m, pw);
    const datumLabels = (yb) => ticksIdx.map((i) => `<text x="${xs(i).toFixed(1)}" y="${yb}" text-anchor="${i === 0 && m > 1 ? 'start' : i === m - 1 && m > 1 ? 'end' : 'middle'}" font-size="11" fill="var(--muted)">${dk(datums[i])}</text>`).join('');
    const fl = (y1, y2) => `<line class="an-fl" x1="0" x2="0" y1="${y1}" y2="${y2}" stroke="var(--text)" stroke-width="1.2" opacity=".75" visibility="hidden"/>`;

    if (S.layout === 'ueber') {
      plotWrap.classList.remove('an-plot-unter');
      const H = Math.max(120, Math.round(plotWrap.clientHeight || 220));
      const T = 10, B = 26, ph = H - T - B;
      const Y = (z) => T + ph * (1 - (z + 2.6) / 5.2);
      geo = { W, L, pw, m, datums, xs };
      let s = '';
      s += `<line x1="${L}" x2="${W - R}" y1="${Y(0)}" y2="${Y(0)}" stroke="var(--muted)" stroke-width="1" stroke-dasharray="4 4" opacity=".7"/>`;
      s += `<text x="${L - 6}" y="${(Y(0) + 3).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--muted)">Schnitt</text>`;
      s += `<text x="${L - 6}" y="${T + 9}" text-anchor="end" font-size="10" fill="var(--muted)">höher</text>`;
      s += `<text x="${L - 6}" y="${T + ph - 2}" text-anchor="end" font-size="10" fill="var(--muted)">niedriger</text>`;
      s += `<line x1="${L}" x2="${W - R}" y1="${T + ph}" y2="${T + ph}" stroke="var(--linie)"/>`;
      s += datumLabels(H - 7);
      const reihenSvg = D.keys.map((k) => {
        const z = normiere(D.reihen[k]);
        const pts = [];
        z.forEach((v, i) => { if (v != null) pts.push({ i, x: xs(i), y: Y(v) }); });
        const dim = S.hervor && S.hervor !== k;
        return kurveSvg(pts, groesse(k), S.hervor === k ? breite + 1 : breite, r, dim);
      });
      // hervorgehobene Linie zuletzt, damit sie oben liegt
      if (S.hervor) { const i = D.keys.indexOf(S.hervor); if (i >= 0) reihenSvg.push(reihenSvg.splice(i, 1)[0]); }
      s += reihenSvg.join('');
      s += fl(T, T + ph);
      plotWrap.innerHTML = `<svg class="an-svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Verlauf von ${esc(D.keys.map((k) => groesse(k).name).join(', '))}, normiert auf den eigenen Schnitt" style="touch-action:pan-y">${s}</svg>`;
    } else {
      plotWrap.classList.add('an-plot-unter');
      geo = { W, L, pw, m, datums, xs };
      const HM = 104, T = 22;
      const teile = D.keys.map((k, n) => {
        const g = groesse(k);
        const letzt = n === D.keys.length - 1;
        const B = letzt ? 24 : 8;
        const H = HM + (letzt ? 18 : 0);
        const ph = H - T - B;
        const vals = D.reihen[k].map((v) => (v == null ? null : plotWert(k, v)));
        const gr = FEST_1_BIS_5.includes(k) ? { min: 0.5, max: 5.5, ticks: [1, 3, 5] } : engeGrenzen(vals, MIN_SPANNE[k] || 1, 2);
        const Y = (v) => T + ph * (1 - (v - gr.min) / ((gr.max - gr.min) || 1));
        let s = '';
        for (const tk of gr.ticks) {
          s += `<line x1="${L}" x2="${W - R}" y1="${Y(tk).toFixed(1)}" y2="${Y(tk).toFixed(1)}" stroke="var(--linie)"/>`
            + `<text x="${L - 6}" y="${(Y(tk) + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--muted)">${tickText(k, tk)}</text>`;
        }
        s += `<circle cx="${L + 4}" cy="9" r="4" fill="${g.farbe}"/><text x="${L + 13}" y="13" font-size="12" font-weight="600" fill="var(--text)">${esc(g.name)} <tspan fill="var(--muted)" font-weight="400">(${esc(g.einheit)})</tspan></text>`;
        if (letzt) s += datumLabels(H - 6);
        const pts = [];
        vals.forEach((v, i) => { if (v != null) pts.push({ i, x: xs(i), y: Y(v) }); });
        s += kurveSvg(pts, g, 2.2, 3, false);
        s += fl(T, T + ph);
        return `<svg class="an-svg an-mini${S.hervor && S.hervor !== k ? ' gedimmt' : ''}" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="${esc(g.name)}" style="touch-action:pan-y">${s}</svg>`;
      });
      plotWrap.innerHTML = teile.join('');
    }
    setzeCursor(indexVonDatum(S.cur), false);
  }

  // Erst Tafel (bestimmt die Höhe), dann Plot; Cursor auf letzten Tag, falls keiner gewählt
  function zeichne() {
    D = berechne();
    if (!D.leer && (!S.cur || !D.tage.some((t) => t.datum === S.cur))) S.cur = D.tage[D.tage.length - 1].datum;
    if (D.leer) { tafelBox.replaceChildren(); tafelBox.style.height = '0px'; tafelRef = null; }
    else { baueTafel(D); }
    zeichnePlot();
    if (!D.leer) setzeCursor(indexVonDatum(S.cur), false);
    hinweis.hidden = !(D.keys.length >= 5);
  }

  // ------------------------------------------------------------ Zusammenhänge
  function punktwolke(paar, erg) {
    const gx = groesse(paar.x), gy = groesse(paar.y);
    const W = 300, H = 200, L = 46, R = 12, T = 10, B = 40;
    const pw = W - L - R, ph = H - T - B;
    const px = erg.punkte.map((p) => plotWert(paar.x, p.x)), py = erg.punkte.map((p) => plotWert(paar.y, p.y));
    const gX = engeGrenzen(px, (MIN_SPANNE[paar.x] || 1), 3);
    const gY = engeGrenzen(py, paar.yDiff ? 0.5 : (MIN_SPANNE[paar.y] || 1), 3);
    const X = (v) => L + ((v - gX.min) / ((gX.max - gX.min) || 1)) * pw;
    const Y = (v) => T + ph * (1 - (v - gY.min) / ((gY.max - gY.min) || 1));
    let s = '';
    for (const tk of gY.ticks) s += `<line x1="${L}" x2="${W - R}" y1="${Y(tk).toFixed(1)}" y2="${Y(tk).toFixed(1)}" stroke="var(--linie)"/><text x="${L - 6}" y="${(Y(tk) + 4).toFixed(1)}" text-anchor="end" font-size="10" fill="var(--muted)">${tickText(paar.y, tk)}</text>`;
    for (const tk of gX.ticks) s += `<line x1="${X(tk).toFixed(1)}" x2="${X(tk).toFixed(1)}" y1="${T}" y2="${T + ph}" stroke="var(--linie)"/><text x="${X(tk).toFixed(1)}" y="${T + ph + 14}" text-anchor="middle" font-size="10" fill="var(--muted)">${tickText(paar.x, tk)}</text>`;
    s += `<text x="${L + pw / 2}" y="${H - 6}" text-anchor="middle" font-size="11" fill="var(--muted)">${esc(gx.name)} (${esc(gx.einheit)})${paar.versatz ? ' am Tag' : ''}</text>`;
    const yTitel = paar.yDiff ? `${gy.name}sänderung (${gy.einheit})` : `${gy.name} (${gy.einheit})${paar.versatz ? ' danach' : ''}`;
    s += `<text transform="translate(11 ${T + ph / 2}) rotate(-90)" text-anchor="middle" font-size="11" fill="var(--muted)">${esc(yTitel)}</text>`;
    s += px.map((x, i) => `<circle cx="${X(x).toFixed(1)}" cy="${Y(py[i]).toFixed(1)}" r="3.6" fill="${gy.farbe}" fill-opacity=".75" stroke="var(--bg)" stroke-width=".8"/>`).join('');
    return h('div', { class: 'an-wolke', html: `<svg viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="Punktwolke ${esc(gx.name)} gegen ${esc(gy.name)}, ${erg.n} Tage">${s}</svg>` });
  }

  function baueZusammen() {
    const tage = quelle();
    const liste = PAARE.map((paar) => ({ paar, erg: zusammenhang(paar, tage) })).filter((x) => x.erg.n > 0);
    const rang = { auffaellig: 0, tendenz: 1, keins: 2, zuwenig: 3 };
    liste.sort((a, b) => rang[a.erg.stufe] - rang[b.erg.stufe] || Math.abs(b.erg.rho || 0) - Math.abs(a.erg.rho || 0));
    const zeile = ({ paar, erg }) => {
      const auf = S.aufgeklappt === paar.id;
      const etikett = ETIKETT[erg.stufe];
      const kopfBtn = h('button', {
        type: 'button', class: 'an-z-kopf', 'aria-expanded': String(auf),
        onclick: () => {
          if (auf) { S.aufgeklappt = null; S.fokus = null; } else { S.aufgeklappt = paar.id; S.fokus = paar.id; S.hervor = null; }
          baueChips(); baueBanner(); zeichne(); baueZusammen();
        },
      },
      h('span', { class: 'an-z-titel' }, paar.titel),
      h('span', { class: 'an-z-befund' }, befundText(paar, erg)),
      h('span', { class: 'an-z-meta' }, etikett ? h('span', { class: `an-etikett ${erg.stufe}` }, etikett) : null, h('span', { class: 'muted' }, `${erg.n} Tage`)));
      return h('div', { class: 'an-z' + (auf ? ' offen' : '') }, kopfBtn, auf ? punktwolke(paar, erg) : null);
    };
    const wichtig = liste.filter((x) => x.erg.stufe === 'auffaellig' || x.erg.stufe === 'tendenz');
    const uebrig = liste.filter((x) => !(x.erg.stufe === 'auffaellig' || x.erg.stufe === 'tendenz'));
    const uebrigOffen = uebrig.some((x) => x.paar.id === S.aufgeklappt);
    rest.replaceChildren(...[
      h('h3', { class: 'an-rest-titel' }, 'Zusammenhänge'),
      wichtig.length ? h('div', { class: 'an-z-liste' }, wichtig.map(zeile)) : h('p', { class: 'muted an-leer-z' }, liste.length ? 'Zurzeit nichts Auffälliges in deinen Daten.' : 'Noch keine Paare mit Daten.'),
      uebrig.length ? h('details', { class: 'an-mehr', open: uebrigOffen }, h('summary', null, `Ohne klares Muster oder zu wenige Tage (${uebrig.length})`), h('div', { class: 'an-z-liste' }, uebrig.map(zeile))) : null,
      h('p', { class: 'an-fuss muted' }, 'Zusammenhang heißt nicht Ursache. Bei so wenigen Tagen kann auch der Zufall mitspielen. Gemeinsame Trends über die Zeit sind herausgerechnet.'),
    ].filter(Boolean));
  }

  // ------------------------------------------------------------ Größe beobachten
  let letzteGroesse = '';
  let raf = 0;
  const ro = new ResizeObserver(() => {
    const k = `${Math.round(plotWrap.clientWidth)}x${Math.round(plotWrap.clientHeight)}`;
    if (k === letzteGroesse) return;
    letzteGroesse = k;
    if (raf) cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => { raf = 0; if (offen) zeichne(); });
  });
  ro.observe(plotWrap);
  function beiResize() { letzteGroesse = ''; }
  window.addEventListener('resize', beiResize);

  function alles() { baueSegmente(); baueChips(); baueBanner(); zeichne(); baueZusammen(); }
  alles();
  zu.focus({ preventScroll: true });
}
