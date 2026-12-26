import type {
  Feature,
  FeatureCollection,
  LineString,
  Point,
  Polygon,
} from 'geojson';

export const MAX_MERCATOR_LAT = 85.05112877980659;
export const MIN_GRID_ZOOM = 4;
export const MAX_GRID_ZOOM = 15;

/**
 * Matches the Web Mercator tile-grid zoom level (Z) to the current MapLibre
 * camera zoom, clamped to Z4–Z15 so the grid starts at Z4 on globe/wide views
 * and refines as you zoom in.
 */
export function mapZoomToGridZoom(mapZoom: number): number {
  if (!Number.isFinite(mapZoom)) return MIN_GRID_ZOOM;
  return Math.max(MIN_GRID_ZOOM, Math.min(MAX_GRID_ZOOM, Math.round(mapZoom)));
}

export interface TileCoord {
  z: number;
  x: number;
  y: number;
}

export interface TileBounds {
  west: number;
  south: number;
  east: number;
  north: number;
}

export function clampLat(lat: number): number {
  return Math.max(-MAX_MERCATOR_LAT, Math.min(MAX_MERCATOR_LAT, lat));
}

export function normalizeLon(lon: number): number {
  let wrapped = ((lon + 180) % 360 + 360) % 360 - 180;
  if (wrapped === -180 && lon > 0) wrapped = 180;
  return wrapped;
}

export function latLonToTile(lat: number, lon: number, z: number): TileCoord {
  const n = Math.pow(2, z);
  const clampedLat = clampLat(lat);
  const wrappedLon = normalizeLon(lon);
  const latRad = (clampedLat * Math.PI) / 180;

  let x = Math.floor(((wrappedLon + 180) / 360) * n);
  let y = Math.floor(
    ((1 - Math.log(Math.tan(latRad) + 1 / Math.cos(latRad)) / Math.PI) / 2) * n,
  );

  x = Math.max(0, Math.min(n - 1, x));
  y = Math.max(0, Math.min(n - 1, y));

  return { z, x, y };
}

export function tileXToLon(x: number, z: number): number {
  return (x / Math.pow(2, z)) * 360 - 180;
}

export function tileYToLat(y: number, z: number): number {
  const n = Math.PI - (2 * Math.PI * y) / Math.pow(2, z);
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}

export function tileToBounds(tile: TileCoord): TileBounds {
  const west = tileXToLon(tile.x, tile.z);
  const east = tileXToLon(tile.x + 1, tile.z);
  const north = tileYToLat(tile.y, tile.z);
  const south = tileYToLat(tile.y + 1, tile.z);
  return { west, south, east, north };
}

export function tileToCenter(tile: TileCoord): { lat: number; lon: number } {
  const bounds = tileToBounds(tile);
  return {
    lon: (bounds.west + bounds.east) / 2,
    lat: (bounds.south + bounds.north) / 2,
  };
}

export function tileToQuadkey(tile: TileCoord): string {
  let quadkey = '';
  for (let i = tile.z; i > 0; i--) {
    let digit = 0;
    const mask = 1 << (i - 1);
    if ((tile.x & mask) !== 0) digit += 1;
    if ((tile.y & mask) !== 0) digit += 2;
    quadkey += digit.toString();
  }
  return quadkey || '0';
}

export function tileSpanKm(tile: TileCoord): { widthKm: number; heightKm: number } {
  const bounds = tileToBounds(tile);
  const midLat = (bounds.north + bounds.south) / 2;
  const earthCircumference = 40075.016686;
  const widthKm =
    (earthCircumference * Math.cos((midLat * Math.PI) / 180)) / Math.pow(2, tile.z);
  const heightKm = Math.abs(bounds.north - bounds.south) * 111.132;
  return {
    widthKm: Math.max(0.1, widthKm),
    heightKm: Math.max(0.1, heightKm),
  };
}

/**
 * Generates a densified GeoJSON polygon for a Web Mercator tile so its edges
 * conform cleanly to the curved 3D globe surface as well as the flat 2D map.
 */
export function tileToPolygonFeature(tile: TileCoord): Feature<Polygon> {
  const { west, south, east, north } = tileToBounds(tile);
  const steps = Math.max(4, Math.min(16, Math.ceil((east - west) / 2)));
  const ring: [number, number][] = [];

  // Bottom edge (west -> east along south parallel)
  for (let i = 0; i < steps; i++) {
    ring.push([west + ((east - west) * i) / steps, south]);
  }
  // Right edge (south -> north along east meridian)
  for (let i = 0; i < steps; i++) {
    ring.push([east, south + ((north - south) * i) / steps]);
  }
  // Top edge (east -> west along north parallel)
  for (let i = 0; i < steps; i++) {
    ring.push([east - ((east - west) * i) / steps, north]);
  }
  // Left edge (north -> south along west meridian)
  for (let i = 0; i <= steps; i++) {
    ring.push([west, north - ((north - south) * i) / steps]);
  }

  return {
    type: 'Feature',
    properties: {
      z: tile.z,
      x: tile.x,
      y: tile.y,
      label: `${tile.z}/${tile.x}/${tile.y}`,
      quadkey: tileToQuadkey(tile),
    },
    geometry: {
      type: 'Polygon',
      coordinates: [ring],
    },
  };
}

