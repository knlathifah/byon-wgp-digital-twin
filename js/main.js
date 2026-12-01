/**
 * BYON World Grand Prix 2026 — Venue Digital Twin (fan-made mockup)
 * ArcGIS Maps SDK for JavaScript 5.2, loaded as ES modules from the CDN.
 * No build step: serve the folder (or publish it with GitHub Pages) and open index.html.
 */
import { SDK, SDK_VERSION, ARENA, FIGHT_NIGHT, CREDIT } from "./config.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n, d = 0) => Number(n).toLocaleString("id-ID", { minimumFractionDigits: d, maximumFractionDigits: d });

function progress(pct, msg) {
  $("#loadfill").style.width = `${pct}%`;
  if (msg) $("#loadmsg").textContent = msg;
}

/* ------------------------------------------------------------------ */
/* 1. SDK + data                                                       */
/* ------------------------------------------------------------------ */
progress(8, `Memuat ArcGIS Maps SDK for JavaScript ${SDK_VERSION}…`);
const load = (p) => import(`${SDK}/${p}.js`).then((m) => m.default);
const [Map, SceneView, Basemap, TileLayer, SceneLayer, SceneFilter, GraphicsLayer, Graphic, Point, Camera,
  DirectLineMeasurementAnalysis, AreaMeasurementAnalysis, LineOfSightAnalysis, ViewshedAnalysis, SliceAnalysis] = await Promise.all([
  "Map", "views/SceneView", "Basemap", "layers/TileLayer", "layers/SceneLayer", "layers/support/SceneFilter",
  "layers/GraphicsLayer", "Graphic", "geometry/Point", "Camera",
  "analysis/DirectLineMeasurementAnalysis", "analysis/AreaMeasurementAnalysis", "analysis/LineOfSightAnalysis",
  "analysis/ViewshedAnalysis", "analysis/SliceAnalysis",
].map(load));
const { makeFrame, inside } = await import("./geo.js");
const reactiveUtils = await import(`${SDK}/core/reactiveUtils.js`);
const { createArena, RING } = await import("./arena.js");
const { createFight } = await import("./fight.js");

progress(22, "Memuat data event dan petarung…");
const [EVENT, ROSTER, CTX] = await Promise.all(["event", "fighters", "context"].map((n) => fetch(`./data/${n}.json`).then((r) => r.json())));
const FIGHTERS = Object.fromEntries(ROSTER.fighters.map((f) => [f.id, f]));
const BOUTS = ROSTER.divisions.flatMap((d) => d.quarterfinals.map((q) => ({ ...q, division: d })));

/* ------------------------------------------------------------------ */
/* 2. Map, layers, view                                                */
/* ------------------------------------------------------------------ */
progress(30, "Menyiapkan scene 3D GBK Senayan…");
const imagery = new TileLayer({ url: "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer", copyright: "Esri, Vantor, Earthstar Geographics" });
const osmBuildings = new SceneLayer({ portalItem: { id: "ca0470dbbddb4db28bad74ed39949e25" }, title: "OpenStreetMap 3D Buildings", popupEnabled: false });
const contextLayer = new GraphicsLayer({ title: "Konteks GBK", elevationInfo: { mode: "relative-to-ground" } });
const accessLayer = new GraphicsLayer({ title: "Akses transit", elevationInfo: { mode: "on-the-ground" }, visible: false });
const arenaLayer = new GraphicsLayer({ title: "Indonesia Arena (model)", elevationInfo: { mode: "absolute-height" } });
const fighterLayer = new GraphicsLayer({ title: "Petarung (simulasi)", elevationInfo: { mode: "absolute-height" } });
const trailLayer = new GraphicsLayer({ title: "Jejak gerak", elevationInfo: { mode: "absolute-height" } });

const timeState = { date: "2026-12-12", minutes: 19 * 60 };
const map = new Map({ basemap: new Basemap({ baseLayers: [imagery] }), ground: "world-elevation", layers: [osmBuildings, accessLayer, contextLayer, arenaLayer, fighterLayer, trailLayer] });

const view = new SceneView({
  container: "viewDiv",
  map,
  qualityProfile: "high",
  camera: { position: { longitude: 106.812, latitude: -6.245, z: 2600 }, heading: 340, tilt: 45 },
  environment: {
    lighting: { type: "sun", date: new Date(FIGHT_NIGHT), directShadowsEnabled: false, cameraTrackingEnabled: false },
    atmosphereEnabled: true, starsEnabled: true,
  },
  popupEnabled: false,
});
window.__view = view;

await view.when();
// Keep the SDK's own controls clear of the rail and dock.
const padUI = () => {
  const narrow = innerWidth <= 760, rail = (innerWidth <= 900 ? 220 : 252) + 32, dock = (innerWidth <= 900 ? 340 : 392) + 32;
  view.ui.padding = narrow ? { top: 8, left: 8, right: 8, bottom: 8 } : { top: 16, left: 16, right: 16, bottom: 16 };
  // shift the optical centre so the subject sits in the visible gap between the panels
  view.padding = narrow ? { top: 60, left: 0, right: 0, bottom: 100 } : { top: 0, left: rail - 16, right: dock - 16, bottom: 60 };
};
padUI(); addEventListener("resize", padUI);
progress(48, "Mengukur elevasi lantai arena…");

