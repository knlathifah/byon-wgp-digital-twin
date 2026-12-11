/**
 * Indonesia Arena, fight-night configuration.
 *
 * What is measured and what is modelled:
 *  - The facade follows the building footprint mapped in OpenStreetMap
 *    (way 29203124), so the shell sits exactly where the real arena stands.
 *  - Heights, the seating bowl, the ring and the production rig are MODELLED
 *    from typical arena proportions.
 *  - Ticket categories follow the official BYON World Grand Prix 2026 seat
 *    map: VVIP Ringside and VIP on the floor, CAT 1 (front rows), CAT 2
 *    (centre) and CAT 3 along the long sides of the lower tier, CAT 4 at its
 *    ends, Sky Box and VIP Lounge (corners) at the front of the upper tier,
 *    CAT 5 behind them. Early Entry is the west end (the walkout side) of
 *    CAT 3, CAT 4 and CAT 5. Section boundaries are modelled, not surveyed.
 */
import { MeshBuilder, rayRadius, mix, rng, DEG } from "./geo.js";
import { drawFlag } from "./flags.js";

export const RING = {
  half: 3.65,      // platform 7.3 m square
  ropes: 3.05,     // 6.1 m inside the ropes
  canvas: 1.1,     // canvas height above the floor
  postTop: 2.6,
};
const WALL_H = 30, ROOF_RISE = 10;
/** Fighter Wall banner on the south forecourt (position approximate). */
export const WALL = { u0: -8.5, u1: 8.5, v: -68, z0: 0.2, z1: 3.0 };
const FLOOR = { A: 27, B: 19, n: 4 };
const TUNNEL = { from: 174, to: 186 };            // degrees, west end of the lower bowl
const LOWER = { rows: 16, z0: 0.9, z1: 10.5, sections: 20, k: 0.40 };
const CONC = { k: 0.47, z: 10.5 };
const UPPER = { rows: 15, z0: 13.8, z1: 27, sections: 24 };

/** Ticket categories, coloured as on the official seat map. */
export const CATS = {
  vvip:   { name: "VVIP Ringside", color: [146, 64, 232] },
  vip:    { name: "VIP", color: [226, 24, 32] },
  cat1:   { name: "CAT 1", color: [34, 222, 236] },
  cat2:   { name: "CAT 2", color: [44, 214, 44] },
  cat3:   { name: "CAT 3", color: [244, 222, 34] },
  cat4:   { name: "CAT 4", color: [36, 96, 226] },
  lounge: { name: "VIP Lounge", color: [232, 220, 190] },
  sky:    { name: "Sky Box", color: [238, 34, 124] },
  cat5:   { name: "CAT 5", color: [255, 124, 18] },
};
export const CAT_ORDER = ["vvip", "vip", "cat1", "cat2", "cat3", "cat4", "lounge", "sky", "cat5"];
const CAT1_ROWS = 4, SKY_ROWS = 6;
const n360 = (a) => ((a % 360) + 360) % 360;
const between = (a, lo, hi) => { a = n360(a); return lo <= hi ? a >= lo && a <= hi : a >= lo || a <= hi; };

const C = {
  ringside: [236, 186, 60], lower: [214, 30, 52], upper: [112, 122, 146],
  riser: [28, 28, 32], floor: [22, 22, 28], concrete: [120, 118, 112],
  glass: [40, 58, 78], clad: [226, 228, 230], roof: [236, 238, 240],
  led: [225, 18, 38], steel: [60, 62, 68], white: [245, 245, 245],
  red: [200, 16, 46], blue: [20, 70, 200], canvas: [22, 24, 34],
};
const CROWD = [[30, 30, 34], [200, 16, 46], [240, 240, 240], [24, 40, 90], [70, 70, 74], [160, 20, 30], [230, 200, 60], [90, 30, 40], [45, 60, 50]];
const HAIR = [[22, 18, 16], [34, 26, 20], [48, 36, 26], [18, 18, 20], [60, 44, 30], [205, 205, 200], [28, 28, 30]];   // seen from the rows behind
const SKIN = [[196, 150, 120], [170, 122, 92], [214, 172, 140], [140, 98, 70]];
/** A box between two bearings and two radii (a crowd figure in the bowl): front, back, sides and top. */
function wedge(mb, a0, a1, r0, r1, z0, z1, front, back, side, top) {
  const P = (r, a, z) => [r * Math.cos(a), r * Math.sin(a), z];
  mb.quad("seat", P(r0, a0, z0), P(r0, a1, z0), P(r0, a1, z1), P(r0, a0, z1), front);
  mb.quad("seat", P(r1, a1, z0), P(r1, a0, z0), P(r1, a0, z1), P(r1, a1, z1), back);
  mb.quad("seat", P(r1, a0, z0), P(r0, a0, z0), P(r0, a0, z1), P(r1, a0, z1), side);
  mb.quad("seat", P(r0, a1, z0), P(r1, a1, z0), P(r1, a1, z1), P(r0, a1, z1), side);
  mb.quad("seat", P(r0, a0, z1), P(r0, a1, z1), P(r1, a1, z1), P(r1, a0, z1), top);
}

/** Sightline score 0-100 for an eye at horizontal distance d and height z above the floor. */
export function sightScore(d, zEye) {
  const h = zEye - RING.canvas;
  const D = Math.hypot(d, h);
  const a = Math.atan2(h, d) / DEG;
  const sD = Math.min(1, Math.max(0, 1 - (D - 8) / 72));
  const sA = a < 8 ? 0.6 + 0.4 * (a / 8) : a <= 30 ? 1 : Math.max(0.5, 1 - (a - 30) / 30);
  return { score: Math.round(100 * (0.75 * sD + 0.25 * sA)), dist: D, angle: a };
}
const scoreColor = (s) => {
  // deep slate → red → gold as the view improves
  const t = s / 100;
  return t < 0.5 ? mix([40, 48, 70], [200, 16, 46], t / 0.5) : mix([200, 16, 46], [250, 205, 70], (t - 0.5) / 0.5);
};

