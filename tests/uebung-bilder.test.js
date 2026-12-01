import { uebungBild, hatBild, bildIds, zusatzIds, bildMarkup, bildDefinition, berechne, muskelPunkte, VB, LEN } from '../ui/uebung-bilder.js';

async function ladeKatalog() {
  const url = new URL('../data/uebungen.json', import.meta.url);
  if (typeof window === 'undefined') {
    const fs = await import('node:fs');
    return JSON.parse(fs.readFileSync(url, 'utf8'));
  }
  return (await fetch(url)).json();
}
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const imBild = (p, rand = 0) => p[0] >= VB[0] - rand && p[0] <= VB[0] + VB[2] + rand && p[1] >= VB[1] - rand && p[1] <= VB[1] + VB[3] + rand;

export default async function (t) {
  const kat = await ladeKatalog();
  const ids = kat.uebungen.map((u) => u.id);

  t.gruppe('Übungsbilder: Abdeckung');
  for (const id of ids) t.wahr(hatBild(id), `Katalog-Übung ${id} hat ein Bild`);
  t.wahr(bildIds().every((id) => ids.includes(id)), 'keine Bild-Definition ohne Katalog-Übung');
  for (const id of Object.keys(kat.heimplan || {})) {
    for (const u of kat.heimplan[id].uebungen) t.wahr(hatBild(u.id), `Heimplan ${id}: ${u.id} hat ein Bild`);
  }
  for (const u of kat.uebungen) {
    const m = bildMarkup(u);
    t.wahr(!!m && m.svg.startsWith('<svg') && m.svg.includes('role="img"') && m.svg.includes('aria-label="'), `SVG mit role/aria-label: ${u.id}`);
    t.wahr(!!m && m.svg.includes(`${u.name}:`), `aria-label nennt die Übung: ${u.id}`);
    t.wahr(!!m && !m.generisch, `${u.id} nutzt kein generisches Bild`);
  }

  t.gruppe('Übungsbilder: Geometrie');
  for (const id of [...bildIds(), ...zusatzIds()]) {
    const def = bildDefinition(id);
    const c = berechne(def);
    const posen = [['s', c.s], ['e', c.e]].filter(([, b]) => b);
    for (const [n, b] of posen) {
      for (const seg of b.segs) for (const p of seg.pts) t.wahr(imBild(p), `${id} ${n}: Körperpunkt im viewBox`);
      t.wahr(imBild([b.kopf[0] - LEN.kopf, b.kopf[1] - LEN.kopf]) && imBild([b.kopf[0] + LEN.kopf, b.kopf[1] + LEN.kopf]), `${id} ${n}: Kopf im viewBox`);
      for (const [k, v] of Object.entries(b.flex)) t.wahr(v >= -0.01, `${id} ${n}: ${k} nicht überstreckt (${v.toFixed(2)})`);
      if (b.ansicht === 'seite' && !def[n === 's' ? 'start' : 'ende'].armP) {
        t.nahe(dist(b.p.sch, b.p.ell), LEN.oa, 0.1, `${id} ${n}: Oberarm-Länge`);
        t.nahe(dist(b.p.ell, b.p.hand), LEN.ua, 0.1, `${id} ${n}: Unterarm-Länge`);
      }
      if (b.ansicht === 'seite') {
        t.nahe(dist(b.p.hip, b.p.knie), LEN.ol, 0.1, `${id} ${n}: Oberschenkel-Länge`);
        t.nahe(dist(b.p.knie, b.p.fuss), LEN.ul, 0.1, `${id} ${n}: Unterschenkel-Länge`);
      }
    }
    // Hand am Griff / Fuß auf Platte bzw. Pedal
    for (const [n, glied, soll] of def.kontakte) {
      const b = n === 's' ? c.s : c.e;
      t.wahr(!!b && !!b.p[glied], `${id}: Kontaktglied ${glied} existiert`);
      if (b && b.p[glied]) t.wahr(dist(b.p[glied], soll) <= 1.5, `${id} ${n}: ${glied} am Griff/Kontaktpunkt (${dist(b.p[glied], soll).toFixed(2)} px)`);
    }
    // Füße auf dem Boden
    for (const glied of def.boden || []) {
      for (const [n, b] of posen) t.wahr(b.p[glied][1] >= 123 && b.p[glied][1] <= 136, `${id} ${n}: ${glied} auf dem Boden (y=${b.p[glied][1].toFixed(1)})`);
    }
    // Pose-Gültigkeit: Fuß nicht unter dem Boden
    for (const [n, b] of posen) for (const k of ['fuss', 'fussR', 'fussL', 'fuss2']) if (b.p[k]) t.wahr(b.p[k][1] <= 136, `${id} ${n}: ${k} nicht unter dem Boden`);
    // Muskelpunkte im Bild
    for (const m of ['quadrizeps', 'gesaess', 'brust', 'bauch', 'lat', 'oberer-ruecken', 'bizeps', 'trizeps', 'schulter-seitlich']) for (const p of muskelPunkte(m, c.s)) t.wahr(imBild(p), `${id}: Muskelpunkt ${m} im Bild`);
  }

  t.gruppe('Übungsbilder: SVG-Koordinaten');
  for (const u of kat.uebungen) {
    const svg = bildMarkup(u).svg;
    let ok = true, bad = '';
    for (const m of svg.matchAll(/ d="([^"]+)"/g)) {
      const zahlen = m[1].replace(/[A-Za-z]/g, ' ').trim().split(/[\s,]+/).map(Number);
      for (let i = 0; i + 1 < zahlen.length; i += 2) if (!imBild([zahlen[i], zahlen[i + 1]], 0.5)) { ok = false; bad = zahlen[i] + ',' + zahlen[i + 1]; }
      if (zahlen.some((z) => Number.isNaN(z))) { ok = false; bad = 'NaN'; }
    }
    for (const m of svg.matchAll(/<circle[^>]*cx="([-\d.]+)" cy="([-\d.]+)" r="([\d.]+)"/g)) {
      const [cx, cy, r] = [+m[1], +m[2], +m[3]];
      if (!imBild([cx - r, cy - r], 0.5) || !imBild([cx + r, cy + r], 0.5)) { ok = false; bad = `circle ${cx},${cy}`; }
    }
    t.wahr(ok, `${u.id}: alle SVG-Koordinaten im viewBox (${bad})`);
    t.wahr(!/[\u{1F000}-\u{1FFFF}\u2600-\u27BF]/u.test(svg), `${u.id}: keine Emojis/Dingbats`);
    t.wahr(!/NaN|undefined/.test(svg), `${u.id}: keine NaN/undefined`);
  }

  t.gruppe('Übungsbilder: Rückfall und Element');
  const eigen = bildMarkup({ id: 'eigene-x', name: 'Eigene Beinübung', kategorie: 'beine', geraet: 'Maschine' });
  t.wahr(!!eigen && eigen.generisch && eigen.svg.includes('Beispielbild'), 'unbekannte Übung: generisches Kategorie-Bild');
  t.gleich(bildMarkup({ id: 'x', name: 'X', kategorie: 'unbekannt' }), null, 'unbekannte Kategorie liefert null');
  t.gleich(bildMarkup(null), null, 'null liefert null');
  t.wahr(!hatBild('eigene-x') && !hatBild(undefined), 'hatBild nur für Katalog-ids');
  t.wahr(bildMarkup({ id: 'a"<b', name: 'A"<B', kategorie: 'rumpf' }).svg.includes('aria-label="A&quot;&lt;B'), 'Name wird im aria-label maskiert');
  // Fake-DOM
  const alt = globalThis.document;
  globalThis.document = { createElement: (tag) => ({ tag, className: '', innerHTML: '' }) };
  const el = uebungBild(kat.uebungen[0], { gross: true });
  t.wahr(el && el.tag === 'figure' && el.className.includes('ub') && el.className.includes('ub-gross') && el.innerHTML.includes('<svg'), 'uebungBild liefert figure.ub mit SVG');
  t.gleich(uebungBild({ id: 'x', kategorie: 'nix' }), null, 'uebungBild ohne Bild liefert null');
  const el2 = uebungBild({ id: 'eigene-x', name: 'E', kategorie: 'brust' });
  t.wahr(el2 && el2.className.includes('ub-generisch'), 'generisches Bild ist markiert');
  if (alt === undefined) delete globalThis.document; else globalThis.document = alt;
}
