# BYON World Grand Prix 2026: Venue Digital Twin

A 3D digital twin of **Indonesia Arena (GBK Senayan, Jakarta)** set up for
**BYON World Grand Prix 2026, Saturday 12 December 2026**, built with
**ArcGIS Maps SDK for JavaScript 5.2**.

**Live:** https://knlathifah.github.io/byon-wgp-digital-twin/

## What's inside

| | |
|---|---|
| **Venue in context** | Indonesia Arena on Esri World Imagery and World Elevation, with OpenStreetMap 3D Buildings around it. The OSM block of the arena is filtered out and replaced by a procedural model on the real OSM footprint. |
| **Arena model** | Facade, domed roof, 90 stepped seating blocks in the official ticket categories, a 7.3 m ring with the event logo, lighting truss, centre-hung screen and walkout runway. Day/night lighting; house lights switch on when you step inside. |
| **Fighter Wall** | The 16 contenders on the banner outside the arena, in the banner's exact order, in 3D and as a strip in the Fighters tab. Panels follow the real banner: tall arch, flag on top, the fighter, name running up the panel, with a light sheen and a waving flag. |
| **Views** | GBK Senayan, the arena, Fighter Wall, cutaway, plan, upper bowl, ringside, broadcast camera, walkout tunnel, transit access. |
| **Seats** | Ticket categories from the official seat map (VVIP Ringside, VIP, CAT 1–5, VIP Lounge, Sky Box) on a clickable seat map. Sit in any section to see the ring from there, with distance, eye height, viewing angle, a view score, a line-of-sight test and an estimated exit time. Colour the stands by ticket category, crowd, view score or exit time. |
| **Fight** | A playable bout for every quarter-final under the UCC Kickstriking rules used by BYON: you vs AI, or AI vs AI. Every technique has a left and a right version: straights, hooks, uppercuts, body shots, slicing elbows, knees, push kick, low kicks, calf kicks, body kicks, head kicks, plus the flying knee, spinning backfist, spinning elbow and spinning head kick. Strikes are aimed at real targets on the opponent (head, chin, solar plexus, ribs, thigh, calf) and land only if the glove, elbow, knee or shin reaches them. Block, slip and catch a kick (one strike, then release). 10-9 rounds with no 10-10, 10-8 for a knockdown, TKO for three knockdowns in a round or four in the fight, and a Judgement Round instead of a draw. Live analytics: accuracy, power strikes, advanced techniques, damage, ring-centre control, pressure, distance moved. |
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

Browsers keep old copies of `css/style.css` and `js/main.js`. After changing either file, raise the `?v=` number on both links at the bottom and top of `index.html` (for example `20261212-1` to `20261212-2`) so visitors get the new files. The JSON in `data/` follows the same number.

## Structure

```
index.html            UI: intro, views rail, tabbed dock, fight overlay, time bar
css/style.css         Fight-night theme (Barlow Condensed + Plus Jakarta Sans)
js/config.js          SDK version, credit, arena coordinates, fight-night time
js/main.js            Scene, layers, views, seats, exit times, analysis, weather, panels, fight UI
js/arena.js           Procedural Indonesia Arena, ring and screen textures, Fighter Wall banner, egress model
js/rig.js             Pose maths (no SDK): technique table, stance and strikes, IK, target points, contact test
js/fight.js           Fighter meshes, UCC rules and scoring, combat model, AI, cameras, walkouts
js/flags.js           Simplified national flags (SVG and canvas) for the Fighter Wall
js/avatar.js          Pixel-art fighter avatars (full-body stance sprites) generated from each fighter's look
js/geo.js             Local arena frame + mesh builder
data/event.json       Event facts + sources
data/fighters.json    16 fighters, countries, bracket, style profiles, looks, Fighter Wall order
data/context.json     OSM footprints, transit stops, GBK landmarks
assets/brand/         Event logo (ring version with the flag ring removed)
```

## Measured vs modelled

- **Measured:** arena footprint, transit stops and landmarks (OpenStreetMap); terrain (World Elevation); imagery.
- **From the organiser:** ticket categories and where they sit (official seat map).
- **Modelled:** building height, roof, seating bowl, section numbers and boundaries, exits and gates, ring and rig placement, the Fighter Wall banner position.
- **Game:** the fight engine uses each fighter's style profile (aggression, kicking, pace). 

### View score
For each row: sight distance to the centre of the ring and the angle down to the canvas.
Score = 75% distance (full at ≤ 8 m, zero at ≥ 80 m) + 25% angle (ideal 8–30°).

### Exit time
Seats ÷ (exit width × flow rate) + walking time to the nearest gate. Flow rates follow stadium
safety-planning practice (about 79 people per metre of width per minute on stairs, 109 on the level).
Compared against an 8-minute planning benchmark.