// The floor sits on the highest terrain sample inside the footprint, so the
// terrain never pokes through the arena floor.
const samples = [];
for (const [du, dv] of [[0, 0], [40, 0], [-40, 0], [0, 30], [0, -30], [55, 25], [-55, -25], [55, -25], [-55, 25]]) {
  const f0 = makeFrame(ARENA.lon, ARENA.lat, 0, ARENA.rotation);
  const [lon, lat] = f0.lonlat(du, dv);
  samples.push(new Point({ longitude: lon, latitude: lat }));
}
let z0 = 8;
try {
  const zs = await Promise.all(samples.map((p) => map.ground.queryElevation(p).then((r) => r.geometry.z)));
  z0 = Math.max(...zs) + 0.15;
} catch (e) { console.warn("Elevation query failed, using default floor height", e); }
const frame = makeFrame(ARENA.lon, ARENA.lat, z0, ARENA.rotation);

// Hide the OSM extrusion of the arena (and its podium) so the model replaces it.
{
  const pts = CTX.podiumFootprint.concat(CTX.arenaFootprint).map(([lon, lat]) => frame.fromLonLat(lon, lat));
  const us = pts.map((p) => p[0]), vs = pts.map((p) => p[1]);
  const pad = 6, [u0, u1, v0, v1] = [Math.min(...us) - pad, Math.max(...us) + pad, Math.min(...vs) - pad, Math.max(...vs) + pad];
  const ring = [[u0, v0], [u1, v0], [u1, v1], [u0, v1], [u0, v0]].map(([u, v]) => frame.lonlat(u, v));
  osmBuildings.filter = new SceneFilter({ geometries: [{ type: "polygon", rings: [ring], spatialReference: { wkid: 4326 } }], spatialRelationship: "disjoint" });
}

progress(56, "Membangun Indonesia Arena: fasad, atap, 44 section tribun…");
const arena = createArena({ frame, footprintLonLat: CTX.arenaFootprint, layer: arenaLayer, Graphic });
await arena.init();
const arenaLV = await view.whenLayerView(arenaLayer);

/* Indoors the sun is irrelevant: when the camera is inside the arena, or the
   roof is opened up, the scene switches to VirtualLighting (arena lights).
   Turning "Lampu arena" off keeps the real sun, i.e. a dark house at night. */
let lightingVirtual = false;
const sunDate = () => {
  const hh = String(Math.floor(timeState.minutes / 60)).padStart(2, "0"), mm = String(timeState.minutes % 60).padStart(2, "0");
  return new Date(`${timeState.date}T${hh}:${mm}:00+07:00`);
};
function cameraInside() {
  const p = view.camera?.position; if (!p) return false;
  return p.z - z0 < 40 && inside(frame.fromLonLat(p.longitude, p.latitude), arena.footprint);
}
function updateLighting() {
  const v = arena.state.house && (cameraInside() || arena.state.roof !== "solid");
  if (v === lightingVirtual) return;
  lightingVirtual = v;
  view.environment.lighting = v ? { type: "virtual" } : { type: "sun", date: sunDate(), directShadowsEnabled: false, cameraTrackingEnabled: false };
  $("#lightBadge").hidden = !v;
}
{ const set0 = arena.set; arena.set = (patch) => { set0(patch); updateLighting(); }; }
reactiveUtils.watch(() => view.camera, updateLighting);

progress(70, "Menyiapkan petarung dan simulasi…");
const fight = createFight({ frame, layer: fighterLayer, trailLayer, Graphic, view });

/* ------------------------------------------------------------------ */
/* 3. Context: landmarks, transit, access lines                        */
/* ------------------------------------------------------------------ */
const haversine = (a, b) => {
  const R = 6371008.8, r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const arenaLL = [ARENA.lon, ARENA.lat];
const KIND = { MRT: [0, 140, 200], KRL: [230, 90, 30], TJ: [30, 90, 200], Bus: [120, 120, 130] };
function labelSymbol(text, color, size = 11) {
  return {
    type: "point-3d",
    symbolLayers: [
      { type: "icon", resource: { primitive: "circle" }, material: { color }, size: 11, outline: { color: "white", size: 1.5 } },
      { type: "text", text, size, material: { color: "white" }, background: { color: [10, 10, 14, 0.78] }, verticalAlignment: "bottom" },
    ],
    verticalOffset: { screenLength: 46, maxWorldLength: 260, minWorldLength: 18 },
    callout: { type: "line", size: 1, color: [255, 255, 255, 0.85] },
  };
}
for (const t of CTX.transit) {
  t.dist = haversine(arenaLL, [t.lon, t.lat]);
  contextLayer.add(new Graphic({ geometry: new Point({ longitude: t.lon, latitude: t.lat }), symbol: labelSymbol(t.name, KIND[t.kind]), attributes: { kind: "transit" } }));
  accessLayer.add(new Graphic({
    geometry: { type: "polyline", paths: [[arenaLL, [t.lon, t.lat]]], spatialReference: { wkid: 4326 } },
    symbol: { type: "simple-line", color: [...KIND[t.kind], 0.95], width: 3, style: "dash" },
  }));
}
for (const l of CTX.landmarks) {
  l.dist = haversine(arenaLL, [l.lon, l.lat]);
  contextLayer.add(new Graphic({ geometry: new Point({ longitude: l.lon, latitude: l.lat, z: 30 }), symbol: labelSymbol(l.short, [212, 167, 44], 12), attributes: { kind: "landmark" } }));
}
contextLayer.add(new Graphic({ geometry: new Point({ longitude: ARENA.lon, latitude: ARENA.lat, z: 46 }), symbol: labelSymbol("Indonesia Arena", [225, 18, 38], 13) }));

/* ------------------------------------------------------------------ */
/* 4. Time of day + weather                                            */
/* ------------------------------------------------------------------ */
function applyTime() {
  const hh = String(Math.floor(timeState.minutes / 60)).padStart(2, "0"), mm = String(timeState.minutes % 60).padStart(2, "0");
  if (!lightingVirtual) view.environment.lighting.date = sunDate();
  const night = timeState.minutes < 6 * 60 || timeState.minutes >= 18 * 60;
  if (night !== arena.state.night) arena.set({ night });
  const d = new Date(`${timeState.date}T12:00:00+07:00`);
  $("#timeLabel").textContent = `${d.toLocaleDateString("id-ID", { day: "numeric", month: "short", year: "numeric", timeZone: "Asia/Jakarta" })} · ${hh}.${mm} WIB`;
  $("#timeSlider").value = timeState.minutes;
  $("#timeSlider").setAttribute("aria-valuetext", `${hh}.${mm} WIB`);
}
$("#timeSlider").addEventListener("input", (e) => { timeState.minutes = Number(e.target.value); applyTime(); });
$("#btnFightNight").addEventListener("click", () => { timeState.date = "2026-12-12"; timeState.minutes = 19 * 60; applyTime(); });
$("#btnNow").addEventListener("click", () => {
  const now = new Date();
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map((p) => [p.type, p.value]));
  timeState.date = `${parts.year}-${parts.month}-${parts.day}`;
  timeState.minutes = Number(parts.hour) * 60 + Number(parts.minute);
  applyTime();
});

