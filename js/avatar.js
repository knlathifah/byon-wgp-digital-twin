/**
 * Pixel-art fighter avatars: a full-body sprite in an orthodox fighting
 * stance, facing right, built from each fighter's look in data/fighters.json
 * (skin, hair colour and style, beard) with invented features (face, build,
 * expression) and trunks in the colours of the fighter's country. They stand
 * in for photographs everywhere in the UI and on the 3D Fighter Wall.
 *
 * The figure is drawn with simple shapes on a 48 × 72 pixel grid, sampled
 * once per pixel (no anti-aliasing) and given a dark outline, so it reads as
 * hand-made pixel art. Everything is drawn on a canvas, so the 3D banner
 * texture stays untainted for WebGL.
 */
export const SPRITE_W = 48, SPRITE_H = 72;
const UNIT = SPRITE_W / 40;                    // the figure is laid out on a 40 × 60 grid
const SS = 8;                                   // supersampling for shape edges, then one sample per pixel

const hexRgb = (h) => { const n = parseInt(String(h).replace("#", ""), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
const rgbHex = (c) => "#" + c.map((v) => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, "0")).join("");
const shade = (h, k) => rgbHex(hexRgb(h).map((v) => v * k));
const tint = (h, k) => rgbHex(hexRgb(h).map((v) => v + (255 - v) * k));
const hash = (s) => { let h = 2166136261; for (const c of s) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

/** Expression and small touches per fighter (invented, not a likeness). */
const STYLE = {
  "meven-jourdain": { mouth: "shout" }, "amin-guliyev": { mouth: "shout" }, "ammarul-shafiq": { mouth: "shout" },
  "putra-abdullah": { mouth: "shout" }, "haris-sofyan": { mouth: "grit" }, "umar-al-matin": { mouth: "grit" },
  "aaron-clarke": { eyes: "#3f8fb0" },
};
/** Trunks in the country's colours: main, stripe. */
const TRUNKS = {
  INA: ["#c8102e", "#ffffff"], MAS: ["#0b1d6e", "#ffcc00"], FRA: ["#123a9c", "#ffffff"], IRL: ["#14895a", "#ff8a3d"],
  TUR: ["#d40a17", "#ffffff"], IRI: ["#1f8f3c", "#ffffff"], AZE: ["#0a86b0", "#e4002b"],
};

function paint(x, f, opt) {
  const look = f.look ?? {}, id = f.id ?? "x", h = hash(id), r = (k) => ((h >>> (k * 3)) & 7) / 7;
  const st = { mouth: "set", eyes: "#20140e", ...(STYLE[id] ?? {}) };
  const skin = look.skin ?? "#c08a64", skinD = shade(skin, 0.78), skinDD = shade(skin, 0.62), skinL = tint(skin, 0.16);
  const hair = look.hair ?? "#151110", hairL = tint(hair, 0.25), beard = look.beardColor ?? hair;
  const [tr, trS] = TRUNKS[f.country] ?? ["#333", "#d4a72c"];
  const glove = opt.corner === "red" ? "#c8142c" : opt.corner === "blue" ? "#1b4fd0" : "#1d1d22";
  const gloveL = opt.corner ? tint(glove, 0.28) : "#4a4a52", gloveD = shade(glove, 0.6);
  const bulk = r(1) * 1.2;                    // build
  const fill = (c, ...shapes) => { x.fillStyle = c; x.beginPath(); for (const s of shapes) s(); x.fill(); };
  const poly = (...p) => () => { x.moveTo(p[0], p[1]); for (let i = 2; i < p.length; i += 2) x.lineTo(p[i], p[i + 1]); x.closePath(); };
  const ell = (cx, cy, rx, ry) => () => { x.moveTo(cx + rx, cy); x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2); };
  const rect = (a, b, w, hh) => () => { x.rect(a, b, w, hh); };
  const limb = (c, a, b, w0, w1) => {   // tapered segment a → b
    const dx = b[0] - a[0], dy = b[1] - a[1], L = Math.hypot(dx, dy) || 1, nx = -dy / L, ny = dx / L;
    fill(c, poly(a[0] + nx * w0, a[1] + ny * w0, b[0] + nx * w1, b[1] + ny * w1, b[0] - nx * w1, b[1] - ny * w1, a[0] - nx * w0, a[1] - ny * w0), ell(a[0], a[1], w0, w0), ell(b[0], b[1], w1, w1));
  };

  // ---- rear leg (right), drawn first: it is behind ----
  limb(skinD, [17, 42], [12.5, 49.5], 3.4 + bulk * 0.3, 2.6);
  limb(skinD, [12.5, 49.5], [10.5, 56.5], 2.5, 1.8);
  fill(skinDD, poly(8, 56, 13, 56, 13.5, 58.5, 7, 58.5));
  fill("#e9e4da", rect(9, 54.5, 3.4, 1.4));                               // ankle support
  // ---- rear arm (right): elbow down, glove at the chin ----
  limb(skinD, [16, 19], [17.5, 26.5], 2.4 + bulk * 0.3, 2.1);
  limb(skinD, [17.5, 26.5], [21.6, 21.4], 2.1, 1.9);
  // ---- torso ----
  fill(skin, poly(13.6 - bulk, 17.2, 29.6 + bulk * 0.6, 16.2, 28.6, 24, 27.4, 32.5, 16.4, 32.5, 14.6, 24.5));
  fill(skinD, poly(13.6 - bulk, 17.2, 17, 17, 17.6, 24.5, 16.4, 32.5, 14.6, 24.5));                 // far side in shade
  fill(skinD, rect(21.4, 22, 0.9, 9.6));                                    // abs line
  fill(skinD, rect(19, 25, 6, 0.8), rect(19.4, 28, 5.4, 0.8));
  fill(skinD, poly(18, 21, 22, 22.4, 26, 21, 26, 21.8, 22, 23.2, 18, 21.8)); // pec line
  fill(skinL, poly(24, 17.4, 28.6, 17, 28, 20.4, 25, 20.6));                 // lit shoulder
  // ---- neck, head (head drawn a little large, as in fighting-game sprites) ----
  fill(skinD, rect(19.8, 12.8, 4.6, 4.8));
  x.save(); x.translate(22.8, 13); x.scale(1.18, 1.18); x.translate(-22.8, -13);
  fill(skin, ell(22.6, 9.2, 4.7, 5.4));
  fill(skin, poly(22, 12, 27.2, 10.6, 26.4, 13.6, 23, 14.8));                // jaw toward the front
  fill(skinD, poly(18, 9, 20, 9, 21, 14, 19, 13));                           // far cheek shade
  fill(skinD, ell(19.4, 9.8, 1.4, 1.9));                                     // ear
  fill(skinD, poly(27.2, 9, 28.4, 10.4, 27, 10.8));                          // nose
  // beard
  if (look.beard) fill(beard, poly(19.8, 10.8, 21.4, 13.4, 23.4, 14.8, 26.6, 13.6, 27.2, 11.4, 25.4, 12, 23, 12.2, 21.2, 11));
  // eyes, brows (focused, slanted down toward the nose)
  const ey = 8.4;
  fill("#f4efe6", rect(22.4, ey, 1.8, 1.1), rect(25.4, ey, 1.4, 1.1));
  fill(st.eyes, rect(23.3, ey, 0.9, 1.1), rect(26, ey, 0.8, 1.1));
  fill(hair, poly(21.8, 6.6, 24.6, 7.4, 24.6, 7.9, 21.8, 7.3), poly(25.2, 7.6, 27.4, 6.8, 27.4, 7.5, 25.2, 8.1));
  // mouth
  if (st.mouth === "shout") { fill("#3a0e0e", rect(24, 11.4, 2.6, 1.8)); fill("#f4efe6", rect(24, 11.4, 2.6, 0.6)); }
  else if (st.mouth === "grit") { fill("#f4efe6", rect(24, 11.6, 2.6, 0.9)); fill("#3a0e0e", rect(24, 12.4, 2.6, 0.4)); }
  else fill("#5a2620", rect(24.2, 12, 2.4, 0.7));
  // hair
  const hs = look.hairStyle ?? "short";
  if (hs === "buzz") fill(shade(hair, 1), poly(17.9, 8.6, 18.6, 5, 21, 3.6, 24.6, 3.6, 26.8, 5, 27.4, 6.4, 22, 5.6, 19.6, 6.8, 19.4, 9));
  else if (hs === "curly") {
    fill(hair, poly(17.4, 9.6, 17.6, 5.2, 20, 3, 24.6, 2.8, 27.4, 4.8, 27.6, 6.4, 23, 5.8, 20.2, 7, 19.8, 10.2));
    fill(hair, ell(18.6, 4.8, 1.8, 1.7), ell(21, 3.2, 1.9, 1.7), ell(23.6, 2.6, 1.9, 1.6), ell(26, 3.4, 1.8, 1.6), ell(27.4, 5.2, 1.4, 1.4), ell(17.6, 7.2, 1.4, 1.6));
    fill(hairL, rect(21, 2.4, 1, 0.8), rect(24.2, 2, 1, 0.8), rect(18.4, 4.2, 0.9, 0.8));
  } else if (hs === "swept") {
    fill(hair, poly(17.6, 10, 17.6, 5.4, 19.6, 3.2, 23.4, 2.2, 27.6, 2.6, 29, 4.2, 27.8, 5.8, 24.2, 5.4, 21, 6.4, 19.8, 10.4));
    fill(hairL, poly(21, 3.2, 26.6, 2.8, 27.4, 3.6, 22, 4));
  } else {
    fill(hair, poly(17.6, 9.8, 17.8, 5.2, 20.2, 3.2, 24.6, 3, 27.2, 4.4, 27.6, 6.2, 25.6, 5.6, 22.4, 5.6, 20, 6.8, 19.8, 10));
    fill(hairL, rect(21, 3.6, 3.4, 0.7));
  }
  x.restore();
  // ---- lead leg (left), in front ----
  limb(skin, [25.4, 42], [30.6, 49], 3.6 + bulk * 0.3, 2.7);
  limb(skin, [30.6, 49], [32.4, 56.4], 2.6, 1.9);
  fill(skinL, poly(27, 42, 30.4, 47, 29.2, 47.6, 26, 43.6));                 // lit thigh
  fill(skinD, poly(30.4, 56, 36, 56, 36.6, 58.5, 30, 58.5));
  fill("#f4efe6", rect(30.8, 54.4, 3.4, 1.4));
  // ---- trunks and belt ----
  fill(tr, poly(15.4, 32.4, 28.2, 32.4, 29.6, 38, 28.6, 43.2, 22.6, 43.2, 21.8, 39.6, 20.6, 43.4, 14.4, 43.4, 14.2, 38));
  fill(shade(tr, 0.7), poly(14.2, 38, 15.4, 32.4, 17.4, 32.4, 16.8, 43.4, 14.4, 43.4));
  fill(trS, poly(27.4, 34.4, 28.6, 34.4, 29.4, 42.8, 28.4, 42.8));           // side stripe
  fill("#141416", rect(15.2, 31.6, 13.2, 2.2));                              // waistband
  fill("#d4a72c", rect(20.2, 31.8, 2.6, 1.8)); fill("#8a6a14", rect(20.8, 32.3, 1.4, 0.8));
  // ---- lead arm (left): glove forward at eye level ----
  limb(skin, [28, 18], [32.4, 24.6], 2.5 + bulk * 0.3, 2.2);
  limb(skin, [32.4, 24.6], [33.6, 15.6], 2.2, 2);
  // ---- gloves ----
  const gloveAt = (cx, cy, s) => {
    fill(glove, ell(cx, cy, 3.4 * s, 3.8 * s));
    fill(gloveD, poly(cx - 3.2 * s, cy + 1, cx + 2.8 * s, cy + 2.4 * s, cx + 1.8 * s, cy + 3.6 * s, cx - 2.2 * s, cy + 3 * s));
    fill(gloveL, ell(cx + 0.8 * s, cy - 1.6 * s, 1.6 * s, 1.1 * s));
    fill(trS, rect(cx - 2.4 * s, cy + 3.2 * s, 4.6 * s, 1.4 * s));             // cuff in the country's colour
  };
  gloveAt(22.4, 18.6, 0.92);                                                  // rear hand guards the chin
  gloveAt(34, 14.2, 1);                                                       // lead hand
}

const cache = new Map();
/** The sprite as a 48 × 72 canvas (pixels at 1:1; scale it up with image-rendering: pixelated). */
export function spriteCanvas(f, corner = null) {
  const key = f.id + "|" + corner;
  if (cache.has(key)) return cache.get(key);
  const big = document.createElement("canvas"); big.width = SPRITE_W * SS; big.height = SPRITE_H * SS;
  const bx = big.getContext("2d", { willReadFrequently: true });
  bx.scale(SS * UNIT, SS * UNIT); bx.translate(1, 1.4); bx.scale(0.95, 0.96); paint(bx, f, { corner });   // margin for the hair
  const src = bx.getImageData(0, 0, big.width, big.height).data;
  const out = document.createElement("canvas"); out.width = SPRITE_W; out.height = SPRITE_H;
  const ox = out.getContext("2d"), img = ox.createImageData(SPRITE_W, SPRITE_H), d = img.data;
  for (let y = 0; y < SPRITE_H; y++) for (let x = 0; x < SPRITE_W; x++) {
    const i = ((y * SS + SS / 2) * big.width + (x * SS + SS / 2)) * 4, o = (y * SPRITE_W + x) * 4;
    if (src[i + 3] > 110) { d[o] = src[i]; d[o + 1] = src[i + 1]; d[o + 2] = src[i + 2]; d[o + 3] = 255; }
  }
  // one-pixel dark outline around the figure
  const solid = (x, y) => x >= 0 && y >= 0 && x < SPRITE_W && y < SPRITE_H && d[(y * SPRITE_W + x) * 4 + 3] === 255;
  const edge = [];
  for (let y = 0; y < SPRITE_H; y++) for (let x = 0; x < SPRITE_W; x++)
    if (!solid(x, y) && (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1))) edge.push((y * SPRITE_W + x) * 4);
  for (const o of edge) { d[o] = 18; d[o + 1] = 12; d[o + 2] = 10; d[o + 3] = 255; }
  ox.putImageData(img, 0, 0);
  cache.set(key, out);
  return out;
}
/** PNG data URL of the sprite. */
export const spriteURL = (f, corner = null) => {
  const c = spriteCanvas(f, corner);
  return c._url ?? (c._url = c.toDataURL("image/png"));
};
/** Draw the sprite on a 2D canvas, crisp, into (x, y, w, h). */
export function drawSprite(ctx, f, x, y, w, h, corner = null) {
  ctx.save(); ctx.imageSmoothingEnabled = false; ctx.drawImage(spriteCanvas(f, corner), x, y, w, h); ctx.restore();
}