export function tileToLabelFeature(tile: TileCoord): Feature<Point> {
  const center = tileToCenter(tile);
  return {
    type: 'Feature',
    properties: {
      z: tile.z,
      x: tile.x,
      y: tile.y,
      label: `${tile.z}/${tile.x}/${tile.y}`,
    },
    geometry: {
      type: 'Point',
      coordinates: [center.lon, center.lat],
    },
  };
}

export interface GridGeoJsonBundle {
  lines: FeatureCollection<LineString>;
  labels: FeatureCollection<Point>;
}

/**
 * Generates densified Web Mercator tile grid lines (meridians & Mercator parallels)
 * that curve smoothly around the 3D globe and remain razor-sharp on the 2D map.
 */
export function generateMercatorGridGeoJson(
  z: number,
  viewport?: TileBounds,
  includeLabels = true,
  fallbackCenter?: { lat: number; lon: number },
): GridGeoJsonBundle {
  const n = Math.pow(2, z);
  let minX = 0;
  let maxX = n;
  let minY = 0;
  let maxY = n;

  if (z > 5) {
    const pad = 2;
    const maxSpan = 48;

    if (
      viewport &&
      Number.isFinite(viewport.west) &&
      Number.isFinite(viewport.east) &&
      viewport.east - viewport.west < 170
    ) {
      const nw = latLonToTile(viewport.north, viewport.west, z);
      const se = latLonToTile(viewport.south, viewport.east, z);
      minX = Math.max(0, Math.min(nw.x, se.x) - pad);
      maxX = Math.min(n, Math.max(nw.x, se.x) + 1 + pad);
      minY = Math.max(0, Math.min(nw.y, se.y) - pad);
      maxY = Math.min(n, Math.max(nw.y, se.y) + 1 + pad);
    } else if (z > 6) {
      const center = fallbackCenter ?? { lat: 20, lon: 15 };
      const cTile = latLonToTile(center.lat, center.lon, z);
      const half = Math.floor(maxSpan / 2);
      minX = Math.max(0, cTile.x - half);
      maxX = Math.min(n, cTile.x + half);
      minY = Math.max(0, cTile.y - half);
      maxY = Math.min(n, cTile.y + half);
    }

    if (z > 6 || (maxX - minX < n && maxY - minY < n)) {
      if (maxX - minX > maxSpan) {
        const midX = Math.floor((minX + maxX) / 2);
        minX = Math.max(0, midX - maxSpan / 2);
        maxX = Math.min(n, midX + maxSpan / 2);
      }
      if (maxY - minY > maxSpan) {
        const midY = Math.floor((minY + maxY) / 2);
        minY = Math.max(0, midY - maxSpan / 2);
        maxY = Math.min(n, midY + maxSpan / 2);
      }
    }
  }

  const lineFeatures: Feature<LineString>[] = [];
  const southLat = tileYToLat(maxY, z);
  const northLat = tileYToLat(minY, z);
  const westLon = tileXToLon(minX, z);
  const eastLon = tileXToLon(maxX, z);

  // Densified vertical meridians (constant X) so lines curve cleanly on 3D globe
  const latSpan = Math.abs(northLat - southLat);
  const vSteps = Math.max(2, Math.min(36, Math.ceil(latSpan / 5)));
  for (let x = minX; x <= maxX; x++) {
    const lon = tileXToLon(x, z);
    const coords: [number, number][] = [];
    for (let i = 0; i <= vSteps; i++) {
      coords.push([lon, southLat + ((northLat - southLat) * i) / vSteps]);
    }
    lineFeatures.push({
      type: 'Feature',
      properties: { axis: 'x', index: x },
      geometry: {
        type: 'LineString',
        coordinates: coords,
      },
    });
  }

  // Densified horizontal Mercator parallels (constant Y) so parallels hug the 3D sphere
  const lonSpan = Math.abs(eastLon - westLon);
  const hSteps = Math.max(2, Math.min(72, Math.ceil(lonSpan / 5)));
  for (let y = minY; y <= maxY; y++) {
    const lat = tileYToLat(y, z);
    const coords: [number, number][] = [];
    for (let i = 0; i <= hSteps; i++) {
      coords.push([westLon + ((eastLon - westLon) * i) / hSteps, lat]);
    }
    lineFeatures.push({
      type: 'Feature',
      properties: { axis: 'y', index: y },
      geometry: {
        type: 'LineString',
        coordinates: coords,
      },
    });
  }

  const labelFeatures: Feature<Point>[] = [];
  const totalVisibleCells = (maxX - minX) * (maxY - minY);
  if (includeLabels && totalVisibleCells <= 1024) {
    for (let x = minX; x < maxX; x++) {
      for (let y = minY; y < maxY; y++) {
        labelFeatures.push(tileToLabelFeature({ z, x, y }));
      }
    }
  }

  return {
    lines: {
      type: 'FeatureCollection',
      features: lineFeatures,
    },
    labels: {
      type: 'FeatureCollection',
      features: labelFeatures,
    },
  };
}