const WMO = (c) => c === 0 ? ["Cerah", "sunny"] : c <= 1 ? ["Cerah berawan", "sunny"] : c === 2 ? ["Berawan sebagian", "cloudy"] : c === 3 ? ["Mendung", "cloudy"]
  : c === 45 || c === 48 ? ["Berkabut", "foggy"] : c <= 57 ? ["Gerimis", "rainy"] : c <= 67 ? ["Hujan", "rainy"] : c <= 82 ? ["Hujan lokal", "rainy"] : ["Badai petir", "rainy"];
const weatherState = { live: null, forecast: null };
function weatherFor(type, cloud = 0.5) {
  if (type === "sunny") return { type: "sunny", cloudCover: Math.min(0.5, cloud) };
  if (type === "cloudy") return { type: "cloudy", cloudCover: Math.max(0.5, cloud) };
  if (type === "rainy") return { type: "rainy", cloudCover: 0.85, precipitation: 0.45 };
  if (type === "foggy") return { type: "foggy", fogStrength: 0.4 };
  return { type: "sunny", cloudCover: 0.2 };
}
function applyWeather() {
  const sel = $("#weatherSel").value;
  try {
    if (sel === "live" && weatherState.live) view.environment.weather = weatherFor(weatherState.live.type, weatherState.live.cloud);
    else if (sel === "forecast" && weatherState.forecast) view.environment.weather = weatherFor(weatherState.forecast.type, 0.6);
    else if (sel !== "live" && sel !== "forecast") view.environment.weather = weatherFor(sel);
  } catch (e) { console.warn("weather not applied", e); }
}
$("#weatherSel").addEventListener("change", applyWeather);
async function loadWeather() {
  const url = "https://api.open-meteo.com/v1/forecast?latitude=-6.2148&longitude=106.8005&current=temperature_2m,relative_humidity_2m,weather_code,cloud_cover,precipitation,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code&timezone=Asia%2FJakarta&forecast_days=16";
  try {
    const r = await fetch(url); if (!r.ok) throw new Error(r.status);
    const w = await r.json();
    const [label, type] = WMO(w.current.weather_code);
    weatherState.live = { label, type, cloud: (w.current.cloud_cover ?? 50) / 100 };
    $("#wxLive").innerHTML = `<b>${esc(fmt(w.current.temperature_2m, 0))}°C</b> ${esc(label)} · RH ${esc(fmt(w.current.relative_humidity_2m))}% · angin ${esc(fmt(w.current.wind_speed_10m))} km/j`;
    const idx = w.hourly.time.indexOf("2026-12-12T19:00");
    if (idx >= 0) {
      const [fl, ft] = WMO(w.hourly.weather_code[idx]);
      weatherState.forecast = { label: fl, type: ft };
      $("#wxFight").innerHTML = `Prakiraan malam laga (12 Des, 19.00): <b>${esc(fmt(w.hourly.temperature_2m[idx]))}°C</b>, ${esc(fl)}, peluang hujan ${esc(fmt(w.hourly.precipitation_probability[idx] ?? 0))}%`;
      $("#weatherSel option[value=forecast]").disabled = false;
    } else {
      $("#wxFight").textContent = "Prakiraan untuk 12 Desember belum masuk jangkauan 16 hari Open-Meteo.";
    }
    applyWeather();
  } catch (e) {
    $("#wxLive").textContent = "Cuaca live tidak tersedia saat ini.";
    console.warn("weather", e);
  }
}

