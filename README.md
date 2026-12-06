<div align="center">

<img src="assets/icon.png" width="96" alt="Carfitin">

# Carfitin

**Compare car sizes at true scale. Check your garage. Price the drive. Check the tow rating.**

An offline Windows desktop app built on the [carruler.com](https://carruler.com/) dataset — no account, no tracking, no network calls.

![version](https://img.shields.io/badge/version-3.0.0-7060f5?style=flat-square)
![platform](https://img.shields.io/badge/platform-Windows%2010%20%2F%2011-1b1b2b?style=flat-square)
![data](https://img.shields.io/badge/data-817%20cars%20%C2%B7%2040%20makes-c23bd0?style=flat-square)
![offline](https://img.shields.io/badge/offline-100%25-35d6a4?style=flat-square)
![license](https://img.shields.io/badge/license-MIT-f7b955?style=flat-square)

[Download](#download) · [Features](#what-it-does) · [Screenshots](#screenshots) · [Run from source](#run-from-source) · [Data](#data--attribution)

</div>

![Carfitin dashboard](docs/screenshots/dashboard.png)

---

## What it does

| | Tool | What you get |
|---|---|---|
| 01 | **Compare sizes** | Up to 6 vehicles at once, drawn to true scale by length with the front bumpers aligned. Every difference in inches, centimetres, feet or metres. |
| 02 | **Garage fit** | Your garage, your door opening, your walking clearance. Mirrors, roof box, door swing, and 1–3 cars parked side by side. |
| 03 | **Cost to drive** | Gas, hybrid, plug-in hybrid, EV or diesel at this week's prices in your state. Annual and 5-year projections. |
| 04 | **Towing** | 1,530 trim-level ratings across 174 models, checked against your trailer weight. |
| 05 | **Car library** | 817 vehicles, 40 makes, filterable by size, price, body style and powertrain. Add your own car with custom dimensions. |
| 06 | **Insights** | Rankings for length, width, cargo, efficiency, towing and value — computed locally. |
| 07 | **Saved workspace** | Favourites, saved comparisons and garage profiles, stored on your machine. |
| 08 | **Export** | CSV for any table, JSON for the whole workspace, print or save as PDF. |

Everything works offline. The database, 1,742 car photographs and all calculations ship inside the app.

## What's new in 3.0

- **Renamed** from CarRuler Desktop to **Carfitin**, with a new caliper mark and icon.
- **Dataset refreshed** from carruler.com: **817 cars** (was 767), **40 makes**, **1,530 tow ratings across 174 models**, and fuel prices for the week of **30 November 2026**.
- **Straight-on rear photography** — 812 cars now have a rear shot, browsable as Side / Front / Rear in the car drawer, plus a new *Front & rear views* section in Compare.
- **GitHub card** in the sidebar: live star count, one-click Star and Share.
- **Width with mirrors** and **price-from** fields where the manufacturer publishes them.
- Your old CarRuler workspace (favourites, saved comparisons, custom cars) is migrated automatically on first launch.

## Download

Grab the latest installer from [**Releases**](https://github.com/mrbusy1/carfitin/releases):

- `Carfitin-Setup-3.0.0.exe` — Windows installer (per-user, no admin prompt, ~147 MB)
- `Carfitin-3.0.0-x64.zip` — portable build, unpack and run `Carfitin.exe` (~179 MB)

The installer is unsigned, so Windows SmartScreen may ask you to confirm the publisher. Choose **More info → Run anyway**.

## Run from source

```bash
git clone https://github.com/mrbusy1/carfitin.git
cd carfitin
npm install
npm start          # run the app
npm run dist       # build dist/win-unpacked
npm run installer  # build the NSIS installer
```

Requires Node.js 18+ and Windows. The renderer (`index.html`, `styles.css`, `app.js`) also runs in a plain browser — open `index.html` — with file-save and print falling back to the browser APIs.

## Screenshots

| Compare at true scale | Garage fit |
|---|---|
| ![Compare](docs/screenshots/compare.png) | ![Garage](docs/screenshots/garage.png) |

| Cost to drive | Towing capacity |
|---|---|
| ![Cost](docs/screenshots/cost.png) | ![Towing](docs/screenshots/towing.png) |

| Car library | Car drawer — front view |
|---|---|
| ![Library](docs/screenshots/library.png) | ![Drawer](docs/screenshots/drawer-front.png) |

| Insights | Light theme |
|---|---|
| ![Insights](docs/screenshots/insights.png) | ![Light](docs/screenshots/dashboard-light.png) |

## Data & attribution

Vehicle dimensions, generations, EPA efficiency, manufacturer tow ratings, EIA state fuel prices and all car artwork come from **[carruler.com](https://carruler.com/)**. Snapshot: **6 December 2026** (fuel week 2026-11-30, electricity month 2026-09).

`data/database.js` is generated from the raw JSON in `data/source/` by `tools/build_data.py`; `tools/fetch_assets.py` downloads the photographs into `assets/cars/`. Re-run both to refresh the bundle.

Numbers are the published figures — no interpolation. Where a manufacturer publishes no artwork for a generation, the app says so and falls back to the nearest generation or a schematic silhouette rather than inventing a shape.

## Tech

Electron 33 · vanilla JS renderer (no framework) · CSS custom properties for the dark/light themes · `electron-builder` for the NSIS installer · a generated `window.CR_DATA` bundle so the app never touches the network.

```
main.js / preload.js   Electron shell, IPC bridge, GitHub stats cache
index.html             app shell, icon sprite, sidebar
app.js                 all views, maths, state and exports
styles.css             design system, both themes
data/database.js       generated offline dataset
assets/cars/           1,742 WebP photographs (side, front, rear)
tools/                 data build, asset fetch, icon, test harnesses
```

## Credits

Designed and developed by **Sufian Amjad — Mr.Busy** · [mrbusy.me](https://mrbusy.me) · [github.com/mrbusy1](https://github.com/mrbusy1)

Dataset and original concept: [carruler.com](https://carruler.com/). Visual direction for the violet gradient: ai-1.art.

MIT licensed — see [LICENSE](LICENSE).