/**
 * Egress model (planning estimate, not a certified calculation).
 * Each section empties through its exits at the stairway flow rate used in
 * stadium safety planning (UK Green Guide: about 79 people per metre of exit
 * width per minute on stairs, 109 on the level). Walking time to the nearest
 * facade gate is added. The result is compared with the 8-minute egress time
 * commonly used as the planning benchmark.
 */
export const EGRESS = { stairFlow: 79, levelFlow: 109, target: 8, gateWidth: 3.6, gates: [15, 75, 105, 165, 195, 255, 285, 345] };
const egressColor = (min) => {
  const t = clamp01((min - 2.5) / (EGRESS.target - 2.5));
  return t < 0.5 ? mix([40, 170, 110], [235, 190, 60], t / 0.5) : mix([235, 190, 60], [220, 40, 50], (t - 0.5) / 0.5);
};
const clamp01 = (x) => Math.max(0, Math.min(1, x));

function superRadius(phi) {
  const c = Math.abs(Math.cos(phi)) / FLOOR.A, s = Math.abs(Math.sin(phi)) / FLOOR.B;
  return Math.pow(Math.pow(c, FLOOR.n) + Math.pow(s, FLOOR.n), -1 / FLOOR.n);
}

export function createArena({ frame, footprintLonLat, layer, Graphic, roster = null }) {
  const origin = frame.origin();
  const foot = footprintLonLat.map(([lon, lat]) => frame.fromLonLat(lon, lat));
  const wallR = (phi) => rayRadius(foot, phi) - 3.5;
  const polar = (r, phi, z) => [r * Math.cos(phi), r * Math.sin(phi), z];

  const state = { mode: "zone", house: true, ringLights: true, roof: "solid", facade: true, night: false };
  const g = {};          // named graphics
  const sections = [];   // seating section metadata

  /* ---------- section geometry ---------- */
  function defineSections() {
    // lower tier: long-side sections split into CAT 1 (front rows) and CAT 2 / CAT 3 behind; ends are CAT 4
    const lowSpan = 360 - (TUNNEL.to - TUNNEL.from);
    const lw = lowSpan / LOWER.sections;
    for (let i = 0; i < LOWER.sections; i++) {
      const a0 = TUNNEL.to + i * lw, a1 = a0 + lw, mid = n360((a0 + a1) / 2), id = String(101 + i);
      const side = between(mid, 35, 145) || between(mid, 215, 325);
      const west = between(mid, 90, 270);
      if (side) {
        const centre = Math.abs(mid - 90) <= 22 || Math.abs(mid - 270) <= 22;
        sections.push({ id: id + "F", sec: id, tier: "lower", a0, a1, row0: 0, row1: CAT1_ROWS, cat: "cat1" });
        sections.push({ id, sec: id, tier: "lower", a0, a1, row0: CAT1_ROWS, row1: LOWER.rows, cat: centre ? "cat2" : "cat3", early: !centre && west });
      } else sections.push({ id, sec: id, tier: "lower", a0, a1, row0: 0, row1: LOWER.rows, cat: "cat4", early: west });
    }
    // upper tier: Sky Box along the sides and ends, VIP Lounge in the corners, CAT 5 behind
    const uw = 360 / UPPER.sections, start = 180 + uw / 2;
    for (let i = 0; i < UPPER.sections; i++) {
      const a0 = start + i * uw, a1 = a0 + uw, mid = n360((a0 + a1) / 2), id = String(201 + i);
      const corner = between(mid, 20, 50) || between(mid, 130, 160) || between(mid, 200, 230) || between(mid, 310, 340);
      sections.push({ id: id + "F", sec: id, tier: "upper", a0, a1, row0: 0, row1: SKY_ROWS, cat: corner ? "lounge" : "sky" });
      sections.push({ id, sec: id, tier: "upper", a0, a1, row0: SKY_ROWS, row1: UPPER.rows, cat: "cat5", early: between(mid, 135, 225) });
    }
    // floor: VVIP Ringside around the ring, VIP beyond it (the walkout runway runs in from the west)
    const floor = [
      { id: "VVIP-N", cat: "vvip", name: "VVIP Ringside North", u: [-3.6, 3.6], v: [4.3, 6.3], facing: "v" },
      { id: "VVIP-S", cat: "vvip", name: "VVIP Ringside South", u: [-3.6, 3.6], v: [-6.5, -4.3], facing: "v" },
      { id: "VVIP-E", cat: "vvip", name: "VVIP Ringside East", u: [5.3, 7.5], v: [-3.6, 3.6], facing: "u" },
      { id: "VVIP-W1", cat: "vvip", name: "VVIP Ringside West (north of walkout)", u: [-7.5, -5.3], v: [1.9, 3.9], facing: "u" },
      { id: "VVIP-W2", cat: "vvip", name: "VVIP Ringside West (south of walkout)", u: [-7.5, -5.3], v: [-3.9, -1.9], facing: "u" },
      { id: "VIP-N", cat: "vip", name: "VIP North", u: [-14, 14], v: [7.6, 15.6], facing: "v" },
      { id: "VIP-S", cat: "vip", name: "VIP South", u: [-14, 14], v: [-15.6, -8.6], facing: "v" },
      { id: "VIP-E", cat: "vip", name: "VIP East", u: [9, 22.5], v: [-6.5, 6.5], facing: "u" },
      { id: "VIP-W1", cat: "vip", name: "VIP West (north of walkout)", u: [-22.5, -9], v: [2.2, 6.5], facing: "u" },
      { id: "VIP-W2", cat: "vip", name: "VIP West (south of walkout)", u: [-22.5, -9], v: [-6.5, -2.2], facing: "u" },
    ];
    for (const f of floor) sections.push({ ...f, tier: "floor" });
    for (const s of sections) {
      s.catName = CATS[s.cat].name;
      s.name ??= `${s.early ? "Early Entry " : ""}${s.catName} · Section ${s.sec}${s.cat === "cat1" || s.cat === "sky" || s.cat === "lounge" ? " (front rows)" : ""}`;
      Object.assign(s, measureSection(s));
    }
    finishEgress();
  }

  /** Top-down outline of a section (u, v), for the seat map. */
  function outline(s) {
    if (s.tier === "floor") return [[s.u[0], s.v[0]], [s.u[1], s.v[0]], [s.u[1], s.v[1]], [s.u[0], s.v[1]]];
    const n = 6, a0 = (s.a0 + 0.6) * DEG, a1 = (s.a1 - 0.6) * DEG, inner = [], outer = [];
    for (let k = 0; k <= n; k++) {
      const p = a0 + ((a1 - a0) * k) / n, t = tierSpan(s, p);
      const r = (i) => t.r0 + ((t.r1 - t.r0) * i) / t.rows;
      inner.push(polar(r(s.row0), p, 0).slice(0, 2)); outer.push(polar(r(s.row1), p, 0).slice(0, 2));
    }
    return inner.concat(outer.reverse());
  }

  function egress(s, r, phi, seats, t) {
    // nearest facade gate along the concourse
    let gate = 0, best = Infinity;
    EGRESS.gates.forEach((g, i) => { const d = Math.abs((((phi / DEG - g) % 360) + 540) % 360 - 180); if (d < best) { best = d; gate = i; } });
    const ringR = (superRadius(phi) + wallR(phi)) / 2;
    const concourseWalk = ringR * best * DEG + (wallR(phi) - ringR);
    let width, flow, inside;
    if (s.tier === "floor") { width = 3.0; flow = EGRESS.levelFlow; inside = r * 0.6; }
    else if (s.tier === "lower") { width = 2.4; flow = EGRESS.stairFlow; inside = ((s.row0 + s.row1) / 2) * 0.85 * 1.4; }
    else { width = 3.2; flow = EGRESS.stairFlow; inside = ((s.row0 + s.row1) / 2) * 0.9 * 1.5; }
    return { gate, exitWidth: width, egressVom: seats / (width * flow), egressWalk: (inside / 0.5 + concourseWalk / 1.1) / 60 };
  }
  /** Sections that share a gate queue at it: the slower of the two queues dominates. */
  function finishEgress() {
    const load = EGRESS.gates.map(() => 0);
    for (const s of sections) load[s.gate] += s.seats;
    for (const s of sections) {
      const gateMin = load[s.gate] / (EGRESS.gateWidth * EGRESS.levelFlow);
      s.egressFlow = Math.max(s.egressVom, gateMin);
      s.egressGate = gateMin; s.gateLoad = load[s.gate];
      s.egress = Math.round((s.egressFlow + s.egressWalk) * 10) / 10;
    }
  }

  function tierSpan(s, phi) {
    const F = superRadius(phi), W = wallR(phi);
    if (s.tier === "lower") return { r0: F + 0.4, r1: F + LOWER.k * (W - F), z0: LOWER.z0, z1: LOWER.z1, rows: LOWER.rows };
    return { r0: F + CONC.k * (W - F) + 0.6, r1: W, z0: UPPER.z0, z1: UPPER.z1, rows: UPPER.rows };
  }

  function measureSection(s) {
    if (s.tier === "floor") {
      const span = s.facing === "v" ? s.u[1] - s.u[0] : s.v[1] - s.v[0];
      const depth = s.facing === "v" ? s.v[1] - s.v[0] : s.u[1] - s.u[0];
      const rows = Math.floor(depth / 1.0), seats = rows * Math.floor(span / 0.55);
      const cu = (s.u[0] + s.u[1]) / 2, cv = (s.v[0] + s.v[1]) / 2;
      // eye: front-middle row facing the ring
      const inset = Math.min(2.5, depth * 0.35);
      const fu = s.facing === "u" ? (cu > 0 ? s.u[0] + inset : s.u[1] - inset) : cu;
      const fv = s.facing === "v" ? (cv > 0 ? s.v[0] + inset : s.v[1] - inset) : cv;
      const eye = [fu, fv, 0.45 + 0.75];
      const sc = sightScore(Math.hypot(fu, fv), eye[2]);
      return { rows, seats, eye, ...sc, zone: `${s.catName} (floor)`, ...egress(s, Math.hypot(cu, cv), Math.atan2(cv, cu), seats) };
    }
    const am = ((s.a0 + s.a1) / 2) * DEG;
    const t = tierSpan(s, am);
    const midRow = Math.floor((s.row0 + s.row1) / 2);
    // eye at the front edge of the row, so neighbours in the same row sit beside and behind it
    const r = t.r0 + ((t.r1 - t.r0) * (midRow + 0.12)) / t.rows;
    const z = t.z0 + ((t.z1 - t.z0) * (midRow + 1)) / t.rows + 0.45 + 0.75;
    const [u, v] = polar(r, am, 0);
    let seats = 0;
    for (let i = s.row0; i < s.row1; i++) {
      const rr = t.r0 + ((t.r1 - t.r0) * (i + 0.5)) / t.rows;
      seats += Math.floor((rr * (s.a1 - s.a0 - 1.2) * DEG) / 0.5);
    }
    const sc = sightScore(Math.hypot(u, v), z);
    const zone = `${s.early ? "Early Entry " : ""}${s.catName} · ${s.tier === "lower" ? "lower tier" : "upper tier"}`;
    return { rows: s.row1 - s.row0, seats, eye: [u, v, z], phi: am, ...sc, zone, ...egress(s, Math.hypot(u, v), am, seats, t) };
  }

  function buildSection(s) {
    const mb = new MeshBuilder(frame);
    const R = rng((Number(s.id.replace(/\D/g, "")) || 1) * 7919 + s.id.length * 31);
    const zoneCol = CATS[s.cat].color;
    const crowd = state.mode === "crowd";
    const seatCol = (score) => state.mode === "sight" ? scoreColor(score) : state.mode === "egress" ? egressColor(s.egress) : zoneCol;

    if (s.tier === "floor") {
      const along = s.facing === "v" ? s.u : s.v, across = s.facing === "v" ? s.v : s.u;
      const nearFirst = (across[0] + across[1]) / 2 < 0 ? -1 : 1;
      for (let row = 0; row < s.rows; row++) {
        const c0 = nearFirst > 0 ? across[0] + row * 1.0 + 0.2 : across[1] - row * 1.0 - 0.7;
        const dRing = s.facing === "v" ? Math.abs(c0 + 0.25) : Math.abs(c0 + 0.25);
        const sc = sightScore(dRing, 1.2).score;
        for (let a = along[0] + 0.05; a + 0.5 <= along[1]; a += 0.55) {
          const [u0, u1, v0, v1] = s.facing === "v" ? [a, a + 0.48, c0, c0 + 0.5] : [c0, c0 + 0.5, a, a + 0.48];
          mb.box("seat", u0, u1, v0, v1, 0, 0.45, seatCol(sc), { bottom: false });
          if (crowd && R() < 0.9) {
            const col = CROWD[Math.floor(R() * CROWD.length)];
            mb.box("seat", u0 + 0.05, u1 - 0.05, v0 + 0.08, v1 - 0.12, 0.45, 1.18, col);
            mb.box("seat", u0 + 0.15, u1 - 0.15, v0 + 0.15, v1 - 0.2, 1.2, 1.4, SKIN[Math.floor(R() * SKIN.length)]);
            mb.box("seat", u0 + 0.14, u1 - 0.14, v0 + 0.14, v1 - 0.19, 1.4, 1.45, HAIR[Math.floor(R() * HAIR.length)]);
          }
        }
      }
      return mb;
    }

    const segs = 6;
    const gap = 0.6; // degrees of aisle on each side
    const a0 = (s.a0 + gap) * DEG, a1 = (s.a1 - gap) * DEG;
    const mid = (a0 + a1) / 2;
    const t0 = tierSpan(s, mid);
    for (let row = s.row0; row < s.row1; row++) {
      for (let k = 0; k < segs; k++) {
        const pA = a0 + ((a1 - a0) * k) / segs, pB = a0 + ((a1 - a0) * (k + 1)) / segs;
        const tA = tierSpan(s, pA), tB = tierSpan(s, pB);
        const rr = (t, i) => t.r0 + ((t.r1 - t.r0) * i) / t.rows;
        const zz = (t, i) => t.z0 + ((t.z1 - t.z0) * i) / t.rows;
        const rAin = rr(tA, row), rAout = rr(tA, row + 1), rBin = rr(tB, row), rBout = rr(tB, row + 1);
        const zLo = zz(tA, row), zHi = zz(tA, row + 1);
        const rmid = (rAin + rAout) / 2;
        const [mu, mv] = polar(rmid, (pA + pB) / 2, 0);
        const sc = sightScore(Math.hypot(mu, mv), zHi + 1.2).score;
        // riser (front face of the step)
        mb.quad("seat", polar(rAin, pA, zLo), polar(rBin, pB, zLo), polar(rBin, pB, zHi), polar(rAin, pA, zHi), mix(seatCol(sc), [0, 0, 0], 0.55));
        if (!crowd) {
          mb.quad("seat", polar(rAin, pA, zHi), polar(rBin, pB, zHi), polar(rBout, pB, zHi), polar(rAout, pA, zHi),
            row % 2 ? mix(seatCol(sc), [0, 0, 0], 0.12) : seatCol(sc));
          continue;
        }
        // crowd: split the tread into seats, put a person on most of them
        const arc = ((rAin + rBin) / 2) * (pB - pA);
        const n = Math.max(1, Math.round(arc / 0.55));
        for (let q = 0; q < n; q++) {
          const f0 = q / n, f1 = (q + 1) / n;
          const ph0 = pA + (pB - pA) * f0, ph1 = pA + (pB - pA) * f1;
          const rin = rAin + (rBin - rAin) * f0, rout = rAout + (rBout - rAout) * f0;
          const rin1 = rAin + (rBin - rAin) * f1, rout1 = rAout + (rBout - rAout) * f1;
          mb.quad("seat", polar(rin, ph0, zHi), polar(rin1, ph1, zHi), polar(rout1, ph1, zHi), polar(rout, ph0, zHi), mix(zoneCol, [0, 0, 0], 0.35));
          if (R() < 0.86) {
            const col = CROWD[Math.floor(R() * CROWD.length)], hair = HAIR[Math.floor(R() * HAIR.length)];
            const skin = SKIN[Math.floor(R() * SKIN.length)];
            const pm0 = ph0 + (ph1 - ph0) * 0.15, pm1 = ph1 - (ph1 - ph0) * 0.15, pmid = (pm0 + pm1) / 2, hw = (pm1 - pm0) * 0.24;
            const rf = rin + (rout - rin) * 0.25, rb = rin + (rout - rin) * 0.62;
            const h = 0.78 + R() * 0.14, sh = zHi + h - 0.24;
            // shoulders and torso, then a narrower head: from the rows behind you see hair, not a flat block
            wedge(mb, pm0, pm1, rf, rb, zHi, sh, col, mix(col, [0, 0, 0], 0.25), col, mix(col, [0, 0, 0], 0.1));
            wedge(mb, pmid - hw, pmid + hw, rf + (rb - rf) * 0.18, rb - (rb - rf) * 0.12, sh + 0.02, zHi + h, skin, hair, mix(skin, hair, 0.5), hair);
          }
        }
      }
    }
    return mb;
  }

  function seatMaterials() {
    return { seat: { roughness: 0.9 } };
  }

  function renderSections() {
    const mats = seatMaterials();
    for (const s of sections) {
      const mesh = buildSection(s).toMesh(origin, mats);
      if (s.graphic) s.graphic.geometry = mesh;
      else {
        s.graphic = new Graphic({ geometry: mesh, symbol: { type: "mesh-3d", symbolLayers: [{ type: "fill" }] }, attributes: { kind: "section", id: s.id } });
        layer.add(s.graphic);
      }
    }
  }

  /* ---------- structure: floor, concourse, fascias ---------- */
  function buildStructure() {
    const mb = new MeshBuilder(frame);
    const N = 144;
    for (let i = 0; i < N; i++) {
      const p0 = (i / N) * 2 * Math.PI, p1 = ((i + 1) / N) * 2 * Math.PI;
      const F0 = superRadius(p0), F1 = superRadius(p1), W0 = wallR(p0), W1 = wallR(p1);
      const deg = ((p0 + p1) / 2) / DEG;
      const inTunnel = deg > TUNNEL.from && deg < TUNNEL.to;
      // arena floor (triangle fan) + flat surround under the bowl
      mb.tri("floor", [0, 0, 0.02], polar(F0, p0, 0.02), polar(F1, p1, 0.02), C.floor);
      mb.quad("floor", polar(F0, p0, 0.02), polar(W0 + 3.5, p0, 0.02), polar(W1 + 3.5, p1, 0.02), polar(F1, p1, 0.02), C.floor);
      // dasher wall in front of the lower bowl, with an LED ribbon
      if (!inTunnel) {
        mb.quad("concrete", polar(F0 + 0.4, p0, 0), polar(F1 + 0.4, p1, 0), polar(F1 + 0.4, p1, 0.45), polar(F0 + 0.4, p0, 0.45), C.riser);
        mb.quad("led", polar(F0 + 0.4, p0, 0.45), polar(F1 + 0.4, p1, 0.45), polar(F1 + 0.4, p1, 0.9), polar(F0 + 0.4, p0, 0.9), C.led);
      }
      // concourse between the tiers
      const L0 = F0 + LOWER.k * (W0 - F0), L1 = F1 + LOWER.k * (W1 - F1);
      const U0 = F0 + CONC.k * (W0 - F0) + 0.6, U1 = F1 + CONC.k * (W1 - F1) + 0.6;
      mb.quad("concrete", polar(L0, p0, CONC.z), polar(L1, p1, CONC.z), polar(U1, p1, CONC.z), polar(U0, p0, CONC.z), C.concrete);
      // upper-tier fascia: concrete with a ribbon board
      mb.quad("concrete", polar(U0, p0, CONC.z), polar(U1, p1, CONC.z), polar(U1, p1, 12.2), polar(U0, p0, 12.2), C.riser);
      mb.quad("led", polar(U0, p0, 12.2), polar(U1, p1, 12.2), polar(U1, p1, 13.8), polar(U0, p0, 13.8), C.led);
      // back of the upper bowl
      mb.quad("concrete", polar(W0, p0, UPPER.z1), polar(W1, p1, UPPER.z1), polar(W1, p1, UPPER.z1 + 1.1), polar(W0, p0, UPPER.z1 + 1.1), C.riser);
      // underside of the lower bowl seen from the concourse gaps
      if (inTunnel) {
        mb.quad("concrete", polar(F0, p0, 4.2), polar(F1, p1, 4.2), polar(L1, p1, CONC.z), polar(L0, p0, CONC.z), C.concrete);
      }
    }
    // walkout runway from the tunnel to the ring
    const ru0 = -(superRadius(Math.PI) + 2), ru1 = -RING.half;
    mb.box("floor", ru0, ru1, -1.4, 1.4, 0, 0.3, [20, 20, 24]);
    mb.box("led", ru0, ru1, -1.5, -1.4, 0, 0.36, C.led);
    mb.box("led", ru0, ru1, 1.4, 1.5, 0, 0.36, C.led);
    // tunnel portal
    const tu = -(superRadius(Math.PI) + 1.5);
    mb.box("steel", tu - 0.6, tu, -3.2, -2.6, 0, 4.4, C.steel);
    mb.box("steel", tu - 0.6, tu, 2.6, 3.2, 0, 4.4, C.steel);
    mb.box("led", tu - 0.6, tu, -3.2, 3.2, 4.4, 5.6, C.led);
    // judges' and commentary tables on the south apron
    mb.box("steel", -4.5, 4.5, -7.6, -6.8, 0, 0.75, [34, 34, 40]);
    mb.box("led", -4.5, 4.5, -7.62, -7.58, 0.15, 0.7, C.led);
    // broadcast camera platform (east)
    mb.box("steel", 24.5, 26.5, -1.5, 1.5, 0, 1.6, C.steel);
    return mb;
  }

  /* ---------- ring ---------- */
  const DISPLAY = '"Barlow Condensed", "Arial Narrow", sans-serif';
  function ringTexture() {
    const cv = document.createElement("canvas"); cv.width = cv.height = 1024;
    const x = cv.getContext("2d");
    const bg = x.createRadialGradient(512, 512, 80, 512, 512, 720); bg.addColorStop(0, "#15161d"); bg.addColorStop(1, "#08080b");
    x.fillStyle = bg; x.fillRect(0, 0, 1024, 1024);
    x.strokeStyle = "#d4a72c"; x.lineWidth = 10; x.strokeRect(34, 34, 956, 956);
    x.strokeStyle = "rgba(212,167,44,0.35)"; x.lineWidth = 3; x.strokeRect(56, 56, 912, 912);
    const logo = images.ringLogo;
    if (logo) { const w = 640, h = (w * logo.height) / logo.width; x.drawImage(logo, 512 - w / 2, 500 - h / 2, w, h); }
    else { x.fillStyle = "#d4a72c"; x.textAlign = "center"; x.font = `700 130px ${DISPLAY}`; x.fillText("BYON", 512, 500); }
    x.fillStyle = "#d4a72c"; x.textAlign = "center"; x.textBaseline = "middle";
    x.font = `600 44px ${DISPLAY}`; x.fillText("JAKARTA · 12.12.2026", 512, 900);
    x.save(); x.translate(512, 124); x.rotate(Math.PI); x.fillText("INDONESIA ARENA", 0, 0); x.restore();
    return cv;
  }

  function buildRing() {
    const mb = new MeshBuilder(frame);
    const H = RING.half, P = RING.ropes, z = RING.canvas;
    // skirt + apron
    mb.box("skirt", -H, H, -H, H, 0, z - 0.02, [20, 20, 26], { top: false });
    mb.box("led", -H - 0.01, H + 0.01, -H - 0.01, H + 0.01, 0.25, 0.42, C.led, { top: false });
    // corner posts and pads: red NW, blue SE, neutral white
    const corners = [[-P, P, C.red], [P, P, C.white], [P, -P, C.blue], [-P, -P, C.white]];
    for (const [u, v, col] of corners) {
      mb.cylinder("steel", u, v, z, z + 1.5, 0.08, C.steel);
      mb.box("pad", u - 0.13, u + 0.13, v - 0.13, v + 0.13, z + 0.35, z + 1.45, col);
    }
    // ropes
    const ropeCols = [C.red, C.white, C.red, C.white];
    [0.45, 0.8, 1.1, 1.38].forEach((h, i) => {
      const t = 0.025, col = ropeCols[i];
      mb.box("rope", -P, P, P - t, P + t, z + h - t, z + h + t, col);
      mb.box("rope", -P, P, -P - t, -P + t, z + h - t, z + h + t, col);
      mb.box("rope", P - t, P + t, -P, P, z + h - t, z + h + t, col);
      mb.box("rope", -P - t, -P + t, -P, P, z + h - t, z + h + t, col);
    });
    // steps at the red and blue corners
    for (const [su, sv] of [[-H - 0.9, H - 0.3], [H + 0.9, -H + 0.3]])
      for (let k = 0; k < 3; k++) mb.box("steel", su - 0.45, su + 0.45, sv - 0.45, sv + 0.45, 0, (k + 1) * 0.36, C.steel);
    return mb;
  }
  function buildCanvas() {
    const mb = new MeshBuilder(frame);
    const H = RING.half, z = RING.canvas;
    mb.quad("canvas", [-H, -H, z], [H, -H, z], [H, H, z], [-H, H, z], [255, 255, 255], [[0, 1], [1, 1], [1, 0], [0, 0]]);
    return mb;
  }

  /* ---------- rig: truss, lights, centre-hung screen ---------- */
  function screenTexture() {
    const cv = document.createElement("canvas"); cv.width = 1024; cv.height = 576;
    const x = cv.getContext("2d");
    const gr = x.createLinearGradient(0, 0, 0, 576); gr.addColorStop(0, "#1a1406"); gr.addColorStop(1, "#05050a");
    x.fillStyle = gr; x.fillRect(0, 0, 1024, 576);
    x.fillStyle = "#d4a72c"; x.fillRect(0, 0, 1024, 14); x.fillRect(0, 562, 1024, 14);
    const logo = images.fullLogo;
    if (logo) { const h = 430, w = (h * logo.width) / logo.height; x.drawImage(logo, 512 - w / 2, 24, w, h); }
    x.textAlign = "center"; x.fillStyle = "#fff";
    x.font = `600 50px ${DISPLAY}`; x.fillText("61 KG  ·  67 KG  ·  12.12.2026", 512, 520);
    return cv;
  }

  /* ---------- Fighter Wall banner (outside the arena) ---------- */
  /** Banner texture: tall arched panels (about 1 : 3.4) like the real Fighter Wall, name running up each panel. */
  function fighterWallTexture(list, countries) {
    const W = 4096, H = Math.round((W * (WALL.z1 - WALL.z0)) / (WALL.u1 - WALL.u0)), cv = document.createElement("canvas"); cv.width = W; cv.height = H;
    const x = cv.getContext("2d");
    const bg = x.createLinearGradient(0, 0, 0, H); bg.addColorStop(0, "#1c170b"); bg.addColorStop(0.5, "#3a2e12"); bg.addColorStop(1, "#5c4818");
    x.fillStyle = bg; x.fillRect(0, 0, W, H);
    const top = 64, n = list.length, ph = H - top - 22, pw = Math.round(ph / 3.4), gap = 26, logoW = 720;
    const total = n * pw + (n + 1) * gap + logoW;
    let px = (W - total) / 2 + gap;
    const arch = (X, Y, w, h) => { const r = w / 2; x.beginPath(); x.moveTo(X, Y + h); x.lineTo(X, Y + r); x.arc(X + r, Y + r, r, Math.PI, 0); x.lineTo(X + w, Y + h); x.closePath(); };
    list.forEach((f, i) => {
      if (i === n / 2) {
        const logo = images.fullLogo;
        if (logo) { const h = ph * 0.82, w = (h * logo.width) / logo.height; x.drawImage(logo, px + (logoW - w) / 2, top + (ph - h) / 2, w, h); }
        px += logoW + gap;
      }
      const py = top;
      const g = x.createLinearGradient(0, py, 0, py + ph); g.addColorStop(0, "#241d0c"); g.addColorStop(0.4, "#3d3112"); g.addColorStop(0.75, "#7a5f1c"); g.addColorStop(1, "#b9912c");
      arch(px, py, pw, ph); x.fillStyle = g; x.fill();
      x.save(); arch(px, py, pw, ph); x.clip();
      // portrait under the flag, fading into the gold
      const img = images.faces[f.id];
      if (img) {
        const iw = pw, ih = (iw * img.height) / img.width, iy = py + pw * 0.62;
        x.drawImage(img, px, iy, iw, ih);
        const fade = x.createLinearGradient(0, iy + ih * 0.6, 0, iy + ih); fade.addColorStop(0, "rgba(61,49,18,0)"); fade.addColorStop(1, "rgba(80,63,22,1)");
        x.fillStyle = fade; x.fillRect(px, iy + ih * 0.6, iw, ih * 0.4 + 1);
      }
      // arena outline at the foot of the panel
      x.strokeStyle = "rgba(240,207,106,0.45)"; x.lineWidth = 3;
      const bx = px + pw * 0.15, bw = pw * 0.7, by = py + ph - 16;
      x.beginPath(); x.moveTo(bx - 8, by); x.lineTo(bx + bw + 8, by); x.moveTo(bx, by); x.lineTo(bx, by - 26); x.lineTo(bx + bw, by - 26); x.lineTo(bx + bw, by);
      x.moveTo(bx + 6, by - 26); x.quadraticCurveTo(bx + bw / 2, by - 62, bx + bw - 6, by - 26); x.stroke();
      x.restore();
      arch(px, py, pw, ph); x.strokeStyle = "#f0cf6a"; x.lineWidth = 5; x.stroke();
      // flag
      const fw = pw * 0.46, fh = fw / 1.5, fx = px + (pw - fw) / 2, fy = py + pw * 0.16;
      x.fillStyle = "rgba(0,0,0,0.35)"; x.fillRect(fx + 2, fy + 3, fw, fh);
      drawFlag(x, f.country, countries[f.country]?.colors, fx, fy, fw, fh);
      // name, reading bottom to top, two lines like the banner
      const parts = (f.id === "kkcal" ? "KKCAL" : f.name.toUpperCase()).split(" ");
      const lines = parts.length > 1 ? [parts.slice(0, -1).join(" "), parts[parts.length - 1]] : [parts[0]];
      x.save(); x.translate(px + pw / 2, py + ph - 70); x.rotate(-Math.PI / 2);
      x.fillStyle = "#fff"; x.textAlign = "left"; x.textBaseline = "middle"; x.shadowColor = "rgba(0,0,0,0.5)"; x.shadowBlur = 6;
      const fs = Math.round(pw * 0.27), maxLen = ph * 0.42;
      x.font = `700 ${fs}px ${DISPLAY}`;
      lines.forEach((l, k) => x.fillText(l, 0, (k - (lines.length - 1) / 2) * fs * 1.02, maxLen));
      x.restore();
      px += pw + gap;
    });
    x.fillStyle = "#f3d27a"; x.font = `600 30px ${DISPLAY}`; x.textAlign = "left"; x.textBaseline = "middle"; x.fillText("BYON WORLD GRAND PRIX 2026 · FIGHTER WALL", 40, top / 2);
    x.textAlign = "right"; x.fillText("INDONESIA ARENA · 12.12.2026", W - 40, top / 2);
    return cv;
  }
  function buildFighterWall() {
    const mb = new MeshBuilder(frame);
    const { u0, u1, v, z0, z1 } = WALL;
    // banner faces south (towards -v)
    mb.quad("wall", [u0, v, z0], [u1, v, z0], [u1, v, z1], [u0, v, z1], [255, 255, 255], [[0, 1], [1, 1], [1, 0], [0, 0]]);
    mb.box("wallback", u0 - 0.15, u1 + 0.15, v + 0.02, v + 0.3, z0 - 1.5, z1 + 0.15, [24, 22, 18]);
    mb.box("wallback", u0 - 0.15, u1 + 0.15, v - 0.6, v + 0.3, z0 - 1.5, z0, [70, 64, 52]);
    return mb;
  }

  function buildRig() {
    const mb = new MeshBuilder(frame);
    const T = 7.5, z0 = 12, z1 = 12.6, w = 0.3;
    mb.box("steel", -T, T, T - w, T + w, z0, z1, C.steel, { bottom: true });
    mb.box("steel", -T, T, -T - w, -T + w, z0, z1, C.steel, { bottom: true });
    mb.box("steel", T - w, T + w, -T, T, z0, z1, C.steel, { bottom: true });
    mb.box("steel", -T - w, -T + w, -T, T, z0, z1, C.steel, { bottom: true });
    for (let i = -2; i <= 2; i++) {
      for (const [u, v] of [[i * 2.8, T], [i * 2.8, -T], [T, i * 2.8], [-T, i * 2.8]])
        mb.box("lamp", u - 0.25, u + 0.25, v - 0.25, v + 0.25, z0 - 0.45, z0, [250, 248, 235], { bottom: true });
    }
    // screen cluster frame
    mb.box("steel", -4.6, 4.6, -3.6, 3.6, 22.9, 23.4, C.steel, { bottom: true });
    mb.box("steel", -4.3, 4.3, -3.3, 3.3, 17.6, 18.0, C.steel, { bottom: true });
    return mb;
  }
  function buildScreen() {
    const mb = new MeshBuilder(frame);
    const a = 4.5, b = 3.5, z0 = 18, z1 = 22.9, W = [255, 255, 255];
    const uv = [[0, 1], [1, 1], [1, 0], [0, 0]];
    mb.quad("screen", [-a, -b, z0], [a, -b, z0], [a, -b, z1], [-a, -b, z1], W, uv);
    mb.quad("screen", [a, b, z0], [-a, b, z0], [-a, b, z1], [a, b, z1], W, uv);
    mb.quad("screen", [a, -b, z0], [a, b, z0], [a, b, z1], [a, -b, z1], W, uv);
    mb.quad("screen", [-a, b, z0], [-a, -b, z0], [-a, -b, z1], [-a, b, z1], W, uv);
    return mb;
  }

  /* ---------- shell: facade + dome roof on the OSM footprint ---------- */
  function buildFacade() {
    const mb = new MeshBuilder(frame);
    for (let i = 0; i < foot.length - 1; i++) {
      const [u0, v0] = foot[i], [u1, v1] = foot[i + 1];
      const band = (z0, z1, key, col) => mb.quad(key, [u0, v0, z0], [u1, v1, z0], [u1, v1, z1], [u0, v0, z1], col);
      band(0, 3, "concrete", C.concrete);
      band(3, 9, "glass", C.glass);
      band(9, 19.5, "clad", C.clad);
      band(19.5, 21, "ledout", C.led);
      band(21, WALL_H, "clad", mix(C.clad, [180, 184, 190], 0.25));
    }
    return mb;
  }
  function buildRoof() {
    const mb = new MeshBuilder(frame);
    const rings = [1.03, 0.97, 0.9, 0.8, 0.68, 0.54, 0.4, 0.26, 0.13];
    const zAt = (s) => (s > 1 ? WALL_H - 0.4 : WALL_H + ROOF_RISE * (1 - s * s));
    const pts = foot.slice(0, -1);
    for (let r = 0; r < rings.length - 1; r++) {
      const sA = rings[r], sB = rings[r + 1];
      const col = r % 2 ? C.roof : mix(C.roof, [200, 204, 210], 0.35);
      for (let i = 0; i < pts.length; i++) {
        const p = pts[i], q = pts[(i + 1) % pts.length];
        mb.quad("roof", [p[0] * sA, p[1] * sA, zAt(sA)], [q[0] * sA, q[1] * sA, zAt(sA)], [q[0] * sB, q[1] * sB, zAt(sB)], [p[0] * sB, p[1] * sB, zAt(sB)], col);
      }
    }
    const sL = rings[rings.length - 1];
    for (let i = 0; i < pts.length; i++) {
      const p = pts[i], q = pts[(i + 1) % pts.length];
      mb.tri("roof", [p[0] * sL, p[1] * sL, zAt(sL)], [q[0] * sL, q[1] * sL, zAt(sL)], [0, 0, WALL_H + ROOF_RISE], C.roof);
    }
    return mb;
  }

  /* ---------- materials that depend on lighting state ---------- */
  function mats() {
    const n = state.night;
    const led = { emissiveColor: [255, 30, 50], emissiveStrength: n ? 2.2 : 0.6, roughness: 0.4 };
    return {
      floor: { roughness: 0.95 },
      concrete: { roughness: 0.95 },
      led, ledout: { ...led, emissiveStrength: n ? 1.6 : 0 },
      steel: { metallic: 0.6, roughness: 0.4 },
      skirt: { roughness: 0.9 },
      pad: { roughness: 0.6 },
      rope: { roughness: 0.5 },
      lamp: { emissiveColor: [255, 250, 230], emissiveStrength: state.ringLights ? (n ? 6 : 1.5) : 0 },
      glass: { metallic: 0.3, roughness: 0.15, emissiveColor: [255, 200, 140], emissiveStrength: n ? 0.9 : 0 },
      clad: { metallic: 0.1, roughness: 0.6, emissiveColor: [190, 205, 235], emissiveStrength: n ? 0.14 : 0 },
      roof: { metallic: 0.15, roughness: 0.55, emissiveColor: [190, 205, 235], emissiveStrength: n ? 0.06 : 0, color: [255, 255, 255, state.roof === "xray" ? 0.22 : 1], alphaMode: state.roof === "xray" ? "blend" : "opaque" },
      canvas: { colorTexture: textures.ring, emissiveTexture: textures.ring, emissiveColor: [255, 255, 255], emissiveStrength: n && state.ringLights ? 0.9 : 0.15, roughness: 0.8 },
      wall: { colorTexture: textures.wall, emissiveTexture: textures.wall, emissiveColor: [255, 255, 255], emissiveStrength: n ? 0.85 : 0.2, roughness: 0.7 },
      wallback: { roughness: 0.9 },
      screen: { colorTexture: textures.screen, emissiveTexture: textures.screen, emissiveColor: [255, 255, 255], emissiveStrength: n ? 1.4 : 0.8 },
    };
  }

  const textures = {};
  const images = { faces: {} };
  const loadImg = (src) => new Promise((res) => { const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
  function render() {
    const m = mats();
    const put = (name, builder, attrs = {}) => {
      const mesh = builder.toMesh(origin, m);
      if (g[name]) g[name].geometry = mesh;
      else {
        g[name] = new Graphic({ geometry: mesh, symbol: { type: "mesh-3d", symbolLayers: [{ type: "fill" }] }, attributes: { kind: name, ...attrs } });
        layer.add(g[name]);
      }
    };
    put("structure", cache.structure ??= buildStructure());
    put("ring", cache.ring ??= buildRing());
    put("canvas", cache.canvas ??= buildCanvas());
    put("rig", cache.rig ??= buildRig());
    put("screen", cache.screen ??= buildScreen());
    put("facade", cache.facade ??= buildFacade());
    put("roof", cache.roof ??= buildRoof());
    if (textures.wall) put("fighterWall", cache.wall ??= buildFighterWall());
    g.facade.visible = state.facade;
    g.roof.visible = state.roof !== "off";
  }
  const cache = {};

  async function init() {
    const wait = (p, ms) => Promise.race([p, new Promise((r) => setTimeout(r, ms))]);
    if (document.fonts?.load) {
      try { await wait(Promise.all([document.fonts.load('700 40px "Barlow Condensed"'), document.fonts.load('600 40px "Barlow Condensed"')]), 2500); } catch { /* font is optional */ }
    }
    const base = new URL("../assets/", import.meta.url).href;
    const jobs = [loadImg(base + "brand/byon-wgp-logo-ring.webp").then((im) => { images.ringLogo = im; }),
      loadImg(base + "brand/byon-wgp-logo-full-720.webp").then((im) => { images.fullLogo = im; })];
    const list = roster ? roster.fighterWallOrder.map((id) => roster.fighters.find((f) => f.id === id)) : [];
    for (const f of list) jobs.push(loadImg(new URL("../" + f.photo, import.meta.url).href).then((im) => { images.faces[f.id] = im; }));
    await wait(Promise.all(jobs), 6000);
    textures.ring = ringTexture();
    textures.screen = screenTexture();
    if (list.length) textures.wall = fighterWallTexture(list, roster.countries);
    defineSections();
    render();
    renderSections();
  }

  return {
    init,
    sections,
    outline,
    graphics: g,
    state,
    footprint: foot,
    set(patch) {
      const before = { ...state };
      Object.assign(state, patch);
      const seatsDirty = before.mode !== state.mode;
      render();
      if (seatsDirty) renderSections();
    },
    /** total modelled seats (bowl + ringside) */
    get seatTotal() { return sections.reduce((a, s) => a + s.seats, 0); },
    tunnelU: -(superRadius(Math.PI) + 1.5),
  };
}
