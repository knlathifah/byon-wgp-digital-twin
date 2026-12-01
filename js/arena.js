/**
 * Indonesia Arena, fight-night configuration.
 *
 * What is measured and what is modelled:
 *  - The facade follows the building footprint mapped in OpenStreetMap
 *    (way 29203124), so the shell sits exactly where the real arena stands.
 *  - Heights, the seating bowl, the ring and the production rig are MODELLED
 *    from typical arena proportions. They are a plausible layout to explore,
 *    not the official seating chart.
 */
import { MeshBuilder, rayRadius, mix, rng, DEG } from "./geo.js";

export const RING = {
  half: 3.65,      // platform 7.3 m square
  ropes: 3.05,     // 6.1 m inside the ropes
  canvas: 1.1,     // canvas height above the floor
  postTop: 2.6,
};
const WALL_H = 30, ROOF_RISE = 10;
const FLOOR = { A: 27, B: 19, n: 4 };
const TUNNEL = { from: 174, to: 186 };            // degrees, west end of the lower bowl
const LOWER = { rows: 16, z0: 0.9, z1: 10.5, sections: 20, k: 0.40 };
const CONC = { k: 0.47, z: 10.5 };
const UPPER = { rows: 15, z0: 13.8, z1: 27, sections: 24 };

const C = {
  ringside: [236, 186, 60], lower: [214, 30, 52], upper: [112, 122, 146],
  riser: [28, 28, 32], floor: [22, 22, 28], concrete: [120, 118, 112],
  glass: [40, 58, 78], clad: [226, 228, 230], roof: [236, 238, 240],
  led: [225, 18, 38], steel: [60, 62, 68], white: [245, 245, 245],
  red: [200, 16, 46], blue: [20, 70, 200], canvas: [22, 24, 34],
};
const CROWD = [[30, 30, 34], [200, 16, 46], [240, 240, 240], [24, 40, 90], [70, 70, 74], [160, 20, 30], [230, 200, 60], [90, 30, 40], [45, 60, 50]];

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

function superRadius(phi) {
  const c = Math.abs(Math.cos(phi)) / FLOOR.A, s = Math.abs(Math.sin(phi)) / FLOOR.B;
  return Math.pow(Math.pow(c, FLOOR.n) + Math.pow(s, FLOOR.n), -1 / FLOOR.n);
}

