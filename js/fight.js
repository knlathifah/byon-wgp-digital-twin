/**
 * Fight engine: articulated 3D fighters, a playable bout (you vs AI) and an
 * AI-vs-AI "watch" mode, plus fighter walkouts.
 *
 * Rules follow Kickstriking as used by BYON Combat (UCC Kickstriking Holy Book
 * v1.2, 2026): punches incl. spinning backfist, kicks to legs, body and head,
 * push kicks, calf kicks, knees incl. the flying knee, slicing and spinning
 * elbows; no 12–6 elbows, oblique kicks, sweeps or throws. A caught kick allows
 * one strike, then release. Rounds are scored 10-9 (no 10-10 rounds), a
 * knockdown makes it 10-8, three knockdowns in a round stop the fight, and a
 * level scorecard goes to a Judgement Round instead of a draw.
 *
 * Fighters are jointed meshes posed every frame by js/rig.js. Every strike is
 * aimed at a real point on the opponent (head, chin, solar plexus, ribs,
 * thigh, calf) and lands only if the striking surface actually reaches it, so
 * distance, footwork and slips decide what connects. On top of that geometry
 * the combat model is a game model, not a prediction of the real bout:
 * accuracy and power fall with stamina, counters hit harder, a guard absorbs
 * most of a punch, and each AI fighter follows the style profile in
 * data/fighters.json (aggression, kicking, pace).
 */
import { SDK } from "./config.js";
import { MeshBuilder, rng, hash, DEG } from "./geo.js";
import { RING } from "./arena.js";
import {
  B, MOVES, PUNCH, KICK, CATCHABLE, rig, solve, targetsOf, pickTarget, contact, toWorld, toLocal,
  add, sub, mul, dot, cross, len, norm, lerp, clamp, qAxis, qMul,
} from "./rig.js";

const [{ default: MeshTransform }, { default: Camera }] = await Promise.all([
  import(`${SDK}/geometry/support/MeshTransform.js`),
  import(`${SDK}/Camera.js`),
]);

export { MOVES };

const axisAngle = (q) => {
  const w = clamp(q[3], -1, 1), s = Math.sqrt(1 - w * w);
  return s < 1e-6 ? { axis: [0, 0, 1], angle: 0 } : { axis: [q[0] / s, q[1] / s, q[2] / s], angle: (2 * Math.acos(w)) / DEG };
};
/** Quaternion of the rotation whose matrix has columns X, Y, Z. */
function qBasis(X, Y, Z) {
  const [m00, m10, m20] = X, [m01, m11, m21] = Y, [m02, m12, m22] = Z;
  const tr = m00 + m11 + m22;
  if (tr > 0) { const s = Math.sqrt(tr + 1) * 2; return [(m21 - m12) / s, (m02 - m20) / s, (m10 - m01) / s, 0.25 * s]; }
  if (m00 > m11 && m00 > m22) { const s = Math.sqrt(1 + m00 - m11 - m22) * 2; return [0.25 * s, (m01 + m10) / s, (m02 + m20) / s, (m21 - m12) / s]; }
  if (m11 > m22) { const s = Math.sqrt(1 + m11 - m00 - m22) * 2; return [(m01 + m10) / s, 0.25 * s, (m12 + m21) / s, (m02 - m20) / s]; }
  const s = Math.sqrt(1 + m22 - m00 - m11) * 2; return [(m02 + m20) / s, (m12 + m21) / s, 0.25 * s, (m10 - m01) / s];
}

/* ------------------------------------------------------------------ */
/* bout rules                                                          */
/* ------------------------------------------------------------------ */
const DIFF = {
  easy:   { react: 0.45, speed: 0.75, aggr: 0.7, acc: 0.85 },
  normal: { react: 1.0,  speed: 1.0,  aggr: 1.0, acc: 1.0 },
  hard:   { react: 1.45, speed: 1.2,  aggr: 1.2, acc: 1.12 },
};
const LIMIT = RING.ropes - 0.35;
const MIN_GAP = 0.5;
const BREAK_S = 6, COUNT_STEP = 0.75;
const SIG = (m) => m.dmg >= 8;             // power ("significant") strikes

const CORNER = { red: [206, 20, 42], blue: [28, 84, 214] };
const TRIM = { red: [245, 214, 110], blue: [235, 235, 240] };
const hex = (h, f = [180, 130, 100]) => {
  const m = /^#?([0-9a-f]{6})$/i.exec(h ?? ""); if (!m) return f;
  const n = parseInt(m[1], 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/* ------------------------------------------------------------------ */
/* meshes                                                              */
/* ------------------------------------------------------------------ */

/* ------------------------------------------------------------------ */
/* meshes                                                              */
/* ------------------------------------------------------------------ */
/** Tapered tube along +x from 0 to L. */
function tubeX(mb, key, x0, x1, r0, r1, col, seg = 8, yScale = 1) {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * 2 * Math.PI, a1 = ((i + 1) / seg) * 2 * Math.PI;
    const p = (x, r, a) => [x, r * Math.cos(a) * yScale, r * Math.sin(a)];
    mb.quad(key, p(x0, r0, a0), p(x1, r1, a0), p(x1, r1, a1), p(x0, r0, a1), col);
    mb.tri(key, [x0, 0, 0], p(x0, r0, a1), p(x0, r0, a0), col);
    mb.tri(key, [x1, 0, 0], p(x1, r1, a0), p(x1, r1, a1), col);
  }
}
/** Vertical tube along +z. */
function tubeZ(mb, key, cx, cy, z0, z1, r0, r1, col, seg = 10, ys = 1) {
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * 2 * Math.PI, a1 = ((i + 1) / seg) * 2 * Math.PI;
    const p = (z, r, a) => [cx + r * Math.cos(a), cy + r * Math.sin(a) * ys, z];
    mb.quad(key, p(z0, r0, a0), p(z0, r0, a1), p(z1, r1, a1), p(z1, r1, a0), col);
    mb.tri(key, [cx, cy, z1], p(z1, r1, a0), p(z1, r1, a1), col);
  }
}

