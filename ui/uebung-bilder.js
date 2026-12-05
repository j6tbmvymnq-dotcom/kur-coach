// Parametrische Übungsbilder: Strichfigur-Engine + Geräte-Bausteine.
// Pose = Gelenkwinkel bzw. Hand-/Fußziel (Zwei-Gelenk-IK). Jede Übung: Startpose (kräftig),
// Endpose (Geist, 35 %), Akzent-Pfeil entlang der Bewegungsbahn, Zielmuskel als Punkt.
// uebungBild(uebung, {gross}) -> <figure class="ub"> mit Inline-SVG oder null.
// Keine Emojis, keine externen Dateien. Farben kommen aus styles.css (Klassen ub-*), Attribute sind Rückfall.

export const VB = [16, 16, 168, 126]; // x, y, Breite, Höhe (4:3)
const F = 136; // Bodenlinie
export const LEN = { rumpf: 32, oa: 16, ua: 15, ol: 21, ul: 20, fu: 7, kopf: 6.5 };
const RAD = Math.PI / 180;
const dir = (a) => [Math.cos(a * RAD), Math.sin(a * RAD)];
const plus = (p, a, l) => { const d = dir(a); return [p[0] + d[0] * l, p[1] + d[1] * l]; };
const dist = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const wink = (a, b) => Math.atan2(b[1] - a[1], b[0] - a[0]) / RAD;
const r1 = (n) => Math.round(n * 10) / 10;
const P = (a) => `${r1(a[0])},${r1(a[1])}`;
const schulter = (h, r) => plus(h, r, LEN.rumpf);
const so = (h, r, dx, dy) => { const s = schulter(h, r); return [s[0] + dx, s[1] + dy]; };

// Zwei-Gelenk-IK: Mittelgelenk so, dass sin(a2-a1) das Vorzeichen vz hat.
function ik(a, z, l1, l2, vz) {
  const dx = z[0] - a[0], dy = z[1] - a[1];
  const d0 = Math.hypot(dx, dy) || 0.001;
  const d = Math.min(Math.max(d0, Math.abs(l1 - l2) + 0.01), l1 + l2 - 0.01);
  const base = Math.atan2(dy, dx);
  const w = Math.acos(Math.max(-1, Math.min(1, (l1 * l1 + d * d - l2 * l2) / (2 * l1 * d))));
  const a1 = (base - vz * w) / RAD;
  const mid = plus(a, a1, l1);
  const ende = [a[0] + Math.cos(base) * d, a[1] + Math.sin(base) * d];
  return [mid, ende];
}
function glied(start, ziel, fk, l1, l2, vz) {
  let mid, ende;
  if (ziel) [mid, ende] = ik(start, ziel, l1, l2, vz);
  else { mid = plus(start, fk[0], l1); ende = plus(mid, fk[1], l2); }
  const a1 = wink(start, mid), a2 = wink(mid, ende);
  return { mid, ende, flex: Math.sin((a2 - a1) * RAD) * vz };
}

// ---------- Körper ----------
function seite(p) {
  const hip = p.h, sch = schulter(hip, p.r);
  const kopf = plus(sch, p.k ?? p.r, LEN.kopf + 3);
  const av = p.av ?? -1, kv = p.kv ?? 1;
  const segs = [];
  const pt = { hip, sch, kopf };
  const flex = {};
  // Beine
  const bein = (ziel, fk, v, fa, nr) => {
    const g = glied(hip, ziel, fk, LEN.ol, LEN.ul, v);
    const zeh = plus(g.ende, fa ?? 0, LEN.fu);
    flex['knie' + nr] = g.flex;
    return { g, zeh };
  };
  if (p.fuss2 || p.bein2) {
    const b2 = bein(p.fuss2, p.bein2, p.kv2 ?? kv, p.fa2, 2);
    segs.push({ pts: [hip, b2.g.mid, b2.g.ende, b2.zeh], w: 4.6, k: 'hinten' });
    pt.knie2 = b2.g.mid; pt.fuss2 = b2.g.ende;
  }
  const b1 = bein(p.fuss, p.bein, kv, p.fa, 1);
  segs.push({ pts: [hip, b1.g.mid, b1.g.ende, b1.zeh], w: 5, k: 'glied' });
  pt.knie = b1.g.mid; pt.fuss = b1.g.ende; pt.zeh = b1.zeh;
  segs.push({ pts: [hip, sch], w: 8, k: 'rumpf' });
  // Arm
  let ell, hand;
  if (p.armP) { [ell, hand] = p.armP; }
  else {
    const g = glied(sch, p.hand, p.arm, LEN.oa, LEN.ua, av);
    ell = g.mid; hand = g.ende; flex.ell = g.flex;
  }
  segs.push({ pts: [sch, ell, hand], w: 4.6, k: 'arm' });
  pt.ell = ell; pt.hand = hand;
  return { ansicht: 'seite', segs, kopf, p: pt, flex };
}

function front(p) {
  const hc = p.h, sy = hc[1] - LEN.rumpf, sc = [hc[0], sy];
  const kopf = [hc[0], sy - (LEN.kopf + 3)];
  const sR = [hc[0] + 11, sy + 1], sL = [hc[0] - 11, sy + 1];
  const sp = (q) => [2 * hc[0] - q[0], q[1]];
  const segs = [];
  const pt = { hip: hc, sch: sc, kopf };
  // Beine (rechts absolut, links gespiegelt): [Knie, Fuss]
  const hR = [hc[0] + 6, hc[1]], hL = [hc[0] - 6, hc[1]];
  segs.push({ pts: [hR, ...p.bein], w: 5, k: 'glied' });
  segs.push({ pts: [hL, ...p.bein.map(sp)], w: 5, k: 'glied' });
  pt.fussR = p.bein[p.bein.length - 1]; pt.fussL = sp(pt.fussR);
  segs.push({ pts: [sL, sR], w: 6, k: 'rumpf' });
  segs.push({ pts: [hc, sc], w: 8, k: 'rumpf' });
  let ellR, handR;
  if (p.armE) { [ellR, handR] = p.armE; }
  else { [ellR, handR] = ik(sR, p.hand, LEN.oa, LEN.ua, p.ev ?? 1); }
  const ellL = sp(ellR), handL = sp(handR);
  segs.push({ pts: [sR, ellR, handR], w: 4.6, k: 'arm' });
  segs.push({ pts: [sL, ellL, handL], w: 4.6, k: 'arm' });
  pt.hand = handR; pt.handR = handR; pt.handL = handL; pt.ell = ellR; pt.ellL = ellL; pt.shR = sR; pt.shL = sL;
  return { ansicht: 'front', segs, kopf, p: pt, flex: {} };
}
const koerper = (p, ansicht) => (ansicht === 'front' ? front(p) : seite(p));

