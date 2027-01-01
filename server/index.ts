import fs from 'node:fs/promises';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import cors from 'cors';
import express from 'express';
import { requireAuth } from './authMiddleware.js';
import { resolveFirebaseWebConfig } from './firebaseConfig.js';
import { lookupAircraftMedia } from './aircraftPhotoService.js';
import {
  getAviationWeather,
  getLiveFlights,
  lookupAirportMetar,
  lookupFlightRoute,
  validateAndOrientRoute,
} from './aviationService.js';
import { forwardGeocode, reverseGeocode } from './geocoder.js';
import { LocalProtomapsService } from './pmtilesService.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR =
  path.basename(__dirname) === 'server' && path.basename(path.dirname(__dirname)) === 'dist-server'
    ? path.resolve(__dirname, '..', '..')
    : path.resolve(__dirname, '..');
const TILES_DIR = process.env.TILES_DIR || path.join(ROOT_DIR, 'tiles');
const ASSETS_DIR = path.join(ROOT_DIR, 'assets', 'basemaps');
const MAPLIBRE_WORKER_PATH = path.join(
  ROOT_DIR,
  'node_modules',
  'maplibre-gl',
  'dist',
  'maplibre-gl-worker.mjs',
);
const DIST_DIR = path.join(ROOT_DIR, 'dist');
const DOCS_DIR = path.join(ROOT_DIR, 'docs');
const IS_PROD = process.env.NODE_ENV === 'production';
const PORT = Number(process.env.PORT || 5173);

const app = express();
app.use(cors());
app.use(express.json());

let mvtCount = 0;

// Lightweight request logging for API & tile endpoints
app.use((req, res, next) => {
  if (
    req.path.startsWith('/api/') ||
    req.path.startsWith('/tiles/') ||
    req.path.startsWith('/basemap-assets/')
  ) {
    res.on('finish', () => {
      const isMvt = req.path.endsWith('.mvt');
      if (isMvt) mvtCount += 1;
      if (
        res.statusCode >= 400 ||
        req.path.startsWith('/api/') ||
        req.path.endsWith('tilejson.json') ||
        req.path.endsWith('maplibre-gl-worker.mjs') ||
        (isMvt && mvtCount <= 5)
      ) {
        console.log(
          `[protomaps-service] ${req.method} ${req.originalUrl} -> ${res.statusCode} (host=${req.get('host')})`,
        );
      }
    });
  }
  next();
});

const protomaps = new LocalProtomapsService(TILES_DIR);

function getPublicBaseUrl(req: express.Request): string {
  const proto = (req.headers['x-forwarded-proto'] as string) || req.protocol || 'http';
  const host = (req.headers['x-forwarded-host'] as string) || req.get('host') || `localhost:${PORT}`;
  return `${proto}://${host}`;
}

app.get('/favicon.ico', (_req, res) => {
  res.status(204).end();
});

// Serve MapLibre GL JS v6 Web Worker cleanly at a stable same-origin URL
app.get('/basemap-assets/maplibre-gl-worker.mjs', (_req, res) => {
  res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=86400');
  res.sendFile(MAPLIBRE_WORKER_PATH);
});

// Health check
app.get('/api/health', async (_req, res) => {
  const tilesets = await protomaps.listTilesets();
  res.json({
    ok: true,
    service: 'local-protomaps-service',
    tilesDir: protomaps.getTilesDir(),
    tilesetsCount: tilesets.length,
  });
});

