/**
 * Local arena frame + a small mesh builder.
 *
 * The arena is modelled in its own metric frame (u, v, z):
 *   u runs along the long axis of Indonesia Arena (roughly east–west),
 *   v along the short axis, z is metres above the arena floor.
 * The frame is rotated a couple of degrees to match the OpenStreetMap footprint,
 * then pinned to the globe with a MeshLocalVertexSpace, so every vertex stays in
 * plain metres and no geodetic maths happens while drawing.
 */
import { SDK } from "./config.js";

const [{ default: Mesh }, { default: MeshLocalVertexSpace }, { default: MeshComponent },
  { default: MeshMaterialMetallicRoughness }, { default: SpatialReference }] = await Promise.all([
  import(`${SDK}/geometry/Mesh.js`),
  import(`${SDK}/geometry/support/MeshLocalVertexSpace.js`),
  import(`${SDK}/geometry/support/MeshComponent.js`),
  import(`${SDK}/geometry/support/MeshMaterialMetallicRoughness.js`),
  import(`${SDK}/geometry/SpatialReference.js`),
]);

export const DEG = Math.PI / 180;

/** Metres per degree of latitude and longitude at a latitude (WGS84 series). */
function metresPerDegree(latDeg) {
  const p = latDeg * DEG;
  return {
    lat: 111132.92 - 559.82 * Math.cos(2 * p) + 1.175 * Math.cos(4 * p),
    lon: 111412.84 * Math.cos(p) - 93.5 * Math.cos(3 * p),
  };
}

export function makeFrame(lon0, lat0, z0, rotDeg) {
  const m = metresPerDegree(lat0);
  const c = Math.cos(rotDeg * DEG), s = Math.sin(rotDeg * DEG);
  const f = {
    lon0, lat0, z0, rotDeg,
    /** arena (u, v) → east/north metres */
    enu: (u, v) => [u * c - v * s, u * s + v * c],
    /** east/north metres → arena (u, v) */
    toArena: (x, y) => [x * c + y * s, -x * s + y * c],
    lonlat(u, v) { const [x, y] = f.enu(u, v); return [lon0 + x / m.lon, lat0 + y / m.lat]; },
    fromLonLat(lon, lat) { return f.toArena((lon - lon0) * m.lon, (lat - lat0) * m.lat); },
    /** Absolute map point for an arena position (z in metres above the floor). */
    point(u, v, z = 0) {
      const [lon, lat] = f.lonlat(u, v);
      return { type: "point", longitude: lon, latitude: lat, z: z0 + z, spatialReference: { wkid: 4326 } };
    },
    /** Compass heading (deg, clockwise from north) of the direction a → b in the arena frame. */
    heading(u0, v0, u1, v1) {
      const [dx, dy] = f.enu(u1 - u0, v1 - v0);
      return (Math.atan2(dx, dy) / DEG + 360) % 360;
    },
    /** Camera tilt (0 = straight down, 90 = horizon) to look from eye to target. */
    tilt(u0, v0, z0e, u1, v1, z1) {
      const d = Math.hypot(u1 - u0, v1 - v0);
      return 90 - Math.atan2(z0e - z1, d) / DEG;
    },
    origin: () => [lon0, lat0, z0],
  };
  return f;
}

/** Linear blend of two RGB(A) colours. */
export const mix = (a, b, t) => a.map((x, i) => Math.round(x + ((b[i] ?? 255) - x) * t));