// ---------- Geräte-Bausteine ----------
const Lg = (a, b, w = 2.5) => `<path class="ub-g" d="M${P(a)}L${P(b)}" stroke-width="${w}"/>`;
const Pd = (a, b, w = 8) => `<path class="ub-p" d="M${P(a)}L${P(b)}" stroke-width="${w}"/>`;
const Ci = (c, r, k = 'ub-g') => `<circle class="${k}" cx="${r1(c[0])}" cy="${r1(c[1])}" r="${r}" stroke-width="2"/>`;
const Bo = () => Lg([16, F], [184, F], 2);
const geist = (s) => `<g class="ub-geist" opacity=".45">${s}</g>`;
const Bk = (a, b, w) => `<path class="ub-g" d="M${P(a)}L${P(b)}" stroke-width="${w}" opacity=".6"/>`;
const Griff = (c) => Ci(c, 3, 'ub-gf');
const Kh = (c) => `<path class="ub-gp" d="M${P([c[0] - 8, c[1]])}L${P([c[0] + 8, c[1]])}" stroke-width="3"/><path class="ub-gp" d="M${P([c[0] - 8, c[1] - 6.5])}L${P([c[0] - 8, c[1] + 6.5])}M${P([c[0] + 8, c[1] - 6.5])}L${P([c[0] + 8, c[1] + 6.5])}" stroke-width="5" stroke-linecap="butt"/>`;
const KhG = (c) => `<path class="ub-gp" d="M${P([c[0] - 6, c[1]])}L${P([c[0] + 6, c[1]])}" stroke-width="3.5"/><path class="ub-gp" d="M${P([c[0] - 7, c[1] - 6])}L${P([c[0] - 7, c[1] + 6])}M${P([c[0] + 7, c[1] - 6])}L${P([c[0] + 7, c[1] + 6])}" stroke-width="6" stroke-linecap="butt"/>`;
const Lh = (c) => `<path class="ub-g" d="M${P([c[0] - 24, c[1]])}L${P([c[0] + 24, c[1]])}" stroke-width="2.5"/><path class="ub-gp" d="M${P([c[0] - 17, c[1] - 8])}L${P([c[0] - 17, c[1] + 8])}M${P([c[0] + 17, c[1] - 8])}L${P([c[0] + 17, c[1] + 8])}M${P([c[0] - 22, c[1] - 6])}L${P([c[0] - 22, c[1] + 6])}M${P([c[0] + 22, c[1] - 6])}L${P([c[0] + 22, c[1] + 6])}" stroke-width="3.6" stroke-linecap="butt"/>`;

// ---------- Übungs-Definitionen ----------
// Pose-Felder: h=Hüfte, r=Rumpfwinkel (Hüfte->Schulter, Grad, 0=rechts, 90=unten), k=Kopfrichtung,
// hand=Handziel | arm=[Oberarm,Unterarm] | armP=[Ellbogen,Hand] (perspektivisch),
// fuss=Fußziel | bein=[Oberschenkel,Unterschenkel], fa=Fußrichtung, kv/av=Beuge-Vorzeichen (+1/-1, gespiegelt je Lage).
// kontakte: [Pose 's'|'e', Gliedname, Sollpunkt] -> Hand am Griff, Fuß auf Platte/Boden (Tests).
const D = {};
const HAENGT = LEN.oa + LEN.ua - 0.1;

// 1 Beinpresse (sitzend, Platte vorn)
{
  const H = [60, 104], RT = -105, G = [52, 94];
  const A0 = [88, 98], A1 = [100, 98], fa = -90;
  const platte = (x) => Pd([x + 6, 72], [x + 6, 118], 7) + Lg([x + 6, 118], [x + 6, 124], 3);
  D.beinpresse = {
    text: 'Rücken an die Lehne, Füße flach auf die Platte, Platte mit den Beinen wegdrücken.',
    start: { h: H, r: RT, hand: G, fuss: A0, fa }, ende: { h: H, r: RT, hand: G, fuss: A1, fa },
    kontakte: [['s', 'hand', G], ['e', 'hand', G], ['s', 'fuss', A0], ['e', 'fuss', A1]],
    geraet: () => Lg([58, 124], [162, 124], 3) + Pd([46, 111], [76, 111], 7) + Pd(plus([54, 108], RT - 90, 7), plus(plus([54, 108], RT - 90, 7), RT, 40), 8)
      + Lg([58, 115], [58, F], 3) + platte(88) + geist(platte(100)) + Griff(G) + Bo(),
    pfeil: () => [[[A0[0] + 20, 98], [A1[0] + 32, 98], 0]],
  };
}

// 2 Hackenschmidt-Kniebeuge
{
  const R = -105, RD = 75, A = [112, 133];
  const H0 = [94, 97], H1 = [99, 117];
  const g = (h) => so(h, R, 10, 8);
  const pad = (h) => Pd(plus(plus(h, R - 90, 8), R, 6), plus(plus(h, R - 90, 8), R, 42), 8);
  const schPad = (h) => { const s = schulter(h, R), b = plus(s, R - 90, 3); return Lg(plus(b, R, -4), plus(b, R, 3), 7).replace('class="ub-g"', 'class="ub-gp"'); };
  D['hackenschmidt-kniebeuge'] = {
    text: 'Schultern unter die Polster, Füße auf die Platte, in die Kniebeuge gehen und wieder hochdrücken.',
    start: { h: H0, r: R, hand: g(H0), fuss: A }, ende: { h: H1, r: R, hand: g(H1), fuss: A },
    kontakte: [['s', 'hand', g(H0)], ['e', 'hand', g(H1)], ['s', 'fuss', A], ['e', 'fuss', A]],
    geraet: () => {
      const b = plus(H0, R - 90, 14);
      return Lg(plus(b, RD, -62), [plus(b, RD, 36)[0], 134], 3) + Pd([88, 135], [132, 135], 6) + pad(H0) + geist(pad(H1)) + Griff(g(H0)) + geist(Griff(g(H1))) + Bo();
    },
    vorn: () => schPad(H0),
    pfeil: () => [[plus(H0, R - 90, 28), plus(H1, R - 90, 28), 0]],
  };
}

// 3 Multipresse-Kniebeuge
{
  const H0 = [100, 94], R0 = -90, H1 = [84, 116], R1 = -60, A = [104, 133], RX = 68;
  const g0 = so(H0, R0, -4, 2), g1 = so(H1, R1, -4, 2);
  const bar = (g) => Lg([RX, g[1]], g, 2.5) + Ci(g, 8, 'ub-gp') + Ci(g, 2.5, 'ub-gf');
  D['multipresse-kniebeuge'] = {
    text: 'Stange auf den oberen Rücken, Füße etwas vor den Körper, in die Kniebeuge gehen und aufrichten.',
    start: { h: H0, r: R0, hand: g0, fuss: A, av: 1 }, ende: { h: H1, r: R1, hand: g1, fuss: A, av: 1 },
    kontakte: [['s', 'hand', g0], ['e', 'hand', g1], ['s', 'fuss', A], ['e', 'fuss', A]],
    boden: ['fuss'],
    geraet: () => Lg([RX, 22], [RX, F], 3) + Lg([RX - 5, 50], [RX + 5, 50], 2) + Lg([RX - 5, 80], [RX + 5, 80], 2) + Lg([RX - 5, 108], [RX + 5, 108], 2) + bar(g0) + geist(bar(g1)) + Bo(),
    vorn: () => Ci(g0, 4, 'ub-gf'),
    pfeil: () => [[so(H0, R0, 22, 4), so(H1, R1, 22, 4), 0]],
  };
}