function buildTorso(look, corner) {
  const mb = new MeshBuilder();
  const skin = look.skin, shade = skin.map((c) => Math.round(c * 0.82)), col = CORNER[corner], trim = TRIM[corner];
  // trunks with waistband and side stripe
  tubeZ(mb, "trunks", 0, 0, -0.14, 0.12, 0.165, 0.155, col, 14, 1.12);
  tubeZ(mb, "trim", 0, 0, 0.10, 0.165, 0.158, 0.152, trim, 14, 1.12);
  mb.box("trim", -0.03, 0.03, 0.172, 0.18, -0.13, 0.10, trim);
  mb.box("trim", -0.03, 0.03, -0.18, -0.172, -0.13, 0.10, trim);
  // abdomen, chest, back
  tubeZ(mb, "skin", 0, 0, 0.16, 0.33, 0.135, 0.15, skin, 14, 1.15);
  tubeZ(mb, "skin", -0.005, 0, 0.33, 0.50, 0.15, 0.135, skin, 14, 1.32);
  mb.box("skin", 0.105, 0.135, -0.12, 0.12, 0.37, 0.45, shade);                     // pecs line
  mb.box("skin", 0.12, 0.138, -0.045, 0.045, 0.2, 0.31, shade);                       // abs
  // shoulders and neck
  for (const s of [1, -1]) mb.ellipsoid("skin", 0, s * B.shoulderY, B.shoulderZ, 0.08, 0.075, 0.07, skin, 10, 6);
  tubeZ(mb, "skin", 0.005, 0, 0.5, 0.62, 0.058, 0.052, skin, 10);
  // head
  const hc = [0.012, 0, 0.715];
  mb.ellipsoid("skin", hc[0], hc[1], hc[2], 0.098, 0.084, 0.118, skin, 14, 10);
  for (const s of [1, -1]) mb.ellipsoid("skin", -0.005, s * 0.083, 0.712, 0.02, 0.012, 0.03, shade, 6, 4); // ears
  // face: brows, eyes, nose, mouth
  const dark = [24, 18, 16];
  for (const s of [1, -1]) {
    mb.box("face", 0.093, 0.104, s * 0.017, s * 0.054, 0.737, 0.75, look.hair);
    mb.box("face", 0.094, 0.104, s * 0.022, s * 0.046, 0.718, 0.729, [245, 245, 240]);
    mb.box("face", 0.1, 0.106, s * 0.028, s * 0.04, 0.718, 0.729, dark);
  }
  mb.box("face", 0.1, 0.122, -0.012, 0.012, 0.684, 0.716, shade);
  mb.box("face", 0.093, 0.104, -0.025, 0.025, 0.664, 0.671, [120, 50, 50]);
  // hair
  const hs = look.hairStyle;
  const hair = look.hair;
  if (hs === "curly") {
    mb.ellipsoid("hair", -0.012, 0, 0.765, 0.112, 0.098, 0.088, hair, 12, 8);
    for (let i = 0; i < 9; i++) { const a = (i / 9) * 2 * Math.PI; mb.ellipsoid("hair", -0.012 + 0.07 * Math.cos(a), 0.065 * Math.sin(a), 0.80, 0.04, 0.04, 0.035, hair, 6, 4); }
  } else if (hs === "swept") {
    mb.ellipsoid("hair", -0.008, 0, 0.765, 0.108, 0.094, 0.08, hair, 12, 8);
    mb.ellipsoid("hair", 0.06, 0.02, 0.79, 0.06, 0.06, 0.03, hair, 8, 5);
  } else if (hs === "buzz") {
    mb.ellipsoid("hair", -0.012, 0, 0.745, 0.1, 0.087, 0.088, hair, 12, 8);
  } else {
    mb.ellipsoid("hair", -0.014, 0, 0.758, 0.104, 0.09, 0.082, hair, 12, 8);
    mb.box("hair", 0.02, 0.085, -0.07, 0.07, 0.79, 0.81, hair);
  }
  if (look.beard) {
    const bd = look.beardColor ?? hair;
    mb.ellipsoid("hair", 0.055, 0, 0.635, 0.05, 0.07, 0.04, bd, 10, 6);
    for (const s of [1, -1]) mb.box("hair", 0.04, 0.085, s * 0.06, s * 0.078, 0.64, 0.71, bd);
  }
  return mb;
}
function buildUpperArm(look) {
  const mb = new MeshBuilder();
  tubeX(mb, "skin", 0, B.upperArm, 0.058, 0.048, look.skin, 8);
  return mb;
}
function buildForearm(look, corner) {
  const mb = new MeshBuilder();
  tubeX(mb, "skin", 0, B.foreArm - 0.1, 0.046, 0.04, look.skin, 8);
  tubeX(mb, "trim", B.foreArm - 0.13, B.foreArm - 0.07, 0.05, 0.055, [240, 240, 240], 8);     // wrist wrap / cuff
  mb.ellipsoid("glove", B.foreArm, 0, 0, 0.095, 0.078, 0.085, CORNER[corner], 10, 7);
  mb.ellipsoid("glove", B.foreArm - 0.02, 0.06, 0.02, 0.035, 0.03, 0.035, CORNER[corner], 6, 4); // thumb
  return mb;
}
function buildThigh(look, corner) {
  const mb = new MeshBuilder();
  tubeX(mb, "trunks", 0, 0.2, 0.098, 0.092, CORNER[corner], 10);
  tubeX(mb, "skin", 0.19, B.thigh, 0.082, 0.058, look.skin, 8);
  return mb;
}
function buildShin(look) {
  const mb = new MeshBuilder();
  tubeX(mb, "skin", 0, B.shin - 0.04, 0.056, 0.04, look.skin, 8);
  tubeX(mb, "trim", B.shin - 0.1, B.shin - 0.02, 0.046, 0.046, [235, 235, 235], 8);           // ankle support
  mb.box("skin", B.shin - 0.035, B.shin + B.ankle - 0.005, -0.045, 0.045, -0.04, 0.17, look.skin);   // foot (local +z = forward)
  return mb;
}


/* ------------------------------------------------------------------ */
/* reach table: for each technique, the centre-to-centre gaps at which  */
/* it connects against a fighter in stance (used by the AI)            */
/* ------------------------------------------------------------------ */
function calibrate() {
  const idle = (side) => ({ side, mode: null, block: false, dodge: 0, hitT: 0, act: null, down: null, moving: false });
  const tgOp = targetsOf(solve(rig(idle("blue"), 0)));
  const out = {};
  for (const [name, m] of Object.entries(MOVES)) {
    let lo = null, hi = null;
    for (let g = m.rMin; g <= 1.7; g += 0.02) {
      const tg = Object.fromEntries(Object.entries(tgOp).map(([k, p]) => [k, toWorld(g, 0, Math.PI, p)]));
      const T = pickTarget(m, tg), f = idle("red"); f.act = { m, t: m.a0 };
      if (contact(m, solve(rig(f, 0, () => T)), T).d <= m.tol) { lo ??= g; hi = g; }
    }
    out[name] = [lo ?? m.rMin, hi ?? m.rMin];
  }
  return out;
}
export const REACH = calibrate();