/* ------------------------------------------------------------------ */
/* 5. Views (camera presets)                                           */
/* ------------------------------------------------------------------ */
const camAt = (pu, pv, pz, tu, tv, tz, fov = 55) => new Camera({ position: frame.point(pu, pv, pz), heading: frame.heading(pu, pv, tu, tv), tilt: frame.tilt(pu, pv, pz, tu, tv, tz), fov });
const VIEWS = [
  { id: "gbk", name: "Kawasan GBK Senayan", note: "Indonesia Arena di antara SUGBK, Kemenpora, dan jalur MRT", roof: "solid", context: true,
    cam: () => camAt(520, -980, 560, 90, -180, 0, 55) },
  { id: "exterior", name: "Indonesia Arena", note: "Fasad mengikuti footprint OpenStreetMap", roof: "solid", context: true, cam: () => camAt(285, -320, 165, 0, 0, 14) },
  { id: "cutaway", name: "Potongan (x-ray)", note: "Atap transparan: mangkuk tribun, ring, dan rig", roof: "xray", cam: () => camAt(95, -105, 85, 0, 0, 4) },
  { id: "plan", name: "Denah dari atas", note: "Layout lantai: ring, ringside, lorong walkout", roof: "off", cam: () => new Camera({ position: frame.point(0, 0, 150), heading: frame.heading(0, 0, 0, 1), tilt: 0.5, fov: 55 }) },
  { id: "upper", name: "Tribun atas", note: "Pandangan dari baris tengah section 213", roof: "solid", cam: () => seatCamera(arena.sections.find((s) => s.id === "213")) },
  { id: "ringside", name: "Ringside", note: "Sudut lantai di sisi meja juri", roof: "solid", cam: () => camAt(-9.5, -13, 3.4, 0, 0, 1.6, 60) },
  { id: "broadcast", name: "Kamera broadcast", note: "Platform kamera utama di sisi timur", roof: "solid", cam: () => camAt(25.5, 0, 3.4, 0, 0, 1.8, 40) },
  { id: "walkout", name: "Lorong walkout", note: "Dari mulut terowongan menuju ring", roof: "solid", cam: () => camAt(arena.tunnelU + 1.5, 0, 1.9, 0, 0, 2.2, 60) },
  { id: "transit", name: "Akses transit", note: "MRT, KRL, dan TransJakarta di sekitar GBK", roof: "solid", context: true, access: true,
    cam: () => camAt(400, -2250, 1500, 300, -380, 0, 55) },
];
let currentView = null;
async function goView(id, animate = true) {
  const v = VIEWS.find((x) => x.id === id); if (!v) return;
  fight.setCamera("free"); syncCamButtons();
  currentView = id;
  arena.set({ roof: v.roof });
  $("#roofSel").value = v.roof;
  if (v.access) { accessLayer.visible = true; $("#lyrAccess").checked = true; }
  $$("#views button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.id === id));
  $("#viewNote").textContent = v.note;
  try { await view.goTo(v.cam(), { animate, duration: animate ? 2200 : 0, easing: "in-out-cubic" }); } catch { /* interrupted */ }
}
$("#views").innerHTML = VIEWS.map((v, i) => `<button type="button" data-id="${v.id}" aria-pressed="false"><span class="n">${String(i + 1).padStart(2, "0")}</span>${esc(v.name)}</button>`).join("");
$("#views").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) goView(b.dataset.id); });

/* ------------------------------------------------------------------ */
/* 6. Layers panel                                                     */
/* ------------------------------------------------------------------ */
$("#roofSel").addEventListener("change", (e) => arena.set({ roof: e.target.value }));
$("#lyrFacade").addEventListener("change", (e) => arena.set({ facade: e.target.checked }));
$("#lyrOsm").addEventListener("change", (e) => { osmBuildings.visible = e.target.checked; });
$("#lyrContext").addEventListener("change", (e) => { contextLayer.visible = e.target.checked; });
$("#lyrAccess").addEventListener("change", (e) => { accessLayer.visible = e.target.checked; });
$("#lyrRig").addEventListener("change", (e) => { for (const k of ["rig", "screen"]) arena.graphics[k].visible = e.target.checked; });
$("#lyrHouse").addEventListener("change", (e) => arena.set({ house: e.target.checked }));
$("#lyrRingLights").addEventListener("change", (e) => arena.set({ ringLights: e.target.checked }));
$$("input[name=seatMode]").forEach((r) => r.addEventListener("change", (e) => { if (e.target.checked) { arena.set({ mode: e.target.value }); $("#scoreLegend").hidden = e.target.value !== "sight"; } }));

/* ------------------------------------------------------------------ */
/* 7. Dock tabs                                                        */
/* ------------------------------------------------------------------ */
function openTab(id, { reveal = true } = {}) {
  $$(".tabs [role=tab]").forEach((t) => { const on = t.dataset.tab === id; t.setAttribute("aria-selected", on); t.tabIndex = on ? 0 : -1; });
  $$(".dock .pane").forEach((p) => { p.hidden = p.id !== `pane-${id}`; });
  if (reveal) document.body.classList.add("dock-open");
}
$(".tabs").addEventListener("click", (e) => { const t = e.target.closest("[role=tab]"); if (t) openTab(t.dataset.tab); });
$(".tabs").addEventListener("keydown", (e) => {
  if (!["ArrowRight", "ArrowLeft"].includes(e.key)) return;
  const tabs = $$(".tabs [role=tab]"); const i = tabs.findIndex((t) => t.getAttribute("aria-selected") === "true");
  const n = tabs[(i + (e.key === "ArrowRight" ? 1 : tabs.length - 1)) % tabs.length]; n.focus(); openTab(n.dataset.tab);
});
$("#dockToggle").addEventListener("click", () => document.body.classList.toggle("dock-open"));