// 4 Ausfallschritte (KH)
{
  const H0 = [100, 96], H1 = [100, 113], FV = [116, 133], FH = [80, 127];
  const g = (h) => so(h, -90, 3, HAENGT - 0.8);
  D['ausfallschritte-kh'] = {
    text: 'Mit Kurzhanteln in den Händen weit ausschreiten, hinteres Knie Richtung Boden senken, wieder hochdrücken.',
    start: { h: H0, r: -90, hand: g(H0), fuss: FV, fuss2: FH, fa: 0, fa2: 70 },
    ende: { h: H1, r: -90, hand: g(H1), fuss: FV, fuss2: FH, fa: 0, fa2: 70 },
    kontakte: [['s', 'hand', g(H0)], ['e', 'hand', g(H1)], ['s', 'fuss', FV], ['e', 'fuss', FV], ['s', 'fuss2', FH], ['e', 'fuss2', FH]],
    boden: ['fuss'],
    geraet: () => geist(KhG(g(H1))) + Bo(),
    vorn: () => KhG(g(H0)),
    pfeil: () => [[[88, 84], [88, 106], 0]],
  };
}

// 5 Beinstrecker
{
  const H = [62, 102], R = -95, knie = plus(H, 2, 21), G = [70, 92];
  const sa = (a) => plus(knie, a, 20);
  const pad = (a) => Ci(plus(plus(knie, a, 15), a - 90, 5.5), 4.5, 'ub-gf');
  D.beinstrecker = {
    text: 'Aufrecht sitzen, Polster über den Knöcheln, Unterschenkel nach vorn bis fast gestreckt anheben.',
    start: { h: H, r: R, hand: G, bein: [2, 90], fa: -5 }, ende: { h: H, r: R, hand: G, bein: [2, 4], fa: -85 },
    kontakte: [['s', 'hand', G], ['e', 'hand', G]],
    geraet: () => Pd([50, 108], [88, 108], 7) + Pd([51, 66], [55, 104], 8) + Lg([70, 112], [70, F], 3) + Griff(G)
      + pad(90) + geist(pad(4) + Lg(plus(plus(knie, 4, 15), -86, 5.5), [86, 110], 2)) + Lg(plus(plus(knie, 90, 15), 0, 5.5), [86, 110], 2) + Ci([86, 110], 3, 'ub-gf') + Bo(),
    pfeil: () => [[plus(sa(90), -5, 11), plus(sa(4), 4, 11), -14]],
  };
}

// 6 Beinbeuger liegend
{
  const H = [88, 104], knie = plus(H, 0, 21), G = [46, 114], PV = [116, 110];
  const pad = (a) => Ci(plus(plus(knie, a, 17), a - 90, 5.5), 5.5, 'ub-gf');
  const pose = (a) => ({ h: H, r: 180, k: 172, hand: G, bein: [0, a], av: 1, kv: -1, fa: a });
  const fuss = (a) => plus(knie, a, 20);
  const hebel = (a) => Lg(plus(plus(knie, a, 17), a - 90, 5.5), PV, 2);
  D['beinbeuger-liegend'] = {
    text: 'Auf dem Bauch liegen, Polster über den Fersen, Fersen zum Gesäß heranziehen.',
    start: pose(0), ende: pose(-75),
    kontakte: [['s', 'hand', G], ['e', 'hand', G]],
    geraet: () => Pd([42, 112], [112, 112], 10) + Lg([50, 117], [50, F], 3) + Lg([100, 117], [100, F], 3) + Griff(G)
      + pad(0) + geist(pad(-75) + hebel(-75)) + hebel(0) + Ci(PV, 3, 'ub-gf') + Bo(),
    pfeil: () => [[plus(fuss(0), 0, 9), plus(fuss(-75), -75, 9), -14]],
  };
}

// 7 Beinbeuger sitzend
{
  const H = [62, 100], R = -95, knie = plus(H, 0, 21), G = [70, 92], PV = [76, 114];
  const fuss = (a) => plus(knie, a, 20);
  const rpos = (a) => plus(fuss(a), a + 90, 5);
  const rolle = (a) => Ci(rpos(a), 4.5, 'ub-gf') + Lg(rpos(a), PV, 2);
  const pose = (a) => ({ h: H, r: R, hand: G, bein: [0, a], fa: a - 90 });
  D['beinbeuger-sitzend'] = {
    text: 'Aufrecht sitzen, Oberschenkel unter dem Polster, Unterschenkel nach hinten unten heranziehen.',
    start: pose(2), ende: pose(95),
    kontakte: [['s', 'hand', G], ['e', 'hand', G]],
    geraet: () => Pd([50, 106], [78, 106], 7) + Pd([51, 66], [55, 104], 8) + Pd([70, 93.5], [92, 93.5], 7) + Lg([82, 93.5], [82, 78], 2.5) + Lg([70, 112], [70, F], 3) + Griff(G)
      + rolle(2) + geist(rolle(95)) + Ci(PV, 3, 'ub-gf') + Bo(),
    pfeil: () => [[plus(fuss(2), 2, 12), plus(fuss(95), 95, 12), 16]],
  };
}

// 8 Rumänisches Kreuzheben (KH)
{
  const H0 = [97, 93], R0 = -90, H1 = [76, 100], R1 = -15, A = [100, 133];
  const g0 = so(H0, R0, 6, 29.5), g1 = [104, 118];
  D['rumaenisches-kreuzheben-kh'] = {
    text: 'Kurzhanteln vor den Beinen, Rücken gerade, Gesäß nach hinten schieben und Hanteln an den Schienbeinen entlang absenken.',
    start: { h: H0, r: R0, hand: g0, fuss: A }, ende: { h: H1, r: R1, k: -18, hand: g1, fuss: A },
    kontakte: [['s', 'hand', g0], ['e', 'hand', g1], ['s', 'fuss', A], ['e', 'fuss', A]],
    boden: ['fuss'],
    geraet: () => geist(KhG(g1)) + Bo(),
    vorn: () => KhG(g0),
    pfeil: () => [[[g0[0] + 17, g0[1] - 2], [g1[0] + 17, g1[1] - 4], 9]],
  };
}

// 9 Hyperextension (45-Grad-Bank)
{
  const HA = [102, 80], bein = [135, 135];
  const ankle = plus(plus(HA, 135, LEN.ol), 135, LEN.ul);
  const arme = (r) => ({ armP: [plus(plus(HA, r, 24), r + 80, 6), plus(plus(HA, r, 30), r + 45, 7)] });
  const u = (p) => plus(p, 45, 9);
  const bank = () => {
    const b0 = plus(u(HA), 135, -12), b1 = plus(u(ankle), 135, 8);
    const hp = plus(u(HA), 135, 10), pl = plus(ankle, 135, 10);
    const s1 = plus(hp, 135, 20), s2 = plus(b1, 135, -6);
    return Bk(b0, b1, 7) + Bk(plus(hp, 135, -9), plus(hp, 135, 9), 13) + Lg(s1, [s1[0], F], 3) + Lg(s2, [s2[0], F], 3)
      + Pd(plus(pl, 45, -10), plus(pl, 45, 10), 5) + Ci(plus(ankle, -135, 8), 4.5, 'ub-gf');
  };
  D.hyperextension = {
    text: 'Hüfte auf das Polster, Füße unter der Rolle, Oberkörper aus der Beuge gerade anheben bis der Körper eine Linie bildet.',
    start: { h: HA, r: 80, k: 86, bein, fa: 135, ...arme(80) }, ende: { h: HA, r: -45, k: -45, bein, fa: 135, ...arme(-45) },
    kontakte: [['s', 'fuss', ankle], ['e', 'fuss', ankle]],
    geraet: () => bank() + Bo(),
    pfeil: () => [['bogen', HA, 56, 80, -40]],
  };
}

