/**
 * BYON World Grand Prix 2026: Venue Digital Twin
 * ArcGIS Maps SDK for JavaScript 5.2, loaded as ES modules from the CDN.
 * No build step: serve the folder (or publish it with GitHub Pages) and open index.html.
 */
import { SDK, SDK_VERSION, ARENA, FIGHT_NIGHT, CREDIT } from "./config.js";

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const fmt = (n, d = 0) => Number(n).toLocaleString("en-US", { minimumFractionDigits: d, maximumFractionDigits: d });

function progress(pct, msg) {
  $("#loadfill").style.width = `${pct}%`;
  if (msg) $("#loadmsg").textContent = msg;
}
$$(".credit-name").forEach((el) => { el.textContent = CREDIT.name; });
const fitCredit = () => document.documentElement.style.setProperty("--credit-w", `${Math.ceil($(".credit").getBoundingClientRect().width)}px`);
fitCredit(); document.fonts.ready.then(fitCredit); addEventListener("resize", fitCredit);
function showLoadError(why) {
  const el = $("#loaderr");
  el.textContent = `Error: the scene could not load${why ? ` (${why})` : ""}. Check your connection and that WebGL2 is available, then reload the page.`;
  el.hidden = false;
  $("#loadmsg").hidden = true;
}
window.addEventListener("unhandledrejection", () => { if (!document.body.classList.contains("ready")) showLoadError(); });
window.addEventListener("error", (e) => { if (!document.body.classList.contains("ready")) showLoadError(e.message); });
if (!document.createElement("canvas").getContext("webgl2")) showLoadError("WebGL2 is not available in this browser");

/* ------------------------------------------------------------------ */
/* 1. SDK + data                                                       */
/* ------------------------------------------------------------------ */
progress(8, `Loading ArcGIS Maps SDK for JavaScript ${SDK_VERSION}…`);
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
const { createArena, RING, WALL, EGRESS, CATS, CAT_ORDER } = await import("./arena.js");
const { flagSVG } = await import("./flags.js");
const { spriteURL } = await import("./avatar.js");
const { createFight, MOVES } = await import("./fight.js");

progress(22, "Loading event and fighter data…");
const [EVENT, ROSTER, CTX] = await Promise.all(["event", "fighters", "context"].map((n) => fetch(`./data/${n}.json${new URL(import.meta.url).search}`).then((r) => r.json())));
const FIGHTERS = Object.fromEntries(ROSTER.fighters.map((f) => [f.id, f]));
const BOUTS = ROSTER.divisions.flatMap((d) => d.quarterfinals.map((q) => ({ ...q, division: d })));
const shortName = (f) => (f.id === "kkcal" ? "Kkcal" : f.name);

/* ------------------------------------------------------------------ */
/* 2. Map, layers, view                                                */
/* ------------------------------------------------------------------ */
progress(30, "Setting up the 3D scene of GBK Senayan…");
const imagery = new TileLayer({ url: "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer", copyright: "Esri, Vantor, Earthstar Geographics" });
const osmBuildings = new SceneLayer({ portalItem: { id: "ca0470dbbddb4db28bad74ed39949e25" }, title: "OpenStreetMap 3D Buildings", popupEnabled: false });
const contextLayer = new GraphicsLayer({ title: "GBK context", elevationInfo: { mode: "relative-to-ground" } });
const accessLayer = new GraphicsLayer({ title: "Transit access", elevationInfo: { mode: "on-the-ground" }, visible: false });
const arenaLayer = new GraphicsLayer({ title: "Indonesia Arena (model)", elevationInfo: { mode: "absolute-height" } });
const fighterLayer = new GraphicsLayer({ title: "Fighters", elevationInfo: { mode: "absolute-height" } });

const timeState = { date: "2026-12-12", minutes: 12 * 60 };
const map = new Map({ basemap: new Basemap({ baseLayers: [imagery] }), ground: "world-elevation", layers: [osmBuildings, accessLayer, contextLayer, arenaLayer, fighterLayer] });

const view = new SceneView({
  container: "viewDiv",
  map,
  qualityProfile: "high",
  camera: { position: { longitude: 106.812, latitude: -6.245, z: 2600 }, heading: 340, tilt: 45 },
  environment: {
    lighting: { type: "sun", date: new Date(FIGHT_NIGHT), directShadowsEnabled: false, cameraTrackingEnabled: false },
    weather: { type: "sunny", cloudCover: 0.2 },
    atmosphereEnabled: true, starsEnabled: true,
  },
  popupEnabled: false,
});
window.__view = view;

await view.when();
// Keep the SDK's own controls clear of the rail and dock.
const padUI = () => {
  const narrow = innerWidth <= 760, dockOpen = document.body.classList.contains("dock-open"), dock = (innerWidth <= 900 ? 340 : 392) + 32;
  view.ui.padding = narrow ? { top: 8, left: 8, right: 8, bottom: 8 } : { top: 16, left: 16, right: dockOpen ? dock : 16, bottom: 16 };
  view.padding = narrow ? { top: 60, left: 0, right: 0, bottom: 100 } : { top: 64, left: 96, right: dockOpen ? dock - 16 : 0, bottom: 60 };
};
padUI(); addEventListener("resize", padUI);
// The layers card moves below the time bar whenever the two would overlap.
const placeLayers = () => {
  const L = $(".layers"), T = $(".timebar");
  L.style.top = "";
  if (innerWidth <= 760) return;
  const t = T.getBoundingClientRect(), l = L.getBoundingClientRect();
  if (t.right + 12 > l.left && t.bottom + 8 > l.top) L.style.top = `${Math.round(t.bottom + 8)}px`;
};
new MutationObserver(() => { padUI(); placeLayers(); }).observe(document.body, { attributes: true, attributeFilter: ["class"] });
new ResizeObserver(placeLayers).observe($(".timebar"));
addEventListener("resize", placeLayers);
// Zoom, pan/rotate and compass live in the time bar. The default controls stay if the widgets fail to load.
try {
  const [Zoom, NavigationToggle, Compass] = await Promise.all(["widgets/Zoom", "widgets/NavigationToggle", "widgets/Compass"].map(load));
  new Zoom({ view, layout: "horizontal", container: $("#navZoom") });
  new NavigationToggle({ view, layout: "horizontal", container: $("#navTog") });
  new Compass({ view, container: $("#navCompass") });
  view.ui.components = [];
} catch (e) { console.warn("Navigation widgets not moved:", e); $(".mapnav").hidden = true; }
progress(48, "Measuring the arena floor elevation…");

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

progress(56, "Building Indonesia Arena: facade, roof, 44 seating sections, Fighter Wall…");
const arena = createArena({ frame, footprintLonLat: CTX.arenaFootprint, layer: arenaLayer, Graphic, roster: ROSTER });
await arena.init();
const arenaLV = await view.whenLayerView(arenaLayer);

/* Indoors the sun is irrelevant: when the camera is inside the arena, or the
   roof is opened up, the scene switches to VirtualLighting (house lights).
   Indoors the weather stays outside too: no rain or fog is drawn. */
let lightingVirtual = false, cameraIndoors = false;
const sunDate = () => {
  const hh = String(Math.floor(timeState.minutes / 60)).padStart(2, "0"), mm = String(timeState.minutes % 60).padStart(2, "0");
  return new Date(`${timeState.date}T${hh}:${mm}:00+07:00`);
};
function cameraInside() {
  const p = view.camera?.position; if (!p) return false;
  return p.z - z0 < 40 && inside(frame.fromLonLat(p.longitude, p.latitude), arena.footprint);
}
function updateLighting() {
  const ins = cameraInside();
  if (ins !== cameraIndoors) { cameraIndoors = ins; applyWeather(); }
  const v = arena.state.house && (ins || arena.state.roof !== "solid");
  if (v !== lightingVirtual) {
    lightingVirtual = v;
    view.environment.lighting = v ? { type: "virtual" } : { type: "sun", date: sunDate(), directShadowsEnabled: false, cameraTrackingEnabled: false };
  }
  contextLayer.visible = !ins && $("#lyrContext").checked;
  const badge = $("#lightBadge");
  badge.hidden = !(v || ins);
  const wet = ["rainy", "foggy"].includes(selectedWeather()?.type);
  badge.textContent = ins ? (wet ? "Indoors · weather stays outside" : "Indoors · house lights") : "House lights";
}
{ const set0 = arena.set; arena.set = (patch) => { set0(patch); updateLighting(); }; }