/* ---------- Event pane ---------- */
function countdown() {
  const ms = new Date(FIGHT_NIGHT) - new Date();
  if (ms <= 0) { $("#countdown").innerHTML = "<b>Fight night sedang/sudah berlangsung</b>"; return; }
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4);
  $("#countdown").innerHTML = `<span><b>${d}</b> hari</span><span><b>${h}</b> jam</span><span><b>${m}</b> menit</span>`;
}
countdown(); setInterval(countdown, 30000);
$("#evDate").textContent = EVENT.startLabel;
$("#evVenue").textContent = `${EVENT.venue.name} · ${EVENT.venue.complex}`;
$("#evFormat").innerHTML = EVENT.format.map((f) => `<div><dt>${esc(f.k)}</dt><dd>${esc(f.v)}</dd></div>`).join("");
$("#evVenueFacts").innerHTML = [
  ["Kapasitas resmi", `${fmt(EVENT.venue.capacity)} kursi`], ["Diresmikan", EVENT.venue.opened], ["Pengelola", EVENT.venue.operator], ["Catatan", EVENT.venue.notable],
].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("");
$("#evTimeline").innerHTML = EVENT.timeline.map((t) => `<li><time>${esc(t.date)}</time><b>${esc(t.what)}</b><span>${esc(t.note)}</span></li>`).join("");
$("#evPromoter").innerHTML = EVENT.promoterFacts.map((f) => `<li>${esc(f)}</li>`).join("");
$("#sources").innerHTML = EVENT.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join("");

/* ---------- Bracket + fighters ---------- */
const countryChip = (code) => {
  const c = ROSTER.countries[code];
  const stripes = c.colors.map((col, i, a) => `${col} ${(i / a.length) * 100}% ${((i + 1) / a.length) * 100}%`).join(",");
  return `<span class="cc" title="${esc(c.name)}"><i style="background:linear-gradient(90deg,${stripes})"></i>${esc(code)}</span>`;
};
const initials = (n) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
const avatar = (f, size = "") => {
  const c = ROSTER.countries[f.country].colors;
  return `<span class="av ${size}" style="--a:${c[0]};--b:${c[1] ?? c[0]}" aria-hidden="true">${esc(initials(f.name))}</span>`;
};
let bracketDiv = "61";
function renderBracket() {
  const d = ROSTER.divisions.find((x) => x.id === bracketDiv);
  $$("#divSwitch button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.div === bracketDiv));
  const qf = d.quarterfinals.map((q, i) => {
    const r = FIGHTERS[q.red], b = FIGHTERS[q.blue];
    return `<article class="bout" data-bout="${q.id}">
      <header><span>Perempat final ${i + 1}</span><span class="side">Bagan ${q.side}</span></header>
      <button type="button" class="corner red" data-fighter="${r.id}">${avatar(r)}<span class="nm">${esc(r.name)}</span>${countryChip(r.country)}</button>
      <button type="button" class="corner blue" data-fighter="${b.id}">${avatar(b)}<span class="nm">${esc(b.name)}</span>${countryChip(b.country)}</button>
      <footer><button type="button" class="sim" data-sim="${q.id}">Simulasikan di ring 3D</button></footer>
    </article>`;
  }).join("");
  $("#bracket").innerHTML = `
    <div class="round"><h4>Perempat final</h4>${qf}</div>
    <div class="round later"><h4>Semifinal</h4>
      <div class="slot">Pemenang PF1 <i>vs</i> Pemenang PF2</div>
      <div class="slot">Pemenang PF3 <i>vs</i> Pemenang PF4</div>
      <h4>Final · sabuk dunia ${esc(d.short)}</h4>
      <div class="slot final">Juara Bagan A <i>vs</i> Juara Bagan B</div>
      <p class="fine">Semifinal dan final berlangsung di malam yang sama: juara harus menang tiga kali.</p>
    </div>`;
}
$("#divSwitch").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { bracketDiv = b.dataset.div; renderBracket(); } });
$("#bracket").addEventListener("click", (e) => {
  const f = e.target.closest("[data-fighter]"); if (f) { showFighter(f.dataset.fighter); return; }
  const s = e.target.closest("[data-sim]"); if (s) { startSim(s.dataset.sim); }
});
renderBracket();

let rosterDiv = "all";
function renderRoster() {
  $$("#rosterSwitch button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.div === rosterDiv));
  const list = ROSTER.fighters.filter((f) => rosterDiv === "all" || f.division === rosterDiv);
  $("#roster").innerHTML = list.map((f) => `<button type="button" class="fcard" data-fighter="${f.id}">${avatar(f)}<span><b>${esc(f.name)}</b><small>${esc(f.division)} kg · ${esc(ROSTER.countries[f.country].name)}</small><em>${esc(f.tag)}</em></span></button>`).join("");
}
$("#rosterSwitch").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { rosterDiv = b.dataset.div; renderRoster(); } });
$("#roster").addEventListener("click", (e) => { const f = e.target.closest("[data-fighter]"); if (f) showFighter(f.dataset.fighter); });
renderRoster();