// 10 Brustpresse (Maschine)
{
  const H = [70, 102], R = -92, g0 = [80, 78], g1 = [99, 76], FU = [92, 131], piv = [58, 72];
  D['brustpresse-maschine'] = {
    text: 'Rücken an die Lehne, Griffe auf Brusthöhe, beide Arme nach vorn wegdrücken.',
    start: { h: H, r: R, hand: g0, fuss: FU, fa: -5 }, ende: { h: H, r: R, hand: g1, fuss: FU, fa: -5 },
    kontakte: [['s', 'hand', g0], ['e', 'hand', g1], ['s', 'fuss', FU], ['e', 'fuss', FU]],
    boden: ['fuss'],
    geraet: () => Pd([58, 108], [90, 108], 7) + Pd([60, 64], [63, 104], 9) + Lg([62, 112], [62, F], 3) + Lg(piv, g0, 2.5) + Griff(g0)
      + geist(Lg(piv, g1, 2.5) + Griff(g1)) + Bo(),
    pfeil: () => [[[g0[0] + 2, 90], [g1[0] + 10, 90], 0]],
  };
}

// 11 Bankdrücken (LH) – Stange von der Seite: Scheibe als Kreis
{
  const H = [88, 105], FU = [106, 133], lo = [61, 93], hi = [58, 74.5];
  const pose = (g) => ({ h: H, r: 180, hand: g, fuss: FU, fa: 0 });
  const scheibe = (g) => Ci(g, 10, 'ub-gp') + Ci(g, 4.5, 'ub-gp') + Ci(g, 2, 'ub-gf');
  D['bankdruecken-lh'] = {
    text: 'Flach auf der Bank liegen, Stange von der Brust nach oben drücken, Füße fest am Boden.',
    start: pose(lo), ende: pose(hi),
    kontakte: [['s', 'hand', lo], ['e', 'hand', hi], ['s', 'fuss', FU], ['e', 'fuss', FU]],
    boden: ['fuss'],
    geraet: () => Pd([40, 112], [116, 112], 8) + Lg([48, 116], [48, F], 3) + Lg([108, 116], [108, F], 3)
      + Lg([32, 62], [32, F], 3) + Lg([32, 78], [43, 78], 3) + Lg([32, 62], [40, 62], 3) + scheibe(lo) + geist(scheibe(hi)) + Bo(),
    pfeil: () => [[[hi[0] + 27, lo[1] + 2], [hi[0] + 27, hi[1] - 4], 0]],
  };
}

// 12 Bankdrücken (KH)
{
  const H = [88, 105], FU = [106, 133], lo = [61, 93], hi = [58, 74.5];
  const pose = (g) => ({ h: H, r: 180, hand: g, fuss: FU, fa: 0 });
  D['bankdruecken-kh'] = {
    text: 'Flach auf der Bank liegen, Kurzhanteln von der Brust nach oben drücken, Füße fest am Boden.',
    start: pose(lo), ende: pose(hi),
    kontakte: [['s', 'hand', lo], ['e', 'hand', hi], ['s', 'fuss', FU], ['e', 'fuss', FU]],
    boden: ['fuss'],
    geraet: () => Pd([40, 112], [116, 112], 8) + Lg([48, 116], [48, F], 3) + Lg([108, 116], [108, F], 3) + geist(KhG(hi)) + Bo(),
    vorn: () => KhG(lo),
    pfeil: () => [[[hi[0] + 22, lo[1] + 2], [hi[0] + 22, hi[1] - 4], 0]],
  };
}

// 13 Schrägbankdrücken (KH)
{
  const H = [78, 106], R = -135, FU = [100, 133], hi = [58.1, 53], lo = [68, 78];
  const pose = (g) => ({ h: H, r: R, hand: g, fuss: FU, fa: 0 });
  const RT = 135;
  D['schraegbankdruecken-kh'] = {
    text: 'Auf der schrägen Bank sitzen, Kurzhanteln auf Schulterhöhe, schräg nach oben drücken.',
    start: pose(lo), ende: pose(hi),
    kontakte: [['s', 'hand', lo], ['e', 'hand', hi], ['s', 'fuss', FU], ['e', 'fuss', FU]],
    boden: ['fuss'],
    geraet: () => Pd(plus(plus(H, RT, 8), -135, -2), plus(plus(H, RT, 8), -135, 38), 8) + Pd([64, 114], [96, 114], 7) + Lg([70, 118], [70, F], 3) + Lg([92, 118], [92, F], 3)
      + Lg(plus(plus(H, RT, 8), -135, 10), [52, F], 3) + geist(KhG(hi)) + Bo(),
    vorn: () => KhG(lo),
    pfeil: () => [[[hi[0] + 15, lo[1] - 6], [hi[0] + 15, hi[1] + 2], 0]],
  };
}

// 14 Butterfly (Frontansicht)
{
  const H = [100, 100];
  const bein = [[114, 112], [114, 132]];
  const s = { h: H, bein, armE: [[130, 70], [130, 54]] };
  const e = { h: H, bein, armE: [[117, 80], [103, 69]] };
  const padR = (b) => Pd(b.p.ell, b.p.hand, 6);
  D.butterfly = {
    ansicht: 'front', text: 'Aufrecht sitzen, Unterarme an die Polster, beide Arme vor der Brust zusammenführen.',
    start: s, ende: e, kontakte: [],
    geraet: (c) => Pd([100, 60], [100, 104], 14) + Pd([88, 106], [112, 106], 6) + Lg([100, 108], [100, F], 3)
      + padR(c.s) + Pd(c.s.p.ellL, c.s.p.handL, 6) + Bo(),
    vorn: (c) => geist(padR(c.e) + Pd(c.e.p.ellL, c.e.p.handL, 6)),
    pfeil: (c) => [[plus(c.s.p.handR, 20, 6), [c.e.p.handR[0] + 8, c.e.p.handR[1] - 8], -12], [plus(c.s.p.handL, 160, 6), [c.e.p.handL[0] - 8, c.e.p.handL[1] - 8], 12]],
  };
}

// 15 Schulterpresse (Maschine)
{
  const H = [70, 102], R = -92, g0 = [78, 66], g1 = [74, 40.5], FU = [92, 131], piv = [58, 56];
  D['schulterpresse-maschine'] = {
    text: 'Aufrecht sitzen, Griffe auf Schulterhöhe, beide Arme senkrecht nach oben drücken.',
    start: { h: H, r: R, hand: g0, fuss: FU, fa: -5 }, ende: { h: H, r: R, hand: g1, fuss: FU, fa: -5 },
    kontakte: [['s', 'hand', g0], ['e', 'hand', g1], ['s', 'fuss', FU], ['e', 'fuss', FU]],
    boden: ['fuss'],
    geraet: () => Pd([58, 108], [90, 108], 7) + Pd([60, 64], [63, 104], 9) + Lg([62, 112], [62, F], 3) + Lg(piv, g0, 2.5) + Griff(g0)
      + geist(Lg(piv, g1, 2.5) + Griff(g1)) + Bo(),
    pfeil: () => [[[g0[0] + 12, g0[1] + 2], [g1[0] + 12, g1[1] + 2], 0]],
  };
}

