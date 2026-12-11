/**
 * Simplified national flags (3:2) for the Fighter Wall: stripe direction and
 * the main emblems, without the fine detail. Each flag is a list of shapes in
 * a 30 × 20 box, drawn either as SVG (page) or straight onto a canvas (the 3D
 * banner texture, which must stay untainted for WebGL).
 */
const starPts = (cx, cy, r, n = 5, inner = 0.42, rot = -90) => {
  const pts = [];
  for (let i = 0; i < n * 2; i++) {
    const a = ((rot + (i * 180) / n) * Math.PI) / 180, rr = i % 2 ? r * inner : r;
    pts.push([cx + rr * Math.cos(a), cy + rr * Math.sin(a)]);
  }
  return pts;
};
const rect = (x, y, w, h, fill) => ({ t: "rect", x, y, w, h, fill });
const circle = (cx, cy, r, fill) => ({ t: "circle", cx, cy, r, fill });
const poly = (pts, fill) => ({ t: "poly", pts, fill });
const path = (d, fill) => ({ t: "path", d, fill });
const H = (cols) => cols.map((c, i) => rect(0, (20 / cols.length) * i, 30, 20 / cols.length + 0.05, c));
const V = (cols) => cols.map((c, i) => rect((30 / cols.length) * i, 0, 30 / cols.length + 0.05, 20, c));
const crescent = (cx, cy, r, dx, fill, bg) => [circle(cx, cy, r, fill), circle(cx + dx, cy, r * 0.8, bg)];

const FLAGS = {
  INA: () => H(["#ce1126", "#ffffff"]),
  FRA: () => V(["#002395", "#ffffff", "#ed2939"]),
  IRL: () => V(["#169b62", "#ffffff", "#ff883e"]),
  TUR: () => [rect(0, 0, 30, 20, "#e30a17"), ...crescent(11, 10, 5, 1.25, "#fff", "#e30a17"), poly(starPts(17.4, 10, 2.5, 5, 0.4, 0), "#fff")],
  AZE: () => [...H(["#0092bc", "#e4002b", "#00af66"]), ...crescent(14, 10, 3, 0.8, "#fff", "#e4002b"), poly(starPts(17.6, 10, 1.5, 8, 0.5), "#fff")],
  IRI: () => [...H(["#239f40", "#ffffff", "#da0000"]),
    path("M15 7.3c-.6.7-1 1.6-1 2.6 0 1.2.6 2.1 1 2.6.4-.5 1-1.4 1-2.6 0-1-.4-1.9-1-2.6z", "#da0000"),
    path("M13.3 8.2c-.6.5-.9 1.2-.9 2 0 .9.5 1.6 1.2 2l.3-.4c-.5-.3-.8-.9-.8-1.6 0-.6.2-1.2.6-1.6zM16.7 8.2c.6.5.9 1.2.9 2 0 .9-.5 1.6-1.2 2l-.3-.4c.5-.3.8-.9.8-1.6 0-.6-.2-1.2-.6-1.6z", "#da0000")],
  MAS: () => [
    ...Array.from({ length: 14 }, (_, i) => rect(0, (20 / 14) * i, 30, 20 / 14 + 0.05, i % 2 ? "#ffffff" : "#cc0001")),
    rect(0, 0, 15, (20 / 14) * 8, "#010066"), ...crescent(5.6, 5.7, 3.6, 1.1, "#ffcc00", "#010066"), poly(starPts(10.4, 5.7, 2.6, 14, 0.42), "#ffcc00"),
  ],
};
const shapes = (code, colors) => (FLAGS[code] ? FLAGS[code]() : H(colors ?? ["#888"]));
const f2 = (n) => +n.toFixed(2);

/** SVG markup of a country's flag (falls back to plain stripes of its colours). */
export function flagSVG(code, colors) {
  const body = shapes(code, colors).map((s) => {
    if (s.t === "rect") return `<rect x="${f2(s.x)}" y="${f2(s.y)}" width="${f2(s.w)}" height="${f2(s.h)}" fill="${s.fill}"/>`;
    if (s.t === "circle") return `<circle cx="${s.cx}" cy="${s.cy}" r="${s.r}" fill="${s.fill}"/>`;
    if (s.t === "poly") return `<polygon points="${s.pts.map((p) => p.map(f2).join(",")).join(" ")}" fill="${s.fill}"/>`;
    return `<path d="${s.d}" fill="${s.fill}"/>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 30 20" preserveAspectRatio="none">${body}</svg>`;
}

/** Draw a country's flag on a 2D canvas context into the box (x, y, w, h). */
export function drawFlag(ctx, code, colors, x, y, w, h) {
  ctx.save(); ctx.translate(x, y); ctx.scale(w / 30, h / 20);
  ctx.beginPath(); ctx.rect(0, 0, 30, 20); ctx.clip();
  for (const s of shapes(code, colors)) {
    ctx.fillStyle = s.fill;
    if (s.t === "rect") ctx.fillRect(s.x, s.y, s.w, s.h);
    else if (s.t === "circle") { ctx.beginPath(); ctx.arc(s.cx, s.cy, s.r, 0, 2 * Math.PI); ctx.fill(); }
    else if (s.t === "poly") { ctx.beginPath(); s.pts.forEach(([px, py], i) => (i ? ctx.lineTo(px, py) : ctx.moveTo(px, py))); ctx.closePath(); ctx.fill(); }
    else ctx.fill(new Path2D(s.d));
  }
  ctx.restore();
}