function boutOf(fid) { return BOUTS.find((b) => b.red === fid || b.blue === fid); }
function showFighter(id) {
  const f = FIGHTERS[id]; const bout = boutOf(id);
  const corner = bout.red === id ? "red" : "blue";
  const opp = FIGHTERS[corner === "red" ? bout.blue : bout.red];
  openTab("fighters");
  $("#roster").hidden = true; $("#rosterSwitch").hidden = true;
  $("#fighterDetail").hidden = false;
  $("#fighterDetail").innerHTML = `
    <button type="button" class="back" id="fdBack">‹ Semua petarung</button>
    <div class="fd-head ${corner}">${avatar(f, "lg")}<div><h3>${esc(f.name)}</h3>
      ${f.nickname ? `<p class="nick">“${esc(f.nickname)}”</p>` : ""}
      <p>${countryChip(f.country)} ${esc(ROSTER.countries[f.country].name)} · ${esc(f.division)} kg</p></div></div>
    <p class="tag">${esc(f.tag)}</p>
    <ul class="facts">${f.facts.map((x) => `<li>${esc(x)}</li>`).join("")}</ul>
    <div class="vs"><span>Perempat final</span><b>${esc(f.name)}</b> <i>vs</i> <b>${esc(opp.name)}</b> ${countryChip(opp.country)}<small>Sudut ${corner === "red" ? "merah" : "biru"} (penempatan ilustratif)</small></div>
    <div class="row">
      <button type="button" class="btn primary" id="fdWalk">Walkout 3D</button>
      <button type="button" class="btn" id="fdSim">Simulasikan laga</button>
    </div>`;
  $("#fdBack").onclick = () => { $("#fighterDetail").hidden = true; $("#roster").hidden = false; $("#rosterSwitch").hidden = false; };
  $("#fdWalk").onclick = () => { arena.set({ roof: "solid" }); $("#roofSel").value = "solid"; fight.walkout(f, corner, arena.tunnelU); showHud(`${f.name} · walkout`, ""); };
  $("#fdSim").onclick = () => startSim(bout.id);
}

/* ---------- Simulation pane ---------- */
$("#simBout").innerHTML = ROSTER.divisions.map((d) => `<optgroup label="${esc(d.name)}">${d.quarterfinals.map((q, i) =>
  `<option value="${q.id}">PF${i + 1}: ${esc(FIGHTERS[q.red].name)} vs ${esc(FIGHTERS[q.blue].name)}</option>`).join("")}</optgroup>`).join("");