progress(70, "Rigging the fighters…");
const fight = createFight({ frame, layer: fighterLayer, Graphic, view });

/* ------------------------------------------------------------------ */
/* 3. Context: landmarks, transit, access lines, Fighter Wall           */
/* ------------------------------------------------------------------ */
const haversine = (a, b) => {
  const R = 6371008.8, r = Math.PI / 180;
  const dLat = (b[1] - a[1]) * r, dLon = (b[0] - a[0]) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a[1] * r) * Math.cos(b[1] * r) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};
const arenaLL = [ARENA.lon, ARENA.lat];
const KIND = { MRT: [0, 140, 200], KRL: [230, 90, 30], TJ: [30, 90, 200], Bus: [120, 120, 130] };
// Indonesia Arena is the one red box; every other point keeps its colour in smaller type
function labelSymbol(text, color, size = 9, bg = [10, 10, 14, 0.78]) {
  return {
    type: "point-3d",
    symbolLayers: [
      { type: "icon", resource: { primitive: "circle" }, material: { color }, size: 11, outline: { color: "white", size: 1.5 } },
      { type: "text", text, size, material: { color: "white" }, background: { color: bg }, verticalAlignment: "bottom", font: { family: "sans-serif", weight: "bold" } },
    ],
    verticalOffset: { screenLength: 46, maxWorldLength: 260, minWorldLength: 18 },
    callout: { type: "line", size: 1, color: [255, 255, 255, 0.85] },
  };
}
for (const t of CTX.transit) {
  t.dist = haversine(arenaLL, [t.lon, t.lat]);
  contextLayer.add(new Graphic({ geometry: new Point({ longitude: t.lon, latitude: t.lat }), symbol: labelSymbol(t.name, KIND[t.kind], 9), attributes: { kind: "transit" } }));
  accessLayer.add(new Graphic({
    geometry: { type: "polyline", paths: [[arenaLL, [t.lon, t.lat]]], spatialReference: { wkid: 4326 } },
    symbol: { type: "simple-line", color: [...KIND[t.kind], 0.95], width: 3, style: "dash" },
  }));
}
for (const l of CTX.landmarks) {
  l.dist = haversine(arenaLL, [l.lon, l.lat]);
  contextLayer.add(new Graphic({ geometry: new Point({ longitude: l.lon, latitude: l.lat, z: 30 }), symbol: labelSymbol(l.short, [212, 167, 44], 9), attributes: { kind: "landmark" } }));
}
contextLayer.add(new Graphic({ geometry: new Point({ longitude: ARENA.lon, latitude: ARENA.lat, z: 46 }), symbol: { ...labelSymbol("Indonesia Arena", [225, 18, 38], 14, [227, 24, 45, 0.95]), verticalOffset: { screenLength: 84, maxWorldLength: 420, minWorldLength: 30 } } }));
{
  const [lon, lat] = frame.lonlat((WALL.u0 + WALL.u1) / 2, WALL.v - 1);
  contextLayer.add(new Graphic({ geometry: new Point({ longitude: lon, latitude: lat, z: 4 }), symbol: { ...labelSymbol("Fighter Wall", [212, 167, 44], 9), verticalOffset: { screenLength: 30, maxWorldLength: 60, minWorldLength: 4 } }, attributes: { kind: "fighterWall" } }));
}

/* ------------------------------------------------------------------ */
/* 4. Time of day + weather                                            */
/* ------------------------------------------------------------------ */
function applyTime() {
  const hh = String(Math.floor(timeState.minutes / 60)).padStart(2, "0"), mm = String(timeState.minutes % 60).padStart(2, "0");
  if (!lightingVirtual) view.environment.lighting.date = sunDate();
  const night = timeState.minutes < 6 * 60 || timeState.minutes >= 18 * 60;
  if (night !== arena.state.night) arena.set({ night });
  const d = new Date(`${timeState.date}T12:00:00+07:00`);
  $("#timeLabel").textContent = `${d.toLocaleDateString("en-GB", { day: "numeric", month: "short", timeZone: "Asia/Jakarta" })} · ${hh}:${mm} WIB`;
  $("#timeSlider").value = timeState.minutes;
  $("#timeSlider").setAttribute("aria-valuetext", `${hh}:${mm} WIB`);
}
$("#timeSlider").addEventListener("input", (e) => { timeState.minutes = Number(e.target.value); applyTime(); });
$("#btnFightNight").addEventListener("click", () => { timeState.date = "2026-12-12"; timeState.minutes = 12 * 60; applyTime(); });
$("#btnNow").addEventListener("click", () => {
  const now = new Date();
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Jakarta", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(now).map((p) => [p.type, p.value]));
  timeState.date = `${parts.year}-${parts.month}-${parts.day}`;
  timeState.minutes = Number(parts.hour) * 60 + Number(parts.minute);
  applyTime();
});

const WMO = (c) => c === 0 ? ["Clear", "sunny"] : c <= 1 ? ["Mostly clear", "sunny"] : c === 2 ? ["Partly cloudy", "cloudy"] : c === 3 ? ["Overcast", "cloudy"]
  : c === 45 || c === 48 ? ["Fog", "foggy"] : c <= 57 ? ["Drizzle", "rainy"] : c <= 67 ? ["Rain", "rainy"] : c <= 82 ? ["Rain showers", "rainy"] : ["Thunderstorm", "rainy"];
const weatherState = { live: null, forecast: null };
function weatherFor(type, cloud = 0.5) {
  if (type === "sunny") return { type: "sunny", cloudCover: Math.min(0.5, cloud) };
  if (type === "cloudy") return { type: "cloudy", cloudCover: Math.max(0.5, cloud) };
  if (type === "rainy") return { type: "rainy", cloudCover: 0.85, precipitation: 0.45 };
  if (type === "foggy") return { type: "foggy", fogStrength: 0.4 };
  return { type: "sunny", cloudCover: 0.2 };
}
function selectedWeather() {
  const sel = $("#weatherSel").value;
  if (sel === "live") return weatherState.live ? weatherFor(weatherState.live.type, weatherState.live.cloud) : weatherFor("sunny", 0.2);
  if (sel === "forecast") return weatherState.forecast ? weatherFor(weatherState.forecast.type, 0.6) : weatherFor("sunny", 0.2);
  return weatherFor(sel, sel === "sunny" ? 0.2 : 0.6);
}
function applyWeather() {
  let w = selectedWeather();
  // the roof keeps the weather out: no rain or fog inside the arena
  if (cameraIndoors && (w.type === "rainy" || w.type === "foggy")) w = { type: "cloudy", cloudCover: 0.7 };
  try { view.environment.weather = w; } catch (e) { console.warn("weather not applied", e); }
}
$("#weatherSel").addEventListener("change", () => { applyWeather(); updateLighting(); });
async function loadWeather() {
  const url = "https://api.open-meteo.com/v1/forecast?latitude=-6.2148&longitude=106.8005&current=temperature_2m,relative_humidity_2m,weather_code,cloud_cover,precipitation,wind_speed_10m&hourly=temperature_2m,precipitation_probability,weather_code&timezone=Asia%2FJakarta&forecast_days=16";
  try {
    const r = await fetch(url); if (!r.ok) throw new Error(r.status);
    const w = await r.json();
    const [label, type] = WMO(w.current.weather_code);
    weatherState.live = { label, type, cloud: (w.current.cloud_cover ?? 50) / 100 };
    const idx = w.hourly.time.indexOf("2026-12-12T12:00");
    if (idx >= 0) {
      const [fl, ft] = WMO(w.hourly.weather_code[idx]);
      weatherState.forecast = { label: fl, type: ft };
      $("#weatherSel option[value=forecast]").disabled = false;
    }
    if (["live", "forecast"].includes($("#weatherSel").value)) applyWeather();
  } catch (e) {
    console.warn("Live weather unavailable", e);
    console.warn("weather", e);
  }
}

