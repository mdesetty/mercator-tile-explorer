# AeroDispatch — 3D Globe Flight Dispatcher & Tracker

Commercial airline flight dispatcher workspace built on **MapLibre GL JS (3D Globe ↔ 2D Tactical Map)** with an embedded **local Protomaps PMTiles basemap service**, live free ADS-B & aviation weather feeds, structured voice commands, and an interactive dispatch scenario simulator. Architected on a vehicle-agnostic `TrackableAsset` model (`commercial | charter | cargo | uav`) for future charter and drone/cargo fleet expansion.

## Key Capabilities

- **3D Globe ↔ 2D Tactical Map Choreography**: Launches on a Dark Tactical 3D Globe (`Protomaps Dark` default, `Light / Grey / White` 1 click away). Selecting a flight, airport, city, or tile spins the 3D globe to the target, highlights its Web Mercator sector tile in blue, and smoothly unwraps into a flat 2D tactical map.
- **Dual-Purpose Web Mercator Sector Grid**: Configurable grey Web Mercator grid (`Z2–Z10`, default `Z4`) displaying live aircraft traffic counts (`4/4/5 · 29✈`) and amber/red hazard heat shading when SIGMETs or alerted flights intersect a sector.
- **Live Free Aviation Feeds** (zero API keys required):
  - **Live ADS-B (`api.adsb.lol`)**: Server-polled & cached across 7 global corridors every 10s with 60fps client-side dead-reckoning interpolation and `adsbdb.com` / `hexdb.io` verified origin → destination spherical arcs.
  - **AviationWeather.gov**: Live global International SIGMET hazard polygons (`TS`, `TURB`, `ICE`, `ASH`) and airport METAR flight-category dots (`VFR / MVFR / IFR / LIFR`).
  - **RainViewer**: Toggleable live global precipitation radar raster overlay.
- **Interactive Scenario Simulator Mode** (`Play/Pause` + `1x / 5x / 20x` speed):
  1. **Convective Weather Cell & Reroute**: Moving supercell polygon intersecting an active corridor with real-time conflict alerts and 1-click **Suggest Reroute** (computes & plots an emerald detour waypoint arc with `+NM / +min ETA` delta).
  2. **Holding Pattern & Fuel-Alert Escalation**: Hub ground stop stacking inbound arrivals into animated holding loops with fuel countdowns (`Advisory → Minimum Fuel`) and 1-click **Divert** with ranked suitable alternates (runway length, distance, METAR category).
- **Voice-First Dispatch Commands**: Speak or type callsigns (*"Focus UAL 418"*), airports (*"Show KJFK"*), carrier filters (*"Filter Delta"*), alert views (*"Show alerts"*), overlay toggles (*"Show radar"*, *"Hide SIGMETs"*), simulator actions (*"Reroute"*, *"Divert"*), or *"Return to globe"*.
- **Embedded Local Protomaps Service**: Serves bundled `tiles/world-z6.pmtiles`, local sprites, and Noto Sans glyph PBFs from the same Node.js + Express server. Drop any regional `.pmtiles` archive into `tiles/` or run `npm run extract-region`.

## Architecture

Generated and validated with [Archify](https://github.com/tt-a1i/archify) against the codebase (37 verified source references):

![AeroDispatch System Architecture](docs/architecture.svg)

- **Interactive Viewer (Live)**: [Open `/architecture`](https://mercator-tile-explorer-566167433175.us-east1.run.app/architecture) — supports dark/light themes, node search, route tracing, source-code links, and SVG/PNG/Excalidraw export.
- **Architecture Diagnosis (Live)**: [Open `/architecture-diagnosis`](https://mercator-tile-explorer-566167433175.us-east1.run.app/architecture-diagnosis) — component findings, radial Atlas star map, rotatable Atlas 3D view, and AI fix tasks (31 TS files analyzed, 0 errors, 0 cycles, 9 warnings).
- **Repository Sources**: [docs/architecture.html](docs/architecture.html) · [docs/architecture-diagnosis.html](docs/architecture-diagnosis.html) · [docs/architecture.json](docs/architecture.json) · [docs/architecture.svg](docs/architecture.svg)

## Quick Start

```bash
npm install
npm run dev
```

Production build & run:

```bash
npm run build
npm start
```
