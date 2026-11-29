// SVG-Chart-Helfer für "Verlauf": reine Funktionen (Daten -> SVG/DOM), kein Netz, keine Bibliothek.
// chart(opt) liefert { el, setSel(datum|null) }. Scrub per Pointer Events, Wertetafel über dem Finger.
import { h } from './util.js';

const W = 340, L = 38, R = 8, T = 8;
const f1 = (n) => (Math.round(n * 10) / 10).toString();

export const FARBEN = {
  kcal: 'var(--orange)', protein: 'var(--accent)', schritte: 'var(--blau)', training: 'var(--violett)',
  schlaf: 'var(--violett)', rekord: 'var(--gelb)', neutral: 'var(--grau)',
};

/** "Schöne" Achsengrenzen: -> { min, max, ticks[] } mit Schrittweite 1/2/2,5/5 x 10^k */
export function schoeneGrenzen(min, max, anzahl = 4, ab0 = false) {
  if (ab0) min = 0;
  if (!isFinite(min) || !isFinite(max)) return { min: 0, max: 1, ticks: [0, 1] };
  if (max - min < 1e-9) { max = min + 1; if (!ab0) min -= 1; }
  const roh = (max - min) / anzahl;
  const mag = 10 ** Math.floor(Math.log10(roh));
  const schritt = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= roh) || 10 * mag;
  const lo = ab0 ? 0 : Math.floor(min / schritt + 1e-9) * schritt;
  const hi = Math.ceil(max / schritt - 1e-9) * schritt;
  const ticks = [];
  for (let v = lo; v <= hi + schritt / 2; v += schritt) ticks.push(Math.round(v * 1000) / 1000);
  return { min: lo, max: hi, ticks };
}

