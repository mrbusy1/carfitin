# Changelog

All notable changes to Carfitin. Dates are ISO 8601.

## 3.0.0 — 2026-12-06

The rebrand and data refresh release.

### Renamed to Carfitin
- App, installer, executable, launchers and window title are now **Carfitin**.
- New icon and titlebar mark: a caliper "C" around a car silhouette.
- Workspace storage moved to `carfitin.desktop.v3`; the old `carruler.desktop.v2`
  data is migrated on first launch, so favourites, saved comparisons, garage
  profiles and custom cars carry over.
- `START CarRuler.bat` / `CarRuler.vbs` replaced by `START Carfitin.bat` / `Carfitin.vbs`.

### Data refreshed from carruler.com (fetched 2026-12-06)
- **817 cars** (was 767) across **40 makes** (was 38 — adds INEOS Automotive and Polestar).
- **704 powertrain variants** counted once per generation instead of once per body row.
- **174 towing models / 1,530 trim ratings** (was 172 / 1,569).
- Fuel prices for the week of **2026-11-30** (US average regular $3.47, was $4.15),
  electricity for **2026-09**. States now carry last week's price for week-over-week deltas.
- **812 cars gained a straight-on rear photograph** — 1,742 WebP files in total.
- New `widthMirror` (width with mirrors) and `fromPrice` fields where published.

### Interface
- Car drawer has a **Side / Front / Rear** photo switcher with the source note per shot.
- Compare gained a **Front & rear views** card: straight-on photos plus width and height
  for every car in the comparison.
- **GitHub card** in the bottom-left sidebar: repo name, live star count, Star and Share.
  Star count is fetched in the main process, cached for 30 minutes and reused offline.
- Settings shows the real image count, links the repo, and adds Star / Share buttons.
- Help menu links the repo, the issue tracker and the data source.

### Build
- `electron-builder` now produces an **NSIS installer** and a portable **zip**, with
  `rcedit` applying the icon, product name and version to `Carfitin.exe`.
- Screenshot harness writes to any directory (`SHOOT_OUT`) and disables entry
  animations so captures are deterministic.

## 2.0.0 — 2026-11-12

- First packaged desktop release: offline Electron app built on the carruler.com
  dataset, with compare, garage fit, cost to drive, towing, library, insights and
  saved workspace.
- Fixed duplicated towing trims by collapsing them to one canonical car per model.
- Removed the 120-row towing list cap and the 12-trim drawer cap.