// 16 Seitheben (KH) – Frontansicht
{
  const H = [100, 92], bein = [[107, 113], [108, 133]];
  const g0 = [113, 90.5], g1 = [140, 58];
  D['seitheben-kh'] = {
    ansicht: 'front', text: 'Aufrecht stehen, Kurzhanteln seitlich bis auf Schulterhöhe anheben, Ellbogen leicht gebeugt.',
    start: { h: H, bein, hand: g0, ev: -1 }, ende: { h: H, bein, hand: g1, ev: -1 },
    kontakte: [['s', 'handR', g0], ['e', 'handR', g1], ['s', 'fussR', [108, 133]], ['s', 'fussL', [92, 133]]],
    boden: ['fussR', 'fussL'],
    geraet: (c) => geist(Kh(c.e.p.handR) + Kh(c.e.p.handL)) + Bo(),
    vorn: (c) => Kh(c.s.p.handR) + Kh(c.s.p.handL),
    pfeil: (c) => [['bogen', c.s.p.shR, 36, 78, -8], ['bogen', c.s.p.shL, 36, 102, 188]],
  };
}

// 17 Latzug (Frontansicht)
{
  const H = [100, 100], bein = [[114, 111], [114, 133]];
  const g0 = [123, 41], g1 = [122, 76];
  const bar = (g) => Lg([2 * 100 - g[0] - 7, g[1]], [g[0] + 7, g[1]], 3);
  const seil = (g) => Lg([2 * 100 - g[0] - 7, g[1]], [100, 22], 1.5) + Lg([g[0] + 7, g[1]], [100, 22], 1.5);
  D.latzug = {
    ansicht: 'front', text: 'Aufrecht sitzen, Oberschenkel unter dem Polster, Stange mit weitem Griff zur oberen Brust herunterziehen.',
    start: { h: H, bein, hand: g0, ev: 1 }, ende: { h: H, bein, hand: g1, ev: 1 },
    kontakte: [['s', 'handR', g0], ['e', 'handR', g1], ['s', 'fussR', [114, 133]]],
    boden: ['fussR', 'fussL'],
    geraet: () => Lg([100, 18], [100, 22], 3) + Ci([100, 22], 3) + Lg([60, 18], [140, 18], 3) + Pd([88, 108], [112, 108], 6) + Lg([100, 112], [100, F], 3)
      + seil(g0) + bar(g0) + geist(bar(g1)) + Bo(),
    vorn: () => Pd([84, 105], [116, 105], 6) + Lg([84, 105], [84, 96], 2.5) + Lg([116, 105], [116, 96], 2.5),
    pfeil: () => [[[g0[0] + 10, g0[1] + 6], [g1[0] + 10, g1[1] - 6], 0], [[200 - g0[0] - 10, g0[1] + 6], [200 - g1[0] - 10, g1[1] - 6], 0]],
  };
}

// 18 Klimmzug assistiert (Frontansicht)
{
  const bein = (y) => [[108, y], [108, y + 3]];
  const g = [119, 34], pad = (y) => Pd([84, y], [120, y], 8) + Lg([84, y + 2], [62, y + 2], 3);
  D['klimmzug-assistiert'] = {
    ansicht: 'front', text: 'Hände an die Griffe, Knie auf das Polster, Körper hochziehen bis das Kinn über den Griffen ist.',
    start: { h: [100, 94], bein: bein(115), hand: g, ev: 1 }, ende: { h: [100, 66], bein: bein(87), hand: g, ev: 1 },
    kontakte: [['s', 'handR', g], ['e', 'handR', g]],
    geraet: () => Lg([70, 34], [70, 17], 3) + Lg([130, 34], [130, 17], 3) + Lg([66, 34], [134, 34], 3.5)
      + Lg([62, 124], [62, 50], 3) + Lg([54, F], [72, F], 3) + Pd([76, F - 2], [124, F - 2], 5) + geist(pad(94)) + Bo(),
    vorn: () => pad(122),
    pfeil: () => [[[125, 104], [125, 66], 0]],
  };
}

// 19 Rudern sitzend (Kabel)
{
  const H = [74, 106], R = -96, FU = [106, 128], g0 = [99, 79], g1 = [79, 93], rolle = [146, 79];
  D['rudern-sitzend-kabel'] = {
    text: 'Aufrecht sitzen, Füße an die Platte, Griff zum Bauch ziehen, Ellbogen eng nach hinten, Schulterblätter zusammen.',
    start: { h: H, r: R, hand: g0, fuss: FU, fa: -80 }, ende: { h: H, r: R, hand: g1, fuss: FU, fa: -80 },
    kontakte: [['s', 'hand', g0], ['e', 'hand', g1], ['s', 'fuss', FU], ['e', 'fuss', FU]],
    geraet: () => Pd([60, 112], [90, 112], 7) + Lg([75, 116], [75, F], 3) + Pd([114, 116], [114, 134], 6) + Lg([114, 134], [122, F], 3) + Lg([150, 62], [150, F], 3) + Ci(rolle, 4)
      + Lg(rolle, g0, 1.8) + Griff(g0) + geist(Lg(rolle, g1, 1.8) + Griff(g1)) + Bo(),
    pfeil: () => [[[138, 98], [100, 98], 0]],
  };
}

// 20 Iso-Lateral Row (Hammer Strength)
{
  const H = [60, 104], R = -78, FU = [88, 131], g0 = [96, 80], g1 = [78, 84], piv = [126, 66];
  const gr = (g) => Lg([g[0] - 1, g[1]], [g[0] + 5, g[1]], 4.5);
  D['iso-lateral-row'] = {
    text: 'Brust gegen das Polster, Griffe greifen, beide Ellbogen nach hinten ziehen.',
    start: { h: H, r: R, hand: g0, fuss: FU, fa: -5 }, ende: { h: H, r: R, hand: g1, fuss: FU, fa: -5 },
    kontakte: [['s', 'hand', g0], ['e', 'hand', g1], ['s', 'fuss', FU], ['e', 'fuss', FU]],
    boden: ['fuss'],
    geraet: () => Pd([48, 110], [76, 110], 7) + Lg([62, 114], [62, F], 3) + Lg([126, 56], [126, F], 3) + Lg([80, 98], [100, F], 3) + Lg([100, F], [126, F], 3) + Ci(piv, 3.5, 'ub-gf')
      + Lg(piv, g0, 3) + gr(g0) + geist(Lg(piv, g1, 3) + gr(g1)) + Bo(),
    vorn: () => Pd([77, 68], [79, 94], 11),
    pfeil: () => [[[118, 99], [92, 99], 0]],
  };
}

// 21 Face Pulls
{
  const H = [96, 93], R = -92, A = [100, 133], g0 = [125, 57], ell1 = [87, 43], g1 = [112, 47], rolle = [152, 34];
  D['face-pulls'] = {
    text: 'Seil an der hohen Rolle, Seilenden zur Stirn ziehen, Ellbogen hoch und nach hinten.',
    start: { h: H, r: R, hand: g0, fuss: A }, ende: { h: H, r: R, armP: [ell1, g1], fuss: A },
    kontakte: [['s', 'hand', g0], ['e', 'hand', g1], ['s', 'fuss', A], ['e', 'fuss', A]],
    boden: ['fuss'], geistOp: 0.9,
    geraet: () => Lg([156, 24], [156, F], 3) + Lg([152, 28], [156, 28], 3) + Ci(rolle, 4) + Lg(rolle, g0, 1.8) + Griff(g0) + geist(Lg(rolle, g1, 1.8) + Griff(g1)) + Bo(),
    pfeil: () => [[[128, 66], [118, 58], 0]],
  };
}