/* ------------------------------------------------------------------ */
/* 5. Views (camera presets)                                           */
/* ------------------------------------------------------------------ */
/* Inside the arena the camera sits a metre above the floor, which can be below the
   rendered terrain surface: let it go there only for indoor views. */
function indoorCamera(on) { try { map.ground.navigationConstraint = { type: on ? "none" : "stay-above" }; } catch (e) { console.warn(e); } }
const camAt = (pu, pv, pz, tu, tv, tz, fov = 55) => new Camera({ position: frame.point(pu, pv, pz), heading: frame.heading(pu, pv, tu, tv), tilt: frame.tilt(pu, pv, pz, tu, tv, tz), fov });
const VIEWS = [
  { id: "gbk", name: "GBK Senayan", note: "Indonesia Arena beside the main stadium and the MRT line", roof: "solid", cam: () => camAt(520, -980, 560, 90, -180, 0, 55) },
  { id: "exterior", name: "Indonesia Arena", note: "Facade follows the OpenStreetMap footprint", roof: "solid", cam: () => camAt(285, -320, 165, 0, 0, 14) },
  { id: "wall", name: "Fighter Wall", note: "", roof: "solid", cam: () => camAt(0, WALL.v - 23, 3.0, 0, WALL.v, 1.6, 58) },
  { id: "cutaway", name: "Cutaway (x-ray)", note: "Transparent roof: seating bowl, ring and rig", roof: "xray", cam: () => camAt(95, -105, 85, 0, 0, 4) },
  { id: "plan", name: "Plan view", note: "Floor layout: ring, ringside, walkout runway", roof: "off", cam: () => new Camera({ position: frame.point(0, 0, 150), heading: frame.heading(0, 0, 0, 1), tilt: 0.5, fov: 55 }) },
  { id: "upper", indoor: true, name: "Upper bowl", note: "View from CAT 5, section 213 (upper tier)", roof: "solid", cam: () => seatCamera(arena.sections.find((s) => s.id === "213")) },
  { id: "ringside", indoor: true, name: "Ringside", note: "Floor level beside the judges' table", roof: "solid", cam: () => camAt(-9.5, -13, 3.4, 0, 0, 1.6, 60) },
  { id: "broadcast", indoor: true, name: "Broadcast camera", note: "Main camera platform on the east side", roof: "solid", cam: () => camAt(25.5, 0, 3.4, 0, 0, 1.8, 40) },
  { id: "walkout", indoor: true, name: "Walkout tunnel", note: "From the tunnel mouth to the ring", roof: "solid", cam: () => camAt(arena.tunnelU + 1.5, 0, 1.9, 0, 0, 2.2, 60) },
  { id: "transit", name: "Transit access", note: "MRT, KRL commuter rail and TransJakarta around GBK", roof: "solid", access: true, cam: () => camAt(400, -2250, 1500, 300, -380, 0, 55) },
];
async function goView(id, animate = true) {
  const v = VIEWS.find((x) => x.id === id); if (!v) return;
  fight.setCamera("free"); syncCamButtons();
  indoorCamera(!!v.indoor);
  arena.set({ roof: v.roof });
  $("#roofSel").value = v.roof;
  if (v.access) { accessLayer.visible = true; $("#lyrAccess").checked = true; }
  $$("#views button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.id === id));
  $("#viewCur").textContent = v.name; setViewMenu(false);
  try { await view.goTo(v.cam(), { animate, duration: animate ? 2200 : 0, easing: "in-out-cubic" }); } catch { /* interrupted */ }
}
$("#views").innerHTML = VIEWS.map((v, i) => `<button type="button" data-id="${v.id}" aria-pressed="false"><span class="n">${String(i + 1).padStart(2, "0")}</span>${esc(v.name)}</button>`).join("");
$("#views").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) goView(b.dataset.id); });
function setViewMenu(open) { $(".viewbar").classList.toggle("open", open); $("#viewToggle").setAttribute("aria-expanded", String(open)); }
$("#viewToggle").addEventListener("click", () => setViewMenu(!$(".viewbar").classList.contains("open")));
addEventListener("keydown", (e) => { if (e.key === "Escape" && $(".viewbar").classList.contains("open")) { setViewMenu(false); $("#viewToggle").focus(); } });
addEventListener("pointerdown", (e) => { if (!e.target.closest(".viewbar")) setViewMenu(false); });

/* ------------------------------------------------------------------ */
/* 6. Layers panel                                                     */
/* ------------------------------------------------------------------ */
$("#roofSel").addEventListener("change", (e) => arena.set({ roof: e.target.value }));
$("#lyrFacade").addEventListener("change", (e) => arena.set({ facade: e.target.checked }));
$("#lyrOsm").addEventListener("change", (e) => { osmBuildings.visible = e.target.checked; });
$("#lyrContext").addEventListener("change", (e) => { contextLayer.visible = e.target.checked && !cameraIndoors; });
$("#lyrAccess").addEventListener("change", (e) => { accessLayer.visible = e.target.checked; });
$("#lyrRig").addEventListener("change", (e) => { for (const k of ["rig", "screen"]) arena.graphics[k].visible = e.target.checked; });
$("#lyrHouse").addEventListener("change", (e) => arena.set({ house: e.target.checked }));
$("#lyrRingLights").addEventListener("change", (e) => arena.set({ ringLights: e.target.checked }));
$$("input[name=seatMode]").forEach((r) => r.addEventListener("change", (e) => {
  if (!e.target.checked) return;
  const m = e.target.value;
  arena.set({ mode: m });
  $("#scoreLegend").hidden = m !== "sight";
  $("#egressLegend").hidden = $("#egressNote").hidden = m !== "egress";
}));

/* ------------------------------------------------------------------ */
/* 7. Dock tabs                                                        */
/* ------------------------------------------------------------------ */
function openTab(id, { reveal = true } = {}) {
  $$(".tabs [role=tab]").forEach((t) => { const on = t.dataset.tab === id; t.setAttribute("aria-selected", on); t.tabIndex = on ? 0 : -1; if (on) t.scrollIntoView({ block: "nearest", inline: "nearest" }); });
  $$(".dock .pane").forEach((p) => {
    const show = p.id === `pane-${id}`;
    if (show && p.hidden) { p.classList.remove("pane-in"); void p.offsetWidth; p.classList.add("pane-in"); }   // replay the entrance
    p.hidden = !show;
  });
  $$(".iconrail [data-open]").forEach((b) => { if (b.dataset.open === id) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); });
  if (reveal) document.body.classList.add("dock-open");
}
const closeDock = () => document.body.classList.remove("dock-open");
$$(".iconrail [data-open]").forEach((b) => b.addEventListener("click", () => {
  if (document.body.classList.contains("dock-open") && b.getAttribute("aria-current") === "true") closeDock(); else openTab(b.dataset.open);
}));
$("#dockClose").addEventListener("click", closeDock);
const tabStrip = $(".dock .tabs"), tabPrev = $(".tabs-arrow--prev"), tabNext = $(".tabs-arrow--next");
const syncTabArrows = () => {
  const max = tabStrip.scrollWidth - tabStrip.clientWidth;
  tabPrev.hidden = tabStrip.scrollLeft <= 1;
  tabNext.hidden = tabStrip.scrollLeft >= max - 1;
};
tabPrev.addEventListener("click", () => tabStrip.scrollBy({ left: -tabStrip.clientWidth * 0.7 }));
tabNext.addEventListener("click", () => tabStrip.scrollBy({ left: tabStrip.clientWidth * 0.7 }));
tabStrip.addEventListener("scroll", syncTabArrows, { passive: true });
new ResizeObserver(syncTabArrows).observe(tabStrip);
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
  const el = $("#countdown");
  if (ms <= 0) { el.innerHTML = ""; el.style.display = "none"; return; }
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4);
  if (el.children.length !== 3) el.innerHTML = `<span><b></b> days</span><span><b></b> hours</span><span><b></b> minutes</span>`;
  [d, h, m].forEach((v, i) => {
    const b = el.children[i].firstElementChild;
    if (b.textContent !== String(v)) { b.textContent = v; b.classList.remove("flip"); void b.offsetWidth; b.classList.add("flip"); }
  });
}
countdown(); setInterval(countdown, 15000);
$("#evDate").textContent = EVENT.startLabel;
$("#evVenue").textContent = `${EVENT.venue.name} · ${EVENT.venue.complex}`;
$("#evFormat").innerHTML = EVENT.format.map((f) => `<div><dt>${esc(f.k)}</dt><dd>${esc(f.v)}</dd></div>`).join("");
$("#evVenueFacts").innerHTML = [
  ["Official capacity", `${fmt(EVENT.venue.capacity)} seats`], ["Opened", EVENT.venue.opened], ["Operator", EVENT.venue.operator], ["Notable", EVENT.venue.notable],
].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("");
$("#evTimeline").innerHTML = EVENT.timeline.map((t) => `<li><time>${esc(t.date)}</time><b>${esc(t.what)}</b><span>${esc(t.note)}</span></li>`).join("");
$("#evPromoter").innerHTML = EVENT.promoterFacts.map((f) => `<li>${esc(f)}</li>`).join("");
$("#sources").innerHTML = EVENT.sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener">${esc(s.title)}</a></li>`).join("");