export function createArena({ frame, footprintLonLat, layer, Graphic }) {
  const origin = frame.origin();
  const foot = footprintLonLat.map(([lon, lat]) => frame.fromLonLat(lon, lat));
  const wallR = (phi) => rayRadius(foot, phi) - 3.5;
  const polar = (r, phi, z) => [r * Math.cos(phi), r * Math.sin(phi), z];

  const state = { mode: "zone", house: true, ringLights: true, roof: "solid", facade: true, night: false };
  const g = {};          // named graphics
  const sections = [];   // seating section metadata

  /* ---------- section geometry ---------- */
  function defineSections() {
    const lowSpan = 360 - (TUNNEL.to - TUNNEL.from);
    const lw = lowSpan / LOWER.sections;
    for (let i = 0; i < LOWER.sections; i++) {
      const a0 = TUNNEL.to + i * lw, a1 = a0 + lw;
      sections.push({ id: String(101 + i), tier: "lower", a0, a1 });
    }
    const uw = 360 / UPPER.sections, start = 180 + uw / 2;
    for (let i = 0; i < UPPER.sections; i++) {
      const a0 = start + i * uw;
      sections.push({ id: String(201 + i), tier: "upper", a0, a1: a0 + uw });
    }
    // floor blocks around the ring: [u0,u1,v0,v1, rows along u?]
    const floor = [
      { id: "RS-N", name: "Ringside Utara", u: [-12, 12], v: [7.5, 15.5], facing: "v" },
      { id: "RS-S", name: "Ringside Selatan", u: [-12, 12], v: [-15.5, -8.5], facing: "v" },
      { id: "RS-E", name: "Ringside Timur", u: [7.5, 22.5], v: [-6.5, 6.5], facing: "u" },
      { id: "RS-W1", name: "Ringside Barat (utara walkout)", u: [-22.5, -7.5], v: [2.2, 6.5], facing: "u" },
      { id: "RS-W2", name: "Ringside Barat (selatan walkout)", u: [-22.5, -7.5], v: [-6.5, -2.2], facing: "u" },
    ];
    for (const f of floor) sections.push({ ...f, tier: "floor" });

    for (const s of sections) Object.assign(s, measureSection(s));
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
      const fu = s.facing === "u" ? (cu > 0 ? s.u[0] + 2.5 : s.u[1] - 2.5) : cu;
      const fv = s.facing === "v" ? (cv > 0 ? s.v[0] + 2.5 : s.v[1] - 2.5) : cv;
      const eye = [fu, fv, 0.45 + 0.75];
      const sc = sightScore(Math.hypot(fu, fv), eye[2]);
      return { rows, seats, eye, ...sc, zone: "Ringside (lantai)" };
    }
    const am = ((s.a0 + s.a1) / 2) * DEG;
    const t = tierSpan(s, am);
    const midRow = Math.floor(t.rows / 2);
    const r = t.r0 + ((t.r1 - t.r0) * (midRow + 0.5)) / t.rows;
    const z = t.z0 + ((t.z1 - t.z0) * (midRow + 1)) / t.rows + 0.45 + 0.75;
    const [u, v] = polar(r, am, 0);
    let seats = 0;
    for (let i = 0; i < t.rows; i++) {
      const rr = t.r0 + ((t.r1 - t.r0) * (i + 0.5)) / t.rows;
      seats += Math.floor((rr * (s.a1 - s.a0 - 1.2) * DEG) / 0.5);
    }
    const sc = sightScore(Math.hypot(u, v), z);
    return { rows: t.rows, seats, eye: [u, v, z], phi: am, ...sc, zone: s.tier === "lower" ? "Tribun bawah" : "Tribun atas" };
  }

  function buildSection(s) {
    const mb = new MeshBuilder(frame);
    const R = rng(Number(s.id.replace(/\D/g, "")) * 7919 + (s.tier === "floor" ? s.id.length * 31 : 0));
    const zoneCol = C[s.tier === "floor" ? "ringside" : s.tier];
    const crowd = state.mode === "crowd";
    const seatCol = (score) => state.mode === "sight" ? scoreColor(score) : zoneCol;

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
            mb.box("seat", u0 + 0.05, u1 - 0.05, v0 + 0.08, v1 - 0.12, 0.45, 1.2, col);
            mb.box("seat", u0 + 0.13, u1 - 0.13, v0 + 0.14, v1 - 0.2, 1.2, 1.42, [196, 150, 120]);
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
    for (let row = 0; row < t0.rows; row++) {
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
        mb.quad("seat", polar(rAin, pA, zLo), polar(rBin, pB, zLo), polar(rBin, pB, zHi), polar(rAin, pA, zHi), mix(state.mode === "sight" ? scoreColor(sc) : zoneCol, [0, 0, 0], 0.55));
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
            const col = CROWD[Math.floor(R() * CROWD.length)];
            const pm0 = ph0 + (ph1 - ph0) * 0.15, pm1 = ph1 - (ph1 - ph0) * 0.15;
            const rf = rin + (rout - rin) * 0.25, rb = rin + (rout - rin) * 0.7;
            const h = 0.75 + R() * 0.15;
            // torso: front, top and two sides
            mb.quad("seat", polar(rf, pm0, zHi), polar(rf, pm1, zHi), polar(rf, pm1, zHi + h), polar(rf, pm0, zHi + h), col);
            mb.quad("seat", polar(rf, pm0, zHi + h), polar(rf, pm1, zHi + h), polar(rb, pm1, zHi + h), polar(rb, pm0, zHi + h), [190, 145, 115]);
            mb.quad("seat", polar(rb, pm0, zHi), polar(rf, pm0, zHi), polar(rf, pm0, zHi + h), polar(rb, pm0, zHi + h), col);
            mb.quad("seat", polar(rf, pm1, zHi), polar(rb, pm1, zHi), polar(rb, pm1, zHi + h), polar(rf, pm1, zHi + h), col);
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
  function ringTexture() {
    const cv = document.createElement("canvas"); cv.width = cv.height = 1024;
    const x = cv.getContext("2d");
    x.fillStyle = "#14161f"; x.fillRect(0, 0, 1024, 1024);
    x.strokeStyle = "#c8102e"; x.lineWidth = 18; x.strokeRect(40, 40, 944, 944);
    x.beginPath(); x.arc(512, 512, 210, 0, Math.PI * 2); x.fillStyle = "#c8102e"; x.fill();
    x.fillStyle = "#fff"; x.textAlign = "center"; x.textBaseline = "middle";
    x.font = "700 92px Oswald, Arial Narrow, sans-serif"; x.fillText("WORLD", 512, 470);
    x.font = "700 64px Oswald, Arial Narrow, sans-serif"; x.fillText("GRAND PRIX", 512, 560);
    x.font = "500 44px Oswald, Arial Narrow, sans-serif"; x.fillStyle = "#d4a72c";
    x.fillText("JAKARTA · 12.12.2026", 512, 860); x.save(); x.translate(512, 164); x.rotate(Math.PI); x.fillText("INDONESIA ARENA", 0, 0); x.restore();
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
    const gr = x.createLinearGradient(0, 0, 0, 576); gr.addColorStop(0, "#1a0508"); gr.addColorStop(1, "#05050a");
    x.fillStyle = gr; x.fillRect(0, 0, 1024, 576);
    x.fillStyle = "#c8102e"; x.fillRect(0, 0, 1024, 18); x.fillRect(0, 558, 1024, 18);
    x.textAlign = "center"; x.fillStyle = "#fff";
    x.font = "700 120px Oswald, Arial Narrow, sans-serif"; x.fillText("WORLD", 512, 190);
    x.font = "700 104px Oswald, Arial Narrow, sans-serif"; x.fillText("GRAND PRIX", 512, 310);
    x.fillStyle = "#d4a72c"; x.font = "500 58px Oswald, Arial Narrow, sans-serif"; x.fillText("61 KG  ·  67 KG", 512, 410);
    x.fillStyle = "#ffffffcc"; x.font = "400 46px Oswald, Arial Narrow, sans-serif"; x.fillText("12 · 12 · 2026   INDONESIA ARENA", 512, 500);
    return cv;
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
      screen: { colorTexture: textures.screen, emissiveTexture: textures.screen, emissiveColor: [255, 255, 255], emissiveStrength: n ? 1.4 : 0.8 },
    };
  }

  const textures = {};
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
    g.facade.visible = state.facade;
    g.roof.visible = state.roof !== "off";
  }
  const cache = {};

  async function init() {
    if (document.fonts?.load) {
      try { await Promise.race([document.fonts.load("700 40px Oswald"), new Promise((r) => setTimeout(r, 2500))]); } catch { /* font is optional */ }
    }
    textures.ring = ringTexture();
    textures.screen = screenTexture();
    defineSections();
    render();
    renderSections();
  }

  return {
    init,
    sections,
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
