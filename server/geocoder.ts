import { findAirportByCode } from './airports.js';
import { WORLD_PLACES, type OfflinePlace } from './worldCities.js';

export interface GeocodeResult {
  name: string;
  displayName: string;
  country?: string;
  region?: string;
  lat: number;
  lon: number;
  boundingBox?: [number, number, number, number]; // [west, south, east, north]
  type: string;
  source: 'nominatim' | 'offline';
}

const forwardCache = new Map<string, GeocodeResult[]>();
const reverseCache = new Map<string, GeocodeResult>();
const NOMINATIM_BASE = 'https://nominatim.openstreetmap.org';
const USER_AGENT = 'MercatorTileExplorer/1.0 (local-protomaps-app)';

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

function offlineToResult(place: OfflinePlace): GeocodeResult {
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

export function searchOffline(query: string, limit = 6): GeocodeResult[] {
  const q = normalize(query);
  if (!q) return [];

  const scored: { place: OfflinePlace; score: number }[] = [];

  for (const place of WORLD_PLACES) {
    const nameNorm = normalize(place.name);
    const countryNorm = normalize(place.country);
    const regionNorm = place.region ? normalize(place.region) : '';
    const aliases = (place.aliases || []).map(normalize);

    let score = 0;
    if (nameNorm === q || aliases.includes(q)) {
      score = 100;
    } else if (nameNorm.startsWith(q) || aliases.some((a) => a.startsWith(q))) {
      score = 80;
    } else if (nameNorm.includes(q) || aliases.some((a) => a.includes(q))) {
      score = 60;
    } else if (`${nameNorm} ${countryNorm}`.includes(q) || `${nameNorm}, ${countryNorm}`.includes(q)) {
      score = 55;
    } else if (countryNorm === q) {
      score = place.type === 'country' ? 95 : 40;
    } else if (countryNorm.startsWith(q) || regionNorm.startsWith(q)) {
      score = 35;
    }

    if (score > 0) {
      if (place.type === 'city') score += 5;
      scored.push({ place, score });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.place.name.localeCompare(b.place.name));
  return scored.slice(0, limit).map((item) => offlineToResult(item.place));
}

export function reverseOffline(lat: number, lon: number): GeocodeResult {
  let nearest: OfflinePlace = WORLD_PLACES[0];
  let bestDist = Infinity;

  for (const place of WORLD_PLACES) {
    const dist = haversineKm(lat, lon, place.lat, place.lon);
    if (dist < bestDist) {
      bestDist = dist;
      nearest = place;
    }
  }

  if (bestDist <= 120) {
    return {
      ...offlineToResult(nearest),
      lat,
      lon,
    };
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

function parseCoordinateQuery(query: string): { lat: number; lon: number } | null {
  const match = query
    .trim()
    .match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (!match) return null;
  const lat = Number.parseFloat(match[1]);
  const lon = Number.parseFloat(match[2]);
  if (Number.isNaN(lat) || Number.isNaN(lon)) return null;
  if (lat < -85.0511 || lat > 85.0511 || lon < -180 || lon > 180) return null;
  return { lat, lon };
}

async function fetchJsonWithTimeout(url: string, timeoutMs = 4000): Promise<unknown> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      headers: {
        'User-Agent': USER_AGENT,
        'Accept-Language': 'en',
        Accept: 'application/json',
      },
      signal: controller.signal,
    });
    if (!response.ok) {
      throw new Error(`HTTP ${response.status}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

export async function forwardGeocode(query: string, limit = 6): Promise<GeocodeResult[]> {
  const trimmed = query.trim();
  if (!trimmed) return [];

  // Support direct ICAO/IATA airport code lookup (e.g. KJFK, LHR, HND)
  const airport = findAirportByCode(trimmed);
  if (airport) {
    return [
      {
        name: `${airport.icao}${airport.iata ? ` (${airport.iata})` : ''} · ${airport.name}`,
        displayName: `${airport.name}, ${airport.city}, ${airport.country}`,
        country: airport.country,
        lat: airport.lat,
        lon: airport.lon,
        type: 'airport',
        source: 'offline',
      },
    ];
  }

  // Support direct "lat, lon" input
  const coords = parseCoordinateQuery(trimmed);
  if (coords) {
    const reversed = await reverseGeocode(coords.lat, coords.lon);
    return [reversed];
  }

  const cacheKey = `${normalize(trimmed)}|${limit}`;
  const cached = forwardCache.get(cacheKey);
  if (cached) return cached;

  try {
    const url = `${NOMINATIM_BASE}/search?q=${encodeURIComponent(trimmed)}&format=jsonv2&addressdetails=1&limit=${limit}`;
    const raw = (await fetchJsonWithTimeout(url, 4000)) as Array<{
      name?: string;
      display_name?: string;
      lat: string;
      lon: string;
      type?: string;
      addresstype?: string;
      boundingbox?: [string, string, string, string];
      address?: Record<string, string>;
    }>;

    if (Array.isArray(raw) && raw.length > 0) {
      const results: GeocodeResult[] = raw.map((item) => {
        const lat = Number.parseFloat(item.lat);
        const lon = Number.parseFloat(item.lon);
        const address = item.address || {};
        const name =
          item.name ||
          address.city ||
          address.town ||
          address.village ||
          address.state ||
          address.country ||
          (item.display_name ? item.display_name.split(',')[0] : trimmed);

        let boundingBox: [number, number, number, number] | undefined;
        if (item.boundingbox && item.boundingbox.length === 4) {
          const south = Number.parseFloat(item.boundingbox[0]);
          const north = Number.parseFloat(item.boundingbox[1]);
          const west = Number.parseFloat(item.boundingbox[2]);
          const east = Number.parseFloat(item.boundingbox[3]);
          if ([south, north, west, east].every((n) => !Number.isNaN(n))) {
            boundingBox = [west, south, east, north];
          }
        }

        return {
          name,
          displayName: item.display_name || name,
          country: address.country,
          region: address.state || address.region || address.county,
          lat,
          lon,
          boundingBox,
          type: item.addresstype || item.type || 'place',
          source: 'nominatim',
        };
      });

      forwardCache.set(cacheKey, results);
      return results;
    }
  } catch (err) {
    console.warn(`[geocoder] Nominatim search fallback for "${trimmed}":`, (err as Error).message);
  }

  const offline = searchOffline(trimmed, limit);
  if (offline.length > 0) {
    forwardCache.set(cacheKey, offline);
  }
  return offline;
}

export async function reverseGeocode(lat: number, lon: number): Promise<GeocodeResult> {
  const key = `${lat.toFixed(4)},${lon.toFixed(4)}`;
  const cached = reverseCache.get(key);
  if (cached) return cached;

  try {
    const url = `${NOMINATIM_BASE}/reverse?lat=${lat}&lon=${lon}&format=jsonv2&addressdetails=1&zoom=10`;
    const raw = (await fetchJsonWithTimeout(url, 3800)) as {
      error?: string;
      name?: string;
      display_name?: string;
      addresstype?: string;
      type?: string;
      address?: Record<string, string>;
    };

    if (raw && !raw.error && raw.display_name) {
      const address = raw.address || {};
      const primary =
        address.city ||
        address.town ||
        address.village ||
        address.municipality ||
        address.county ||
        address.state ||
        raw.name ||
        address.country ||
        raw.display_name.split(',')[0];

      const result: GeocodeResult = {
        name: primary,
        displayName: raw.display_name,
        country: address.country,
        region: address.state || address.region,
        lat,
        lon,
        type: raw.addresstype || raw.type || 'place',
        source: 'nominatim',
      };
      reverseCache.set(key, result);
      return result;
    }
  } catch (err) {
    console.warn(`[geocoder] Nominatim reverse fallback for (${key}):`, (err as Error).message);
  }

  const fallback = reverseOffline(lat, lon);
  reverseCache.set(key, fallback);
  return fallback;
}