/* ---------- Bracket + fighters ---------- */
const countryChip = (code) => {
  const c = ROSTER.countries[code];
  return `<span class="cc" title="${esc(c.name)}"><i>${flagSVG(code, c.colors)}</i>${esc(code)}</span>`;
};
/** Pixel-art avatar, cropped to the head (gloves in the corner colour when known). */
const avatar = (f, size = "", corner = null) => {
  const c = ROSTER.countries[f.country].colors;
  return `<span class="av photo sprite ${size}" style="--a:${c[0]};--b:${c[1] ?? c[0]};background-image:url('${spriteURL(f, corner)}')" aria-hidden="true"></span>`;
};
let bracketDiv = "61";
function renderBracket() {
  const d = ROSTER.divisions.find((x) => x.id === bracketDiv);
  $$("#divSwitch button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.div === bracketDiv));
  const qf = d.quarterfinals.map((q, i) => {
    const r = FIGHTERS[q.red], b = FIGHTERS[q.blue];
    return `<article class="bout" data-bout="${q.id}">
      <header><span>Quarter-final ${i + 1}</span><span class="side">Bracket ${q.side}</span></header>
      <button type="button" class="corner red" data-fighter="${r.id}">${avatar(r, "", "red")}<span class="nm">${esc(r.name)}</span>${countryChip(r.country)}</button>
      <button type="button" class="corner blue" data-fighter="${b.id}">${avatar(b, "", "blue")}<span class="nm">${esc(b.name)}</span>${countryChip(b.country)}</button>
      <footer><button type="button" class="sim" data-sim="${q.id}">Fight it in the 3D ring</button></footer>
    </article>`;
  }).join("");
  $("#bracket").innerHTML = `
    <div class="round"><h4>Quarter-finals</h4>${qf}</div>
    <div class="round later"><h4>Semi-finals</h4>
      <div class="slot">Winner QF1 <i>vs</i> Winner QF2</div>
      <div class="slot">Winner QF3 <i>vs</i> Winner QF4</div>
      <h4>Final · ${esc(d.short)} world belt</h4>
      <div class="slot final">Bracket A champion <i>vs</i> Bracket B champion</div>
      <p class="fine">Semi-finals and finals take place the same night: a champion has to win three times.</p>
    </div>`;
}
$("#divSwitch").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { bracketDiv = b.dataset.div; renderBracket(); } });
$("#bracket").addEventListener("click", (e) => {
  const f = e.target.closest("[data-fighter]"); if (f) { showFighter(f.dataset.fighter); return; }
  const s = e.target.closest("[data-sim]"); if (s) { prepareFight(s.dataset.sim); }
});
renderBracket();