/** Deterministic pseudo-random generator (mulberry32). */
export function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function hash(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

/**
 * Collects triangles grouped by material key. Vertex colours carry most of the
 * look (seat zones, crowd, sightline scores), so materials stay few: they only
 * decide emissive glow, roughness, transparency and textures.
 */
export class MeshBuilder {
  constructor(frame = null) {
    this.f = frame;
    this.pos = []; this.col = []; this.uv = [];
    this.groups = new Map();
    this.n = 0;
  }
  vert(p, col, uv) {
    const [x, y] = this.f ? this.f.enu(p[0], p[1]) : [p[0], p[1]];
    this.pos.push(x, y, p[2]);
    this.col.push(col[0], col[1], col[2], col[3] ?? 255);
    this.uv.push(uv ? uv[0] : 0, uv ? uv[1] : 0);
    return this.n++;
  }
  faces(key) {
    if (!this.groups.has(key)) this.groups.set(key, []);
    return this.groups.get(key);
  }
  /** Quad a-b-c-d (counter-clockwise seen from the front). */
  quad(key, a, b, c, d, col, uvs) {
    const i = this.vert(a, col, uvs?.[0]), j = this.vert(b, col, uvs?.[1]);
    const k = this.vert(c, col, uvs?.[2]), l = this.vert(d, col, uvs?.[3]);
    this.faces(key).push(i, j, k, i, k, l);
  }
  tri(key, a, b, c, col) {
    const i = this.vert(a, col), j = this.vert(b, col), k = this.vert(c, col);
    this.faces(key).push(i, j, k);
  }
  /** Axis-aligned box in the builder's frame. */
  box(key, u0, u1, v0, v1, z0, z1, col, { bottom = false, sides = true, top = true } = {}) {
    const P = (u, v, z) => [u, v, z];
    if (top) this.quad(key, P(u0, v0, z1), P(u1, v0, z1), P(u1, v1, z1), P(u0, v1, z1), col);
    if (bottom) this.quad(key, P(u0, v1, z0), P(u1, v1, z0), P(u1, v0, z0), P(u0, v0, z0), col);
    if (sides) {
      this.quad(key, P(u0, v0, z0), P(u1, v0, z0), P(u1, v0, z1), P(u0, v0, z1), col);
      this.quad(key, P(u1, v0, z0), P(u1, v1, z0), P(u1, v1, z1), P(u1, v0, z1), col);
      this.quad(key, P(u1, v1, z0), P(u0, v1, z0), P(u0, v1, z1), P(u1, v1, z1), col);
      this.quad(key, P(u0, v1, z0), P(u0, v0, z0), P(u0, v0, z1), P(u0, v1, z1), col);
    }
  }
  /** Ellipsoid centred at (cu, cv, cz). */
  ellipsoid(key, cu, cv, cz, ru, rv, rz, col, seg = 12, rings = 8) {
    const at = (i, j) => {
      const th = (j / rings) * Math.PI, ph = (i / seg) * 2 * Math.PI;
      return [cu + ru * Math.sin(th) * Math.cos(ph), cv + rv * Math.sin(th) * Math.sin(ph), cz + rz * Math.cos(th)];
    };
    for (let j = 0; j < rings; j++)
      for (let i = 0; i < seg; i++) this.quad(key, at(i, j + 1), at(i + 1, j + 1), at(i + 1, j), at(i, j), col);
  }
  /** Vertical cylinder standing on z0. */
  cylinder(key, cu, cv, z0, z1, r, col, seg = 10) {
    for (let i = 0; i < seg; i++) {
      const a0 = (i / seg) * 2 * Math.PI, a1 = ((i + 1) / seg) * 2 * Math.PI;
      const p = (a, z) => [cu + r * Math.cos(a), cv + r * Math.sin(a), z];
      this.quad(key, p(a0, z0), p(a1, z0), p(a1, z1), p(a0, z1), col);
      this.tri(key, [cu, cv, z1], p(a0, z1), p(a1, z1), col);
    }
  }
  get empty() { return this.n === 0; }

  /** Close into a Mesh. materials: { key: MeshMaterial properties } */
  toMesh(origin, materials = {}) {
    const components = [];
    for (const [key, faces] of this.groups) {
      if (!faces.length) continue;
      components.push(new MeshComponent({
        name: key,
        faces: new Uint32Array(faces),
        shading: "flat",
        material: new MeshMaterialMetallicRoughness({
          color: [255, 255, 255, 1], doubleSided: true, metallic: 0, roughness: 0.85,
          ...(materials[key] ?? materials.default ?? {}),
        }),
      }));
    }
    return new Mesh({
      vertexSpace: new MeshLocalVertexSpace({ origin }),
      vertexAttributes: {
        position: new Float64Array(this.pos),
        color: new Uint8Array(this.col),
        uv: new Float32Array(this.uv),
      },
      components,
      spatialReference: SpatialReference.WGS84,
    });
  }
}

/** Point-in-polygon (ray casting) for [[u,v],...] rings. */
export function inside(pt, ring) {
  let c = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > pt[1]) !== (yj > pt[1]) && pt[0] < ((xj - xi) * (pt[1] - yi)) / (yj - yi) + xi) c = !c;
  }
  return c;
}

/** Distance from the origin to a closed ring along direction angle phi. */
export function rayRadius(ring, phi) {
  const dx = Math.cos(phi), dy = Math.sin(phi);
  let best = Infinity;
  for (let i = 0; i < ring.length - 1; i++) {
    const [x1, y1] = ring[i], [x2, y2] = ring[i + 1];
    const ex = x2 - x1, ey = y2 - y1;
    const den = dx * ey - dy * ex;
    if (Math.abs(den) < 1e-9) continue;
    const t = (x1 * ey - y1 * ex) / den;
    const s = (x1 * dy - y1 * dx) / den;
    if (t > 0 && s >= 0 && s <= 1) best = Math.min(best, t);
  }
  return best;
}

export { MeshMaterialMetallicRoughness };
