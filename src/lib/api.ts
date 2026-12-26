import { MAJOR_AIRPORTS, findAirportByCode } from '../../shared/airports';
import { WORLD_PLACES, type OfflinePlace } from '../../shared/worldCities';
import { getCurrentIdToken } from './firebase';
import type {
  AircraftMediaResponse,
  AirportRef,
  AviationWeatherPayload,
  LiveFlightsResponse,
  MetarReport,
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

function formatAirportResult(ap: (typeof MAJOR_AIRPORTS)[number]): GeocodeResult {
  return {
    name: `${ap.icao}${ap.iata ? ` (${ap.iata})` : ''} · ${ap.name}`,
    displayName: `${ap.name}, ${ap.city}, ${ap.country}`,
    country: ap.country,
    lat: ap.lat,
    lon: ap.lon,
    type: 'airport',
    source: 'offline',
  };
}

function scoreAirportMatch(ap: (typeof MAJOR_AIRPORTS)[number], q: string): number {
  const icao = ap.icao.toLowerCase();
  const iata = (ap.iata || '').toLowerCase();
  if (icao === q || (iata && iata === q)) return 110;
  if (icao.startsWith(q) || normalize(ap.name).includes(q)) return 75;
  return 0;
}

function scorePlaceMatch(place: OfflinePlace, q: string): number {
  const nameNorm = normalize(place.name);
  const aliases = (place.aliases || []).map(normalize);
  if (nameNorm === q || aliases.includes(q)) return 100;
  if (nameNorm.startsWith(q) || aliases.some((a) => a.startsWith(q))) return 80;
  if (nameNorm.includes(q) || aliases.some((a) => a.includes(q))) return 60;
  if (normalize(place.country).startsWith(q)) return 40;
  return 0;
}

function clientOfflineSearch(query: string, limit = 6): GeocodeResult[] {
  const trimmed = query.trim();
  const airport = findAirportByCode(trimmed);
  if (airport) return [formatAirportResult(airport)];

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
    const score = scoreAirportMatch(ap, q);
    if (score > 0) scored.push({ result: formatAirportResult(ap), score });
  }
  for (const place of WORLD_PLACES) {
    const score = scorePlaceMatch(place, q);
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

async function authFetch(input: string, init: RequestInit = {}): Promise<Response> {
  const token = await getCurrentIdToken(false);
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch(input, { ...init, headers });
  if (res.status === 401 && token) {
    const refreshed = await getCurrentIdToken(true);
    if (refreshed) {
      headers.set('Authorization', `Bearer ${refreshed}`);
      return fetch(input, { ...init, headers });
    }
  }
  return res;
}

export async function fetchTilesets(): Promise<{
  tilesDir: string;
  tilesets: TilesetSummary[];
}> {
  const res = await authFetch('/api/tilesets');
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
    const res = await authFetch(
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
    const res = await authFetch(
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
  const res = await authFetch(`/api/aviation/flights?${params.toString()}`, { signal });
  if (!res.ok) {
    throw new Error(`Live ADS-B feed error (${res.status})`);
  }
  return res.json();
}

export async function fetchAviationWeather(
  signal?: AbortSignal,
): Promise<AviationWeatherPayload> {
  try {
    const res = await authFetch('/api/aviation/weather', { signal });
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
    const res = await authFetch(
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
export type { AircraftMediaResponse };

const aircraftMediaClientCache = new Map<string, AircraftMediaResponse>();

export async function fetchAircraftMedia(
  hex: string,
  meta?: { reg?: string; type?: string },
  signal?: AbortSignal,
): Promise<AircraftMediaResponse | null> {
  const cleanHex = hex.trim().toLowerCase();
  const key = `${cleanHex}|${meta?.reg ?? ''}|${meta?.type ?? ''}`;
  const cached = aircraftMediaClientCache.get(key);
  if (cached) return cached;

  try {
    const params = new URLSearchParams();
    if (meta?.reg) params.set('reg', meta.reg);
    if (meta?.type) params.set('type', meta.type);
    const qs = params.toString();
    const res = await authFetch(
      `/api/aviation/aircraft/${encodeURIComponent(cleanHex)}${qs ? `?${qs}` : ''}`,
      { signal },
    );
    if (!res.ok) return null;
    const data = (await res.json()) as AircraftMediaResponse;
    aircraftMediaClientCache.set(key, data);
    return data;
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return null;
  }
}

const METAR_CLIENT_TTL_MS = 180_000;
const airportMetarClientCache = new Map<
  string,
  { metar: MetarReport | null; fetchedAtMs: number }
>();

export async function fetchAirportMetar(
  icao: string,
  signal?: AbortSignal,
): Promise<MetarReport | null> {
  const clean = icao.trim().toUpperCase();
  if (!clean) return null;
  const now = Date.now();
  const cached = airportMetarClientCache.get(clean);
  if (cached && now - cached.fetchedAtMs < METAR_CLIENT_TTL_MS) {
    return cached.metar;
  }

  try {
    const res = await authFetch(`/api/aviation/metar/${encodeURIComponent(clean)}`, { signal });
    if (!res.ok) return null;
    const data = (await res.json()) as { icao: string; metar: MetarReport | null };
    const metar = data.metar ?? null;
    airportMetarClientCache.set(clean, { metar, fetchedAtMs: now });
    return metar;
  } catch (err) {
    if ((err as Error).name === 'AbortError') throw err;
    return null;
  }
}