// Fighter Wall strip, in banner order (61 kg left of the logo, 67 kg right of it).
// Cards follow the banner: tall arch, flag on top, the fighter (pixel-art avatar), name running up the card.
{
  const order = ROSTER.fighterWallOrder;
  const nameLines = (f) => {
    const parts = (f.id === "kkcal" ? "KKCAL" : f.name.toUpperCase()).split(" ");
    return parts.length > 1 ? [parts.slice(0, -1).join(" "), parts[parts.length - 1]] : [parts[0]];
  };
  const tile = (f, i) => `<button type="button" class="fw-card" data-fighter="${f.id}" style="--i:${i}" title="${esc(f.name)} · ${esc(ROSTER.countries[f.country].name)} · ${f.division} kg">
      <span class="fw-flag">${flagSVG(f.country, ROSTER.countries[f.country].colors)}</span>
      <img class="fw-sprite" src="${spriteURL(f)}" alt="${esc(f.name)}, pixel-art avatar" />
      <span class="fw-name">${nameLines(f).map((l) => `<b>${esc(l)}</b>`).join("")}</span>
      <span class="fw-sheen" aria-hidden="true"></span>
    </button>`;
  const half = order.length / 2;
  $("#fwall").innerHTML = order.slice(0, half).map((id, i) => tile(FIGHTERS[id], i)).join("")
    + `<button type="button" class="fwall-logo" data-view="wall" title="See the Fighter Wall in 3D"><img src="./assets/brand/byon-wgp-logo-full-720.webp" alt="BYON World Grand Prix" /></button>`
    + order.slice(half).map((id, i) => tile(FIGHTERS[id], i + half)).join("");
  $("#fwall").addEventListener("click", (e) => {
    const f = e.target.closest("[data-fighter]"); if (f) { showFighter(f.dataset.fighter); return; }
    if (e.target.closest("[data-view]")) goView("wall");
  });
  $("#fwallGo").addEventListener("click", () => goView("wall"));
}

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
    <button type="button" class="back" id="fdBack">‹ All fighters</button>
    <div class="fd-head ${corner}"><span class="fd-sprite"><img src="${spriteURL(f, corner)}" alt="${esc(f.name)}, pixel-art avatar" /></span><div><h3>${esc(f.name)}</h3>
      ${f.nickname ? `<p class="nick">“${esc(f.nickname)}”</p>` : ""}
      <p>${countryChip(f.country)} ${esc(ROSTER.countries[f.country].name)} · ${esc(f.division)} kg</p></div></div>
    <p class="tag">${esc(f.tag)}</p>
    <p class="fd-label">Kickstriking record</p>
    ${f.record === "wildcard" ? `<p class="fd-wildcard">Wildcard</p>` : `<dl class="fd-record"><div><dt>Wins</dt><dd>${f.record.wins}</dd></div><div><dt>Losses</dt><dd>${f.record.losses}</dd></div><div><dt>Draws</dt><dd>${f.record.draws}</dd></div></dl>`}
    <p class="fd-label">Signature move</p>
    <div class="fd-move"><b>${esc(f.signatureMove.name)}</b><span>${esc(f.signatureMove.description)}</span></div>
    <div class="vs"><span>Quarter-final</span><b>${esc(f.name)}</b> <i>vs</i> <b>${esc(opp.name)}</b> ${countryChip(opp.country)}</div>
    <div class="row">
      <button type="button" class="btn primary" id="fdPlay">Fight as ${esc(shortName(f))}</button>
      <button type="button" class="btn" id="fdWalk">3D walkout</button>
    </div>`;
  $("#fdBack").onclick = () => { $("#fighterDetail").hidden = true; $("#roster").hidden = false; $("#rosterSwitch").hidden = false; };
  $("#fdWalk").onclick = () => { closeGame(); indoorCamera(true); if (innerWidth <= 760) document.body.classList.remove("dock-open"); arena.set({ roof: "solid" }); $("#roofSel").value = "solid"; fight.walkout(f, corner, arena.tunnelU); showHud(`${f.name} · walkout`, ""); };
  $("#fdPlay").onclick = () => { prepareFight(bout.id, { as: id }); setMode("play"); startFight(); };
}

/* ------------------------------------------------------------------ */
/* 8. Fight: play (you vs AI) or watch (AI vs AI)                      */
/* ------------------------------------------------------------------ */
let simMode = "play", playAs = null;     // fighter id the player controls
$("#simBout").innerHTML = ROSTER.divisions.map((d) => `<optgroup label="${esc(d.name)}">${d.quarterfinals.map((q, i) =>
  `<option value="${q.id}">QF${i + 1}: ${esc(shortName(FIGHTERS[q.red]))} vs ${esc(shortName(FIGHTERS[q.blue]))}</option>`).join("")}</optgroup>`).join("");
function currentBout() { return BOUTS.find((x) => x.id === $("#simBout").value); }
function sides() {
  const b = currentBout();
  const me = playAs && (playAs === b.red || playAs === b.blue) ? playAs : b.red;
  return simMode === "play" ? { red: FIGHTERS[me], blue: FIGHTERS[me === b.red ? b.blue : b.red] } : { red: FIGHTERS[b.red], blue: FIGHTERS[b.blue] };
}
function renderYou() {
  const s = sides();
  $("#simYou").innerHTML = simMode === "play"
    ? `You fight as <b>${esc(s.red.name)}</b> (red gloves) against <b>${esc(s.blue.name)}</b>. <button type="button" class="linkbtn" id="simSwap">Switch fighter ⇄</button>`
    : `AI vs AI: <b>${esc(s.red.name)}</b> against <b>${esc(s.blue.name)}</b>, each fighting to their style profile.`;
  $("#simSwap")?.addEventListener("click", () => { const b = currentBout(); playAs = s.red.id === b.red ? b.blue : b.red; renderYou(); });
}
function setMode(m) {
  simMode = m;
  $$("#simMode button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.mode === m));
  $("#simDiffWrap").hidden = m !== "play"; $("#simSpeedWrap").hidden = m !== "watch";
  renderYou();
}
function prepareFight(boutId, { as = null } = {}) {
  $("#simBout").value = boutId; playAs = as; openTab("sim"); renderYou();
}
$("#simMode").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) setMode(b.dataset.mode); });
$("#simBout").addEventListener("change", () => { playAs = null; renderYou(); });
$("#simStart").addEventListener("click", () => startFight());
$("#simPause").addEventListener("click", () => { if (!fight.active) return; if (fight.paused) fight.resume(); else fight.pause(); });
$("#simStop").addEventListener("click", () => closeGame());
$("#simSpeed").addEventListener("change", (e) => fight.setSpeed(Number(e.target.value)));
$("#simCams").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) { fight.setCamera(b.dataset.cam); syncCamButtons(); } });
function syncCamButtons() { $$("#simCams button").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cam === fight.camera)); }
setMode("play"); syncCamButtons();

function startFight() {
  const b = currentBout(), s = sides();
  if (losAnalysis) { view.analyses.remove(losAnalysis); losAnalysis = null; $("#seatLos").checked = false; $("#losResult").textContent = ""; }
  hideHud();
  arena.set({ roof: "solid" }); $("#roofSel").value = "solid";
  $("#result").hidden = true;
  indoorCamera(true);
  fight.load(b, s.red, s.blue, { mode: simMode, roundLen: Number($("#simLen").value), difficulty: $("#simDiff").value, speed: Number($("#simSpeed").value) });
  fight.setCamera("broadcast"); syncCamButtons();
  $("#game").hidden = false; $("#pad").hidden = simMode !== "play";
  $("#gRedImg").style.backgroundImage = `url('${spriteURL(s.red, "red")}')`; $("#gBlueImg").style.backgroundImage = `url('${spriteURL(s.blue, "blue")}')`;
  $("#gRedName").textContent = shortName(s.red); $("#gBlueName").textContent = shortName(s.blue);
  $("#gRedTag").textContent = `${simMode === "play" ? "YOU · " : ""}${ROSTER.countries[s.red.country].name}`;
  $("#gBlueTag").textContent = `${simMode === "play" ? "AI · " : ""}${ROSTER.countries[s.blue.country].name}`;
  document.body.classList.add("gaming");
  if (innerWidth <= 760) document.body.classList.remove("dock-open");
  $("#simStart").textContent = "Restart";
  $("#simPause").disabled = false;
  if (simMode === "play") $("#viewDiv").blur?.();
}
function closeGame() {
  fight.hide(); hideHud();
  $("#game").hidden = true; document.body.classList.remove("gaming");
  $("#simStart").textContent = "Start fight"; $("#simPause").disabled = true; $("#simPause").textContent = "Pause";
}

const clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const pct = (x) => `${fmt(x * 100)}%`;
let lastStatsAt = 0;
fight.onUpdate((s) => {
  if (!s) return;
  if (s.walkout) { if (s.k >= 1) hideHud(4000); return; }
  $("#simPause").textContent = s.paused ? "Resume" : "Pause";
  // overlay
  for (const side of ["red", "blue"]) {
    const f = s[side], P = side === "red" ? "#gRed" : "#gBlue";
    const hp = $(`${P}Hp`); hp.style.width = `${f.hp}%`; hp.classList.toggle("low", f.hp < 30);
    $(`${P}Lag`).style.width = `${f.hp}%`;                                   // white trail shows the damage just taken
    hp.closest(".gside").classList.toggle("lowhp", f.hp < 30);
    $(`${P}St`).style.width = `${f.st}%`;
  }
  $("#gRound").textContent = s.phase === "break" ? (s.judgement && s.round === s.rounds - 1 ? "Judgement Round next" : `End of round ${s.round}`) : s.phase === "over" ? "Final" : s.judgement ? "Judgement Round" : `Round ${s.round} of ${s.rounds}`;
  $("#gClock").textContent = s.phase === "break" ? clock(s.breakLeft) : clock(s.left);
  $("#gClock").classList.toggle("urgent", s.phase === "fight" && s.left <= 10);
  $("#gScore").textContent = s.cards.length ? s.cards.map((c) => `${c[0]}-${c[1]}`).join(" · ") : "";
  // analytics table, a few times a second
  const now = performance.now(); if (now - lastStatsAt < 250 && s.phase !== "over") return; lastStatsAt = now;
  const rows = [
    ["Strikes landed / thrown", (f) => `${fmt(f.landed)} / ${fmt(f.thrown)}`], ["Accuracy", (f) => pct(f.acc)],
    ["Power strikes landed", (f) => `${fmt(f.sigL)} / ${fmt(f.sigT)}`], ["Damage dealt", (f) => fmt(f.dmg)],
    ["Advanced techniques landed", (f) => fmt(f.advL)], ["Knockdowns", (f) => fmt(f.kd)], ["Counters", (f) => fmt(f.counters)],
    ["Slips", (f) => fmt(f.slipped)], ["Kicks caught", (f) => fmt(f.catches)],
    ["Health", (f) => fmt(f.hp)], ["Stamina", (f) => fmt(f.st)], ["Leg damage", (f) => pct(f.legDmg)],
    ["Distance moved", (f) => `${fmt(f.dist)} m`], ["Ring-centre control", (f) => pct(f.centerPct)], ["Time pressing forward", (f) => pct(f.pressPct)],
  ];
  $("#simStats").innerHTML = `<thead><tr><th></th><th class="red">${esc(shortName(FIGHTERS[s.red.id]))}</th><th class="blue">${esc(shortName(FIGHTERS[s.blue.id]))}</th></tr></thead><tbody>${rows.map(([k, fn]) => `<tr><th>${k}</th><td>${fn(s.red)}</td><td>${fn(s.blue)}</td></tr>`).join("")}</tbody>`;
  $("#simCards").innerHTML = scorecard(s);
});
function scorecard(s) {
  if (!s.cards.length) return "";
  const tr = s.cards.reduce((a, c) => a + c[0], 0), tb = s.cards.reduce((a, c) => a + c[1], 0);
  return `<thead><tr><th>Scorecard</th>${s.cards.map((_, i) => `<th>R${i + 1}</th>`).join("")}<th>Total</th></tr></thead><tbody>
    <tr><th>${esc(shortName(FIGHTERS[s.red.id]))}</th>${s.cards.map((c) => `<td>${c[0]}</td>`).join("")}<td><b>${tr}</b></td></tr>
    <tr><th>${esc(shortName(FIGHTERS[s.blue.id]))}</th>${s.cards.map((c) => `<td>${c[1]}</td>`).join("")}<td><b>${tb}</b></td></tr></tbody>`;
}

/* callouts + ticker */
let calloutTimer = 0;
function callout(text, cls = "", ms = 1000) {
  const el = $("#callout"); clearTimeout(calloutTimer);
  el.className = `callout ${cls}`; el.textContent = text;
  requestAnimationFrame(() => el.classList.add("on"));
  calloutTimer = setTimeout(() => el.classList.remove("on"), ms);
}
function tick(text, side) {
  const t = $("#ticker"), sp = document.createElement("span");
  sp.className = side; sp.textContent = text; t.prepend(sp);
  while (t.children.length > 3) t.lastChild.remove();
  setTimeout(() => sp.remove(), 1300);
}
const nameOf = (side) => { const s = sides(); return shortName(s[side]); };
fight.onEvent((ev) => {
  if (["hit", "counter", "knockdown"].includes(ev.type)) {
    const g = $(`.gside.${ev.type === "knockdown" ? ev.side : ev.side === "red" ? "blue" : "red"}`);
    if (g) { g.classList.remove("hit"); void g.offsetWidth; g.classList.add("hit"); }
  }
  if (ev.type === "intro") callout(`${nameOf("red")} vs ${nameOf("blue")}`, "small", 1500);
  else if (ev.type === "round") { callout(ev.judgement ? "Judgement Round" : `Round ${ev.round}`, "gold", 900); setTimeout(() => callout("Fight!", "", 700), 950); }
  else if (ev.type === "judgement") callout("Level on the cards: Judgement Round", "small", 1800);
  else if (ev.type === "catch") { callout("Kick caught!", "gold small", 700); tick(`${nameOf(ev.side)} catches the kick · one strike, then release`, ev.side); }
  else if (ev.type === "break") callout(`End of round ${ev.round}`, "small", 1600);
  else if (ev.type === "counter") { callout("Counter!", "gold small", 650); tick(`${nameOf(ev.side)} · ${ev.label} · ${fmt(ev.dmg)}`, ev.side); }
  else if (ev.type === "hit" && (ev.dmg >= 8 || ev.adv)) tick(`${nameOf(ev.side)} · ${ev.label} · ${fmt(ev.dmg)}`, ev.side);
  else if (ev.type === "whiff" && fight.mode === "play" && ev.side === "red") tick(ev.why === "smothered" ? "Too close for that one" : "Out of range", "red");
  else if (ev.type === "slip") tick(`${nameOf(ev.side)} slips it`, ev.side);
  else if (ev.type === "block" && fight.mode === "play" && ev.side === "blue") tick(`Blocked`, "blue");
  else if (ev.type === "tired") tick("Too tired: let your stamina recover", "red");
  else if (ev.type === "knockdown") callout(ev.tko ? "Third knockdown!" : "Knockdown!", "", 1100);
  else if (ev.type === "count") callout(String(ev.n), "gold", 600);
  else if (ev.type === "resume") callout("Fight!", "", 700);
  else if (ev.type === "over") showResult(ev.result);
});
function showResult(r) {
  const s = sides();
  const won = r.winner ? s[r.winner] : null;
  callout(r.method.startsWith("KO") ? "K.O.!" : r.method.startsWith("TKO") ? "T.K.O.!" : "Decision", "gold", 1800);
  setTimeout(() => {
    const you = simMode === "play" ? (r.winner === "red" ? "You win" : "You lose") : "Result";
    $("#resKicker").textContent = you;
    $("#resTitle").textContent = won.name;
    $("#resMethod").textContent = `wins by ${r.method}${r.method.startsWith("Decision") ? "" : ` · round ${r.round}, ${r.time}`}`;
    const snap = { cards: r.cards, red: { id: s.red.id }, blue: { id: s.blue.id } };
    $("#resCards").innerHTML = scorecard(snap);
    $("#resStats").innerHTML = $("#simStats").innerHTML;
    $("#result").hidden = false;
  }, 1500);
}
$("#resAgain").addEventListener("click", () => startFight());
$("#resClose").addEventListener("click", () => { $("#result").hidden = true; });

/* keyboard + on-screen pad: every technique, left and right */
const MOVE_GROUPS = [["punch", "Punches"], ["kick", "Kicks"], ["close", "Knees & elbows"], ["special", "Specials"]];
const moveLabel = (id, m) => (id === "jab" ? "Jab" : id === "cross" ? "Cross" : m.row === "Special" ? m.label : m.row);
function moveRows(group) {
  const rows = new globalThis.Map();
  for (const [id, m] of Object.entries(MOVES)) if (m.group === group) { if (!rows.has(m.row)) rows.set(m.row, {}); rows.get(m.row)[m.row === "Special" ? id : m.side] = [id, m]; }
  return rows;
}
const moveBtn = ([id, m]) => `<button type="button" data-in="${id}" class="mv ${m.group}${m.adv ? " adv" : ""}" title="${esc(m.label)}${m.adv ? " (advanced technique)" : ""}">${esc(moveLabel(id, m))}<kbd>${esc(m.key === " " ? "Space" : m.key.toUpperCase())}</kbd></button>`;
// Left-side techniques go on the left of the screen, right-side ones on the right. Specials are split in half.
function sideCells(group, side) {
  const rows = [...moveRows(group)];
  if (group === "special") { const all = rows.flatMap(([, s]) => Object.values(s)); const half = Math.ceil(all.length / 2); return side === "L" ? all.slice(0, half) : all.slice(half); }
  return rows.map(([, s]) => s[side] ?? null);
}
const sideHtml = (side) => MOVE_GROUPS.map(([g], i) => `<div class="mgroup" data-group="${g}"${i ? " hidden" : ""}>${sideCells(g, side).map((c) => (c ? moveBtn(c) : `<span class="ph" aria-hidden="true"></span>`)).join("")}</div>`).join("");
$("#movesL").innerHTML = sideHtml("L");
$("#movesR").innerHTML = sideHtml("R");
$("#moves").innerHTML = `<div class="mtabs" role="tablist" aria-label="Technique groups">${MOVE_GROUPS.map(([g, n], i) => `<button type="button" role="tab" data-group="${g}" aria-selected="${i === 0}">${n}</button>`).join("")}</div>`
  + `<div class="mdef"><button type="button" data-in="block" class="def">Block<kbd>Space</kbd></button><button type="button" data-in="dodge" class="def">Slip<kbd>Shift</kbd></button><button type="button" data-in="catch" class="def">Catch<kbd>;</kbd></button></div>`;
function showMoveGroup(g) {
  $$("#moves .mtabs button").forEach((b) => b.setAttribute("aria-selected", b.dataset.group === g));
  $$("#pad .mgroup").forEach((el) => { el.hidden = el.dataset.group !== g; });
}
$("#moves .mtabs").addEventListener("click", (e) => { const b = e.target.closest("button"); if (b) showMoveGroup(b.dataset.group); });
// controls help, generated from the same table
$("#keysList").innerHTML = `<div><dt>Move</dt><dd><kbd>W</kbd><kbd>A</kbd><kbd>S</kbd><kbd>D</kbd> or arrow keys (forward = towards your opponent)</dd></div>`
  + MOVE_GROUPS.map(([g, n]) => `<div><dt>${esc(n)}</dt><dd>${[...moveRows(g)].map(([row, sides]) => {
    const list = Object.values(sides);
    if (g === "special") return list.map(([, m]) => `<kbd>${esc(m.key)}</kbd> ${esc(m.label.toLowerCase())}`).join(" · ");
    return `${list.map(([, m]) => `<kbd>${esc(m.key.toUpperCase())}</kbd>`).join("")} ${esc(row.toLowerCase())}${list.length > 1 ? " L/R" : ""}`;
  }).join(" · ")}</dd></div>`).join("")
  + `<div><dt>Defence</dt><dd>hold <kbd>Space</kbd> to block · <kbd>Shift</kbd> to slip · <kbd>;</kbd> to catch a body kick or push kick (one strike, then release)</dd></div>`;
const KEYMAP = { w: "fwd", arrowup: "fwd", s: "back", arrowdown: "back", a: "left", arrowleft: "left", d: "right", arrowright: "right",
  ...Object.fromEntries(Object.entries(MOVES).map(([id, m]) => [m.key.toLowerCase(), id])), " ": "block", shift: "dodge", ";": "catch" };
function keyHandler(e) {
  if (!fight.active || fight.mode !== "play" || e.target.closest?.("input, select, textarea")) return;
  const act = KEYMAP[e.key.toLowerCase()]; if (!act) return;
  e.preventDefault(); e.stopPropagation();
  if (e.type === "keydown" && e.repeat && !["fwd", "back", "left", "right", "block"].includes(act)) return;
  fight.input(act, e.type === "keydown");
  if (e.type === "keydown" && MOVES[act]) showMoveGroup(MOVES[act].group);
  const btn = $(`#pad [data-in="${act}"]`); btn?.classList.toggle("on", e.type === "keydown");
}
addEventListener("keydown", keyHandler, { capture: true });
addEventListener("keyup", keyHandler, { capture: true });
for (const b of $$("#pad [data-in]")) {
  const act = b.dataset.in;
  const down = (e) => { e.preventDefault(); b.setPointerCapture?.(e.pointerId); b.classList.add("on"); navigator.vibrate?.(8); fight.input(act, true); };
  const up = () => { if (!b.classList.contains("on")) return; b.classList.remove("on"); fight.input(act, false); };
  b.addEventListener("pointerdown", down); b.addEventListener("pointerup", up); b.addEventListener("pointercancel", up); b.addEventListener("lostpointercapture", up);
  b.addEventListener("contextmenu", (e) => e.preventDefault());
}

