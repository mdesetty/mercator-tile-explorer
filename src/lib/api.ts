import { WORLD_PLACES, type OfflinePlace } from '../../server/worldCities';

export interface TilesetSummary {
  id: string;
  fileName: string;
  sizeBytes: number;
  minZoom: number;
  maxZoom: number;
  bounds: [number, number, number, number];
  center: [number, number, number];
  tileType: string;
  name: string;
  description: string;
  attribution: string;
  version: string;
}

export interface GeocodeResult {
  name: string;
  displayName: string;
  country?: string;
  region?: string;
  lat: number;
  lon: number;
  boundingBox?: [number, number, number, number];
  type: string;
  source: 'nominatim' | 'offline';
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim();
}

function haversineKm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const R = 6371;
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLon = ((lon2 - lon1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return R * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function toOfflineResult(place: OfflinePlace): GeocodeResult {
  const parts = [place.name];
  if (place.region && place.region !== place.name) parts.push(place.region);
  if (place.country && place.country !== place.name) parts.push(place.country);
  return {
    name: place.name,
    displayName: parts.join(', '),
    country: place.country,
    region: place.region,
    lat: place.lat,
    lon: place.lon,
    type: place.type,
    source: 'offline',
  };
}

function clientOfflineSearch(query: string, limit = 6): GeocodeResult[] {
  const coordMatch = query
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (coordMatch) {
    const lat = Number.parseFloat(coordMatch[1]);
    const lon = Number.parseFloat(coordMatch[2]);
    if (!Number.isNaN(lat) && !Number.isNaN(lon) && Math.abs(lat) <= 85.0511 && Math.abs(lon) <= 180) {
      return [clientOfflineReverse(lat, lon)];
    }
  }

  const q = normalize(query);
  if (!q) return [];
  const scored: { place: OfflinePlace; score: number }[] = [];
  for (const place of WORLD_PLACES) {
    const nameNorm = normalize(place.name);
    const countryNorm = normalize(place.country);
    const aliases = (place.aliases || []).map(normalize);
    let score = 0;
    if (nameNorm === q || aliases.includes(q)) score = 100;
    else if (nameNorm.startsWith(q) || aliases.some((a) => a.startsWith(q))) score = 80;
    else if (nameNorm.includes(q) || aliases.some((a) => a.includes(q))) score = 60;
    else if (countryNorm.startsWith(q)) score = 40;
    if (score > 0) scored.push({ place, score });
  }
  scored.sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name));
  return scored.slice(0, limit).map((s) => toOfflineResult(s.place));
}

function clientOfflineReverse(lat: number, lon: number): GeocodeResult {
  let nearest = WORLD_PLACES[0];
  let bestDist = Infinity;
  for (const place of WORLD_PLACES) {
    const d = haversineKm(lat, lon, place.lat, place.lon);
    if (d < bestDist) {
      bestDist = d;
      nearest = place;
    }
  }
  if (bestDist <= 120) {
    return { ...toOfflineResult(nearest), lat, lon };
  }
  if (bestDist <= 850) {
    return {
      name: `Near ${nearest.name}`,
      displayName: `~${Math.round(bestDist)} km from ${nearest.name}, ${nearest.country}`,
      country: nearest.country,
      region: nearest.region,
      lat,
      lon,
      type: 'region',
      source: 'offline',
    };
  }
  const ns = lat >= 0 ? 'N' : 'S';
  const ew = lon >= 0 ? 'E' : 'W';
  return {
    name: 'Open Ocean / Remote Area',
    displayName: `${Math.abs(lat).toFixed(3)}°${ns}, ${Math.abs(lon).toFixed(3)}°${ew} (nearest: ${nearest.name})`,
    lat,
    lon,
    type: 'coordinates',
    source: 'offline',
  };
}

export async function fetchTilesets(): Promise<{
  tilesDir: string;
  tilesets: TilesetSummary[];
}> {
  const res = await fetch('/api/tilesets');
  if (!res.ok) {
    throw new Error(`Failed to fetch local Protomaps tilesets (${res.status})`);
  }
  return res.json();
}

export async function geocodeLocation(
  query: string,
  limit = 6,
  signal?: AbortSignal,
): Promise<GeocodeResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  try {
    const res = await fetch(
      `/api/geocode?q=${encodeURIComponent(trimmed)}&limit=${limit}`,
      { signal },
    );
    if (res.ok) {
      const data = (await res.json()) as { results: GeocodeResult[] };
      if (data.results && data.results.length > 0) {
        return data.results;
      }
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
  }

  return clientOfflineSearch(trimmed, limit);
}

export async function reverseGeocodePoint(
  lat: number,
  lon: number,
  signal?: AbortSignal,
): Promise<GeocodeResult> {
  try {
    const res = await fetch(
      `/api/reverse?lat=${encodeURIComponent(lat.toFixed(6))}&lon=${encodeURIComponent(lon.toFixed(6))}`,
      { signal },
    );
    if (res.ok) {
      const data = (await res.json()) as { result: GeocodeResult };
      if (data.result) return data.result;
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
  }

  return clientOfflineReverse(lat, lon);
}