// ---------------------------------------------------------------- Ringe
function bogen(cx, cy, r, a0, a1) {
  const p = (a) => [cx + r * Math.cos((a * Math.PI) / 180), cy + r * Math.sin((a * Math.PI) / 180)];
  const [x0, y0] = p(a0), [x1, y1] = p(a1);
  return `M${x0.toFixed(2)} ${y0.toFixed(2)}A${r} ${r} 0 0 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

/**
 * Mini-Ring aus 4 Segmenten (Position fest: oben rechts, unten rechts, unten links, oben links).
 * segmente: [{ anteil: 0..1+ | null, farbe }], zustand 'normal' | 'leer' | 'zukunft'
 */
export function miniRingSvg(segmente, { groesse = 40, zahl = '', heute = false, zustand = 'normal' } = {}) {
  const spur = zustand === 'zukunft' ? 'stroke="var(--linie)" stroke-dasharray="2 3"' : zustand === 'leer' ? 'stroke="var(--linie)"' : 'stroke="var(--card2)"';
  let s = `<svg viewBox="0 0 40 40" width="${groesse}" height="${groesse}" class="mini-ring" aria-hidden="true" focusable="false">`;
  segmente.forEach((seg, k) => {
    const a0 = -90 + 90 * k + 6, d = bogen(20, 20, 15, a0, a0 + 78);
    s += `<path d="${d}" fill="none" ${spur} stroke-width="5"/>`;
    const a = seg.anteil == null || zustand !== 'normal' ? 0 : Math.max(0, Math.min(1, seg.anteil));
    if (a > 0.01) s += `<path class="ring-seg" d="${d}" fill="none" stroke="${seg.farbe}" stroke-width="5" pathLength="100" stroke-dasharray="${(a * 100).toFixed(1)} 100"/>`;
  });
  if (zahl !== '') s += `<text x="20" y="24" text-anchor="middle" font-size="11" font-weight="${heute ? 700 : 500}" fill="${heute ? 'var(--text)' : 'var(--muted)'}">${zahl}</text>`;
  return s + '</svg>';
}

/** Voller Ring wie auf "Heute" (Klassen ring-bg / ring-fg aus styles.css) */
export function ringSvg(anteil, farbe) {
  const r = 42, u = 2 * Math.PI * r, p = anteil == null ? 0 : Math.max(0, Math.min(1, anteil));
  return `<svg viewBox="0 0 100 100" class="ring" aria-hidden="true" focusable="false"><circle cx="50" cy="50" r="${r}" class="ring-bg"/>`
    + (p > 0.005 ? `<circle cx="50" cy="50" r="${r}" class="ring-fg ring-voll" stroke="${farbe}" stroke-dasharray="${(p * u).toFixed(1)} ${u.toFixed(1)}" transform="rotate(-90 50 50)"/>` : '') + '</svg>';
}

const STERN = 'M0 -6L1.8 -2 6 -1.6 2.9 1.3 3.7 5.6 0 3.4-3.7 5.6-2.9 1.3-6-1.6-1.8-2z';

/** Kleines Stern-Icon als Inline-SVG (Rekorde) */
export function sternSvg(groesse = 18, farbe = 'var(--gelb)') {
  return `<svg viewBox="-7 -7 14 14" width="${groesse}" height="${groesse}" aria-hidden="true" focusable="false"><path d="${STERN}" fill="${farbe}"/></svg>`;
}

// ---------------------------------------------------------------- Chart
/**
 * opt: {
 *   datums[], labels[] (X-Beschriftung je Index, '' = keine), y {min,max,ticks[],fmt(v)}, hoehe,
 *   ebenen: [ {art:'stufenband', lo[], hi[], farbe, deckkraft} | {art:'band', lo[], hi[], farbe, deckkraft}
 *           | {art:'saeulen', werte[], farbe|farben[]} | {art:'stapel', stapel:[[..]], farben[]}
 *           | {art:'ziel', werte[], farbe} | {art:'linie', werte[], farbe, breite, punkte:'voll'|'hohl'|'blass'|'keine', verbinde, sterne[]}
 *           | {art:'hlinie', wert, farbe} ],
 *   strip: [[farbe,...]] je Index (Punkte unter der Achse),
 *   marker: { werte[], farbe }  (Punkt der Auswahl), tafel(i) -> {titel, text} | null, platzhalter,
 *   aria, tabelle: {kopf[], zeilen[][]}, onWahl(datum, i), onTap(datum, i)
 * }
 */
export function chart(opt) {
  const n = opt.datums.length;
  const H = opt.hoehe || 150;
  const strip = opt.strip ? 14 : 0;
  const B = 22 + strip;
  const pw = W - L - R, ph = H - T - B;
  const step = pw / Math.max(1, n);
  const X = (i) => L + (i + 0.5) * step;
  const { min: y0, max: y1 } = opt.y;
  const Y = (v) => T + ph - ((v - y0) / (y1 - y0 || 1)) * ph;
  const fmt = opt.y.fmt || ((v) => String(v));
  let s = '';

  // Gitter + Y-Beschriftung
  for (const t of opt.y.ticks) {
    const y = Y(t).toFixed(1);
    s += `<line x1="${L}" x2="${W - R}" y1="${y}" y2="${y}" stroke="var(--linie)" stroke-width="1"/>`
      + `<text x="${L - 5}" y="${(Y(t) + 4).toFixed(1)}" text-anchor="end" font-size="11" fill="var(--muted)">${fmt(t)}</text>`;
  }
  (opt.labels || []).forEach((t, i) => {
    if (t) s += `<text x="${X(i).toFixed(1)}" y="${H - B + 15}" text-anchor="middle" font-size="11" fill="var(--muted)">${t}</text>`;
  });

  for (const e of opt.ebenen) {
    if (e.art === 'stufenband') {
      e.lo.forEach((lo, i) => {
        if (lo == null || e.hi[i] == null) return;
        s += `<rect x="${(X(i) - step / 2 + 0.5).toFixed(1)}" y="${Y(e.hi[i]).toFixed(1)}" width="${(step - 1).toFixed(1)}" height="${Math.max(1, Y(lo) - Y(e.hi[i])).toFixed(1)}" fill="${e.farbe}" opacity="${e.deckkraft ?? 0.18}"/>`;
      });
    } else if (e.art === 'band') {
      let lauf = [];
      const zu = () => {
        if (lauf.length === 1) {
          const i = lauf[0];
          s += `<rect x="${(X(i) - step * 0.4).toFixed(1)}" y="${Y(e.hi[i]).toFixed(1)}" width="${(step * 0.8).toFixed(1)}" height="${Math.max(1, Y(e.lo[i]) - Y(e.hi[i])).toFixed(1)}" fill="${e.farbe}" opacity="${e.deckkraft ?? 0.2}"/>`;
        } else if (lauf.length > 1) {
          const oben = lauf.map((i) => `${X(i).toFixed(1)},${Y(e.hi[i]).toFixed(1)}`);
          const unten = lauf.slice().reverse().map((i) => `${X(i).toFixed(1)},${Y(e.lo[i]).toFixed(1)}`);
          s += `<polygon points="${[...oben, ...unten].join(' ')}" fill="${e.farbe}" opacity="${e.deckkraft ?? 0.2}"/>`;
        }
        lauf = [];
      };
      for (let i = 0; i < n; i++) { if (e.lo[i] != null && e.hi[i] != null) lauf.push(i); else zu(); }
      zu();
    } else if (e.art === 'saeulen') {
      const bw = Math.min(step * 0.64, 26);
      e.werte.forEach((v, i) => {
        if (v == null || v <= 0) return;
        const farbe = e.farben ? e.farben[i] : e.farbe;
        const hh = Math.max(1.5, Y(0) - Y(Math.min(v, y1)));
        s += `<rect class="saeule" x="${(X(i) - bw / 2).toFixed(1)}" y="${(Y(0) - hh).toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" rx="2" fill="${farbe}"/>`;
      });
    } else if (e.art === 'stapel') {
      const bw = Math.min(step * 0.64, 26);
      e.stapel.forEach((teile, i) => {
        if (!teile) return;
        let unten = 0;
        teile.forEach((v, k) => {
          if (!v || v <= 0) return;
          const hh = Y(unten) - Y(Math.min(unten + v, y1));
          if (hh <= 0) return;
          s += `<rect class="saeule" x="${(X(i) - bw / 2).toFixed(1)}" y="${(Y(unten) - hh).toFixed(1)}" width="${bw.toFixed(1)}" height="${hh.toFixed(1)}" fill="${e.farben[k]}"/>`;
          unten += v;
        });
      });
    } else if (e.art === 'ziel') {
      e.werte.forEach((v, i) => {
        if (v == null) return;
        s += `<line x1="${(X(i) - step / 2 + 1).toFixed(1)}" x2="${(X(i) + step / 2 - 1).toFixed(1)}" y1="${Y(v).toFixed(1)}" y2="${Y(v).toFixed(1)}" stroke="${e.farbe || 'var(--text)'}" stroke-width="1.5" stroke-dasharray="3 2" opacity=".85"/>`;
      });
    } else if (e.art === 'hlinie') {
      s += `<line x1="${L}" x2="${W - R}" y1="${Y(e.wert).toFixed(1)}" y2="${Y(e.wert).toFixed(1)}" stroke="${e.farbe || 'var(--text)'}" stroke-width="1.5" stroke-dasharray="4 3" opacity=".8"/>`;
    } else if (e.art === 'linie') {
      const breite = e.breite || 2.5;
      const idx = e.werte.map((v, i) => (v == null ? -1 : i)).filter((i) => i >= 0);
      const laeufe = [];
      if (e.verbinde) { if (idx.length) laeufe.push(idx); } else {
        let lauf = [];
        for (let i = 0; i < n; i++) { if (e.werte[i] != null) lauf.push(i); else { if (lauf.length) laeufe.push(lauf); lauf = []; } }
        if (lauf.length) laeufe.push(lauf);
      }
      for (const lauf of laeufe) {
        if (lauf.length < 2 || e.ohneLinie) continue;
        s += `<polyline points="${lauf.map((i) => `${X(i).toFixed(1)},${Y(e.werte[i]).toFixed(1)}`).join(' ')}" fill="none" stroke="${e.farbe}" stroke-width="${breite}" stroke-linejoin="round" stroke-linecap="round"${e.deckkraft ? ` opacity="${e.deckkraft}"` : ''}/>`;
      }
      const pk = e.punkte || 'keine';
      if (pk !== 'keine') {
        for (const i of idx) {
          const cx = X(i).toFixed(1), cy = Y(e.werte[i]).toFixed(1);
          if (e.sterne && e.sterne[i]) s += `<path transform="translate(${cx} ${cy}) scale(1.25)" d="${STERN}" fill="var(--gelb)" stroke="var(--card)" stroke-width=".8"/>`;
          else if (pk === 'hohl') s += `<circle cx="${cx}" cy="${cy}" r="3.2" fill="var(--card)" stroke="${e.farbe}" stroke-width="1.6"/>`;
          else if (pk === 'blass') s += `<circle cx="${cx}" cy="${cy}" r="3" fill="${e.farbe}" opacity=".4"/>`;
          else s += `<circle cx="${cx}" cy="${cy}" r="3.4" fill="${e.farbe}"/>`;
        }
      }
    }
  }

  if (opt.strip) {
    opt.strip.forEach((farben, i) => {
      (farben || []).forEach((f, k, a) => {
        s += `<circle cx="${(X(i) + (k - (a.length - 1) / 2) * 7).toFixed(1)}" cy="${(H - 7).toFixed(1)}" r="3" fill="${f}"/>`;
      });
    });
  }

  // Auswahl (Linie + Marker) – wird beim Scrubben nur verschoben
  s += `<g class="sel" visibility="hidden"><line y1="${T}" y2="${T + ph}" stroke="var(--text)" stroke-width="1.2" opacity=".7"/>`
    + `<circle r="5" fill="var(--card)" stroke="${opt.marker?.farbe || 'var(--text)'}" stroke-width="2.4" visibility="hidden"/></g>`;
  s += `<rect class="scrub" x="${L}" y="0" width="${pw}" height="${H}" fill="transparent"/>`;

  const svgWrap = h('div', { html: `<svg class="chart-svg" viewBox="0 0 ${W} ${H}" width="100%" role="img" aria-label="${(opt.aria || '').replace(/"/g, '&quot;')}" style="touch-action:pan-y">${s}</svg>` });
  const svg = svgWrap.firstElementChild;
  const sel = svg.querySelector('.sel');
  const selLinie = sel.querySelector('line'), selPunkt = sel.querySelector('circle');

  const tafel = h('div', { class: 'chart-tafel muted', 'aria-live': 'polite' }, opt.platzhalter || 'Tippen oder ziehen für Werte');
  const wrap = h('div', { class: 'chart-wrap' }, tafel, svg);
  if (opt.tabelle) {
    wrap.append(h('table', { class: 'sr-only' },
      h('caption', null, opt.aria || ''),
      h('thead', null, h('tr', null, opt.tabelle.kopf.map((k) => h('th', { scope: 'col' }, k)))),
      h('tbody', null, opt.tabelle.zeilen.map((z) => h('tr', null, z.map((c) => h('td', null, c == null ? '–' : String(c))))))));
  }

  let aktuell = -1;
  const platzhalter = opt.platzhalter || 'Tippen oder ziehen für Werte';
  function zeige(i) {
    aktuell = i;
    if (i < 0 || i >= n) {
      sel.setAttribute('visibility', 'hidden');
      tafel.textContent = platzhalter; tafel.classList.add('muted'); tafel.style.transform = '';
      return;
    }
    const x = X(i);
    selLinie.setAttribute('x1', x.toFixed(1)); selLinie.setAttribute('x2', x.toFixed(1));
    const mv = opt.marker?.werte?.[i];
    if (mv != null) { selPunkt.setAttribute('cx', x.toFixed(1)); selPunkt.setAttribute('cy', Y(mv).toFixed(1)); selPunkt.setAttribute('visibility', 'visible'); }
    else selPunkt.setAttribute('visibility', 'hidden');
    sel.setAttribute('visibility', 'visible');
    const t = opt.tafel ? opt.tafel(i) : null;
    tafel.classList.remove('muted');
    tafel.replaceChildren(...[h('strong', null, t?.titel || opt.datums[i]), t?.text ? h('span', null, t.text) : null].filter(Boolean));
    // Tafel über dem Finger: Mitte auf die Auswahl, an den Rändern geklemmt
    const bw = wrap.clientWidth, tw = tafel.offsetWidth;
    const mitte = (x / W) * svg.getBoundingClientRect().width;
    tafel.style.transform = `translateX(${Math.round(Math.max(0, Math.min(bw - tw, mitte - tw / 2)))}px)`;
  }

  function indexVon(e) {
    const r = svg.getBoundingClientRect();
    const vx = ((e.clientX - r.left) / r.width) * W;
    return Math.max(0, Math.min(n - 1, Math.round((vx - L) / step - 0.5)));
  }
  let drag = null, raf = 0, ziel = -1;
  svg.addEventListener('pointerdown', (e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    drag = { x: e.clientX, bewegt: false, vorher: aktuell };
    try { svg.setPointerCapture(e.pointerId); } catch { /* egal */ }
    ziel = indexVon(e);
    apply();
  });
  svg.addEventListener('pointermove', (e) => {
    if (!drag) return;
    if (Math.abs(e.clientX - drag.x) > 6) drag.bewegt = true;
    ziel = indexVon(e);
    if (!raf) raf = requestAnimationFrame(() => { raf = 0; apply(); });
  });
  const ende = (e) => {
    if (!drag) return;
    const d = drag; drag = null;
    if (e.type === 'pointerup') {
      ziel = indexVon(e);
      apply();
      if (!d.bewegt && d.vorher === ziel && opt.onTap) opt.onTap(opt.datums[ziel], ziel);
    }
  };
  svg.addEventListener('pointerup', ende);
  svg.addEventListener('pointercancel', ende);
  function apply() {
    if (ziel === aktuell) return;
    zeige(ziel);
    if (opt.onWahl) opt.onWahl(opt.datums[ziel], ziel);
  }

  return {
    el: wrap,
    setSel(datum) { const i = datum == null ? -1 : opt.datums.indexOf(datum); if (i !== aktuell) zeige(i); },
  };
}