/* ---------- HUD (walkout) ---------- */
let hudTimer = 0;
function showHud(title, sub) { clearTimeout(hudTimer); $("#hud").hidden = false; $("#hudTitle").textContent = title; $("#hudSub").textContent = sub; }
function hideHud(delay = 0) { clearTimeout(hudTimer); hudTimer = setTimeout(() => { $("#hud").hidden = true; }, delay); }

/* ------------------------------------------------------------------ */
/* 9. View from a seat + exit time                                     */
/* ------------------------------------------------------------------ */
// sections in ticket-category order (as on the official seat map), then around the bowl
const angleOf = (s) => (s.tier === "floor" ? 0 : ((((s.a0 + s.a1) / 2) % 360) + 360) % 360);
const ORDER = arena.sections.slice().sort((a, b) => CAT_ORDER.indexOf(a.cat) - CAT_ORDER.indexOf(b.cat) || angleOf(a) - angleOf(b) || a.id.localeCompare(b.id));
const angDist = (a, b) => Math.abs(((a - b + 540) % 360) - 180);
/** Representative section for a category: a central view on the long (south) side. */
function repSection(cat) {
  const aim = { cat1: 270, cat2: 270, cat3: 302, cat4: 0, lounge: 322, sky: 270, cat5: 270 }[cat] ?? 270;
  const list = ORDER.filter((s) => s.cat === cat);
  if (list[0]?.tier === "floor") return list.find((s) => s.id.endsWith("-S")) ?? list[0];
  return list.reduce((a, s) => (angDist(angleOf(s), aim) < angDist(angleOf(a), aim) ? s : a), list[0]);
}
let seatIdx = ORDER.indexOf(repSection("cat2"));
const ticketName = (cat) => CATS[cat].name;
const rgb = (c) => `rgb(${c.join(",")})`;
// seat map: drawn from the model's own section outlines, coloured like the official map
{
  const outs = ORDER.map((s) => ({ s, pts: arena.outline(s) }));
  const all = outs.flatMap((o) => o.pts);
  const pad = 1.5, u0 = Math.min(...all.map((p) => p[0])) - pad, u1 = Math.max(...all.map((p) => p[0])) + pad;
  const v0 = Math.min(...all.map((p) => p[1])) - pad, v1 = Math.max(...all.map((p) => p[1])) + pad;
  const P = ([u, v]) => `${(u - u0).toFixed(2)},${(v1 - v).toFixed(2)}`;
  const H = RING.half;
  $("#seatMap").innerHTML = `<svg viewBox="0 0 ${(u1 - u0).toFixed(1)} ${(v1 - v0).toFixed(1)}" role="group" aria-label="Seat map by ticket category. For keyboard use, pick a section with the menu or the arrow buttons below.">
    <rect x="${(-30 - u0).toFixed(1)}" y="${(v1 - 1.4).toFixed(1)}" width="${(30 - H).toFixed(1)}" height="2.8" class="runway"/>
    ${outs.map(({ s, pts }) => `<polygon points="${pts.map(P).join(" ")}" fill="${rgb(CATS[s.cat].color)}" data-id="${s.id}"><title>${esc(s.name)}</title></polygon>`).join("")}
    <rect x="${(-H - u0).toFixed(1)}" y="${(v1 - H).toFixed(1)}" width="${2 * H}" height="${2 * H}" class="ringbox"/>
    <text x="${(-u0).toFixed(1)}" y="${(v1 + 1.5).toFixed(1)}" class="ringlbl">RING</text>
    <text x="${(-19 - u0).toFixed(1)}" y="${(v1 + 1.2).toFixed(1)}" class="lbl">FIGHTER ENTRANCE</text>
  </svg>`;
  $("#seatLegend").innerHTML = CAT_ORDER.map((c) => `<button type="button" data-cat="${c}"><i style="background:${rgb(CATS[c].color)}"></i>${esc(ticketName(c))}</button>`).join("");
  $("#seatMap").addEventListener("click", (e) => { const p = e.target.closest("[data-id]"); if (!p) return; highlightOn = true; seatIdx = ORDER.findIndex((s) => s.id === p.dataset.id); renderSeat(); sitHere(); });
  $("#seatLegend").addEventListener("click", (e) => { const b = e.target.closest("[data-cat]"); if (!b) return; highlightOn = true; seatIdx = ORDER.indexOf(repSection(b.dataset.cat)); renderSeat(); sitHere(); });
}
let seatHighlight = null, losAnalysis = null;
$("#seatSel").innerHTML = CAT_ORDER.map((c) =>
  `<optgroup label="${esc(ticketName(c))}">${ORDER.filter((s) => s.cat === c).map((s) => `<option value="${s.id}">${esc(s.name)}</option>`).join("")}</optgroup>`).join("");
{
  const over = ORDER.filter((s) => s.egress > EGRESS.target);
  const worst = ORDER.reduce((a, s) => (s.egress > a.egress ? s : a), ORDER[0]);
  $("#egressNote").innerHTML = `Modelled exit time per section: seats ÷ (exit width × ${EGRESS.stairFlow} people per metre per minute on stairs, ${EGRESS.levelFlow} on the level) + walk to the nearest of ${EGRESS.gates.length} gates, where every section using that gate shares one ${EGRESS.gateWidth} m queue. <b>${over.length}</b> of ${ORDER.length} sections exceed the ${EGRESS.target}-minute planning benchmark; the slowest is ${esc(worst.name ?? `section ${worst.id}`)} at ${fmt(worst.egress, 1)} min. Exits and gates are modelled, not surveyed.`;
}
function seatCamera(s) {
  const [u, v, z] = s.eye;
  // on the floor the canvas is above eye level: look at the fighters, not the apron
  return s.tier === "floor" ? camAt(u, v, z, 0, 0, RING.canvas + 1.1, 62) : camAt(u, v, z, 0, 0, RING.canvas + 0.7, 58);
}
function renderSeat() {
  const s = ORDER[seatIdx];
  $("#seatSel").value = s.id;
  $("#seatStats").innerHTML = [
    ["Ticket category", ticketName(s.cat)], ["Where", s.tier === "floor" ? "Arena floor" : `${s.tier === "lower" ? "Lower" : "Upper"} tier, section ${s.sec}${s.cat === "cat1" || s.cat === "sky" || s.cat === "lounge" ? ", front rows" : ""}`],
    ["Distance to ring centre", `${fmt(s.dist, 1)} m`], ["Eye height (above floor)", `${fmt(s.eye[2], 1)} m`],
    ["Viewing angle to the canvas", `${fmt(s.angle, 0)}° down`], ["View score", `${s.score} / 100`], ["Seats (model estimate)", `± ${fmt(s.seats)}`],
    ["Estimated exit time", `${fmt(s.egress, 1)} min (${fmt(s.egressFlow, 1)} queue + ${fmt(s.egressWalk, 1)} walk)`],
    ["Bottleneck", s.egressGate > s.egressVom ? `Gate ${s.gate + 1} (${fmt(s.gateLoad)} people share it)` : `Section exits (${fmt(s.exitWidth, 1)} m wide)`],
  ].map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join("");
  $("#seatMeter").style.width = `${s.score}%`;
  $$("#seatMap [data-id]").forEach((p) => p.classList.toggle("on", p.dataset.id === s.id));
  $$("#seatLegend [data-cat]").forEach((b) => b.setAttribute("aria-pressed", b.dataset.cat === s.cat));
  seatHighlight?.remove();
  seatHighlight = highlightOn ? arenaLV.highlight(s.graphic) : null;
}
let highlightOn = false;
$("#pane-seat").addEventListener("pointerdown", () => { if (!highlightOn) { highlightOn = true; renderSeat(); } }, { capture: true });
$("#seatPrev").addEventListener("click", () => { seatIdx = (seatIdx - 1 + ORDER.length) % ORDER.length; renderSeat(); });
$("#seatNext").addEventListener("click", () => { seatIdx = (seatIdx + 1) % ORDER.length; renderSeat(); });
$("#seatSel").addEventListener("change", (e) => { seatIdx = ORDER.findIndex((s) => s.id === e.target.value); renderSeat(); });
/** Fly to the selected seat. A full house is switched on for the view, as on a fight day. */
async function sitHere() {
  fight.setCamera("free"); syncCamButtons(); indoorCamera(true);
  arena.set({ roof: "solid" }); $("#roofSel").value = "solid";
  if (arena.state.mode === "zone") { arena.set({ mode: "crowd" }); $("input[name=seatMode][value=crowd]").checked = true; }
  seatHighlight?.remove(); seatHighlight = null;          // the outline would sit right in front of you
  await view.goTo(seatCamera(ORDER[seatIdx]), { duration: 1800 }).catch(() => {});
  if ($("#seatLos").checked) runLos();
}
$("#seatTake").addEventListener("click", () => sitHere());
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
  $("#losResult").textContent = "Computing the line of sight…";
  const mine = losAnalysis;
  const av = await view.whenAnalysisView(mine);
  const ready = () => { const r = av.results?.toArray?.() ?? av.results ?? []; return r.length && r.every((x) => x) ? r : null; };
  await Promise.race([reactiveUtils.whenOnce(() => ready()), new Promise((r) => setTimeout(r, 6000))]);
  if (mine !== losAnalysis) return;
  const res = ready();
  $("#losResult").textContent = res
    ? `${res.filter((r) => r.visible).length} of ${res.length} points visible (ring centre + 4 corners inside the ropes, 1.7 m above the canvas, at a fighter's head height).`
    : "The line of sight is computed when the ring is on screen. Press “Sit here” first.";
}
renderSeat();

