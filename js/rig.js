/**
 * Fighter rig: pure pose maths, no ArcGIS imports (so it can be tested in Node).
 *
 * Frames
 *  - ring:  arena (u, v) in metres, z above the canvas.
 *  - local: one fighter's frame. Origin on the canvas under the fighter's
 *           centre, x towards where the fighter faces, y to the fighter's left,
 *           z up. Fighters stand orthodox: left (lead) foot and hand forward.
 *
 * A strike is aimed at a real point on the opponent's body (head, chin,
 * solar plexus, ribs, thigh, calf), taken from the opponent's current pose.
 * The striking surface (glove, elbow, knee, shin or ball of the foot) is driven
 * to that point with two-bone inverse kinematics; whether it actually reaches
 * is decided by the geometry, so range, slips and footwork matter.
 *
 * Technique list follows the UCC Kickstriking rulebook (Holy Book v1.2, 2026)
 * used by BYON Combat: punches incl. spinning backfist, kicks to legs, body and
 * head, push kick, calf kick, knees incl. flying knee, slicing and spinning
 * elbows. Banned techniques (12–6 / downward elbows, oblique kicks, sweeps,
 * throws, pulling the head in a clinch) are not in the move set.
 */
export const DEG = Math.PI / 180;

/* ---------- vectors + quaternions ---------- */
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, s) => [a[0] * s, a[1] * s, a[2] * s];
export const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
export const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
export const len = (a) => Math.hypot(a[0], a[1], a[2]);
export const norm = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
export const lerp = (a, b, t) => a + (b - a) * t;
export const lerp3 = (a, b, t) => [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
export const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
export const smooth = (x) => { x = clamp(x, 0, 1); return x * x * (3 - 2 * x); };
export const qAxis = (x, y, z, a) => { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; };
export const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
export function qRot(q, v) {
  const [qx, qy, qz, qw] = q, [x, y, z] = v;
  let uvx = qy * z - qz * y, uvy = qz * x - qx * z, uvz = qx * y - qy * x;
  let uuvx = qy * uvz - qz * uvy, uuvy = qz * uvx - qx * uvz, uuvz = qx * uvy - qy * uvx;
  const w2 = qw * 2;
  uvx *= w2; uvy *= w2; uvz *= w2; uuvx *= 2; uuvy *= 2; uuvz *= 2;
  return [x + uvx + uuvx, y + uvy + uuvy, z + uvz + uuvz];
}
/** Point-to-segment distance. */
export function segDist(p, a, b) {
  const ab = sub(b, a), t = clamp(dot(sub(p, a), ab) / (dot(ab, ab) || 1), 0, 1);
  return len(sub(p, add(a, mul(ab, t))));
}
/** Two-bone IK: root S, target T, bone lengths a and b, bend toward pole. Returns [joint, end]. */
export function ik(S, T, a, b, pole) {
  const d = sub(T, S); let L = len(d);
  const dir = L > 1e-6 ? mul(d, 1 / L) : [1, 0, 0];
  L = clamp(L, Math.abs(a - b) + 1e-3, a + b - 1e-3);
  const x = (a * a - b * b + L * L) / (2 * L), h = Math.sqrt(Math.max(0, a * a - x * x));
  let p = sub(pole, mul(dir, dot(pole, dir)));
  p = len(p) > 1e-5 ? norm(p) : norm(cross(dir, [0, 0, 1]));
  return [add(S, add(mul(dir, x), mul(p, h))), add(S, mul(dir, L))];
}

/* body proportions (m) */
export const B = { shoulderY: 0.19, shoulderZ: 0.47, hipY: 0.1, upperArm: 0.30, foreArm: 0.37, thigh: 0.45, shin: 0.45, ankle: 0.08, foot: 0.13 };

/* ------------------------------------------------------------------ */
/* move table                                                          */
/* ------------------------------------------------------------------ */
/*
 * kind:   straight | hook | upper | body | elbow | knee | flyknee | teep | round | spinfist | spinelbow | spinkick
 * side:   L (lead / left) or R (rear / right)
 * to:     head | chin | belly | ribs | thigh | calf
 * dur:    seconds; a0..a1 = active window as a fraction of dur (contact at a0)
 * rMin:   closer than this the strike is smothered (centre-to-centre gap, m)
 * dmg, stam, acc: base damage, stamina cost, base accuracy
 * adv:    advanced technique (UCC 9I): scores higher when it lands clean
 */
const M = (o) => ({ a1: o.a0 + 0.16, tol: 0.09, adv: false, ...o });
export const MOVES = {
  jab:      M({ key: "J", group: "punch", row: "Straight", label: "Jab",            kind: "straight", side: "L", to: "head",  dur: 0.30, a0: 0.34, rMin: 0.42, dmg: 4,  stam: 2, acc: 0.64 }),
  cross:    M({ key: "K", group: "punch", row: "Straight", label: "Cross",          kind: "straight", side: "R", to: "head",  dur: 0.40, a0: 0.38, rMin: 0.42, dmg: 8,  stam: 4, acc: 0.56 }),
  hookL:    M({ key: "U", group: "punch", row: "Hook",     label: "Left hook",      kind: "hook",     side: "L", to: "head",  dur: 0.46, a0: 0.42, rMin: 0.36, dmg: 10, stam: 5, acc: 0.5 }),
  hookR:    M({ key: "I", group: "punch", row: "Hook",     label: "Right hook",     kind: "hook",     side: "R", to: "head",  dur: 0.48, a0: 0.43, rMin: 0.36, dmg: 11, stam: 5, acc: 0.48 }),
  upperL:   M({ key: "N", group: "punch", row: "Uppercut", label: "Left uppercut",  kind: "upper",    side: "L", to: "chin",  dur: 0.46, a0: 0.44, rMin: 0.3,  dmg: 10, stam: 5, acc: 0.46 }),
  upperR:   M({ key: "M", group: "punch", row: "Uppercut", label: "Right uppercut", kind: "upper",    side: "R", to: "chin",  dur: 0.50, a0: 0.45, rMin: 0.3,  dmg: 12, stam: 5, acc: 0.45 }),
  bodyL:    M({ key: "H", group: "punch", row: "Body shot", label: "Left body hook", kind: "body",    side: "L", to: "ribs",  dur: 0.46, a0: 0.42, rMin: 0.34, dmg: 8,  stam: 4, acc: 0.58 }),
  bodyR:    M({ key: "L", group: "punch", row: "Body shot", label: "Right body shot", kind: "body",   side: "R", to: "belly", dur: 0.46, a0: 0.42, rMin: 0.34, dmg: 8,  stam: 4, acc: 0.58 }),
  elbowL:   M({ key: "O", group: "close", row: "Slicing elbow", label: "Left elbow", kind: "elbow",   side: "L", to: "head",  dur: 0.42, a0: 0.44, rMin: 0.26, dmg: 11, stam: 5, acc: 0.5, tol: 0.1 }),
  elbowR:   M({ key: "P", group: "close", row: "Slicing elbow", label: "Right elbow", kind: "elbow",  side: "R", to: "head",  dur: 0.44, a0: 0.45, rMin: 0.26, dmg: 12, stam: 5, acc: 0.5, tol: 0.1 }),
  kneeL:    M({ key: ",", group: "close", row: "Knee",     label: "Left knee",      kind: "knee",     side: "L", to: "belly", dur: 0.52, a0: 0.45, rMin: 0.26, dmg: 10, stam: 6, acc: 0.58, tol: 0.1 }),
  kneeR:    M({ key: ".", group: "close", row: "Knee",     label: "Right knee",     kind: "knee",     side: "R", to: "belly", dur: 0.56, a0: 0.46, rMin: 0.26, dmg: 12, stam: 6, acc: 0.58, tol: 0.1 }),
  teep:     M({ key: "C", group: "kick",  row: "Push kick", label: "Push kick",     kind: "teep",     side: "L", to: "belly", dur: 0.55, a0: 0.46, rMin: 0.5,  dmg: 5,  stam: 4, acc: 0.62, tol: 0.1 }),
  lowL:     M({ key: "Q", group: "kick",  row: "Low kick", label: "Left low kick",  kind: "round",    side: "L", to: "thigh", dur: 0.54, a0: 0.48, rMin: 0.5,  dmg: 5,  stam: 4, acc: 0.64 }),
  lowR:     M({ key: "E", group: "kick",  row: "Low kick", label: "Right low kick", kind: "round",    side: "R", to: "thigh", dur: 0.60, a0: 0.48, rMin: 0.5,  dmg: 7,  stam: 5, acc: 0.66 }),
  calfL:    M({ key: "Z", group: "kick",  row: "Calf kick", label: "Left calf kick", kind: "round",   side: "L", to: "calf",  dur: 0.52, a0: 0.48, rMin: 0.5,  dmg: 4,  stam: 4, acc: 0.64 }),
  calfR:    M({ key: "X", group: "kick",  row: "Calf kick", label: "Right calf kick", kind: "round",  side: "R", to: "calf",  dur: 0.56, a0: 0.48, rMin: 0.5,  dmg: 6,  stam: 4, acc: 0.66 }),
  bodykL:   M({ key: "R", group: "kick",  row: "Body kick", label: "Left body kick", kind: "round",   side: "L", to: "ribs",  dur: 0.62, a0: 0.5,  rMin: 0.55, dmg: 9,  stam: 6, acc: 0.54 }),
  bodykR:   M({ key: "T", group: "kick",  row: "Body kick", label: "Right body kick", kind: "round",  side: "R", to: "ribs",  dur: 0.68, a0: 0.5,  rMin: 0.55, dmg: 11, stam: 7, acc: 0.56 }),
  headkL:   M({ key: "F", group: "kick",  row: "Head kick", label: "Left head kick", kind: "round",   side: "L", to: "head",  dur: 0.72, a0: 0.52, rMin: 0.6,  dmg: 14, stam: 8, acc: 0.42, adv: true }),
  headkR:   M({ key: "G", group: "kick",  row: "Head kick", label: "Right head kick", kind: "round",  side: "R", to: "head",  dur: 0.78, a0: 0.52, rMin: 0.6,  dmg: 16, stam: 8, acc: 0.44, adv: true }),
  flyknee:  M({ key: "1", group: "special", row: "Special", label: "Flying knee",   kind: "flyknee",  side: "R", to: "chin",  dur: 0.80, a0: 0.5,  rMin: 0.45, dmg: 15, stam: 10, acc: 0.38, adv: true, tol: 0.12 }),
  spinfist: M({ key: "2", group: "special", row: "Special", label: "Spinning backfist", kind: "spinfist", side: "R", to: "head", dur: 0.70, a0: 0.62, rMin: 0.4, dmg: 11, stam: 7, acc: 0.38, adv: true, tol: 0.1 }),
  spinelbow:M({ key: "3", group: "special", row: "Special", label: "Spinning elbow", kind: "spinelbow", side: "R", to: "head", dur: 0.66, a0: 0.62, rMin: 0.26, dmg: 14, stam: 7, acc: 0.36, adv: true, tol: 0.11 }),
  spinkick: M({ key: "4", group: "special", row: "Special", label: "Spinning head kick", kind: "spinkick", side: "R", to: "head", dur: 0.92, a0: 0.66, rMin: 0.6, dmg: 17, stam: 10, acc: 0.3, adv: true, tol: 0.1 }),
};
export const PUNCH = new Set(["straight", "hook", "upper", "body", "spinfist"]);
export const KICK = new Set(["round", "teep", "spinkick"]);
/** Kicks that can be caught (UCC 7H: one catch, one strike, release). */
export const CATCHABLE = (m) => m.kind === "teep" || (m.kind === "round" && m.to === "ribs");
const SPIN = new Set(["spinfist", "spinelbow", "spinkick"]);

/* ------------------------------------------------------------------ */
/* rig: stance, strikes, reactions → pose parameters                    */
/* ------------------------------------------------------------------ */
const ext = (k, a0, a1) => (k < a0 ? smooth(k / a0) : k < a1 ? 1 : 1 - smooth((k - a1) / (1 - a1)));
const sgn = (s) => (s === "L" ? 1 : -1);

/**
 * Pose parameters for a fighter state. `aimAt(key)` returns the opponent's
 * target point in this fighter's local frame (or null), already locked by
 * the engine for the strike in progress.
 *   gl/gr: stance gloves relative to the hips point P, in the leaning torso frame
 *   fl/fr: stance ankles relative to [0, 0, ankle], in the body frame
 *   hand/foot/elbow/knee: { L|R: { p (local), e (0..1), pole? } } overrides
 */
export function rig(f, time, aimAt = () => null) {
  const bob = 0.014 * Math.sin(time * 6.2 + (f.side === "red" ? 0 : 1.9));
  const r = {
    h: 0.9 + bob, twist: -0.18, pitch: 0.1, roll: 0, spin: 0, adv: 0, lat: 0,
    gl: [0.3, 0.1, 0.6], gr: [0.21, -0.075, 0.62], fl: [0.2, 0.14, 0], fr: [-0.24, -0.13, 0],
    hand: {}, foot: {}, elbow: {}, knee: {}, kick: {},
  };
  if (f.mode === "walk") {
    const s = Math.sin(f.gait);
    r.fl = [0.24 * s, 0.11, Math.max(0, s) * 0.07]; r.fr = [-0.24 * s, -0.11, Math.max(0, -s) * 0.07];
    r.gl = [0.08, 0.2, 0.25 + 0.05 * s]; r.gr = [0.08, -0.2, 0.25 - 0.05 * s];
    r.twist = 0.12 * s; r.pitch = 0.04; r.h = 0.95 + 0.02 * Math.abs(s);
    if (f.celebrate) { const k = smooth(f.celebrate); r.gl = lerp3(r.gl, [0.05, 0.22, 1.05], k); r.gr = lerp3(r.gr, [0.05, -0.22, 1.05], k); }
    return r;
  }
  if (f.block) { r.gl = [0.2, 0.075, 0.71]; r.gr = [0.19, -0.075, 0.71]; r.pitch = 0.18; r.h -= 0.03; }
  if (f.catchT > 0) {
    // reach low to trap an incoming kick against the body
    const k = Math.sin(Math.PI * clamp(1 - f.catchT / 0.45, 0, 1));
    r.gl = lerp3(r.gl, [0.32, 0.16, 0.3], k); r.gr = lerp3(r.gr, [0.3, -0.06, 0.34], k); r.pitch += 0.12 * k;
  }
  if (f.moving) {
    const s = Math.sin(f.gait);
    r.fl[0] += 0.07 * s; r.fr[0] -= 0.07 * s; r.fl[2] += Math.max(0, s) * 0.04; r.fr[2] += Math.max(0, -s) * 0.04;
  }
  if (f.dodge > 0) {
    const k = Math.sin(Math.PI * clamp(1 - f.dodge / 0.42, 0, 1));
    r.roll = -f.dodgeDir * 0.5 * k; r.pitch += 0.3 * k; r.h -= 0.13 * k;
  }
  if (f.hitT > 0) { const k = f.hitT / 0.28; r.pitch -= 0.38 * k; r.twist += 0.25 * k * (f.hitFrom ?? 1); r.h -= 0.02 * k; }
  if (f.act) strike(r, f.act, aimAt);
  if (f.down) {
    const fall = f.down.rise != null ? 1 - smooth(f.down.rise / 0.9) : smooth(f.down.t / 0.55);
    r.pitch = lerp(r.pitch, -1.32, fall); r.h = lerp(r.h, 0.2, fall); r.twist = lerp(r.twist, 0, fall); r.roll = lerp(r.roll, 0, fall);
    r.fl = lerp3(r.fl, [0.58, 0.16, 0], fall); r.fr = lerp3(r.fr, [0.52, -0.18, 0], fall);
    r.gl = lerp3(r.gl, [-0.05, 0.36, 0.25], fall); r.gr = lerp3(r.gr, [-0.05, -0.36, 0.25], fall);
    for (const k of ["hand", "foot", "elbow", "knee", "kick"]) r[k] = {};
  }
  return r;
}

/** Where the striking surface should be, in local coordinates, for move m against target point T. */
export function aimPoint(m, T) {
  const sg = sgn(m.side);
  switch (m.kind) {
    case "straight": return add(T, [-0.11, 0, 0]);
    case "hook": return add(T, [-0.04, sg * 0.1, 0]);
    case "upper": return add(T, [-0.08, sg * 0.02, -0.07]);
    case "body": return add(T, [-0.1, m.to === "ribs" ? sg * 0.03 : 0, 0]);
    case "elbow": case "spinelbow": return add(T, [-0.1, sg * 0.04, 0.01]);
    case "knee": case "flyknee": return add(T, [-0.11, 0, 0]);
    case "teep": return add(T, [-0.13, 0, 0]);
    case "spinfist": return add(T, [-0.06, -0.09, 0]);
    default: return T; // kicks: the shin passes through T
  }
}

function strike(r, act, aimAt) {
  const { m, t: k } = act;
  const sg = sgn(m.side), s = m.side, o = s === "L" ? "R" : "L";
  const spin = SPIN.has(m.kind);
  // spinning techniques extend only in the last part of the turn
  const e = spin ? (k < m.a0 ? smooth((k - 0.55 * m.a0) / (0.45 * m.a0)) : ext(k, m.a0, m.a1)) : ext(k, m.a0, m.a1);
  const T = aimAt(m.to);
  const A = T ? aimPoint(m, T) : null;
  const wind = Math.sin(Math.PI * clamp(k / m.a0, 0, 1)) * (k < m.a0 ? 1 : 0);   // wind-up bump
  const guardO = (z = 0.7) => { r[o === "L" ? "gl" : "gr"] = [0.2, -sg * 0.07, z]; };
  if (spin) r.spin = -2 * Math.PI * smooth(k / (m.a0 + 0.06));

  switch (m.kind) {
    case "straight": {
      r.twist = lerp(r.twist, sg > 0 ? -0.4 : 0.5, e); r.pitch += 0.1 * e; r.adv = (sg > 0 ? 0.14 : 0.08) * e;
      if (A) r.hand[s] = { p: A, e };
      break;
    }
    case "hook": {
      r.twist = lerp(r.twist, -sg * 0.8, e); r.pitch += 0.05 * e; r.adv = 0.05 * e;
      if (A) r.hand[s] = { p: add(A, [-0.12 * Math.sin(Math.PI * e), sg * 0.3 * Math.sin(Math.PI * e), 0.02]), e, pole: [0, sg * 0.2, 1], reach: 0.52 };
      guardO();
      break;
    }
    case "upper": {
      r.h -= 0.09 * wind; r.twist = lerp(r.twist, -sg * 0.45, e); r.pitch -= 0.04 * e; r.adv = 0.05 * e;
      if (A) r.hand[s] = { p: add(A, [-0.06 * Math.sin(Math.PI * e), 0, -0.28 * Math.sin(Math.PI * e)]), e, pole: [-0.2, sg * 0.4, -1], reach: 0.5 };
      guardO();
      break;
    }
    case "body": {
      r.h -= 0.11 * e; r.twist = lerp(r.twist, -sg * 0.65, e); r.pitch += 0.12 * e; r.roll += -sg * 0.12 * e; r.adv = 0.06 * e;
      if (A) r.hand[s] = { p: add(A, [-0.08 * Math.sin(Math.PI * e), sg * 0.22 * Math.sin(Math.PI * e), 0]), e, pole: [0, sg * 0.5, -0.4], reach: 0.5 };
      guardO(0.72);
      break;
    }
    case "elbow": case "spinelbow": {
      if (!spin) { r.twist = lerp(r.twist, -sg * 0.85, e); r.adv = 0.03 * e; }
      r.pitch += 0.08 * e;
      // slicing elbow: comes in on a ~45° line from above and outside, never straight down
      if (A) r.elbow[s] = { p: add(A, [0, sg * 0.18 * (1 - e), 0.16 * (1 - e)]), e };
      guardO(0.74);
      break;
    }
    case "knee": {
      r.adv = 0.06 * e; r.h += 0.05 * e; r.pitch -= 0.2 * e; r.twist = lerp(r.twist, -sg * 0.25, e);
      if (A) r.knee[s] = { p: A, e };
      r.gl = [0.26, 0.09, 0.72]; r.gr = [0.25, -0.09, 0.72];   // hands guard high: no pulling the head (UCC 6F)
      break;
    }
    case "flyknee": {
      const jump = Math.sin(Math.PI * clamp(k / (m.a0 + 0.25), 0, 1));
      r.h += 0.28 * jump; r.adv = 0.4 * smooth(k / m.a0); r.pitch -= 0.15 * e;
      if (A) r.knee[s] = { p: A, e };
      // trailing leg folds back under the body
      r[s === "L" ? "fr" : "fl"] = [-0.28, -sg * 0.12, 0.3 * jump];
      r.gl = [0.2, 0.12, 0.85 * e + 0.6 * (1 - e)]; r.gr = [0.2, -0.12, 0.85 * e + 0.6 * (1 - e)];
      break;
    }
    case "teep": {
      r.pitch -= 0.28 * e; r.adv = 0.05 * e; r.twist = lerp(r.twist, 0.1, e);
      if (A) r.foot[s] = { p: add(A, [-B.foot * e, 0, 0]), e, pole: [0.6, 0, 1] };
      break;
    }
    case "round": {
      const head = m.to === "head", body = m.to === "ribs";
      r.twist = lerp(r.twist, -sg * (head ? 1.25 : body ? 1.1 : 0.9), e);   // hip turns over
      r.roll += sg * (head ? 0.38 : body ? 0.3 : 0.14) * e;                    // lean away from the kicking leg
      r.pitch -= (head ? 0.3 : body ? 0.2 : 0.06) * e;
      r.h += (head ? 0.11 : body ? 0.05 : 0.02) * e;                           // up on the ball of the support foot
      r.adv = 0.04 * e;
      if (T) r.kick[s] = { p: T, e };
      r[s === "L" ? "gl" : "gr"] = [-0.12, sg * 0.36, 0.38];                  // same-side arm swings down for balance
      guardO(0.74);
      break;
    }
    case "spinfist": {
      if (A) r.hand[s] = { p: A, e, pole: [0, -0.4, -1] };
      guardO();
      break;
    }
    case "spinkick": {
      r.pitch -= 0.35 * e; r.roll += sg * 0.4 * e; r.h += 0.1 * e;
      if (T) r.kick[s] = { p: T, e, from: -1 };
      guardO(0.74);
      break;
    }
  }
  // the rear foot follows a forward lunge a little
  if (r.adv) { r.fl = add(r.fl, [r.adv * 0.4, 0, 0]); r.fr = add(r.fr, [r.adv * 0.2, 0, 0]); }
}

/* ------------------------------------------------------------------ */
/* solve: pose parameters → joint positions (local frame)               */
/* ------------------------------------------------------------------ */
export function solve(r) {
  const qBody = qAxis(0, 0, 1, r.spin);
  const qLean = qMul(qBody, qMul(qAxis(0, 1, 0, r.pitch), qAxis(1, 0, 0, r.roll)));
  const qTorso = qMul(qBody, qMul(qAxis(0, 0, 1, r.twist), qMul(qAxis(0, 1, 0, r.pitch), qAxis(1, 0, 0, r.roll))));
  const qHip = qMul(qBody, qAxis(0, 0, 1, r.twist * 0.6));
  const base = [r.adv, r.lat, 0];
  const P = add(base, [0, 0, r.h]);
  const J = { P, base, qBody, qTorso, qHip, spin: r.spin };
  const fwd = qRot(qBody, [1, 0, 0]);
  for (const s of ["L", "R"]) {
    const sg = sgn(s);
    // arm
    const S = add(P, qRot(qTorso, [0, sg * B.shoulderY, B.shoulderZ]));
    let E, W;
    const el = r.elbow[s];
    const Gst = add(P, qRot(qLean, s === "L" ? r.gl : r.gr));
    const poleSt = qRot(qTorso, [-0.35, sg * 0.75, -1]);
    const [Est, Wst] = ik(S, Gst, B.upperArm, B.foreArm, poleSt);
    if (el && el.e > 0) {
      // elbow strike: place the elbow, fold the forearm back across the face
      const d = sub(el.p, S), dl = len(d);
      const Eel = add(S, mul(norm(d), Math.min(dl, B.upperArm)));
      const fold = add(P, qRot(qTorso, [0.2, -sg * 0.06, 0.62]));
      const Wel = add(Eel, mul(norm(sub(fold, Eel)), B.foreArm));
      E = lerp3(Est, Eel, el.e); W = lerp3(Wst, Wel, el.e);
    } else {
      const h = r.hand[s];
      let G = h ? lerp3(Gst, h.p, h.e) : Gst;
      if (h?.reach) { const d = sub(G, S), dl = len(d); if (dl > h.reach) G = add(S, mul(d, h.reach / dl)); }   // hooks stay bent
      const pole = h?.pole ? lerp3(poleSt, qRot(qBody, h.pole), h.e) : poleSt;
      [E, W] = ik(S, G, B.upperArm, B.foreArm, pole);
    }
    // leg
    const Hp = add(P, qRot(qHip, [0, sg * B.hipY, -0.06]));
    const Fst = add(add(base, [0, 0, B.ankle]), qRot(qBody, s === "L" ? r.fl : r.fr));
    const kpSt = qRot(qBody, [1, sg * 0.25, 0.25]);
    const [Kst, Ast] = ik(Hp, Fst, B.thigh, B.shin, kpSt);
    let K, A;
    const kn = r.knee[s], kk = r.kick[s];
    if (kk && kk.e > 0) {
      // roundhouse: at impact the leg is nearly straight and the line from the
      // hip runs through the target, so the lower shin (or instep) lands on it.
      // Before that the leg swings in from the kicking side and from below.
      const d0 = norm(sub(kk.p, Hp)), sw = 1 - kk.e;
      const yaw = (kk.from ?? 1) * sg * 1.35 * sw, c = Math.cos(yaw), sn = Math.sin(yaw);
      let d = [d0[0] * c - d0[1] * sn, d0[0] * sn + d0[1] * c, d0[2] - 0.55 * sw];
      d = norm(d);
      const side = norm(cross(d, [0, 0, 1]));
      const Kk = add(add(Hp, mul(d, B.thigh)), mul(side, -sg * 0.035));          // slight knee bend
      const Ak = add(Kk, mul(norm(sub(add(Hp, mul(d, B.thigh + B.shin)), Kk)), B.shin));
      const w = smooth(Math.min(1, kk.e * 1.6));
      K = lerp3(Kst, Kk, w); A = lerp3(Ast, Ak, w);
      J[s] = null; J["_kick" + s] = true;
    } else if (kn && kn.e > 0) {
      // knee strike: drive the knee to the target, shin hangs down and back
      const d = sub(kn.p, Hp), dl = len(d);
      const Kk = add(Hp, mul(norm(d), Math.min(dl, B.thigh)));
      const Ak = add(Kk, mul(norm(qRot(qBody, [-0.45, 0, -1])), B.shin));
      K = lerp3(Kst, Kk, kn.e); A = lerp3(Ast, Ak, kn.e);
    } else {
      const ft = r.foot[s];
      const F = ft ? lerp3(Fst, ft.p, ft.e) : Fst;
      const kp = ft?.pole ? lerp3(kpSt, qRot(qBody, ft.pole), ft.e) : kpSt;
      [K, A] = ik(Hp, F, B.thigh, B.shin, kp);
    }
    const toeDir = J["_kick" + s] ? norm(sub(A, K)) : norm([fwd[0], fwd[1], 0]);
    J[s] = { S, E, W, H: Hp, K, A, toe: add(A, mul(toeDir, B.foot)) };
  }
  J.head = add(P, qRot(qTorso, [0.012, 0, 0.715]));
  return J;
}

/** Points on a fighter that can be struck (local frame of that fighter). */
export function targetsOf(J) {
  const T = (v) => add(J.P, qRot(J.qTorso, v));
  return {
    head: J.head,
    chin: add(J.head, qRot(J.qTorso, [0.05, 0, -0.085])),
    belly: T([0.13, 0, 0.2]),
    ribsL: T([0.02, 0.16, 0.27]), ribsR: T([0.02, -0.16, 0.27]),
    thighL: lerp3(J.L.H, J.L.K, 0.62), thighR: lerp3(J.R.H, J.R.K, 0.62),
    calfL: lerp3(J.L.K, J.L.A, 0.45), calfR: lerp3(J.R.K, J.R.A, 0.45),
  };
}

/**
 * The target point for move m, choosing the side of the opponent the strike
 * travels to. `tg` holds the opponent's targets already in the attacker's frame.
 */
export function pickTarget(m, tg) {
  const sg = sgn(m.side);
  const onMySide = (a, b) => (a[1] * sg >= b[1] * sg ? a : b);   // the point nearer the striking side
  switch (m.to) {
    case "ribs": return onMySide(tg.ribsL, tg.ribsR);
    case "thigh": return onMySide(tg.thighL, tg.thighR);
    case "calf": return onMySide(tg.calfL, tg.calfR);
    default: return tg[m.to];
  }
}

/** The striking surface of move m in a solved pose, and how far it is from point T. */
export function contact(m, J, T) {
  const L = J[m.side];
  switch (m.kind) {
    case "elbow": case "spinelbow": return { p: L.E, d: len(sub(L.E, aimPoint(m, T))) };
    case "knee": case "flyknee": return { p: L.K, d: len(sub(L.K, aimPoint(m, T))) };
    case "teep": return { p: L.toe, d: len(sub(L.toe, aimPoint(m, T))) };
    case "round": case "spinkick": {
      // lower 70% of the shin; head kicks may also land with the instep
      const a = lerp3(L.K, L.A, 0.3);
      let d = segDist(T, a, L.A);
      if (m.to === "head") d = Math.min(d, segDist(T, L.A, L.toe));
      return { p: d === segDist(T, a, L.A) ? closest(T, a, L.A) : closest(T, L.A, L.toe), d };
    }
    default: return { p: L.W, d: len(sub(L.W, aimPoint(m, T))) };
  }
}
const closest = (p, a, b) => { const ab = sub(b, a), t = clamp(dot(sub(p, a), ab) / (dot(ab, ab) || 1), 0, 1); return add(a, mul(ab, t)); };

/* ------------------------------------------------------------------ */
/* frame helpers                                                       */
/* ------------------------------------------------------------------ */
export const toWorld = (u, v, face, p) => { const c = Math.cos(face), s = Math.sin(face); return [u + c * p[0] - s * p[1], v + s * p[0] + c * p[1], p[2]]; };
export const toLocal = (u, v, face, p) => { const c = Math.cos(face), s = Math.sin(face), x = p[0] - u, y = p[1] - v; return [c * x + s * y, -s * x + c * y, p[2]]; };