/* ------------------------------------------------------------------ */
/* engine                                                              */
/* ------------------------------------------------------------------ */
export function createFight({ frame, layer, Graphic, view }) {
  const origin = (() => { const p = frame.point(0, 0, 0); return [p.longitude, p.latitude, p.z]; })();
  const sym = { type: "mesh-3d", symbolLayers: [{ type: "fill" }] };
  const FLOOR = RING.canvas;
  const rot0 = frame.rotDeg * DEG;
  /** ring point (u, v, z above the canvas) → mesh coordinates */
  const E3 = (p) => { const [x, y] = frame.enu(p[0], p[1]); return [x, y, FLOOR + p[2]]; };

  /* ---------- actors (meshes) ---------- */
  function mats(corner) {
    const c = CORNER[corner];
    return {
      default: { roughness: 0.75 },
      skin: { roughness: 0.62 },
      hair: { roughness: 0.95 },
      face: { roughness: 0.7 },
      trunks: { roughness: 0.45, emissiveColor: c, emissiveStrength: 0.25 },
      trim: { roughness: 0.4, emissiveColor: TRIM[corner], emissiveStrength: 0.12 },
      glove: { roughness: 0.3, metallic: 0.05, emissiveColor: c, emissiveStrength: 0.4 },
      halo: { emissiveColor: c, emissiveStrength: 0.9, roughness: 0.5 },
    };
  }
  const actors = {};
  function graphicOf(mb, corner, part) {
    const mesh = mb.toMesh(origin, mats(corner));
    mesh.transform = new MeshTransform();
    const g = new Graphic({ geometry: mesh, symbol: sym, attributes: { kind: "fighter", corner, part } });
    layer.add(g);
    return g;
  }
  function buildActor(corner, look) {
    const old = actors[corner];
    if (old) for (const g of old.all) layer.remove(g);
    const halo = new MeshBuilder();
    for (let i = 0; i < 36; i++) {
      const a0 = (i / 36) * 2 * Math.PI, a1 = ((i + 1) / 36) * 2 * Math.PI;
      const p = (r, a) => [r * Math.cos(a), r * Math.sin(a), 0.012];
      halo.quad("halo", p(0.44, a0), p(0.52, a0), p(0.52, a1), p(0.44, a1), CORNER[corner]);
    }
    const a = {
      corner,
      torso: graphicOf(buildTorso(look, corner), corner, "torso"),
      uaL: graphicOf(buildUpperArm(look), corner, "arm"), uaR: graphicOf(buildUpperArm(look), corner, "arm"),
      faL: graphicOf(buildForearm(look, corner), corner, "glove"), faR: graphicOf(buildForearm(look, corner), corner, "glove"),
      thL: graphicOf(buildThigh(look, corner), corner, "leg"), thR: graphicOf(buildThigh(look, corner), corner, "leg"),
      shL: graphicOf(buildShin(look), corner, "leg"), shR: graphicOf(buildShin(look), corner, "leg"),
      halo: graphicOf(halo, corner, "halo"),
    };
    a.all = [a.torso, a.uaL, a.uaR, a.faL, a.faR, a.thL, a.thR, a.shL, a.shR, a.halo];
    for (const g of a.all) g.visible = false;
    actors[corner] = a;
    return a;
  }
  const lookOf = (f) => {
    const l = f?.look ?? {};
    return { skin: hex(l.skin, [190, 140, 105]), hair: hex(l.hair, [28, 22, 20]), hairStyle: l.hairStyle ?? "short", beard: !!l.beard, beardColor: l.beardColor ? hex(l.beardColor) : null };
  };
  buildActor("red", lookOf(null)); buildActor("blue", lookOf(null));
  const setVisible = (v, which = ["red", "blue"]) => { for (const c of which) for (const g of actors[c].all) g.visible = v; };

  // impact sparks
  const spark = new Graphic({
    geometry: frame.point(0, 0, 0),
    symbol: { type: "point-3d", symbolLayers: [{ type: "icon", resource: { primitive: "circle" }, size: 30, material: { color: [255, 236, 170, 0.95] }, outline: { color: [255, 120, 40, 0.9], size: 3 } }] },
    visible: false,
  });
  layer.add(spark);
  let sparkT = 0;
  function showSpark(p, big) {
    if (!p) return;
    spark.geometry = frame.point(p[0], p[1], FLOOR + p[2]);
    spark.symbol = { type: "point-3d", symbolLayers: [{ type: "icon", resource: { primitive: "circle" }, size: big ? 44 : 26, material: { color: big ? [255, 245, 200, 0.95] : [255, 255, 255, 0.85] }, outline: { color: big ? [255, 90, 30, 0.95] : [255, 190, 90, 0.8], size: big ? 5 : 2 } }] };
    spark.visible = true; sparkT = big ? 0.22 : 0.14;
  }

  function put(g, p, q) {
    const t = g.geometry.transform;
    t.translation = p;
    const aa = axisAngle(q);
    t.rotationAxis = aa.axis; t.rotationAngle = aa.angle;
  }
  function seg(g, A, Bp, ref) {
    const X = norm(sub(Bp, A));
    let Z = sub(ref, mul(X, dot(ref, X)));
    Z = len(Z) > 0.05 ? norm(Z) : norm(cross(X, [0, 1, 0]));
    const Y = cross(Z, X);
    put(g, A, qBasis(X, Y, Z));
  }

  /** Draw an actor from a solved pose (local frame) at ring position (u, v), facing `face`. dz lifts it (walkout runway). */
  function apply(a, u, v, face, J, dz = 0) {
    const W = (p) => { const w = toWorld(u, v, face, p); return E3([w[0], w[1], w[2] + dz]); };
    const yaw = face + rot0, c = Math.cos(yaw), s = Math.sin(yaw);
    const dirW = (d) => [c * d[0] - s * d[1], s * d[0] + c * d[1], d[2]];
    const qY = qAxis(0, 0, 1, yaw);
    put(a.torso, W(J.P), qMul(qY, J.qTorso));
    put(a.halo, E3([u, v, dz]), qY);
    const up = [0, 0, 1];
    const fwd = dirW([Math.cos(J.spin ?? 0), Math.sin(J.spin ?? 0), 0]);
    for (const sd of ["L", "R"]) {
      const L = J[sd];
      seg(a["ua" + sd], W(L.S), W(L.E), up);
      seg(a["fa" + sd], W(L.E), W(L.W), up);
      const legRef = Math.abs(dot(norm(sub(L.A, L.K)), [0, 0, 1])) < 0.6 ? up : fwd;   // a horizontal (kicking) shin keeps the instep up
      seg(a["th" + sd], W(L.H), W(L.K), fwd);
      seg(a["sh" + sd], W(L.K), W(L.A), legRef);
    }
    const tw = {};
    for (const [k, p] of Object.entries(targetsOf(J))) tw[k] = toWorld(u, v, face, p);
    return { J, tw, u, v, face };
  }

  /* ---------- bout state ---------- */
  let bout = null, raf = 0, last = 0, speed = 1, camMode = "broadcast", paused = false;
  const listeners = [], eventListeners = [];
  let camSide = null, camSmooth = null;

  const emptyStats = () => ({ whiffs: 0, misses: 0, thrown: 0, landed: 0, sigT: 0, sigL: 0, dmg: 0, kd: 0, blocked: 0, slipped: 0, counters: 0, catches: 0, advL: 0, dist: 0, center: 0, press: 0, byMove: Object.fromEntries(Object.keys(MOVES).map((k) => [k, [0, 0]])) });
  function mkFighter(f, side, ctrl) {
    const style = f.style ?? { aggression: 0.65, kicks: 0.5, pace: 0.7 };
    return {
      f, side, ctrl, style, u: side === "red" ? -1.2 : 1.2, v: 0, face: side === "red" ? 0 : Math.PI,
      hp: 100, st: 100, legDmg: 0, act: null, queue: null, block: false, dodge: 0, dodgeDir: 1, dodgeCd: 0,
      catchT: 0, catchCd: 0, stunT: 0, pushT: 0, pushDir: [0, 0],
      hitT: 0, hitFrom: 1, counterT: 0, sinceHit: 0, down: null, kdRound: 0, kdTotal: 0,
      input: { fwd: 0, side: 0 }, moving: false, gait: 0, lastU: 0, lastV: 0,
      ai: { t: 0.4, reacted: false, blockT: 0 }, stats: emptyStats(), dmgRound: 0, scoreRound: 0, landRound: 0, centerRound: 0,
      R: rng(hash(f.id + side + Date.now())),
    };
  }

  function newBout(meta, red, blue, opts) {
    const mode = opts.mode ?? "play";
    buildActor("red", lookOf(red)); buildActor("blue", lookOf(blue));
    return {
      meta, mode, diff: DIFF[opts.difficulty ?? "normal"], roundLen: opts.roundLen ?? 90, rounds: 3, judgement: false,
      round: 1, left: opts.roundLen ?? 90, phase: "intro", phaseT: 1.6, t: 0,
      red: mkFighter(red, "red", mode === "play" ? "human" : "ai"),
      blue: mkFighter(blue, "blue", "ai"),
      cards: [], result: null, count: 0, downSide: null, samples: 0,
    };
  }

  const other = (f) => (f.side === "red" ? bout.blue : bout.red);
  const gapOf = () => Math.hypot(bout.red.u - bout.blue.u, bout.red.v - bout.blue.v);
  const rand = (f) => f.R();
  function emitEvent(ev) { for (const cb of eventListeners) cb(ev); }

  /* ---------- aiming ---------- */
  /** The opponent's target points in f's local frame (from the opponent's last drawn pose). */
  function oppTargets(f) {
    const tw = actors[other(f).side].last?.tw; if (!tw) return null;
    return Object.fromEntries(Object.entries(tw).map(([k, p]) => [k, toLocal(f.u, f.v, f.face, p)]));
  }
  /** A strike is aimed where the target is as it starts; late in the wind-up the aim is committed. */
  function lockTarget(f) {
    const tg = oppTargets(f); if (!tg || !f.act) return;
    f.act.lockW = toWorld(f.u, f.v, f.face, pickTarget(f.act.m, tg));
  }
  const aimOf = (f) => () => (f.act?.lockW ? toLocal(f.u, f.v, f.face, f.act.lockW) : null);
  const poseOf = (f, t) => solve(rig(f, t, aimOf(f)));

  function startMove(f, name) {
    if (!bout || bout.phase !== "fight" || f.down || f.stunT > 0) return;
    const m = MOVES[name]; if (!m) return;
    if (f.act) { if (f.act.t > 0.45 && !f.queue) f.queue = name; return; }
    if (f.st < m.stam * 0.6) { if (f.ctrl === "human") emitEvent({ type: "tired", side: f.side }); return; }
    f.block = false; f.catchT = 0;
    f.st = Math.max(0, f.st - m.stam);
    f.act = { name, m, t: 0, resolved: false, lockW: null };
    lockTarget(f);
    f.stats.thrown++; f.stats.byMove[name][0]++; if (SIG(m)) f.stats.sigT++;
  }
  function startDodge(f, dir) {
    if (!bout || bout.phase !== "fight" || f.down || f.dodgeCd > 0 || f.act || f.stunT > 0) return;
    f.dodge = 0.42; f.dodgeDir = dir || (rand(f) < 0.5 ? 1 : -1); f.dodgeCd = 0.75; f.st = Math.max(0, f.st - 3); f.block = false;
  }
  function startCatch(f) {
    if (!bout || bout.phase !== "fight" || f.down || f.catchCd > 0 || f.act || f.stunT > 0) return;
    f.catchT = 0.45; f.catchCd = 0.9; f.block = false; f.st = Math.max(0, f.st - 2);
  }

  function resolve(att, def) {
    const { name, m } = att.act;
    const gap = gapOf();
    if (def.down) return;
    const tg = oppTargets(att);
    const T = tg ? pickTarget(m, tg) : null;
    const c = T ? contact(m, poseOf(att, bout.t), T) : { d: Infinity, p: null };
    const pW = c.p ? toWorld(att.u, att.v, att.face, c.p) : null;
    // one catch, one strike, then release (UCC 7H)
    if (def.catchT > 0 && CATCHABLE(m) && c.d <= m.tol + 0.15) { caught(att, def); return; }
    if (gap < m.rMin - 0.04) { att.stats.whiffs++; emitEvent({ type: "whiff", side: att.side, move: name, why: "smothered" }); return; }
    if (c.d > m.tol) {
      att.st = Math.max(0, att.st - 1);
      if (def.dodge > 0.05 && (m.to === "head" || m.to === "chin")) { def.counterT = 0.75; def.stats.slipped++; emitEvent({ type: "slip", side: def.side, move: name }); }
      else { att.stats.whiffs++; emitEvent({ type: "whiff", side: att.side, move: name, why: "short" }); }
      return;
    }
    const style = att.style, diff = bout.diff;
    // guard: absorbs most of a punch or elbow, less of a knee or kick; it does not stop leg kicks
    if (def.block && !def.act && m.to !== "thigh" && m.to !== "calf") {
      const k = KICK.has(m.kind) ? 0.35 : m.kind === "knee" || m.kind === "flyknee" ? 0.4 : m.kind.includes("elbow") ? 0.3 : 0.18;
      const d = m.dmg * k;
      def.hp -= d; def.st = Math.max(0, def.st - 4); att.stats.blocked++; att.stats.dmg += d; att.dmgRound += d; att.scoreRound += d * 0.3;
      emitEvent({ type: "block", side: def.side, move: name });
      showSpark(pW, false);
      if (def.hp <= 0) knockdown(def, att, false);
      return;
    }
    const caughtMid = def.act && def.act.t < def.act.m.a1;            // opponent was mid-strike
    const counter = att.counterT > 0 || caughtMid;
    const diffAcc = att.ctrl === "ai" ? diff.acc : 1;
    const pLand = Math.min(0.95, m.acc * 1.12 * (0.62 + 0.38 * att.st / 100) * (0.9 + 0.2 * style.pace) * (caughtMid ? 1.25 : 1) * (def.hitT > 0 ? 1.1 : 1) * (def.st < 20 ? 1.15 : 1) * diffAcc);
    if (rand(att) > pLand) { att.stats.misses++; emitEvent({ type: "miss", side: att.side, move: name }); return; }
    let d = m.dmg * (0.3 + 0.1 * style.aggression) * (0.7 + 0.3 * att.st / 100) * (0.85 + 0.3 * rand(att));
    if (counter) { d *= 1.35; att.stats.counters++; }
    if (m.to === "thigh") def.legDmg = Math.min(1, def.legDmg + 0.08);
    if (m.to === "calf") { def.legDmg = Math.min(1, def.legDmg + 0.11); d *= 0.8 + def.legDmg; }
    if (m.kind === "teep") { def.pushT = 0.28; const du = def.u - att.u, dv = def.v - att.v, L = Math.hypot(du, dv) || 1; def.pushDir = [du / L, dv / L]; }
    def.hp -= d; def.st = Math.max(0, def.st - d * 0.35);
    def.sinceHit = 0; def.hitT = 0.28; def.hitFrom = m.side === "L" ? -1 : 1;
    if (def.act && def.act.t < def.act.m.a0) def.act = null;        // interrupted
    att.stats.landed++; att.stats.byMove[name][1]++; if (SIG(m)) att.stats.sigL++; if (m.adv) att.stats.advL++;
    att.stats.dmg += d; att.dmgRound += d; att.counterT = 0; att.landRound++;
    // UCC 9B/9I: clean strikes and damage first; advanced techniques count more when they land clean;
    // a calf kick only scores if it does real damage
    att.scoreRound += (m.to === "calf" && d < 2.5 ? 0 : d) * (m.adv ? 1.3 : 1);
    showSpark(pW, d >= 10 || counter);
    emitEvent({ type: counter ? "counter" : "hit", side: att.side, move: name, dmg: d, label: m.label, adv: m.adv });
    if (def.hp <= 0) knockdown(def, att, d >= 10);
    else if ((m.to === "head" || m.to === "chin") && d >= 6 && def.hp < 22 && rand(att) < 0.2) knockdown(def, att, true);   // flash knockdown
  }

  function caught(att, def) {
    att.act = null; att.queue = null; att.stunT = 0.6; att.st = Math.max(0, att.st - 3);
    def.catchT = 0; def.stats.catches++;
    emitEvent({ type: "catch", side: def.side, by: att.side });
    // the one strike allowed while holding the leg
    def.counterT = 0.8; def.queue = null;
    startMove(def, rand(def) < 0.6 ? "cross" : "bodyR");
  }

  function knockdown(def, att, heavy) {
    def.hp = Math.max(0, def.hp);
    def.kdRound++; def.kdTotal++; att.stats.kd++;
    def.act = null; def.queue = null; def.block = false; def.dodge = 0; def.catchT = 0;
    const tko = def.kdRound >= 3 || def.kdTotal >= 4;           // UCC 8C / 9D
    const pUp = clamp(0.92 - 0.22 * (def.kdTotal - 1) - (heavy ? 0.1 : 0) - (def.st < 20 ? 0.1 : 0), 0.05, 0.95);
    const up = !tko && rand(def) < pUp;
    def.down = { t: 0, up, tko, rise: null };
    bout.phase = "count"; bout.count = 0; bout.phaseT = COUNT_STEP; bout.downSide = def.side;
    att.act = null; att.queue = null;
    emitEvent({ type: "knockdown", side: def.side, by: att.side, tko });
  }

  function endBout(winner, method) {
    const w = winner ? bout[winner] : null;
    const timeStr = (() => { const el = bout.roundLen - bout.left; return `${Math.floor(el / 60)}:${String(Math.floor(el % 60)).padStart(2, "0")}`; })();
    bout.result = { winner, name: w?.f.name ?? null, method, round: bout.round, time: timeStr, cards: bout.cards.slice(), judgement: bout.judgement };
    bout.phase = "over";
    emitEvent({ type: "over", result: bout.result });
  }

  /** 10-point must, no 10-10 round (UCC 9A): knockdowns, then clean strikes and damage, effective aggression, ring control. */
  function scoreRound() {
    const r = bout.red, b = bout.blue;
    let redWon;
    if (r.kdRound !== b.kdRound) redWon = b.kdRound > r.kdRound;
    else if (Math.abs(r.scoreRound - b.scoreRound) >= 1) redWon = r.scoreRound > b.scoreRound;
    else if (r.landRound !== b.landRound) redWon = r.landRound > b.landRound;
    else redWon = r.centerRound >= b.centerRound;
    let sr = redWon ? 10 : 9, sb = redWon ? 9 : 10;
    // each knockdown suffered costs a further point: one knockdown 10-8, two 10-7
    if (redWon) sb -= b.kdRound; else sr -= r.kdRound;
    bout.cards.push([Math.max(7, sr), Math.max(7, sb)]);
    for (const f of [r, b]) { f.dmgRound = 0; f.kdRound = 0; f.scoreRound = 0; f.landRound = 0; f.centerRound = 0; }
  }

  /* ---------- AI ---------- */
  const WEIGHT = (s) => ({
    jab: 1.2, cross: 0.9, hookL: 0.5, hookR: 0.45, upperL: 0.18, upperR: 0.28, bodyL: 0.32, bodyR: 0.25,
    elbowL: 0.14, elbowR: 0.2, kneeL: 0.14, kneeR: 0.3, teep: 0.06 + 0.16 * s.kicks,
    lowL: 0.12 + 0.3 * s.kicks, lowR: 0.3 + 0.8 * s.kicks, calfL: 0.06 + 0.12 * s.kicks, calfR: 0.12 + 0.35 * s.kicks,
    bodykL: 0.12 + 0.45 * s.kicks, bodykR: 0.25 + 0.75 * s.kicks, headkL: 0.05 + 0.3 * s.kicks, headkR: 0.1 + 0.45 * s.kicks,
    flyknee: 0.04, spinfist: 0.04, spinelbow: 0.03, spinkick: 0.03 * s.kicks,
  });
  const COMBO = { jab: ["cross", "jab", "lowR", "hookL"], cross: ["hookL", "lowR", "bodykL"], hookL: ["cross", "bodykR"], bodyL: ["hookL", "upperR"], upperR: ["hookL"], teep: ["cross"] };
  function think(me, op, dt) {
    const diff = bout.diff, s = me.style;
    // defence: react to a strike in its wind-up
    if (op.act && !op.act.resolved && op.act.t < op.act.m.a0 && !me.act) {
      if (!me.ai.reacted) {
        me.ai.reacted = true;
        const r = rand(me), pB = (0.22 + 0.3 * (1 - s.aggression)) * diff.react, pD = 0.1 * diff.react, pC = CATCHABLE(op.act.m) ? 0.07 * diff.react : 0;
        if (r < pC) startCatch(me);
        else if (r < pC + pB) { me.block = true; me.ai.blockT = 0.45 + rand(me) * 0.3; }
        else if (r < pC + pB + pD && me.st > 12) startDodge(me);
      }
    } else if (!op.act) me.ai.reacted = false;
    if (me.ai.blockT > 0) { me.ai.blockT -= dt; if (me.ai.blockT <= 0) me.block = false; }
    me.ai.t -= dt;
    if (me.ai.t > 0) return;
    me.ai.t = (0.2 + rand(me) * 0.32) / ((0.8 + 0.4 * s.pace) * diff.speed);
    const gap = gapOf();
    // preferred range: punching range for boxers, a little longer for kickers; back off when tired or hurt
    const want = 0.7 + s.kicks * 0.2 + (me.st < 30 ? 0.25 : 0) + (me.hp < 30 ? 0.12 : 0);
    me.input.fwd = gap > want + 0.06 ? 1 : gap < want - 0.16 ? -0.8 : (rand(me) < 0.3 ? (rand(me) < 0.6 ? 0.5 : -0.5) : 0);
    me.input.side = rand(me) < 0.4 ? (rand(me) < 0.5 ? -0.7 : 0.7) : me.input.side * 0.5;
    if (Math.hypot(me.u, me.v) > LIMIT - 0.4) me.input.side = (me.u * Math.sin(me.face) - me.v * Math.cos(me.face)) > 0 ? 1 : -1;
    if (me.act || me.block || me.st < 10 || me.stunT > 0) return;
    if (me.counterT > 0 && rand(me) < 0.7 * diff.react) { startMove(me, gap < REACH.hookL[1] ? (rand(me) < 0.5 ? "cross" : "hookL") : "cross"); return; }
    const pAtk = (0.24 + 0.5 * s.aggression) * diff.aggr * (me.st < 30 ? 0.55 : 1);
    if (rand(me) > pAtk) return;
    const w = WEIGHT(s);
    const options = Object.keys(MOVES).filter((k) => gap >= REACH[k][0] + 0.02 && gap <= REACH[k][1] - 0.05 && me.st > MOVES[k].stam);
    if (!options.length) return;
    // strikes comfortably inside their range are preferred over ones at the edge of it
    const fit = (k) => w[k] * (gap >= REACH[k][0] + 0.06 && gap <= REACH[k][1] - 0.14 ? 1 : 0.35);
    let tot = 0; for (const k of options) tot += fit(k);
    let r = rand(me) * tot, pick = options[0];
    for (const k of options) { r -= fit(k); if (r <= 0) { pick = k; break; } }
    startMove(me, pick);
    const next = COMBO[pick];
    if (next && rand(me) < 0.4) me.queue = next[Math.floor(rand(me) * next.length)];
  }

  /* ---------- simulation step ---------- */
  function step(dt) {
    const s = bout; if (!s || s.phase === "over") return;
    s.t += dt;
    if (sparkT > 0) { sparkT -= dt; if (sparkT <= 0) spark.visible = false; }
    if (s.phase === "intro") {
      s.phaseT -= dt;
      if (s.phaseT <= 0) { s.phase = "fight"; emitEvent({ type: "round", round: s.round, judgement: s.judgement }); }
      return;
    }
    if (s.phase === "break") {
      for (const f of [s.red, s.blue]) {
        const cu = f.side === "red" ? -2.25 : 2.25, cv = f.side === "red" ? 2.25 : -2.25;
        f.u += (cu - f.u) * Math.min(1, dt * 1.2); f.v += (cv - f.v) * Math.min(1, dt * 1.2);
        f.face = Math.atan2(-f.v, -f.u); f.moving = true; f.gait += dt * 9;
        f.st = Math.min(100, f.st + 9 * dt); f.hp = Math.min(100, f.hp + 3.2 * dt);
      }
      s.phaseT -= dt;
      if (s.phaseT <= 0) {
        s.round++; s.left = s.roundLen; s.phase = "fight";
        s.red.u = -1.2; s.red.v = 0; s.blue.u = 1.2; s.blue.v = 0;
        emitEvent({ type: "round", round: s.round, judgement: s.judgement });
      }
      return;
    }
    if (s.phase === "count") {
      const d = s[s.downSide], o = other(d);
      d.down.t += dt;
      // standing fighter goes to a neutral corner
      const nu = d.u > 0 ? -2.25 : 2.25, nv = d.side === "red" ? -2.25 : 2.25;
      o.u += (nu - o.u) * Math.min(1, dt * 1.4); o.v += (nv - o.v) * Math.min(1, dt * 1.4);
      o.face = Math.atan2(d.v - o.v, d.u - o.u); o.moving = true; o.gait += dt * 8;
      if (d.down.rise != null) {
        d.down.rise += dt;
        if (d.down.rise >= 0.9) {
          d.down = null; d.hp = Math.max(25, 62 - 14 * d.kdTotal); d.st = Math.max(d.st, 45);
          s.phase = "fight"; emitEvent({ type: "resume" });
        }
        return;
      }
      s.phaseT -= dt;
      if (s.phaseT <= 0) {
        s.count++; s.phaseT = COUNT_STEP;
        emitEvent({ type: "count", n: s.count, side: d.side });
        if (d.down.tko && s.count >= 3) { endBout(o.side, d.kdTotal >= 4 ? "TKO (4 knockdowns)" : "TKO (3 knockdowns in a round)"); return; }
        if (d.down.up && s.count >= 8) { d.down.rise = 0; return; }
        if (s.count >= 10) { endBout(o.side, "KO"); return; }
      }
      return;
    }
    // ---------- fight ----------
    s.left -= dt;
    if (s.left <= 0) {
      s.left = 0;
      scoreRound();
      for (const f of [s.red, s.blue]) { f.act = null; f.queue = null; f.block = false; f.catchT = 0; }
      if (s.judgement) {
        // Judgement Round: each judge must pick a side, no draws (UCC 9H)
        const c = s.cards[s.cards.length - 1];
        endBout(c[0] > c[1] ? "red" : "blue", "Decision (Judgement Round)");
      } else if (s.round >= s.rounds) {
        const tr = s.cards.reduce((a, c) => a + c[0], 0), tb = s.cards.reduce((a, c) => a + c[1], 0);
        if (tr === tb) { s.judgement = true; s.rounds++; s.phase = "break"; s.phaseT = BREAK_S; emitEvent({ type: "judgement" }); }
        else endBout(tr > tb ? "red" : "blue", "Decision");
      } else { s.phase = "break"; s.phaseT = BREAK_S; emitEvent({ type: "break", round: s.round }); }
      return;
    }
    for (const f of [s.red, s.blue]) {
      const o = other(f);
      if (f.ctrl === "ai") think(f, o, dt);
      f.dodge = Math.max(0, f.dodge - dt); f.dodgeCd = Math.max(0, f.dodgeCd - dt);
      f.catchT = Math.max(0, f.catchT - dt); f.catchCd = Math.max(0, f.catchCd - dt); f.stunT = Math.max(0, f.stunT - dt);
      f.hitT = Math.max(0, f.hitT - dt); f.counterT = Math.max(0, f.counterT - dt);
      f.sinceHit += dt; if (f.sinceHit > 2.5 && f.hp < 100) f.hp = Math.min(100, f.hp + 0.4 * dt);   // recovers slowly when not being hit
      // movement relative to the opponent
      const du = o.u - f.u, dv = o.v - f.v, L = Math.hypot(du, dv) || 1;
      const fu = du / L, fv = dv / L, lu = -fv, lv = fu;
      const sp = 1.45 * (0.85 + 0.3 * f.style.pace) * (1 - 0.45 * f.legDmg) * (f.st < 15 ? 0.7 : 1) * (f.act ? 0.3 : 1) * (f.block ? 0.55 : 1) * (f.stunT > 0 ? 0.25 : 1) * (f.ctrl === "ai" ? s.diff.speed : 1);
      const iu = f.input.fwd * fu + f.input.side * lu, iv = f.input.fwd * fv + f.input.side * lv;
      const il = Math.hypot(iu, iv);
      const nu = il > 1 ? iu / il : iu, nv = il > 1 ? iv / il : iv;
      f.u += nu * sp * dt; f.v += nv * sp * dt;
      if (f.pushT > 0) { f.pushT -= dt; f.u += f.pushDir[0] * 1.5 * dt; f.v += f.pushDir[1] * 1.5 * dt; }
      f.u = clamp(f.u, -LIMIT, LIMIT); f.v = clamp(f.v, -LIMIT, LIMIT);
      f.moving = il > 0.1; if (f.moving) f.gait += dt * 10;
      // stamina
      if (f.block) f.st = Math.max(0, f.st - 2 * dt);
      else if (!f.act) f.st = Math.min(100, f.st + (f.moving ? 4.5 : 7.5) * dt);
      // strike progress
      if (f.act) {
        const slow = f.st < 20 ? 1.2 : 1;
        f.act.t += dt / (f.act.m.dur * slow);
        if (f.act.t < f.act.m.a0 * 0.8) lockTarget(f);
        if (!f.act.resolved && f.act.t >= f.act.m.a0) { f.act.resolved = true; resolve(f, o); if (s.phase !== "fight") return; }
        if (f.act && f.act.t >= 1) { f.act = null; if (f.queue) { const q = f.queue; f.queue = null; startMove(f, q); } }
      }
    }
    // keep bodies apart
    {
      const r = s.red, b = s.blue, du = b.u - r.u, dv = b.v - r.v, L = Math.hypot(du, dv) || 1e-3;
      if (L < MIN_GAP) { const push = (MIN_GAP - L) / 2; r.u -= (du / L) * push; r.v -= (dv / L) * push; b.u += (du / L) * push; b.v += (dv / L) * push; }
      r.face = Math.atan2(b.v - r.v, b.u - r.u); b.face = Math.atan2(r.v - b.v, r.u - b.u);
    }
    // ring analytics
    for (const f of [s.red, s.blue]) {
      const o = other(f), d = Math.hypot(f.u - f.lastU, f.v - f.lastV);
      if (s.t > 0.1) f.stats.dist += d;
      const toward = ((f.u - f.lastU) * (o.u - f.u) + (f.v - f.lastV) * (o.v - f.v)) / (Math.hypot(o.u - f.u, o.v - f.v) || 1);
      if (toward / dt > 0.25) f.stats.press += dt;
      f.lastU = f.u; f.lastV = f.v;
    }
    const redCentre = Math.hypot(s.red.u, s.red.v) < Math.hypot(s.blue.u, s.blue.v);
    (redCentre ? s.red : s.blue).stats.center += dt; (redCentre ? s.red : s.blue).centerRound += dt;
    s.samples += dt;
  }

  /* ---------- render, camera ---------- */
  function render() {
    const s = bout; if (!s) return;
    for (const f of [s.red, s.blue]) actors[f.side].last = apply(actors[f.side], f.u, f.v, f.face, poseOf(f, s.t));
    driveCamera();
  }
  const camAt = (pu, pv, pz, tu, tv, tz, fov = 55) => new Camera({ position: frame.point(pu, pv, pz), heading: frame.heading(pu, pv, tu, tv), tilt: frame.tilt(pu, pv, pz, tu, tv, tz), fov });
  function driveCamera() {
    const s = bout; if (!s || camMode === "free") return;
    const r = s.red, b = s.blue, z = FLOOR;
    const mu = (r.u + b.u) / 2, mv = (r.v + b.v) / 2;
    let au = b.u - r.u, av = b.v - r.v; const L = Math.hypot(au, av) || 1; au /= L; av /= L;
    if (camMode === "broadcast") {
      // side-on: red corner (you) on the left of the screen
      let nu = av, nv = -au;
      camSide = camSide ? [lerp(camSide[0], nu, 0.06), lerp(camSide[1], nv, 0.06)] : [nu, nv];
      const nl = Math.hypot(camSide[0], camSide[1]) || 1; nu = camSide[0] / nl; nv = camSide[1] / nl;
      const dist = 4.6 + L * 0.8;
      const tgt = [mu, mv];
      camSmooth = camSmooth ? [lerp(camSmooth[0], tgt[0], 0.15), lerp(camSmooth[1], tgt[1], 0.15)] : tgt;
      view.camera = camAt(camSmooth[0] + nu * dist, camSmooth[1] + nv * dist, z + 2.3, camSmooth[0], camSmooth[1], z + 1.05, 52);
    } else if (camMode === "behind") {
      view.camera = camAt(r.u - au * 2.3 + av * 0.5, r.v - av * 2.3 - au * 0.5, z + 1.95, b.u, b.v, z + 1.25, 62);
    } else if (camMode === "ringside") {
      view.camera = camAt(mu * 0.4, -RING.half - 2.4, 1.7, mu, mv, z + 1.2, 60);
    } else if (camMode === "overhead") {
      view.camera = new Camera({ position: frame.point(mu, mv, z + 12), heading: frame.heading(0, 0, 0, 1), tilt: 0.5, fov: 55 });
    }
  }

  /* ---------- loop + snapshot ---------- */
  function loop(ts) {
    if (!last) last = ts;
    const real = Math.min(0.1, (ts - last) / 1000); last = ts;
    if (!paused) {
      let d = real * speed;
      while (d > 0) { const h = Math.min(1 / 60, d); step(h); d -= h; }
    }
    render(); emit();
    if (bout) raf = requestAnimationFrame(loop); else raf = 0;
  }
  function snapshot() {
    const s = bout; if (!s) return null;
    const side = (f) => ({
      name: f.f.name, id: f.f.id, country: f.f.country, hp: Math.max(0, f.hp), st: f.st, legDmg: f.legDmg, kd: f.stats.kd, kdTotal: f.kdTotal,
      ...f.stats, acc: f.stats.thrown ? f.stats.landed / f.stats.thrown : 0,
      centerPct: s.samples ? f.stats.center / s.samples : 0.5, pressPct: s.samples ? f.stats.press / s.samples : 0,
      blocking: f.block, act: f.act?.name ?? null, down: !!f.down,
    });
    return {
      bout: s.meta, mode: s.mode, phase: s.phase, round: s.round, rounds: s.rounds, judgement: s.judgement, left: s.left, count: s.count,
      paused, playing: !!raf && !paused, gap: gapOf(), red: side(s.red), blue: side(s.blue), cards: s.cards, result: s.result,
      breakLeft: s.phase === "break" ? s.phaseT : 0,
    };
  }
  function emit() { const snap = snapshot(); for (const cb of listeners) cb(snap); }

  /* ---------- walkout ---------- */
  let walk = null;
  function walkout(fighter, corner, tunnelU) {
    stopLoop(); bout = null; spark.visible = false;
    buildActor(corner, lookOf(fighter));
    setVisible(false); setVisible(true, [corner]);
    const a = actors[corner];
    const path = [[tunnelU + 1, 0, 0.3], [-RING.half - 0.6, 0, 0.3], [-RING.half - 0.6, corner === "red" ? 1.2 : -1.2, 0.3],
      [-RING.half + 0.2, corner === "red" ? 1.2 : -1.2, RING.canvas], [corner === "red" ? -1.2 : 0, corner === "red" ? 1.0 : -0.4, RING.canvas]];
    const segs = []; let total = 0;
    for (let i = 0; i < path.length - 1; i++) { const L = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]); segs.push(L); total += L; }
    walk = { a, path, segs, total, t0: performance.now(), fighter, corner, dur: (total / 1.5) * 1000, st: { side: corner, mode: "walk", gait: 0, celebrate: 0 } };
    const tick = (now) => {
      if (!walk) return;
      const k = Math.min(1, (now - walk.t0) / walk.dur);
      let d = k * walk.total, i = 0;
      while (i < walk.segs.length - 1 && d > walk.segs[i]) { d -= walk.segs[i]; i++; }
      const p = walk.path[i], q = walk.path[i + 1], f = Math.min(1, d / (walk.segs[i] || 1));
      const u = p[0] + (q[0] - p[0]) * f, v = p[1] + (q[1] - p[1]) * f, zz = p[2] + (q[2] - p[2]) * f;
      const face = k < 1 ? Math.atan2(q[1] - p[1], q[0] - p[0]) : 0;
      walk.st.gait = k < 1 ? (now - walk.t0) / 95 : 0;
      walk.st.celebrate = k < 1 ? 0 : Math.min(1, (now - walk.t0 - walk.dur) / 600);
      // zz is the height of the floor under the fighter; apply() is relative to the canvas
      a.last = apply(a, u, v, face, solve(rig(walk.st, now / 1000)), zz - RING.canvas);
      const back = Math.max(3.0, 4.4 - k * 1.2);
      const cu = u + Math.cos(face) * back, cv = v + Math.sin(face) * back * 0.6 + 0.8;
      view.camera = k < 1 ? camAt(cu, cv, zz + 1.9, u, v, zz + 1.35, 58) : camAt(-8.5, 6.5, 4.4, u, v, zz + 1.2, 55);
      for (const cb of listeners) cb({ walkout: true, k, fighter: walk.fighter, corner });
      if (k < 1 || now - walk.t0 - walk.dur < 900) walk.raf = requestAnimationFrame(tick); else walk = null;
    };
    walk.raf = requestAnimationFrame(tick);
  }

  function stopLoop() {
    if (raf) cancelAnimationFrame(raf); raf = 0; last = 0;
    if (walk?.raf) cancelAnimationFrame(walk.raf); walk = null;
  }

  return {
    MOVES, REACH,
    load(meta, red, blue, opts = {}) {
      stopLoop(); spark.visible = false;
      camSide = null; camSmooth = null; paused = false;
      speed = opts.mode === "watch" ? (opts.speed ?? 1) : 1;
      bout = newBout(meta, red, blue, opts);
      setVisible(true);
      render(); emit();
      raf = requestAnimationFrame(loop);
      emitEvent({ type: "intro", red: red.name, blue: blue.name });
    },
    /** Player input. action: a move name, "block", "dodge", "catch", or a direction. */
    input(action, down = true) {
      if (!bout || bout.mode !== "play") return;
      const me = bout.red;
      if (action === "block") { me.block = down && !me.act && !me.down; return; }
      if (action === "dodge") { if (down) startDodge(me, me.input.side ? Math.sign(me.input.side) : 0); return; }
      if (action === "catch") { if (down) startCatch(me); return; }
      if (action === "fwd" || action === "back") { me.input.fwd = down ? (action === "fwd" ? 1 : -1) : (me.input.fwd === (action === "fwd" ? 1 : -1) ? 0 : me.input.fwd); return; }
      if (action === "left" || action === "right") { me.input.side = down ? (action === "left" ? 1 : -1) : (me.input.side === (action === "left" ? 1 : -1) ? 0 : me.input.side); return; }
      if (down && MOVES[action]) startMove(me, action);
    },
    /** Testing aid: run the bout forward (posing each step so aims stay current). */
    fastForward(sec) { if (!bout) return; for (let t = 0; t < sec && bout.phase !== "over"; t += 1 / 60) { step(1 / 60); for (const f of [bout.red, bout.blue]) actors[f.side].last = apply(actors[f.side], f.u, f.v, f.face, poseOf(f, bout.t)); } render(); emit(); },
    pause() { paused = true; emit(); },
    resume() { paused = false; last = 0; emit(); },
    get paused() { return paused; },
    setSpeed(x) { speed = x; },
    setCamera(m) { camMode = m; camSide = null; camSmooth = null; if (bout) driveCamera(); },
    get camera() { return camMode; },
    onUpdate(cb) { listeners.push(cb); },
    onEvent(cb) { eventListeners.push(cb); },
    walkout,
    hide() { stopLoop(); bout = null; setVisible(false); spark.visible = false; emit(); for (const cb of listeners) cb(null); },
    get active() { return !!bout; },
    get mode() { return bout?.mode ?? null; },
    /** Debug: the current bout state (for tests). */
    get state() { return bout; },
  };
}