// Public runtime configuration for the browser client (read from env / secret at runtime)
app.get('/api/public-config', (_req, res) => {
  const firebase = resolveFirebaseWebConfig();
  if (!firebase) {
    res.status(503).json({
      error:
        'Firebase client config is not set. Provide FIREBASE_WEB_CONFIG_JSON or FIREBASE_API_KEY, FIREBASE_AUTH_DOMAIN, FIREBASE_PROJECT_ID, and FIREBASE_APP_ID at runtime.',
    });
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  res.json({ firebase });
});

// List available local .pmtiles archives
app.get('/api/tilesets', requireAuth, async (_req, res) => {
  try {
    const tilesets = await protomaps.listTilesets();
    res.json({
      tilesDir: protomaps.getTilesDir(),
      tilesets,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// TileJSON 3.0 endpoint for MapLibre vector source
app.get('/tiles/:id/tilejson.json', async (req, res) => {
  try {
    const id = req.params.id;
    const baseTilesUrl = `${getPublicBaseUrl(req)}/tiles/${encodeURIComponent(id)}`;
    const tileJson = await protomaps.getTileJson(id, baseTilesUrl);
    if (!tileJson) {
      res.status(404).json({ error: `Tileset "${id}" not found in ${TILES_DIR}` });
      return;
    }
    res.setHeader('Cache-Control', 'no-cache');
    res.json(tileJson);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Individual vector/raster tile endpoint served directly from local .pmtiles
app.get('/tiles/:id/:z/:x/:y.:ext', async (req, res) => {
  try {
    const { id } = req.params;
    const z = Number.parseInt(req.params.z, 10);
    const x = Number.parseInt(req.params.x, 10);
    const y = Number.parseInt(req.params.y, 10);

    if ([z, x, y].some((n) => Number.isNaN(n) || n < 0)) {
      res.status(400).json({ error: 'Invalid z/x/y tile coordinates' });
      return;
    }

    const tile = await protomaps.getTile(id, z, x, y);
    if (!tile) {
      res.status(204).end();
      return;
    }

    res.setHeader('Content-Type', tile.contentType);
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(tile.data);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Raw PMTiles endpoint with HTTP Range support for direct pmtiles:// clients
app.get('/tiles/:id.pmtiles', async (req, res) => {
  try {
    const archive = await protomaps.getArchive(req.params.id);
    if (!archive) {
      res.status(404).json({ error: 'PMTiles archive not found' });
      return;
    }
    res.setHeader('Accept-Ranges', 'bytes');
    res.sendFile(archive.filePath);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Local Protomaps sprites endpoint
app.get('/basemap-assets/sprites/v4/:file', async (req, res) => {
  const fileName = path.basename(req.params.file);
  const localPath = path.join(ASSETS_DIR, 'sprites', 'v4', fileName);

  try {
    await fs.access(localPath);
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.sendFile(localPath);
  } catch {
    res.status(404).json({ error: 'Sprite asset not found' });
  }
});

// Local Protomaps glyph PBF endpoint (serves from disk, caches additional Unicode ranges on demand)
app.get('/basemap-assets/fonts/:fontstack/:range.pbf', async (req, res) => {
  const fontstack = path.basename(req.params.fontstack);
  const range = path.basename(req.params.range);
  if (!/^[a-zA-Z0-9 _-]+$/.test(fontstack) || !/^\d+-\d+$/.test(range)) {
    res.status(400).end();
    return;
  }

  const localDir = path.join(ASSETS_DIR, 'fonts', fontstack);
  const localFile = path.join(localDir, `${range}.pbf`);

  try {
    await fs.access(localFile);
    res.setHeader('Content-Type', 'application/x-protobuf');
    res.setHeader('Cache-Control', 'public, max-age=604800');
    res.sendFile(localFile);
    return;
  } catch {
    // Attempt on-demand fetch and disk cache for non-Latin glyph ranges
  }

  try {
    const upstreamUrl = `https://protomaps.github.io/basemaps-assets/fonts/${encodeURIComponent(fontstack)}/${range}.pbf`;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 3000);
    const upstream = await fetch(upstreamUrl, { signal: controller.signal });
    clearTimeout(timer);

    if (upstream.ok) {
      const buf = Buffer.from(await upstream.arrayBuffer());
      await fs.mkdir(localDir, { recursive: true });
      await fs.writeFile(localFile, buf);
      res.setHeader('Content-Type', 'application/x-protobuf');
      res.setHeader('Cache-Control', 'public, max-age=604800');
      res.send(buf);
      return;
    }
  } catch {
    // Offline fallback: return 404 gracefully so MapLibre skips missing glyphs
  }

  res.status(404).end();
});

// Forward geocoding: place name / city / coordinates -> location(s)
app.get('/api/geocode', requireAuth, async (req, res) => {
  const q = typeof req.query.q === 'string' ? req.query.q : '';
  const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 6;
  const limit = Number.isNaN(limitRaw) ? 6 : Math.min(Math.max(limitRaw, 1), 10);

  if (!q.trim()) {
    res.json({ query: q, results: [] });
    return;
  }

  try {
    const results = await forwardGeocode(q, limit);
    res.json({ query: q, results });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Reverse geocoding: lat/lon -> human-readable location
app.get('/api/reverse', requireAuth, async (req, res) => {
  const lat = Number.parseFloat(String(req.query.lat ?? ''));
  const lon = Number.parseFloat(String(req.query.lon ?? ''));

  if (Number.isNaN(lat) || Number.isNaN(lon) || lat < -90 || lat > 90 || lon < -180 || lon > 180) {
    res.status(400).json({ error: 'Valid lat and lon query parameters are required' });
    return;
  }

  try {
    const result = await reverseGeocode(lat, lon);
    res.json({ result });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Live ADS-B flights (adsb.lol + routeset enrichment, cached every 10s)
app.get('/api/aviation/flights', requireAuth, async (req, res) => {
  try {
    const carriersRaw = typeof req.query.carriers === 'string' ? req.query.carriers : '';
    const carriers = carriersRaw
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean);
    const includeAll = req.query.all === 'true' || req.query.all === '1';
    const limitRaw = typeof req.query.limit === 'string' ? Number.parseInt(req.query.limit, 10) : 240;
    const limit = Number.isNaN(limitRaw) ? 240 : limitRaw;

    const payload = await getLiveFlights({ carriers, includeAll, limit });
    res.setHeader('Cache-Control', 'no-cache');
    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// On-demand flight route lookup (adsbdb.com primary + hexdb.io fallback, validated against position/heading)
app.get('/api/aviation/route/:callsign', requireAuth, async (req, res) => {
  try {
    const callsign = String(req.params.callsign ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{3,10}$/.test(callsign)) {
      res.status(400).json({ error: 'Invalid callsign' });
      return;
    }
    const entry = await lookupFlightRoute(callsign);
    let origin = entry.origin ?? null;
    let destination = entry.destination ?? null;

    const lat = Number.parseFloat(String(req.query.lat ?? ''));
    const lon = Number.parseFloat(String(req.query.lon ?? ''));
    const hdg = Number.parseFloat(String(req.query.hdg ?? ''));
    const alt = Number.parseFloat(String(req.query.alt ?? ''));
    const vrate = Number.parseFloat(String(req.query.vrate ?? ''));
    const hasPosition = Number.isFinite(lat) && Number.isFinite(lon);

    if (hasPosition && origin && destination) {
      const verified = validateAndOrientRoute(
        lat,
        lon,
        Number.isFinite(hdg) ? hdg : NaN,
        origin,
        destination,
        Number.isFinite(alt) ? alt : undefined,
        Number.isFinite(vrate) ? vrate : undefined,
      );
      if (verified) {
        origin = verified.origin;
        destination = verified.destination;
      } else {
        origin = null;
        destination = null;
      }
    }

    res.setHeader('Cache-Control', hasPosition ? 'no-cache' : 'public, max-age=1800');
    res.json({
      callsign,
      origin,
      destination,
      carrierName: entry.carrierName ?? null,
      routeSource: origin && destination ? (entry.routeSource ?? null) : null,
    });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// On-demand aircraft photo & model metadata (Planespotters livery + adsbdb model + Wikipedia type fallback)
app.get('/api/aviation/aircraft/:hex', requireAuth, async (req, res) => {
  try {
    const hex = String(req.params.hex ?? '').trim().toLowerCase();
    if (!/^[a-z0-9-]{2,24}$/.test(hex)) {
      res.status(400).json({ error: 'Invalid aircraft identifier' });
      return;
    }
    const reg = typeof req.query.reg === 'string' ? req.query.reg : undefined;
    const type = typeof req.query.type === 'string' ? req.query.type : undefined;
    const media = await lookupAircraftMedia({ hex, reg, type });
    res.setHeader(
      'Cache-Control',
      media.photoUrl || media.liveryImageUrl ? 'public, max-age=3600' : 'public, max-age=300',
    );
    res.json(media);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// On-demand single-airport METAR lookup (for non-hub route endpoints)
app.get('/api/aviation/metar/:icao', requireAuth, async (req, res) => {
  try {
    const icao = String(req.params.icao ?? '').trim().toUpperCase();
    if (!/^[A-Z0-9]{3,4}$/.test(icao)) {
      res.status(400).json({ error: 'Invalid ICAO code' });
      return;
    }
    const metar = await lookupAirportMetar(icao);
    res.setHeader('Cache-Control', 'public, max-age=180');
    res.json({ icao, metar });
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Live Aviation Weather: METARs, global SIGMETs, RainViewer radar meta & airport catalog
app.get('/api/aviation/weather', requireAuth, async (_req, res) => {
  try {
    const payload = await getAviationWeather();
    res.setHeader('Cache-Control', 'public, max-age=60');
    res.json(payload);
  } catch (err) {
    res.status(500).json({ error: (err as Error).message });
  }
});

// Same-origin proxy for RainViewer live precipitation radar raster tiles
app.get('/api/aviation/radar/:z/:x/:y.png', async (req, res) => {
  try {
    const weather = await getAviationWeather();
    if (!weather.radar) {
      res.status(204).end();
      return;
    }
    const { z, x, y } = req.params;
    const zNum = Number.parseInt(z, 10);
    // RainViewer free radar tiles cap at z7 (z8+ returns a "Zoom Level Not Supported" PNG)
    if (!Number.isFinite(zNum) || zNum < 0 || zNum > 7) {
      res.status(204).end();
      return;
    }
    const upstreamUrl = weather.radar.tileUrlTemplate
      .replace('{z}', encodeURIComponent(z))
      .replace('{x}', encodeURIComponent(x))
      .replace('{y}', encodeURIComponent(y));

    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 4000);
    const upstream = await fetch(upstreamUrl, { signal: controller.signal });
    clearTimeout(timer);

    if (!upstream.ok) {
      res.status(204).end();
      return;
    }
    const buf = Buffer.from(await upstream.arrayBuffer());
    res.setHeader('Content-Type', 'image/png');
    res.setHeader('Cache-Control', 'public, max-age=300');
    res.send(buf);
  } catch {
    res.status(204).end();
  }
});

// Serve interactive Archify system architecture diagram & static SVG
app.get('/architecture', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(DOCS_DIR, 'architecture.html'));
});

app.get('/architecture.svg', (_req, res) => {
  res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(DOCS_DIR, 'architecture.svg'));
});

app.get('/architecture-diagnosis', (_req, res) => {
  res.setHeader('Content-Type', 'text/html; charset=utf-8');
  res.setHeader('Cache-Control', 'public, max-age=3600');
  res.sendFile(path.join(DOCS_DIR, 'architecture-diagnosis.html'));
});

async function start(): Promise<void> {
  const httpServer = http.createServer(app);

  if (IS_PROD) {
    app.use(express.static(DIST_DIR));
    app.get('/{*splat}', (_req, res) => {
      res.sendFile(path.join(DIST_DIR, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      root: ROOT_DIR,
      server: {
        middlewareMode: true,
        allowedHosts: true,
        hmr: {
          server: httpServer,
        },
      },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  const tilesets = await protomaps.listTilesets();
  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`[app] Mercator Tile Explorer + Local Protomaps running on http://localhost:${PORT}`);
    console.log(`[protomaps-service] Tiles directory: ${TILES_DIR}`);
    console.log(
      `[protomaps-service] Loaded ${tilesets.length} local archive(s): ${tilesets.map((t) => `${t.id} (z${t.minZoom}-z${t.maxZoom}, ${(t.sizeBytes / (1024 * 1024)).toFixed(1)} MB)`).join(', ') || 'none'}`,
    );
  });
}

start().catch((err) => {
  console.error('[app] Failed to start:', err);
  process.exit(1);
});