// 22 Bizeps Kabel
{
  const H = [96, 93], R = -92, A = [100, 133], rolle = [146, 126];
  const sc = schulter(H, R), ha = (a1, a2) => plus(plus(sc, a1, LEN.oa), a2, LEN.ua);
  const g0 = ha(88, 86), g1 = ha(78, -42), el = plus(sc, 80, LEN.oa);
  D['bizeps-kabel'] = {
    text: 'Aufrecht stehen, Ellbogen am Körper, Griff aus der Streckung zur Schulter hochbeugen.',
    start: { h: H, r: R, arm: [88, 86], fuss: A }, ende: { h: H, r: R, arm: [78, -42], fuss: A },
    kontakte: [['s', 'hand', g0], ['e', 'hand', g1], ['s', 'fuss', A], ['e', 'fuss', A]],
    boden: ['fuss'],
    geraet: () => Lg([152, 60], [152, F], 3) + Ci(rolle, 4) + Lg(rolle, g0, 1.8) + Griff(g0) + geist(Lg(rolle, g1, 1.8) + Griff(g1)) + Bo(),
    pfeil: () => [['bogen', el, 24, 72, -52]],
  };
}

// 23 Trizeps Kabel
{
  const H = [96, 93], R = -88, A = [100, 133], rolle = [140, 24];
  const sc = schulter(H, R), ha = (a1, a2) => plus(plus(sc, a1, LEN.oa), a2, LEN.ua);
  const g0 = ha(90, 0), g1 = ha(84, 55), el = plus(sc, 86, LEN.oa);
  D['trizeps-kabel'] = {
    text: 'Aufrecht stehen, Ellbogen am Körper fixieren, Griff von oben nach unten durchstrecken.',
    start: { h: H, r: R, arm: [90, 0], fuss: A }, ende: { h: H, r: R, arm: [84, 55], fuss: A },
    kontakte: [['s', 'hand', g0], ['e', 'hand', g1], ['s', 'fuss', A], ['e', 'fuss', A]],
    boden: ['fuss'],
    geraet: () => Lg([152, 18], [152, F], 3) + Lg([140, 20], [152, 20], 3) + Ci(rolle, 4) + Lg(rolle, g0, 1.8) + Griff(g0) + geist(Lg(rolle, g1, 1.8) + Griff(g1)) + Bo(),
    pfeil: () => [['bogen', el, 24, -8, 70]],
  };
}

// 23b Dips am Barren (Seitenansicht, Blick nach rechts): Start = Arme gestreckt, Ende = Ellbogen ~90°, leichte Vorlage
{
  const G = [100, 82], ARM = LEN.oa + LEN.ua - 0.4;
  const S0 = [G[0] + 1, G[1] - ARM], S1 = [111, 67];
  const huefte = (s, r) => plus(s, r + 180, LEN.rumpf);
  const pose = (s, r) => ({ h: huefte(s, r), r, hand: G, bein: [100, 150], fa: 185 });
  D.dips = {
    text: 'Hände auf die Holme, Arme gestreckt, Oberkörper leicht nach vorn: tief absenken, bis die Oberarme etwa waagerecht sind, dann wieder hochdrücken.',
    start: pose(S0, -88), ende: pose(S1, -66),
    kontakte: [['s', 'hand', G], ['e', 'hand', G]],
    geraet: () => Pd([60, 84], [140, 84], 5) + Lg([66, 86], [66, F], 3) + Lg([134, 86], [134, F], 3) + Bo(),
    pfeil: () => [[[150, 46], [150, 70], 0]],
  };
}

// 24 Plank (statisch)
{
  const sh = [83, 115], r = 9, hip = plus(sh, r, LEN.rumpf);
  D.plank = {
    text: 'Auf den Unterarmen und Zehenspitzen halten, Körper bildet eine gerade Linie, Bauch fest anspannen.',
    start: { h: hip, r: r + 180, k: 192, arm: [90, 180], av: 1, kv: -1, bein: [r, r], fa: 75 }, ende: null,
    kontakte: [],
    boden: ['fuss'],
    geraet: () => Pd([50, 134], [172, 134], 4) + Bo(),
    pfeil: () => [],
    halt: (c) => {
      const p = c.s.p, d = [p.fuss[0] - p.kopf[0], p.fuss[1] - p.kopf[1]], l = Math.hypot(d[0], d[1]), n = [d[1] / l * 14, -d[0] / l * 14];
      const a = [p.kopf[0] + n[0] * 0 - 2, p.kopf[1] + n[1] - 4], b = [p.fuss[0] + 4, p.fuss[1] + n[1] - 2];
      const k = [158, 58];
      return `<path class="ub-pf" d="M${P(a)}L${P(b)}" fill="none" stroke="#4cc38a" stroke-opacity=".75" stroke-width="1.8" stroke-dasharray="4 3.5" stroke-linecap="round"/>`
        + `<circle class="ub-pf" cx="${k[0]}" cy="${k[1]}" r="10" fill="none" stroke="#4cc38a" stroke-width="2.4"/><path class="ub-pf" d="M${P(k)}L${P([k[0], k[1] - 6.5])}M${P(k)}L${P([k[0] + 4.5, k[1] + 2])}" fill="none" stroke="#4cc38a" stroke-width="2.2" stroke-linecap="round"/>`;
    },
  };
}

// 25 Cable Crunch
{
  const H = [100, 107], g0 = so(H, -80, -2, -8), g1 = so(H, 10, 5, -7), rolle = [118, 26];
  const pose = (r, k, g) => ({ h: H, r, k, hand: g, bein: [78, 180], fa: 180 });
  D['cable-crunch'] = {
    text: 'Aufrecht knien, Seil hinter dem Kopf, Oberkörper nach vorn unten einrollen.',
    start: pose(-80, -80, g0), ende: pose(10, 80, g1), geistOp: 0.6,
    kontakte: [['s', 'hand', g0], ['e', 'hand', g1]],
    geraet: () => Pd([60, 133], [128, 133], 4) + Lg([150, 20], [150, F], 3) + Lg([118, 20], [150, 20], 3) + Ci(rolle, 4) + Lg(rolle, g0, 1.8) + Griff(g0)
      + geist(Lg(rolle, g1, 1.8) + Griff(g1)) + Bo(),
    pfeil: () => [['bogen', H, 46, -72, 4]],
  };
}

// 26 Ergometer
{
  const H = [92, 82], R = -55, C = [100, 114], rr = 10, G = so(H, R, 17, 9);
  const ped = (a) => plus(C, a, rr);
  D.ergometer = {
    text: 'Aufrecht auf dem Sattel sitzen, Hände am Lenker, gleichmäßig in die Pedale treten.',
    start: { h: H, r: R, hand: G, fuss: ped(30), fuss2: ped(210), kv2: 1, fa: 0, fa2: 0 }, ende: null,
    kontakte: [['s', 'hand', G], ['s', 'fuss', ped(30)], ['s', 'fuss2', ped(210)]],
    geraet: () => Pd([70, 133], [140, 133], 4) + Pd([82, 89], [102, 89], 6) + Lg([92, 92], [88, 133], 3) + Lg([91, 98], C, 3) + Lg([128, 133], [128, 66], 3) + Lg([128, 66], G, 3) + Griff(G)
      + Ci(C, rr, 'ub-gd') + Ci(C, 3, 'ub-gf') + Bo(),
    pfeil: () => [],
    halt: () => pfeilSvg(['bogen', C, 19, 100, 350]),
  };
}

