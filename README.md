# BYON World Grand Prix 2026 — Venue Digital Twin

A 3D digital twin of **Indonesia Arena (GBK Senayan, Jakarta)** set up for
**BYON World Grand Prix 2026, Saturday 12 December 2026, 7 PM WIB**, built with
**ArcGIS Maps SDK for JavaScript 5.2**. No build step and no API key: GitHub Pages serves it as is.

**Live:** https://knlathifah.github.io/byon-wgp-digital-twin/

Created by **Khadijah Nurul Lathifah**, powered by Esri.

## What's inside

| | |
|---|---|
| **Venue in context** | Indonesia Arena on Esri World Imagery and World Elevation, with OpenStreetMap 3D Buildings around it. The OSM block of the arena is filtered out and replaced by a procedural model on the real OSM footprint. |
| **Arena model** | Facade, domed roof, 44 stepped seating sections, ringside blocks, a 7.3 m ring with the event logo, lighting truss, centre-hung screen and walkout runway. Day/night lighting; house lights switch on when you step inside. |
| **Fighter Wall** | The 16 contenders on the banner outside the arena, in the banner's exact order, in 3D and as a strip in the Fighters tab. |
| **Views** | GBK Senayan, the arena, Fighter Wall, cutaway, plan, upper bowl, ringside, broadcast camera, walkout tunnel, transit access. |
| **Seats** | View from any section with distance, eye height, viewing angle, a view score, a line-of-sight test to the ring, and an estimated exit time. Colour the stands by zone, crowd, view score or exit time. |
| **Fight** | A playable bout for every quarter-final: you vs AI, or AI vs AI. Jab, cross, hook, uppercut, high kick, low kick, knee, block and slip, with stamina, counters, knockdowns, KO/TKO and 10-point-must scorecards. Live analytics: accuracy, power strikes, damage, ring-centre control, pressure, distance moved. |
| **Analysis** | 3D distance, area, line of sight, viewshed and slice; transit access table; live Jakarta weather and the fight-night forecast (Open-Meteo). Rain and fog are drawn outside only. |
| **Vision** | The case for a purpose-built combat sports arena, and how ArcGIS supports each decision. |

## Why this fits how ArcGIS is used for venues

Esri positions venue digital twins around guest experience, safety and operations, and planning:
interactive 3D venue maps, testing event layouts and traffic flows, real-time operations dashboards,
and the Special Event Operations solution with ArcGIS Indoors for floor-aware event planning.
This mockup demonstrates the guest-experience layer (view from your seat), a safety layer
(exit time per section against an 8-minute benchmark), a planning layer (transit access, site
comparison for a dedicated arena) and real-time potential (fight analytics that would come from
tracking via ArcGIS Velocity).

## Run locally

```bash
python3 -m http.server 8000
# open http://localhost:8000
```

## Publish with GitHub Pages

Settings → Pages → Build and deployment → Source: **Deploy from a branch** → `main` / `(root)`.

## Structure

```
index.html            UI: intro, views rail, tabbed dock, fight overlay, time bar, "How it was built"
css/style.css         Fight-night theme (Barlow Condensed + Plus Jakarta Sans)
js/config.js          SDK version, credit, arena coordinates, fight-night time
js/main.js            Scene, layers, views, seats, exit times, analysis, weather, panels, fight UI
js/arena.js           Procedural Indonesia Arena, ring and screen textures, Fighter Wall banner, egress model
js/fight.js           Jointed fighters (two-bone IK), combat model, AI, cameras, walkouts
js/geo.js             Local arena frame + mesh builder
data/event.json       Event facts + sources
data/fighters.json    16 fighters, countries, bracket, style profiles, looks, Fighter Wall order
data/context.json     OSM footprints, transit stops, GBK landmarks
assets/brand/         Event logo (ring version with the flag ring removed)
assets/fighters/      Portraits cropped from the Fighter Wall banner
```

## Measured vs modelled

- **Measured:** arena footprint, transit stops and landmarks (OpenStreetMap); terrain (World Elevation); imagery.
- **Modelled:** building height, roof, seating bowl, section numbers, exits and gates, ring and rig placement, the Fighter Wall banner position.
- **Game, not prediction:** the fight engine uses each fighter's style profile (aggression, kicking, pace). It does not use real fight data or predict results.

### View score
For each row: sight distance to the centre of the ring and the angle down to the canvas.
Score = 75% distance (full at ≤ 8 m, zero at ≥ 80 m) + 25% angle (ideal 8–30°).

### Exit time
Seats ÷ (exit width × flow rate) + walking time to the nearest gate. Flow rates follow stadium
safety-planning practice (about 79 people per metre of width per minute on stairs, 109 on the level).
Compared against an 8-minute planning benchmark.

## Credits

Concept inspired by the *Sports Venue Digital Twin — Empower Field at Mile High* demo by b-connolly.
No code from that project is used. Fighter portraits and the event logo come from BYON World Grand Prix
promotional material. See `NOTICE` for data attributions.