view.on("click", async (e) => {
  if (placing || (fight.active && fight.mode === "play")) return;
  const hit = await view.hitTest(e, { include: [arenaLayer, contextLayer] });
  const g = hit.results.find((r) => r.graphic?.attributes?.kind)?.graphic;
  if (!g) return;
  const k = g.attributes.kind;
  if (k === "section") { highlightOn = true; seatIdx = ORDER.findIndex((s) => s.id === g.attributes.id); renderSeat(); openTab("seat"); }
  else if (["ring", "canvas"].includes(k)) openTab("bracket");
  else if (k === "fighterWall") openTab("fighters");
});

/* ------------------------------------------------------------------ */
/* 10. Analysis tools                                                  */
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
  distance: "Click two points in the scene (for example a seat and the ring). Result: direct, horizontal and vertical distance.",
  area: "Click points around the area, double-click to finish.",
  los: "Click an observer, then click targets. Esc to finish. Green = visible, red = blocked.",
  viewshed: "Click the camera or observer position, then the direction it looks. Green areas are visible, red are not.",
  slice: "Click a surface to slice the model (for example the roof) and look inside.",
};
$("#tools").addEventListener("click", async (e) => {
  const b = e.target.closest("button[data-tool]"); if (!b) return;
  const id = b.dataset.tool;
  placing?.abort();
  if (id === "clear") { for (const a of toolAnalyses) view.analyses.remove(a); toolAnalyses = []; $("#toolHint").textContent = "All analysis results cleared."; $("#toolResult").textContent = ""; return; }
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
      $("#toolResult").textContent = `Direct ${fmt(r.directDistance?.value ?? 0, 1)} m · horizontal ${fmt(r.horizontalDistance?.value ?? 0, 1)} m · vertical ${fmt(r.verticalDistance?.value ?? 0, 1)} m`;
    } else if (id === "area" && av.result) {
      $("#toolResult").textContent = `Area ${fmt(av.result.area?.value ?? 0, 0)} m² · perimeter ${fmt(av.result.perimeter?.value ?? 0, 0)} m`;
    }
  } catch { /* aborted */ }
  finally { if (placing === ctrl) placing = null; $$("#tools button").forEach((x) => x.setAttribute("aria-pressed", "false")); }
});
document.addEventListener("keydown", (e) => { if (e.key === "Escape") placing?.abort(); });

