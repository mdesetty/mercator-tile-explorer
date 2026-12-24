# Mercator Tile Explorer

Interactive MapLibre GL JS world map powered by an embedded **local Protomaps PMTiles basemap service**, featuring:

- **Built-in Local Protomaps Service**: Serves TileJSON 3.0, individual `.mvt` vector tiles, raw `.pmtiles` with HTTP Range support, and local Protomaps sprites + Noto Sans glyph PBFs directly from the app server.
- **Bundled Global Basemap**: Ships with `tiles/world-z6.pmtiles` (official Protomaps v4 global vector basemap, z0–z6) out of the box. Drop any additional regional or full-planet `.pmtiles` file into `tiles/` to switch archives from the Basemap drawer.
- **Voice & Text Search + Reverse Geocoding**: Speak (Web Speech API) or type any city, place, or `lat, lon` coordinate worldwide, or click any tile on the map to reverse-geocode it (Nominatim with automatic offline world-cities atlas fallback).
- **Web Mercator Grid & Two-Stage Blue Highlight Animation**: Displays a configurable grey Web Mercator tile grid (default `Z4`, adjustable `Z2–Z10`), highlights the target tile in blue on the world map first, and then smoothly zooms into the highlighted tile.

## Quick Start

```bash
npm install
npm run dev
```

Or build and run in production mode:

```bash
npm run build
npm start
```

## Adding High-Zoom Local `.pmtiles` Archives

1. Drop any `.pmtiles` file into `./tiles/` — it appears automatically in the **Layers** drawer.
2. Or extract any city/region up to zoom 14–15 directly from Protomaps builds using the bundled CLI:

```bash
npm run extract-region -- tokyo 139.2,35.4,140.2,36.0 14
```