// 27 Crosstrainer
{
  const H = [100, 90], R = -88, FV = [120, 123], FH = [84, 126], piv = [140, 32];
  const gA = so(H, R, 17, 16);
  D.crosstrainer = {
    text: 'Aufrecht auf den Trittflächen stehen, Hände an die Griffe, Beine und Arme gegengleich bewegen.',
    start: { h: H, r: R, hand: gA, fuss: FV, fuss2: FH, fa: 0, fa2: 0 }, ende: null,
    kontakte: [['s', 'hand', gA], ['s', 'fuss', FV], ['s', 'fuss2', FH]],
    geraet: () => Lg([154, F], [154, 24], 3) + Lg([154, 26], piv, 3) + Pd([112, 128], [130, 128], 4) + Pd([75, 130], [93, 130], 4) + Lg(piv, gA, 2.5) + Griff(gA) + Bo(),
    pfeil: () => [],
    halt: () => {
      const pts = []; for (let a = 190; a <= 540; a += 10) pts.push([102 + 32 * Math.cos(a * RAD), 130 + 5 * Math.sin(a * RAD)]);
      const sp = pts[pts.length - 1], vr = pts[pts.length - 2];
      return pfeilKopf(`M${pts.map(P).join('L')}`, sp, wink(vr, sp));
    },
  };
}

// 28 Laufband Gehen mit Steigung
{
  const yb = (x) => 130 - 0.236 * (x - 40);
  const H = [98, 80], R = -84, FV = [116, yb(116) - 4], FH = [82, 116], fa = -13;
  const gA = so(H, R, 12, 20);
  D['laufband-gehen-steigung'] = {
    text: 'Aufrecht gehen, Band steigt nach vorn an, Arme locker mitschwingen, nicht am Geländer festhalten.',
    start: { h: H, r: R, hand: gA, fuss: FV, fuss2: FH, fa, fa2: fa }, ende: null,
    kontakte: [['s', 'fuss', FV], ['s', 'fuss2', FH]],
    geraet: () => Lg([40, 130], [150, 104], 4) + Lg([40, 130], [40, 134], 3) + Lg([150, 104], [150, 134], 3) + Lg([40, 134], [150, 134], 3) + Lg([158, 134], [158, 60], 3) + Pd([150, 60], [168, 60], 6) + Lg([158, 74], [134, 74], 3) + Bo(),
    pfeil: () => [],
    halt: () => pfeilSvg([[126, 94], [152, 86], 0]),
  };
}

// 29 Rudergerät (Endphase des Zugs)
{
  const FU = [132, 108], H = [94, 112], R = -100, g = [103, 97], fw = [168, 110];
  D['rudergeraet'] = {
    text: 'Beine strecken, dann Oberkörper zurücklehnen und Griff zum Bauch ziehen; danach in umgekehrter Reihenfolge zurück.',
    start: { h: H, r: R, hand: g, fuss: FU, fa: -70 }, ende: null,
    kontakte: [['s', 'hand', g], ['s', 'fuss', FU]],
    geraet: () => Pd([50, 126], [150, 126], 5) + Lg([150, 126], [150, F], 3) + Lg([60, 126], [60, F], 3) + Pd([138, 98], [130, 122], 5) + Ci(fw, 13) + Ci(fw, 3, 'ub-gf')
      + Pd([86, 118], [102, 118], 6) + Lg([94, 120], [94, 124], 3) + Lg([156, 104], g, 1.8) + Griff(g) + Bo(),
    pfeil: () => [],
    halt: () => pfeilSvg([[150, 89], [114, 86], 0]),
  };
}

// ---------- Zusatzbilder (Namenserkennung für eigene Übungen, nicht im Katalog) ----------
const X = {};

// Z1 Handstand-Liegestütz (Bauch zur Wand, Seitenansicht): Start = Arme gestreckt, Ende = Kopf zum Boden
{
  const WX = 117, HY = 134.5, ARM = LEN.oa + LEN.ua - 0.1, R = 98;
  const pose = (sx, sy, bw) => {
    const hip = plus([sx, sy], R + 180, LEN.rumpf);
    return { h: hip, r: R, k: 96, hand: [sx, HY], av: -1, bein: [bw, bw], fa: bw - 10 };
  };
  const s0 = [100, HY - ARM], s1 = [102, 115];
  X['handstand-liegestuetz'] = {
    text: 'Kopfüber mit dem Bauch zur Wand, Hände am Boden: Kopf kontrolliert zum Boden senken und wieder hochdrücken.',
    start: pose(s0[0], s0[1], -80), ende: pose(s1[0], s1[1], -83),
    kontakte: [['s', 'hand', [s0[0], HY]], ['e', 'hand', [s1[0], HY]]],
    geraet: () => Lg([WX, 20], [WX, F], 3) + Lg([WX + 6, 30], [WX + 6, 36], 1.5) + Lg([WX + 6, 58], [WX + 6, 64], 1.5) + Lg([WX + 6, 86], [WX + 6, 92], 1.5) + Lg([WX + 6, 114], [WX + 6, 120], 1.5) + Bo(),
    pfeil: () => [[[78, 100], [78, 124], 0]],
  };
}

// Z2 Liegestütz (Seitenansicht, Blick nach links)
{
  const A = [150, 131], HY = 134.5, ARM = LEN.oa + LEN.ua - 0.1, GES = LEN.rumpf + LEN.ol + LEN.ul;
  const th0 = Math.asin((A[1] - (HY - ARM)) / GES) / RAD, SX = A[0] - GES * Math.cos(th0 * RAD);
  const pose = (theta) => {
    const th = theta * RAD, hip = [A[0] - (LEN.ol + LEN.ul) * Math.cos(th), A[1] - (LEN.ol + LEN.ul) * Math.sin(th)];
    const sch = [hip[0] - LEN.rumpf * Math.cos(th), hip[1] - LEN.rumpf * Math.sin(th)];
    return { sch, p: { h: hip, r: theta + 180, k: theta + 183, hand: [SX, HY], av: 1, kv: -1, bein: [theta, theta], fa: 45 } };
  };
  const up = pose(th0), dn = pose(13);
  X['liegestuetz'] = {
    text: 'Hände unter den Schultern, Körper bildet eine Linie, Brust zum Boden senken und wieder wegdrücken.',
    start: up.p, ende: dn.p,
    kontakte: [['s', 'hand', [SX, HY]], ['e', 'hand', [SX, HY]]],
    boden: ['fuss'],
    geraet: () => Bo(),
    pfeil: () => [[[up.sch[0] - 22, up.sch[1] - 2], [dn.sch[0] - 22, dn.sch[1] + 4], 0]],
  };
}

// Namenserkennung: Übung ohne eigenes Bild -> passendes Zusatzbild vor dem Kategorie-Rückfall
const NAME_BILD = [[/hand\s*stand|hspu|pike/i, 'handstand-liegestuetz'], [/liege\s*st(ü|ue|u)tz|push[\s-]*up|pushup/i, 'liegestuetz']];
function namensBild(u) {
  const n = String(u.name || '') + ' ' + String(u.id || '');
  const t = NAME_BILD.find(([re]) => re.test(n));
  return t ? X[t[1]] : null;
}

const NAMEN = Object.keys(D);
for (const id of NAMEN) D[id].id = id;
for (const id of Object.keys(X)) X[id].id = id;

// Kategorie -> Beispiel-Definition (Rückfall für eigene Übungen)
const KAT_FALLBACK = { beine: 'beinpresse', brust: 'brustpresse-maschine', schulter: 'seitheben-kh', ruecken: 'latzug', arme: 'bizeps-kabel', rumpf: 'plank', cardio: 'ergometer' };

