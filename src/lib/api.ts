import { MAJOR_AIRPORTS, findAirportByCode } from '../../server/airports';
import { WORLD_PLACES, type OfflinePlace } from '../../server/worldCities';
import type {
  AirportRef,
  AviationWeatherPayload,
  LiveFlightsResponse,
} from '../types/dispatch';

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
  const trimmed = query.trim();

  // Direct ICAO / IATA airport code match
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

  const coordMatch = trimmed.match(/^(-?\d+(?:\.\d+)?)\s*[,;\s]\s*(-?\d+(?:\.\d+)?)$/);
  if (coordMatch) {
    const lat = Number.parseFloat(coordMatch[1]);
    const lon = Number.parseFloat(coordMatch[2]);
    if (!Number.isNaN(lat) && !Number.isNaN(lon) && Math.abs(lat) <= 85.0511 && Math.abs(lon) <= 180) {
      return [clientOfflineReverse(lat, lon)];
    }
  }

  const q = normalize(trimmed);
  if (!q) return [];
  const scored: { result: GeocodeResult; score: number }[] = [];

  for (const ap of MAJOR_AIRPORTS) {
    const icao = ap.icao.toLowerCase();
    const iata = (ap.iata || '').toLowerCase();
    const name = normalize(ap.name);
    if (icao.startsWith(q) || (iata && iata === q) || name.includes(q)) {
      scored.push({
        result: {
          name: `${ap.icao}${ap.iata ? ` (${ap.iata})` : ''} · ${ap.name}`,
          displayName: `${ap.name}, ${ap.city}, ${ap.country}`,
          country: ap.country,
          lat: ap.lat,
          lon: ap.lon,
          type: 'airport',
          source: 'offline',
        },
        score: icao === q || iata === q ? 110 : 75,
      });
    }
  }

  for (const place of WORLD_PLACES) {
    const nameNorm = normalize(place.name);
    const countryNorm = normalize(place.country);
    const aliases = (place.aliases || []).map(normalize);
    let score = 0;
    if (nameNorm === q || aliases.includes(q)) score = 100;
    else if (nameNorm.startsWith(q) || aliases.some((a) => a.startsWith(q))) score = 80;
    else if (nameNorm.includes(q) || aliases.some((a) => a.includes(q))) score = 60;
    else if (countryNorm.startsWith(q)) score = 40;
    if (score > 0) scored.push({ result: toOfflineResult(place), score });
  }

  scored.sort((a, b) => b.score - a.score || a.result.name.localeCompare(b.result.name));
  return scored.slice(0, limit).map((s) => s.result);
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
    name: 'Open Ocean / Oceanic FIR',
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

export async function fetchLiveFlights(
  carriers: string[],
  includeAll: boolean,
  signal?: AbortSignal,
): Promise<LiveFlightsResponse> {
  const params = new URLSearchParams();
  if (carriers.length > 0) params.set('carriers', carriers.join(','));
  if (includeAll) params.set('all', 'true');
  const res = await fetch(`/api/aviation/flights?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(`Live ADS-B feed error (${res.status})`);
  }
  return res.json();
}

export async function fetchAviationWeather(
  signal?: AbortSignal,
): Promise<AviationWeatherPayload> {
  try {
    const res = await fetch('/api/aviation/weather', { signal });
    if (res.ok) {
      return await res.json();
    }
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
  }

  return {
    updatedAtMs: Date.now(),
    airports: MAJOR_AIRPORTS,
    sigmets: [],
    radar: null,
  };
}

export interface FlightRouteLookupResponse {
  callsign: string;
  origin: AirportRef | null;
  destination: AirportRef | null;
  carrierName: string | null;
  routeSource: 'adsbdb' | 'hexdb' | null;
}

export async function fetchFlightRoute(
  callsign: string,
  pos?: {
    lat: number;
    lon: number;
    headingDeg: number;
    altitudeFt?: number;
    verticalRateFpm?: number;
  },
  signal?: AbortSignal,
): Promise<FlightRouteLookupResponse | null> {
  try {
    const params = new URLSearchParams();
    if (pos) {
      params.set('lat', pos.lat.toFixed(4));
      params.set('lon', pos.lon.toFixed(4));
      params.set('hdg', String(Math.round(pos.headingDeg)));
      if (typeof pos.altitudeFt === 'number' && Number.isFinite(pos.altitudeFt)) {
        params.set('alt', String(Math.round(pos.altitudeFt)));
      }
      if (typeof pos.verticalRateFpm === 'number' && Number.isFinite(pos.verticalRateFpm)) {
        params.set('vrate', String(Math.round(pos.verticalRateFpm)));
      }
    }
    const qs = params.toString();
    const res = await fetch(
      `/api/aviation/route/${encodeURIComponent(callsign.trim().toUpperCase())}${qs ? `?${qs}` : ''}`,
      { signal },
    );
    if (!res.ok) return null;
    return (await res.json()) as FlightRouteLookupResponse;
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return null;
  }
}