// access table
$("#accessTable").innerHTML = `<thead><tr><th>Transit stop</th><th>Straight line</th><th>Walk*</th></tr></thead><tbody>${CTX.transit
  .slice().sort((a, b) => a.dist - b.dist)
  .map((t) => `<tr><td><span class="dot" style="background:rgb(${KIND[t.kind].join(",")})"></span>${esc(t.name)}</td><td>${fmt(t.dist)} m</td><td>± ${fmt((t.dist * 1.3) / 80)} min</td></tr>`).join("")}</tbody>`;
$("#seatTotal").textContent = fmt(Math.round(arena.seatTotal / 100) * 100);

/* ------------------------------------------------------------------ */
/* 11. Intro                                                          */
/* ------------------------------------------------------------------ */
$$(".sdk-ver").forEach((el) => { el.textContent = SDK_VERSION; });

reactiveUtils.watch(() => view.camera, updateLighting);
applyTime();
applyWeather();
updateLighting();
loadWeather();
progress(88, "Waiting for imagery and buildings…");
// Wait briefly for the first frame to settle, but never block on it.
await Promise.race([reactiveUtils.whenOnce(() => !view.updating), new Promise((r) => setTimeout(r, 6000))]);
progress(100, "Ready.");
const enter = $("#enter");
enter.disabled = false; enter.focus();
enter.addEventListener("click", async () => {
  $("#intro").classList.add("gone");
  document.body.classList.add("ready");
  openTab("event", { reveal: false });
  await goView("exterior");
}, { once: true });
window.__app = { view, arena, fight, frame, goView, openTab, startFight, showFighter, prepareFight, setMode };