// ---------- Muskel-Punkte ----------
function torso(b, t) { return [b.p.hip[0] + (b.p.sch[0] - b.p.hip[0]) * t, b.p.hip[1] + (b.p.sch[1] - b.p.hip[1]) * t]; }
const mitte = (a, c) => [(a[0] + c[0]) / 2, (a[1] + c[1]) / 2];
export function muskelPunkte(m, b) {
  const p = b.p;
  if (b.ansicht === 'front') {
    const tp = (t, dx) => [p.hip[0] + dx, p.hip[1] + (p.sch[1] - p.hip[1]) * t];
    switch (m) {
      case 'lat': return [tp(0.55, 9), tp(0.55, -9)];
      case 'bizeps': case 'trizeps': return [mitte(p.shR, p.ell), mitte(p.shL, p.ellL)];
      case 'brust': return [tp(0.8, 6), tp(0.8, -6)];
      case 'schulter-seitlich': case 'schulter-vorne': case 'schulter-hinten': return [p.shR, p.shL];
      case 'oberer-ruecken': return [tp(0.85, 0)];
      default: return [];
    }
  }
  switch (m) {
    case 'quadrizeps': case 'beinbizeps': return [mitte(p.hip, p.knie)];
    case 'gesaess': return [p.hip];
    case 'brust': return [torso(b, 0.78)];
    case 'bauch': return [torso(b, 0.45)];
    case 'lat': return [torso(b, 0.6)];
    case 'oberer-ruecken': return [torso(b, 0.78)];
    case 'bizeps': case 'trizeps': return [mitte(p.sch, p.ell)];
    case 'schulter-hinten': { const v = [p.sch[0] - p.hip[0], p.sch[1] - p.hip[1]], l = Math.hypot(v[0], v[1]) || 1; return [[p.sch[0] + v[1] / l * 4, p.sch[1] - v[0] / l * 4 + 1]]; }
    case 'schulter-vorne': case 'schulter-seitlich': return [p.sch];
    default: return [];
  }
}

// ---------- Zeichnen ----------
const FARBE = { rumpf: '#c9d5ce', glied: '#e8efeb', arm: '#e8efeb', hinten: '#b8c6bf' };
function figurSvg(b, klasse) {
  const geist = klasse === 'ub-geist';
  const teile = b.segs.map((s) => `<path class="ub-${s.k}" d="M${s.pts.map(P).join('L')}" stroke-width="${s.w}" stroke="${geist ? '#4cc38a' : FARBE[s.k]}"/>`).join('');
  const kopf = `<circle class="ub-kopf" cx="${r1(b.kopf[0])}" cy="${r1(b.kopf[1])}" r="${LEN.kopf}" fill="${geist ? '#4cc38a' : '#e8efeb'}" stroke="none"/>`;
  return `<g class="ub-k ${klasse}" fill="none" stroke-linecap="round" stroke-linejoin="round">${kopf}${teile}</g>`;
}
function pfeilSvg(sp) {
  if (sp[0] === 'bogen') { // Kreisbogen: ['bogen', mitte, radius, von, bis]
    const [, c, rad, a0, a1] = sp, pts = [];
    const st = a1 >= a0 ? 5 : -5;
    for (let a = a0; st > 0 ? a <= a1 : a >= a1; a += st) pts.push(plus(c, a, rad));
    const spitze = pts[pts.length - 1], vor = pts[pts.length - 2];
    return pfeilKopf(`M${pts.map(P).join('L')}`, spitze, wink(vor, spitze));
  }
  const [p0, p1, bog] = sp;
  const len = dist(p0, p1);
  if (len < 2) return '';
  const n = [-(p1[1] - p0[1]) / len, (p1[0] - p0[0]) / len];
  const m = [(p0[0] + p1[0]) / 2 + n[0] * bog, (p0[1] + p1[1]) / 2 + n[1] * bog];
  const ang = wink(m, p1);
  const rueck = plus(p1, ang + 180, 5);
  return pfeilKopf(`M${P(p0)}Q${P(m)} ${P(rueck)}`, p1, ang);
}
function pfeilKopf(d, spitze, ang) {
  const a = plus(spitze, ang + 150, 8), c = plus(spitze, ang - 150, 8);
  return `<path class="ub-pf" d="${d}" fill="none" stroke="#4cc38a" stroke-width="2.8" stroke-linecap="round"/><path class="ub-pfk" d="M${P(spitze)}L${P(a)}L${P(c)}Z" fill="#4cc38a" stroke="#4cc38a" stroke-width="1" stroke-linejoin="round"/>`;
}

export function berechne(def) {
  const ans = def.ansicht || 'seite';
  const s = koerper(def.start, ans);
  const e = def.ende ? koerper(def.ende, ans) : null;
  return { s, e, ans };
}

export function bildSvg(def, name, muskeln) {
  const c = berechne(def);
  const teile = [];
  teile.push(`<g class="ub-geraet" fill="none" stroke-linecap="round" stroke-linejoin="round">${def.geraet(c)}</g>`);
  if (c.e) teile.push(figurSvg(c.e, 'ub-geist').replace('class="ub-k ub-geist"', `class="ub-k ub-geist" style="opacity:${def.geistOp ?? 0.75}"`));
  teile.push(figurSvg(c.s, 'ub-start'));
  if (def.vorn) teile.push(`<g class="ub-geraet" fill="none" stroke-linecap="round" stroke-linejoin="round">${def.vorn(c)}</g>`);
  for (const m of (muskeln || [])) {
    for (const q of muskelPunkte(m, c.s)) teile.push(`<circle class="ub-muskel" cx="${r1(q[0])}" cy="${r1(q[1])}" r="4.2" fill="#f0a04b" fill-opacity=".8" stroke="#f0a04b"/>`);
  }
  if (!c.e && def.halt) teile.push(def.halt(c));
  if (c.e) for (const sp of def.pfeil(c)) teile.push(pfeilSvg(sp));
  const label = `${name}: ${def.text}`;
  return `<svg class="ub-svg" viewBox="${VB.join(' ')}" role="img" aria-label="${esc(label)}" xmlns="http://www.w3.org/2000/svg">${teile.join('')}</svg>`;
}
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');

// ---------- Öffentliche API ----------
export const bildDefinition = (id) => D[id] || X[id] || null;
export const zusatzIds = () => Object.keys(X);
export const bildIds = () => NAMEN.slice();
export const hatBild = (id) => !!D[id];

export function bildMarkup(uebung) {
  if (!uebung) return null;
  let def = D[uebung.id], generisch = false;
  if (!def) def = namensBild(uebung);
  if (!def) { const fb = KAT_FALLBACK[uebung.kategorie]; def = fb && D[fb]; generisch = true; }
  if (!def) return null;
  const name = uebung.name || uebung.id || 'Übung';
  const muskeln = Array.isArray(uebung.muskeln) && uebung.muskeln.length ? uebung.muskeln : (generisch ? [] : ['']);
  return { svg: bildSvg(def, generisch ? `${name} (Beispielbild)` : name, muskeln), generisch };
}

export function uebungBild(uebung, { gross = false } = {}) {
  const m = bildMarkup(uebung);
  if (!m || typeof document === 'undefined') return null;
  const fig = document.createElement('figure');
  fig.className = 'ub' + (gross ? ' ub-gross' : '') + (m.generisch ? ' ub-generisch' : '');
  fig.innerHTML = m.svg;
  return fig;
}