function startSim(boutId) {
  const b = BOUTS.find((x) => x.id === boutId);
  $("#simBout").value = boutId;
  openTab("sim");
  if (losAnalysis) { view.analyses.remove(losAnalysis); losAnalysis = null; $("#seatLos").checked = false; $("#losResult").textContent = ""; }
  arena.set({ roof: "solid" }); $("#roofSel").value = "solid";
  fight.load(b, FIGHTERS[b.red], FIGHTERS[b.blue]);
  fight.setCamera("broadcast"); syncCamButtons();
  fight.play();
}
$("#simBout").addEventListener("change", (e) => startSim(e.target.value));
$("#simPlay").addEventListener("click", () => {
  if (!fight.active) { startSim($("#simBout").value); return; }
  if ($("#simPlay").dataset.state === "playing") fight.pause(); else fight.play();
});
$("#simSpeed").addEventListener("change", (e) => fight.setSpeed(Number(e.target.value)));
$("#simRounds").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b && fight.active) fight.seekRound(Number(b.dataset.r)); });
$("#simCams").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { fight.setCamera(b.dataset.cam); syncCamButtons(); } });
$("#simStop").addEventListener("click", () => { fight.hide(); hideHud(); });
function syncCamButtons() { $$("#simCams button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cam === fight.camera)); }
syncCamButtons();

const pct = (x) => `${fmt(x * 100)}%`;
fight.onUpdate((s) => {
  if (!s) { $("#simPlay").textContent = "Putar"; $("#simPlay").dataset.state = ""; return; }
  if (s.walkout) { if (s.k >= 1) hideHud(4000); return; }
  $("#simPlay").textContent = s.playing ? "Jeda" : s.done ? "Ulang" : "Putar";
  $("#simPlay").dataset.state = s.playing ? "playing" : "";
  const clock = `${Math.floor(s.left / 60)}:${String(Math.floor(s.left % 60)).padStart(2, "0")}`;
  const status = s.done ? "Selesai (simulasi tidak menentukan pemenang)" : s.inBreak ? `Jeda setelah ronde ${s.round}` : `Ronde ${s.round} · ${clock}`;
  $("#simClock").textContent = status;
  const rows = [
    ["Kecepatan", (f) => `${fmt(f.speed, 1)} m/s`], ["Kecepatan puncak", (f) => `${fmt(f.top, 1)} m/s`], ["Jarak tempuh", (f) => `${fmt(f.dist, 0)} m`],
    ["Serangan dilepas", (f) => fmt(f.thrown)], ["Serangan masuk", (f) => fmt(f.landed)], ["Tendangan + lutut", (f) => fmt(f.kicks + f.knees)],
    ["Kontrol tengah ring", (f) => pct(f.center)], ["Waktu menekan maju", (f) => pct(f.press)],
  ];
  $("#simStats").innerHTML = `<thead><tr><th></th><th class="red">${esc(s.red.name)}</th><th class="blue">${esc(s.blue.name)}</th></tr></thead><tbody>${rows.map(([k, fn]) => `<tr><th>${k}</th><td>${fn(s.red)}</td><td>${fn(s.blue)}</td></tr>`).join("")}</tbody>`;
  $("#simGap").textContent = `${fmt(s.gap, 2)} m`;
  showHud(`${s.red.name}  vs  ${s.blue.name}`, `${status} · jarak ${fmt(s.gap, 1)} m`);
});

/* ---------- HUD ---------- */
let hudTimer = 0;
function showHud(title, sub) { clearTimeout(hudTimer); $("#hud").hidden = false; $("#hudTitle").textContent = title; $("#hudSub").textContent = sub; }
function hideHud(delay = 0) { clearTimeout(hudTimer); hudTimer = setTimeout(() => { $("#hud").hidden = true; }, delay); }

/* ------------------------------------------------------------------ */
/* 8. View from a seat                                                 */
/* ------------------------------------------------------------------ */
const ORDER = arena.sections;
let seatIdx = ORDER.findIndex((s) => s.id === "107");
let seatHighlight = null, losAnalysis = null;
$("#seatSel").innerHTML = [["floor", "Ringside (lantai)"], ["lower", "Tribun bawah"], ["upper", "Tribun atas"]].map(([t, n]) =>
  `<optgroup label="${n}">${ORDER.filter((s) => s.tier === t).map((s) => `<option value="${s.id}">${esc(s.name ?? `Section ${s.id}`)}</option>`).join("")}</optgroup>`).join("");

function seatCamera(s) {
  const [u, v, z] = s.eye;
  return camAt(u, v, z, 0, 0, RING.canvas + 0.7, 58);
}
function renderSeat() {
  const s = ORDER[seatIdx];
  $("#seatSel").value = s.id;
  $("#seatStats").innerHTML = [
    ["Zona", s.zone], ["Jarak ke tengah ring", `${fmt(s.dist, 1)} m`], ["Tinggi mata (dari lantai)", `${fmt(s.eye[2], 1)} m`],
    ["Sudut pandang ke kanvas", `${fmt(s.angle, 0)}° ke bawah`], ["Skor pandang", `${s.score} / 100`], ["Estimasi kursi (model)", `± ${fmt(s.seats)}`],
  ].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("");
  $("#seatMeter").style.width = `${s.score}%`;
  seatHighlight?.remove();
  seatHighlight = highlightOn ? arenaLV.highlight(s.graphic) : null;
}
let highlightOn = false;
$("#pane-seat").addEventListener("pointerdown", () => { if (!highlightOn) { highlightOn = true; renderSeat(); } }, { capture: true });
$("#seatPrev").addEventListener("click", () => { seatIdx = (seatIdx - 1 + ORDER.length) % ORDER.length; renderSeat(); });
$("#seatNext").addEventListener("click", () => { seatIdx = (seatIdx + 1) % ORDER.length; renderSeat(); });
$("#seatSel").addEventListener("change", (e) => { seatIdx = ORDER.findIndex((s) => s.id === e.target.value); renderSeat(); });
$("#seatTake").addEventListener("click", async () => {
  fight.setCamera("free"); syncCamButtons();
  arena.set({ roof: "solid" }); $("#roofSel").value = "solid";
  await view.goTo(seatCamera(ORDER[seatIdx]), { duration: 1800 }).catch(() => {});
  if ($("#seatLos").checked) runLos();
});
$("#seatLos").addEventListener("change", (e) => { if (e.target.checked) runLos(); else if (losAnalysis) { view.analyses.remove(losAnalysis); losAnalysis = null; $("#losResult").textContent = ""; } });
async function runLos() {
  const s = ORDER[seatIdx];
  if (losAnalysis) view.analyses.remove(losAnalysis);
  const P = RING.ropes - 0.4, z = RING.canvas + 1.7;
  const pt = (u, v, zz) => { const p = frame.point(u, v, zz); return new Point({ longitude: p.longitude, latitude: p.latitude, z: p.z }); };
  losAnalysis = new LineOfSightAnalysis({
    observer: { position: pt(s.eye[0], s.eye[1], s.eye[2]), elevationInfo: { mode: "absolute-height" } },
    targets: [[0, 0], [-P, P], [P, P], [P, -P], [-P, -P]].map(([u, v]) => ({ position: pt(u, v, z), elevationInfo: { mode: "absolute-height" } })),
  });
  view.analyses.add(losAnalysis);
  $("#losResult").textContent = "Menghitung garis pandang…";
  const mine = losAnalysis;
  const av = await view.whenAnalysisView(mine);
  const ready = () => { const r = av.results?.toArray?.() ?? av.results ?? []; return r.length && r.every((x) => x) ? r : null; };
  await Promise.race([reactiveUtils.whenOnce(() => ready()), new Promise((r) => setTimeout(r, 6000))]);
  if (mine !== losAnalysis) return;
  const res = ready();
  $("#losResult").textContent = res
    ? `${res.filter((r) => r.visible).length} dari ${res.length} titik terlihat (tengah ring + 4 sudut dalam tali, 1,7 m di atas kanvas, setinggi kepala petarung).`
    : "Garis pandang dihitung saat ring berada di layar. Tekan “Duduk di sini” dulu.";
}
renderSeat();

view.on("click", async (e) => {
  if (placing) return;
  const hit = await view.hitTest(e, { include: [arenaLayer] });
  const g = hit.results.find((r) => r.graphic?.attributes?.kind)?.graphic;
  if (!g) return;
  if (g.attributes.kind === "section") { highlightOn = true; seatIdx = ORDER.findIndex((s) => s.id === g.attributes.id); renderSeat(); openTab("seat"); }
  else if (["ring", "canvas"].includes(g.attributes.kind)) openTab("bracket");
});

/* ------------------------------------------------------------------ */
/* 9. Analysis tools                                                   */
/* ------------------------------------------------------------------ */
let placing = null, toolAnalyses = [];
const TOOLS = {
  distance: () => new DirectLineMeasurementAnalysis(),
  area: () => new AreaMeasurementAnalysis(),
  los: () => new LineOfSightAnalysis(),
  viewshed: () => new ViewshedAnalysis(),
  slice: () => new SliceAnalysis(),
};
const TOOL_HINT = {
  distance: "Klik dua titik di scene (mis. kursi dan ring). Hasil: jarak langsung, horizontal, dan vertikal.",
  area: "Klik titik-titik keliling area, klik dua kali untuk selesai.",
  los: "Klik titik pengamat, lalu klik target. Esc untuk selesai. Hijau = terlihat, merah = terhalang.",
  viewshed: "Klik posisi kamera/pengamat, lalu arah pandang. Area hijau terlihat, merah tidak.",
  slice: "Klik permukaan untuk memotong model (mis. atap) dan melihat ke dalam.",
};
$("#tools").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-tool]"); if (!b) return;
  const id = b.dataset.tool;
  placing?.abort();
  if (id === "clear") { for (const a of toolAnalyses) view.analyses.remove(a); toolAnalyses = []; $("#toolHint").textContent = "Semua hasil analisis dihapus."; $("#toolResult").textContent = ""; return; }
  fight.setCamera("free"); syncCamButtons();
  const a = TOOLS[id]();
  view.analyses.add(a); toolAnalyses.push(a);
  $("#toolHint").textContent = TOOL_HINT[id];
  $$("#tools button").forEach((x) => x.setAttribute("aria-pressed", x === b));
  const ctrl = new AbortController(); placing = ctrl;
  try {
    const av = await view.whenAnalysisView(a);
    await av.place({ signal: ctrl.signal });
    if (id === "distance" && av.result) {
      const r = av.result;
      $("#toolResult").textContent = `Langsung ${fmt(r.directDistance?.value ?? 0, 1)} m · horizontal ${fmt(r.horizontalDistance?.value ?? 0, 1)} m · vertikal ${fmt(r.verticalDistance?.value ?? 0, 1)} m`;
    } else if (id === "area" && av.result) {
      $("#toolResult").textContent = `Luas ${fmt(av.result.area?.value ?? 0, 0)} m² · keliling ${fmt(av.result.perimeter?.value ?? 0, 0)} m`;
    }
  } catch { /* aborted */ }
  finally { if (placing === ctrl) placing = null; $$("#tools button").forEach((x) => x.setAttribute("aria-pressed", "false")); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") placing?.abort(); });

// access table
$("#accessTable").innerHTML = `<thead><tr><th>Simpul transit</th><th>Garis lurus</th><th>Jalan kaki*</th></tr></thead><tbody>${CTX.transit
  .slice().sort((a, b) => a.dist - b.dist)
  .map((t) => `<tr><td><span class="dot" style="background:rgb(${KIND[t.kind].join(",")})"></span>${esc(t.name)}</td><td>${fmt(t.dist)} m</td><td>± ${fmt((t.dist * 1.3) / 80)} mnt</td></tr>`).join("")}</tbody>`;
const kem = CTX.landmarks.find((l) => l.short === "Kemenpora");
$$(".kemDist").forEach((el) => { el.textContent = `± ${fmt(Math.round(kem.dist / 10) * 10)} m`; });
$("#seatTotal").textContent = fmt(Math.round(arena.seatTotal / 100) * 100);

/* ------------------------------------------------------------------ */
/* 10. About modal, credits, intro                                     */
/* ------------------------------------------------------------------ */
$$(".credit-name").forEach((el) => { el.textContent = CREDIT.name; });
$$(".sdk-ver").forEach((el) => { el.textContent = SDK_VERSION; });
const about = $("#about");
$("#btnAbout").addEventListener("click", () => about.showModal());
$("#aboutClose").addEventListener("click", () => about.close());
about.addEventListener("click", (e) => { if (e.target === about) about.close(); });

applyTime();
loadWeather();
progress(88, "Menunggu tile citra dan gedung…");
// Wait briefly for the first frame to settle, but never block on it.
await Promise.race([reactiveUtils.whenOnce(() => !view.updating), new Promise((r) => setTimeout(r, 6000))]);
progress(100, "Siap.");
const enter = $("#enter");
enter.disabled = false; enter.focus();
enter.addEventListener("click", async () => {
  $("#intro").classList.add("gone");
  document.body.classList.add("ready");
  openTab("event", { reveal: innerWidth > 760 });
  await goView("exterior");
}, { once: true });
window.__app = { view, arena, fight, frame, goView, openTab, startSim, showFighter };
