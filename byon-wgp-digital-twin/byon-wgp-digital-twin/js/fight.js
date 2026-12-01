/**
 * Fight simulation and fighter walkouts.
 *
 * IMPORTANT: this is an illustrative motion model, not tracking data. Two
 * fighters circle a drifting centre of action, close and open distance, and
 * throw strikes at rates shaped by a simple style profile. It is seeded from
 * the two names, so the same bout always replays the same way, and it never
 * decides a winner. In a real venue the positions would come from optical or
 * wearable tracking streamed through ArcGIS Velocity; the readouts and camera
 * logic below would stay the same.
 */
import { SDK } from "./config.js";
import { MeshBuilder, rng, hash, DEG } from "./geo.js";
import { RING } from "./arena.js";

const [{ default: MeshTransform }, { default: Camera }] = await Promise.all([
  import(`${SDK}/geometry/support/MeshTransform.js`),
  import(`${SDK}/Camera.js`),
]);

const SKIN = [176, 124, 92];
const CORNER = { red: [205, 20, 40], blue: [25, 80, 210] };
const ROUND_S = 180, ROUNDS = 3, BREAK_S = 6;
const LIMIT = RING.ropes - 0.35;

/* quaternion helpers for "turn to face" + "swing the leg" */
const qAxis = (x, y, z, a) => { const s = Math.sin(a / 2); return [x * s, y * s, z * s, Math.cos(a / 2)]; };
const qMul = (a, b) => [
  a[3] * b[0] + a[0] * b[3] + a[1] * b[2] - a[2] * b[1],
  a[3] * b[1] - a[0] * b[2] + a[1] * b[3] + a[2] * b[0],
  a[3] * b[2] + a[0] * b[1] - a[1] * b[0] + a[2] * b[3],
  a[3] * b[3] - a[0] * b[0] - a[1] * b[1] - a[2] * b[2],
];
const axisAngle = (q) => {
  const w = Math.min(1, Math.max(-1, q[3])), s = Math.sqrt(1 - w * w);
  return s < 1e-6 ? { axis: [0, 0, 1], angle: 0 } : { axis: [q[0] / s, q[1] / s, q[2] / s], angle: (2 * Math.acos(w)) / DEG };
};

export function createFight({ frame, layer, trailLayer, Graphic, view }) {
  const origin = (() => { const p = frame.point(0, 0, 0); return [p.longitude, p.latitude, p.z]; })();
  const sym = { type: "mesh-3d", symbolLayers: [{ type: "fill" }] };

  function makeActor(corner) {
    const col = CORNER[corner];
    const mat = { default: { roughness: 0.7 }, glow: { emissiveColor: col, emissiveStrength: 0.6, roughness: 0.55 } };
    const body = new MeshBuilder();
    body.box("default", -0.08, 0.08, 0.05, 0.19, 0, 0.9, SKIN);                // support leg
    body.box("default", -0.09, 0.11, 0.04, 0.2, 0, 0.08, [30, 30, 30]);        // shoe
    body.box("glow", -0.14, 0.14, -0.21, 0.21, 0.78, 1.08, col);               // shorts
    body.box("default", -0.12, 0.12, -0.2, 0.2, 1.08, 1.5, SKIN);              // torso
    body.box("default", -0.11, 0.11, -0.25, 0.25, 1.4, 1.52, SKIN);            // shoulders
    body.ellipsoid("default", 0, 0, 1.68, 0.11, 0.1, 0.13, SKIN, 10, 6);       // head
    const leg = new MeshBuilder();                                               // kicking leg, pivot at hip
    leg.box("default", -0.08, 0.08, -0.07, 0.07, -0.9, 0, SKIN);
    leg.box("default", -0.09, 0.13, -0.07, 0.07, -0.9, -0.82, [30, 30, 30]);
    const glove = new MeshBuilder();                                             // glove + forearm, pivot at glove
    glove.ellipsoid("glow", 0, 0, 0, 0.12, 0.1, 0.11, col, 10, 6);
    glove.box("default", -0.34, -0.06, -0.04, 0.04, -0.04, 0.04, SKIN);
    const halo = new MeshBuilder();
    for (let i = 0; i < 32; i++) {
      const a0 = (i / 32) * 2 * Math.PI, a1 = ((i + 1) / 32) * 2 * Math.PI;
      const p = (r, a) => [r * Math.cos(a), r * Math.sin(a), 0.015];
      halo.quad("glow", p(0.42, a0), p(0.52, a0), p(0.52, a1), p(0.42, a1), col);
    }
    const g = (mb) => {
      const mesh = mb.toMesh(origin, mat);
      mesh.transform = new MeshTransform();
      const gr = new Graphic({ geometry: mesh, symbol: sym, attributes: { kind: "fighter", corner } });
      layer.add(gr);
      return gr;
    };
    return { corner, body: g(body), leg: g(leg), gl: g(glove), gr: g(glove), halo: g(halo) };
  }

  const actors = { red: makeActor("red"), blue: makeActor("blue") };
  setVisible(false);

  function setVisible(v) {
    for (const a of Object.values(actors)) for (const k of ["body", "leg", "gl", "gr", "halo"]) a[k].visible = v;
  }

  /** Place one actor: arena (u,v), floor height z, facing angle (arena frame), pose. */
  function pose(a, u, v, z, face, p) {
    const [x, y] = frame.enu(u, v);
    const yaw = face + frame.rotDeg * DEG;               // arena → ENU
    const qYaw = qAxis(0, 0, 1, yaw);
    const fwd = [Math.cos(yaw), Math.sin(yaw)], left = [-Math.sin(yaw), Math.cos(yaw)];
    const bob = p.bob ?? 0;
    const put = (gr, tx, ty, tz, q) => {
      const t = gr.geometry.transform;
      t.translation = [tx, ty, tz];
      const aa = axisAngle(q);
      t.rotationAxis = aa.axis; t.rotationAngle = aa.angle;
    };
    put(a.body, x, y, z + bob, qYaw);
    put(a.halo, x, y, z, qYaw);
    // kicking leg hangs from the right hip
    const hip = [x - left[0] * 0.12, y - left[1] * 0.12, z + 0.9 + bob];
    put(a.leg, hip[0], hip[1], hip[2], qMul(qYaw, qAxis(0, 1, 0, -(p.kick ?? 0) * 85 * DEG)));
    // gloves at guard, extended forward when punching
    const glovePos = (side, ext) => {
      const s = side === "l" ? 1 : -1;
      const reach = 0.32 + ext * 0.5, lat = 0.17 * s * (1 - ext * 0.6), h = 1.45 + bob - ext * 0.05;
      return [x + fwd[0] * reach + left[0] * lat, y + fwd[1] * reach + left[1] * lat, z + h];
    };
    const gl = glovePos("l", p.jab ?? 0), gR = glovePos("r", p.cross ?? 0);
    put(a.gl, gl[0], gl[1], gl[2], qYaw);
    put(a.gr, gR[0], gR[1], gR[2], qYaw);
  }

  /* ------------------------------------------------------------------ */
  /* simulation                                                          */
  /* ------------------------------------------------------------------ */
  let sim = null, raf = 0, last = 0, speed = 10, camMode = "broadcast", listeners = [];
  let trail = { red: [], blue: [] }, trailGraphics = {};

  function newSim(bout, red, blue) {
    const R = rng(hash(red.id + "|" + blue.id));
    const st = (f) => ({ ...f.style });
    const mk = (f, side) => ({
      f, side, style: st(f), u: side === "red" ? -1.4 : 1.4, v: 0, face: side === "red" ? 0 : Math.PI,
      dist: 0, top: 0, spd: 0, thrown: 0, landed: 0, kicks: 0, knees: 0, center: 0, press: 0,
      anim: { jab: 0, cross: 0, kick: 0 }, animT: { jab: 0, cross: 0, kick: 0 }, lastU: 0, lastV: 0,
    });
    return {
      bout, R, t: 0, total: ROUNDS * ROUND_S + (ROUNDS - 1) * BREAK_S, done: false,
      c: { u: 0, v: 0, tu: 0, tv: 0 }, theta: 0, omega: 0.25, gap: 2.4, gapT: 2.4, phaseT: 0,
      red: mk(red, "red"), blue: mk(blue, "blue"), samples: 0, events: [],
    };
  }

  function clock(t) {
    const per = ROUND_S + BREAK_S;
    const r = Math.min(ROUNDS, Math.floor(t / per) + 1);
    const inR = t - (r - 1) * per;
    return { round: r, inBreak: inR > ROUND_S, left: Math.max(0, ROUND_S - inR) };
  }

  function step(dt) {
    const s = sim; if (!s || s.done) return;
    s.t += dt;
    if (s.t >= s.total) { s.done = true; emit(); return; }
    const ck = clock(s.t);
    if (ck.inBreak) {
      // walk back to corners
      for (const f of [s.red, s.blue]) {
        const cu = f.side === "red" ? -2.3 : 2.3, cv = f.side === "red" ? 2.3 : -2.3;
        f.u += (cu - f.u) * Math.min(1, dt * 0.8); f.v += (cv - f.v) * Math.min(1, dt * 0.8);
        f.face = Math.atan2(-f.v, -f.u);
      }
      return;
    }
    const R = s.R;
    // phases: feeling out (wide) vs exchange (close)
    s.phaseT -= dt;
    if (s.phaseT <= 0) {
      const aggr = (s.red.style.aggression + s.blue.style.aggression) / 2;
      const exchange = R() < 0.35 + aggr * 0.3;
      s.gapT = exchange ? 1.0 + R() * 0.35 : 2.0 + R() * 0.9;
      s.phaseT = exchange ? 1.2 + R() * 2.2 : 2 + R() * 4;
      s.omega = (R() - 0.5) * 0.9;
      s.c.tu = (R() - 0.5) * 3.2; s.c.tv = (R() - 0.5) * 3.2;
    }
    s.gap += (s.gapT - s.gap) * Math.min(1, dt * 1.6);
    s.c.u += (s.c.tu - s.c.u) * Math.min(1, dt * 0.35);
    s.c.v += (s.c.tv - s.c.v) * Math.min(1, dt * 0.35);
    s.theta += s.omega * dt;
    const dirU = Math.cos(s.theta), dirV = Math.sin(s.theta);
    const target = {
      red: [s.c.u - dirU * s.gap / 2, s.c.v - dirV * s.gap / 2],
      blue: [s.c.u + dirU * s.gap / 2, s.c.v + dirV * s.gap / 2],
    };
    for (const f of [s.red, s.blue]) {
      const o = f.side === "red" ? s.blue : s.red;
      const [tu, tv] = target[f.side];
      const jit = 0.12 * Math.sin(s.t * (3 + f.style.pace * 2) + (f.side === "red" ? 0 : 1.7));
      const k = Math.min(1, dt * (2.2 + f.style.pace * 1.5));
      f.u += (tu + jit * -dirV - f.u) * k; f.v += (tv + jit * dirU - f.v) * k;
      f.u = Math.max(-LIMIT, Math.min(LIMIT, f.u)); f.v = Math.max(-LIMIT, Math.min(LIMIT, f.v));
      f.face = Math.atan2(o.v - f.v, o.u - f.u);
      const d = Math.hypot(f.u - f.lastU, f.v - f.lastV);
      if (s.t > 0.05) { f.dist += d; f.spd = d / dt; f.top = Math.max(f.top, f.spd); }
      // pressing forward: closing on the opponent
      const toward = ((f.u - f.lastU) * (o.u - f.u) + (f.v - f.lastV) * (o.v - f.v)) / (Math.hypot(o.u - f.u, o.v - f.v) || 1);
      if (toward / dt > 0.25) f.press += dt;
      f.lastU = f.u; f.lastV = f.v;
    }
    // centre-ring control: whoever is nearer the middle
    const dr = Math.hypot(s.red.u, s.red.v), db = Math.hypot(s.blue.u, s.blue.v);
    if (dr < db) s.red.center += dt; else s.blue.center += dt;
    s.samples += dt;

    // strikes
    const gap = Math.hypot(s.red.u - s.blue.u, s.red.v - s.blue.v);
    for (const f of [s.red, s.blue]) {
      for (const k of ["jab", "cross", "kick"]) {
        if (f.animT[k] > 0) { f.animT[k] -= dt; const dur = k === "kick" ? 0.6 : 0.28; const x = 1 - Math.max(0, f.animT[k]) / dur; f.anim[k] = Math.sin(Math.PI * x); }
        else f.anim[k] = 0;
      }
      const busy = f.animT.jab > 0 || f.animT.cross > 0 || f.animT.kick > 0;
      if (busy) continue;
      const rate = gap < 1.5 ? 1.1 + f.style.aggression * 1.6 : gap < 2.1 ? 0.35 + f.style.kicks * 0.6 : 0.05;
      if (R() < rate * dt) {
        let type;
        const kr = R();
        if (gap > 1.25 && kr < f.style.kicks * 0.55) type = "kick";
        else if (gap < 1.05 && kr < 0.12) type = "knee";
        else type = R() < 0.55 ? "jab" : "cross";
        f.thrown++;
        if (type === "kick") { f.kicks++; f.animT.kick = 0.6; }
        else if (type === "knee") { f.knees++; f.animT.kick = 0.45; }
        else f.animT[type] = 0.28;
        const land = R() < (type === "jab" ? 0.42 : type === "cross" ? 0.36 : type === "kick" ? 0.48 : 0.5) * (gap < 1.6 || type === "kick" ? 1 : 0.4);
        if (land) f.landed++;
      }
    }
  }

  function render() {
    const s = sim; if (!s) return;
    const z = RING.canvas;
    for (const f of [s.red, s.blue]) {
      const bob = 0.03 * Math.sin(s.t * 9 + (f.side === "red" ? 0 : 2));
      pose(actors[f.side], f.u, f.v, z, f.face, { bob, jab: f.anim.jab, cross: f.anim.cross, kick: f.anim.kick });
    }
    trailTick();
    driveCamera();
  }

  function trailTick() {
    const s = sim; if (!s || !trailLayer) return;
    if (Math.floor(s.t * 2) === s._lastTrail) return;
    s._lastTrail = Math.floor(s.t * 2);
    for (const side of ["red", "blue"]) {
      const f = s[side];
      const p = frame.point(f.u, f.v, RING.canvas + 0.03);
      trail[side].push([p.longitude, p.latitude, p.z]);
      if (trail[side].length > 240) trail[side].shift();
      const geom = { type: "polyline", paths: [trail[side]], spatialReference: { wkid: 4326 } };
      if (trailGraphics[side]) trailGraphics[side].geometry = geom;
      else {
        trailGraphics[side] = new Graphic({ geometry: geom, symbol: { type: "line-3d", symbolLayers: [{ type: "line", size: 2.5, material: { color: [...CORNER[side], 0.85] } }] } });
        trailLayer.add(trailGraphics[side]);
      }
    }
  }

  function camAt(pu, pv, pz, tu, tv, tz, fov = 55) {
    return new Camera({ position: frame.point(pu, pv, pz), heading: frame.heading(pu, pv, tu, tv), tilt: frame.tilt(pu, pv, pz, tu, tv, tz), fov });
  }

  function driveCamera() {
    const s = sim; if (!s || camMode === "free") return;
    const mu = (s.red.u + s.blue.u) / 2, mv = (s.red.v + s.blue.v) / 2, z = RING.canvas;
    if (camMode === "broadcast") view.camera = camAt(mu * 0.7, mv - 9.5, 4.6, mu, mv, z + 1.0, 50);
    else if (camMode === "ringside") view.camera = camAt(mu * 0.4, -RING.half - 2.4, 1.7, mu, mv, z + 1.2, 62);
    else if (camMode === "overhead") view.camera = new Camera({ position: frame.point(mu, mv, z + 14), heading: frame.heading(0, 0, 0, 1), tilt: 0.5, fov: 55 });
    else if (camMode === "red" || camMode === "blue") {
      const me = s[camMode], o = camMode === "red" ? s.blue : s.red;
      const du = me.u - o.u, dv = me.v - o.v, L = Math.hypot(du, dv) || 1;
      view.camera = camAt(me.u + (du / L) * 2.6, me.v + (dv / L) * 2.6, z + 2.1, o.u, o.v, z + 1.2, 60);
    }
  }

  function loop(ts) {
    if (!last) last = ts;
    const real = Math.min(0.1, (ts - last) / 1000); last = ts;
    let simDt = real * speed;
    while (simDt > 0) { const d = Math.min(1 / 30, simDt); step(d); simDt -= d; }
    render();
    emit();
    if (sim && !sim.done) raf = requestAnimationFrame(loop);
    else raf = 0;
  }

  function snapshot() {
    const s = sim; if (!s) return null;
    const ck = clock(s.t);
    const side = (f) => ({
      name: f.f.name, country: f.f.country, speed: f.spd, top: f.top, dist: f.dist,
      thrown: f.thrown, landed: f.landed, kicks: f.kicks, knees: f.knees,
      center: s.samples ? f.center / s.samples : 0.5, press: s.t ? f.press / s.t : 0,
    });
    return {
      bout: s.bout, t: s.t, done: s.done, ...ck, playing: !!raf,
      gap: Math.hypot(s.red.u - s.blue.u, s.red.v - s.blue.v), red: side(s.red), blue: side(s.blue),
    };
  }
  function emit() { const snap = snapshot(); for (const cb of listeners) cb(snap); }

  function clearTrails() {
    trail = { red: [], blue: [] };
    for (const k of Object.keys(trailGraphics)) trailLayer.remove(trailGraphics[k]);
    trailGraphics = {};
  }

  /* ------------------------------------------------------------------ */
  /* walkout                                                             */
  /* ------------------------------------------------------------------ */
  let walk = null;
  function walkout(fighter, corner, tunnelU) {
    stop();
    setVisible(false);
    for (const k of ["body", "leg", "gl", "gr", "halo"]) actors[corner][k].visible = true;
    const a = actors[corner];
    const path = [[tunnelU + 1, 0, 0.3], [-RING.half - 0.6, 0, 0.3], [-RING.half - 0.6, corner === "red" ? 1.2 : -1.2, 0.3],
      [-RING.half + 0.2, corner === "red" ? 1.2 : -1.2, RING.canvas], [corner === "red" ? -2.4 : 0, corner === "red" ? 2.4 : 0, RING.canvas]];
    const segs = []; let total = 0;
    for (let i = 0; i < path.length - 1; i++) { const L = Math.hypot(path[i + 1][0] - path[i][0], path[i + 1][1] - path[i][1]); segs.push(L); total += L; }
    walk = { a, path, segs, total, t0: performance.now(), fighter, corner, dur: (total / 1.6) * 1000 };
    const tick = (now) => {
      if (!walk) return;
      const k = Math.min(1, (now - walk.t0) / walk.dur);
      let d = k * walk.total, i = 0;
      while (i < walk.segs.length - 1 && d > walk.segs[i]) { d -= walk.segs[i]; i++; }
      const p = walk.path[i], q = walk.path[i + 1], f = Math.min(1, d / (walk.segs[i] || 1));
      const u = p[0] + (q[0] - p[0]) * f, v = p[1] + (q[1] - p[1]) * f, z = p[2] + (q[2] - p[2]) * f;
      const face = k < 1 ? Math.atan2(q[1] - p[1], q[0] - p[0]) : 0;
      const bob = 0.04 * Math.abs(Math.sin(now / 160));
      pose(walk.a, u, v, z, face, { bob });
      // camera: in front of the fighter, looking back at them, then settle wide
      const back = Math.max(3.2, 4.5 - k * 1.2);
      const cu = u + Math.cos(face) * back, cv = v + Math.sin(face) * back * 0.6 + 0.8;
      view.camera = k < 1 ? camAt(cu, cv, z + 2.0, u, v, z + 1.3, 58) : camAt(-9, 7, 4.5, u, v, z + 1.2, 55);
      const ev = { walkout: true, k, fighter: walk.fighter, corner };
      for (const cb of listeners) cb(ev);
      if (k < 1) walk.raf = requestAnimationFrame(tick); else walk = null;
    };
    walk.raf = requestAnimationFrame(tick);
  }

  function stop() {
    if (raf) cancelAnimationFrame(raf); raf = 0; last = 0;
    if (walk?.raf) cancelAnimationFrame(walk.raf); walk = null;
  }

  return {
    load(bout, red, blue) {
      stop(); clearTrails();
      sim = newSim(bout, red, blue);
      setVisible(true);
      render(); emit();
    },
    play() { if (!sim) return; if (sim.done) { const { bout, red, blue } = sim; sim = newSim(bout, red.f, blue.f); clearTrails(); } if (!raf) { last = 0; raf = requestAnimationFrame(loop); } emit(); },
    pause() { if (raf) cancelAnimationFrame(raf); raf = 0; last = 0; emit(); },
    seekRound(r) { if (!sim) return; const tgt = (r - 1) * (ROUND_S + BREAK_S); if (tgt < sim.t) { const { bout, red, blue } = sim; sim = newSim(bout, red.f, blue.f); clearTrails(); } while (sim.t < tgt) step(1 / 30); render(); emit(); },
    setSpeed(x) { speed = x; },
    setCamera(m) { camMode = m; if (sim) driveCamera(); },
    get camera() { return camMode; },
    onUpdate(cb) { listeners.push(cb); },
    walkout,
    stop() { stop(); emit(); },
    hide() { stop(); setVisible(false); clearTrails(); sim = null; emit(); },
    get active() { return !!sim; },
  };
}
