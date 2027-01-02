import { CARRIER_DIRECTORY, MAJOR_AIRPORTS, findAirportByCode } from '../shared/airports.js';
import type {
  AirportRef,
  AirportStation,
  AlertSeverity,
  AviationWeatherPayload,
  DispatchAlert,
  FlightPhase,
  LiveFlightsResponse,
  MetarReport,
  RadarLayerMeta,
  SigmetHazard,
  TrackableAsset,
  VehicleClass,
} from '../shared/types.js';

const USER_AGENT = 'MercatorFlightDispatch/1.0 (commercial-dispatch-tracker)';

// Major global ADS-B coverage corridors (250nm radius each) polled in parallel
const ADSB_CORRIDORS = [
  { name: 'US-NE', lat: 40.7, lon: -74.0, dist: 250 },
  { name: 'US-MW', lat: 41.8, lon: -87.6, dist: 250 },
  { name: 'US-SE', lat: 33.7, lon: -84.4, dist: 250 },
  { name: 'US-SC', lat: 32.9, lon: -97.0, dist: 250 },
  { name: 'US-W', lat: 36.2, lon: -119.5, dist: 250 },
  { name: 'EU-W', lat: 50.8, lon: 3.5, dist: 250 },
  { name: 'ASIA-E', lat: 35.6, lon: 139.6, dist: 250 },
];

interface RawAdsbAircraft {
  hex?: string;
  flight?: string;
  r?: string;
  t?: string;
  alt_baro?: number | 'ground';
  alt_geom?: number;
  gs?: number;
  track?: number;
  baro_rate?: number;
  squawk?: string;
  lat?: number;
  lon?: number;
}

interface RouteCacheEntry {
  origin?: AirportRef;
  destination?: AirportRef;
  carrierName?: string;
  routeSource?: 'adsbdb' | 'hexdb';
  fetchedAtMs: number;
}

export interface CorridorCacheEntry {
  flights: TrackableAsset[];
  fetchedAtMs: number;
}

const CORRIDOR_STALE_GRACE_MS = 90 * 1000;
const ADSB_CORRIDOR_CONCURRENCY = 3;
const ADSB_BATCH_DELAY_MS = 120;
const ROUTE_ENRICH_BUDGET_MS = 800;

let cachedAdsbFlights: TrackableAsset[] = [];
let adsbFetchedAtMs = 0;
let adsbUpstreamOk = false;
let adsbUpstreamNote: string | undefined;
let adsbFetchInFlight: Promise<void> | null = null;
const corridorCache = new Map<string, CorridorCacheEntry>();

const routeCache = new Map<string, RouteCacheEntry>();
const routeFetchInFlight = new Map<string, Promise<RouteCacheEntry>>();
const airportLookupCache = new Map<string, AirportRef | null>();
const ROUTE_HIT_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours for matched callsigns
const ROUTE_MISS_TTL_MS = 30 * 60 * 1000; // 30 minutes for unknown callsigns
const ADSB_CACHE_TTL_MS = 10 * 1000;

interface FlightTrailEntry {
  callsign: string;
  points: [number, number][];
  lastSeenMs: number;
}
const flightTrailStore = new Map<string, FlightTrailEntry>();
const MAX_TRAIL_POINTS = 30;
const TRAIL_MIN_STEP_NM = 0.6;
const TRAIL_MAX_JUMP_NM = 80;
const TRAIL_STALE_MS = 12 * 60 * 1000;

let cachedWeather: AviationWeatherPayload | null = null;
let weatherFetchedAtMs = 0;
let weatherFetchInFlight: Promise<AviationWeatherPayload> | null = null;
const WEATHER_CACHE_TTL_MS = 180 * 1000;

async function fetchJson<T>(url: string, init?: RequestInit, timeoutMs = 5500): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const res = await fetch(url, {
      ...init,
      headers: {
        'User-Agent': USER_AGENT,
        Accept: 'application/json',
        ...(init?.headers || {}),
      },
      signal: controller.signal,
    });
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return (await res.json()) as T;
  } finally {
    clearTimeout(timer);
  }
}

function haversineNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const dLat = (lat2 - lat1) * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * toRad) *
      Math.cos(lat2 * toRad) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return 3440.065 * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const toRad = Math.PI / 180;
  const phi1 = lat1 * toRad;
  const phi2 = lat2 * toRad;
  const dLon = (lon2 - lon1) * toRad;
  const y = Math.sin(dLon) * Math.cos(phi2);
  const x = Math.cos(phi1) * Math.sin(phi2) - Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLon);
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360;
}

function angleDiffDeg(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

/**
 * Validates that a static crowdsourced callsign route (adsbdb / hexdb) is geospatially
 * consistent with the aircraft's live ADS-B position and heading.
 * - Rejects stale/reused callsign schedules where the aircraft is far outside the O/D corridor.
 * - Automatically swaps origin/destination when the aircraft is flying the opposite return leg
 *   along the same corridor under the same flight number.
 */
function isWithinCorridorEnvelope(dOrig: number, dDest: number, legNm: number): boolean {
  const maxExcessNm = Math.min(180, Math.max(45, legNm * 0.18));
  const excessNm = dOrig + dDest - legNm;
  return excessNm <= maxExcessNm && dOrig <= legNm + maxExcessNm && dDest <= legNm + maxExcessNm;
}

function orientTerminalNearOrigin(
  dOrig: number,
  dDest: number,
  altitudeFt: number | undefined,
  verticalRateFpm: number | undefined,
  diffToOrig: number,
  diffToDest: number,
  origin: AirportRef,
  destination: AirportRef,
): { origin: AirportRef; destination: AirportRef } | null | undefined {
  if (dOrig > 45 || dDest <= 60) return undefined;
  const hasAlt = typeof altitudeFt === 'number' && Number.isFinite(altitudeFt);
  const hasVRate = typeof verticalRateFpm === 'number' && Number.isFinite(verticalRateFpm);
  if (hasAlt && altitudeFt < 20000 && hasVRate && verticalRateFpm <= -250) {
    return { origin: destination, destination: origin };
  }
  if (dOrig > 12 && Number.isFinite(diffToOrig) && diffToOrig <= 55 && diffToDest > 95) {
    return hasVRate && verticalRateFpm >= 300 ? null : { origin: destination, destination: origin };
  }
  return undefined;
}

function orientTerminalNearDestination(
  dOrig: number,
  dDest: number,
  altitudeFt: number | undefined,
  verticalRateFpm: number | undefined,
  diffToOrig: number,
  diffToDest: number,
  origin: AirportRef,
  destination: AirportRef,
): { origin: AirportRef; destination: AirportRef } | undefined {
  if (dDest > 45 || dOrig <= 60) return undefined;
  const hasAlt = typeof altitudeFt === 'number' && Number.isFinite(altitudeFt);
  const hasVRate = typeof verticalRateFpm === 'number' && Number.isFinite(verticalRateFpm);
  if (hasAlt && altitudeFt < 20000 && hasVRate && verticalRateFpm >= 250) {
    return { origin: destination, destination: origin };
  }
  if (dDest > 12 && Number.isFinite(diffToDest) && diffToDest > 105 && diffToOrig <= 65) {
    return { origin: destination, destination: origin };
  }
  return undefined;
}

function orientEnroute(
  dOrig: number,
  dDest: number,
  diffToOrig: number,
  diffToDest: number,
  origin: AirportRef,
  destination: AirportRef,
): { origin: AirportRef; destination: AirportRef } | null | undefined {
  if (dOrig <= 30 || dDest <= 30 || !Number.isFinite(diffToDest)) return undefined;
  if (diffToDest > 105 && diffToOrig <= 65) {
    return { origin: destination, destination: origin };
  }
  return diffToDest > 75 ? null : undefined;
}

export function validateAndOrientRoute(
  lat: number,
  lon: number,
  headingDeg: number,
  origin: AirportRef,
  destination: AirportRef,
  altitudeFt?: number,
  verticalRateFpm?: number,
): { origin: AirportRef; destination: AirportRef } | null {
  const legNm = haversineNm(origin.lat, origin.lon, destination.lat, destination.lon);
  if (legNm < 25) return null;

  const dOrig = haversineNm(lat, lon, origin.lat, origin.lon);
  const dDest = haversineNm(lat, lon, destination.lat, destination.lon);
  if (!isWithinCorridorEnvelope(dOrig, dDest, legNm)) return null;

  const hasHeading = Number.isFinite(headingDeg);
  const diffToDest = hasHeading
    ? angleDiffDeg(headingDeg, bearingDeg(lat, lon, destination.lat, destination.lon))
    : NaN;
  const diffToOrig = hasHeading
    ? angleDiffDeg(headingDeg, bearingDeg(lat, lon, origin.lat, origin.lon))
    : NaN;

  const nearOrig = orientTerminalNearOrigin(
    dOrig, dDest, altitudeFt, verticalRateFpm, diffToOrig, diffToDest, origin, destination,
  );
  if (nearOrig !== undefined) return nearOrig;

  const nearDest = orientTerminalNearDestination(
    dOrig, dDest, altitudeFt, verticalRateFpm, diffToOrig, diffToDest, origin, destination,
  );
  if (nearDest !== undefined) return nearDest;

  const enroute = orientEnroute(dOrig, dDest, diffToOrig, diffToDest, origin, destination);
  return enroute !== undefined ? enroute : { origin, destination };
}

function inferVehicleClass(carrierIcao: string, callsign: string): VehicleClass {
  if (carrierIcao === 'FDX' || carrierIcao === 'UPS' || carrierIcao === 'GTI' || carrierIcao === 'CLX') {
    return 'cargo';
  }
  if (
    carrierIcao === 'EJA' ||
    carrierIcao === 'NJE' ||
    carrierIcao === 'VJT' ||
    carrierIcao === 'LXJ' ||
    /^N\d/.test(callsign)
  ) {
    return 'charter';
  }
  return 'commercial';
}

function inferPhase(altFt: number, vRate: number): FlightPhase {
  if (vRate > 250 && altFt < 33000) return 'climb';
  if (vRate < -250 && altFt < 33000) return 'descent';
  return 'cruise';
}

function evaluateLiveAlerts(ac: RawAdsbAircraft, altFt: number, vRate: number): {
  alerts: DispatchAlert[];
  severity: AlertSeverity;
} {
  const alerts: DispatchAlert[] = [];
  const squawk = ac.squawk?.trim();

  if (squawk === '7700') {
    alerts.push({
      id: `${ac.hex}-7700`,
      code: 'EMERGENCY_SQUAWK',
      severity: 'critical',
      title: 'Squawk 7700 — General Emergency',
      detail: 'Aircraft is transponding emergency code 7700.',
    });
  } else if (squawk === '7500') {
    alerts.push({
      id: `${ac.hex}-7500`,
      code: 'EMERGENCY_SQUAWK',
      severity: 'critical',
      title: 'Squawk 7500 — Unlawful Interference',
      detail: 'Aircraft is transponding security code 7500.',
    });
  } else if (squawk === '7600') {
    alerts.push({
      id: `${ac.hex}-7600`,
      code: 'EMERGENCY_SQUAWK',
      severity: 'warning',
      title: 'Squawk 7600 — Radio Comms Failure',
      detail: 'Aircraft is transponding lost-communications code 7600.',
    });
  }

  if (altFt > 12000 && vRate < -3800) {
    alerts.push({
      id: `${ac.hex}-desc`,
      code: 'RAPID_DESCENT',
      severity: 'advisory',
      title: `Rapid Descent (${vRate} fpm)`,
      detail: 'Vertical descent rate exceeds 3,800 fpm above FL120.',
    });
  }

  let severity: AlertSeverity = 'nominal';
  for (const a of alerts) {
    if (a.severity === 'critical') severity = 'critical';
    else if (a.severity === 'warning' && severity !== 'critical') severity = 'warning';
    else if (a.severity === 'advisory' && severity === 'nominal') severity = 'advisory';
  }
  return { alerts, severity };
}

async function lookupAirportRef(code: string): Promise<AirportRef | undefined> {
  const clean = code.trim().toUpperCase();
  if (!clean) return undefined;

  const known = findAirportByCode(clean);
  if (known) {
    return {
      icao: known.icao,
      iata: known.iata,
      name: known.name,
      lat: known.lat,
      lon: known.lon,
    };
  }

  if (airportLookupCache.has(clean)) {
    return airportLookupCache.get(clean) ?? undefined;
  }

  try {
    const raw = await fetchJson<{
      icao?: string;
      iata?: string;
      airport?: string;
      latitude?: number;
      longitude?: number;
    }>(`https://hexdb.io/api/v1/airport/icao/${encodeURIComponent(clean)}`, undefined, 3200);

    if (raw?.icao && typeof raw.latitude === 'number' && typeof raw.longitude === 'number') {
      const ref: AirportRef = {
        icao: raw.icao.toUpperCase(),
        iata: raw.iata?.toUpperCase(),
        name: raw.airport || raw.icao.toUpperCase(),
        lat: raw.latitude,
        lon: raw.longitude,
      };
      airportLookupCache.set(clean, ref);
      return ref;
    }
  } catch {
    // ignore miss
  }

  airportLookupCache.set(clean, null);
  return undefined;
}

export async function lookupFlightRoute(rawCallsign: string): Promise<RouteCacheEntry> {
  const callsign = rawCallsign.trim().toUpperCase();
  const now = Date.now();
  const cached = routeCache.get(callsign);
  if (cached) {
    const ttl = cached.origin && cached.destination ? ROUTE_HIT_TTL_MS : ROUTE_MISS_TTL_MS;
    if (now - cached.fetchedAtMs < ttl) {
      return cached;
    }
  }

  const inFlight = routeFetchInFlight.get(callsign);
  if (inFlight) return inFlight;

  const promise = (async (): Promise<RouteCacheEntry> => {
    try {
      return await fetchFlightRouteUncached(callsign, now);
    } finally {
      routeFetchInFlight.delete(callsign);
    }
  })();

  routeFetchInFlight.set(callsign, promise);
  return promise;
}

async function fetchFlightRouteUncached(
  callsign: string,
  now: number,
): Promise<RouteCacheEntry> {
  // Primary free route feed: adsbdb.com (returns full origin/destination airport coordinates + airline)
  try {
    const data = await fetchJson<{
      response?:
        | string
        | {
            flightroute?: {
              airline?: { name?: string };
              origin?: {
                icao_code?: string;
                iata_code?: string;
                name?: string;
                latitude?: number;
                longitude?: number;
              };
              destination?: {
                icao_code?: string;
                iata_code?: string;
                name?: string;
                latitude?: number;
                longitude?: number;
              };
            };
          };
    }>(`https://api.adsbdb.com/v0/callsign/${encodeURIComponent(callsign)}`, undefined, 3500);

    if (data?.response && typeof data.response === 'object' && data.response.flightroute) {
      const fr = data.response.flightroute;
      const orig = fr.origin;
      const dest = fr.destination;
      if (
        orig?.icao_code &&
        dest?.icao_code &&
        typeof orig.latitude === 'number' &&
        typeof orig.longitude === 'number' &&
        typeof dest.latitude === 'number' &&
        typeof dest.longitude === 'number'
      ) {
        const entry: RouteCacheEntry = {
          origin: {
            icao: orig.icao_code.toUpperCase(),
            iata: orig.iata_code?.toUpperCase(),
            name: orig.name || orig.icao_code.toUpperCase(),
            lat: orig.latitude,
            lon: orig.longitude,
          },
          destination: {
            icao: dest.icao_code.toUpperCase(),
            iata: dest.iata_code?.toUpperCase(),
            name: dest.name || dest.icao_code.toUpperCase(),
            lat: dest.latitude,
            lon: dest.longitude,
          },
          carrierName: fr.airline?.name,
          routeSource: 'adsbdb',
          fetchedAtMs: now,
        };
        routeCache.set(callsign, entry);
        return entry;
      }
    }
  } catch {
    // fall through to hexdb.io
  }

  // Secondary free fallback: hexdb.io
  try {
    const hexRoute = await fetchJson<{ route?: string }>(
      `https://hexdb.io/api/v1/route/icao/${encodeURIComponent(callsign)}`,
      undefined,
      3000,
    );
    if (hexRoute?.route && hexRoute.route.includes('-')) {
      const parts = hexRoute.route.split('-').map((p) => p.trim()).filter(Boolean);
      if (parts.length >= 2) {
        const [origin, destination] = await Promise.all([
          lookupAirportRef(parts[0]),
          lookupAirportRef(parts[parts.length - 1]),
        ]);
        if (origin && destination) {
          const entry: RouteCacheEntry = {
            origin,
            destination,
            routeSource: 'hexdb',
            fetchedAtMs: now,
          };
          routeCache.set(callsign, entry);
          return entry;
        }
      }
    }
  } catch {
    // ignore miss
  }

  const miss: RouteCacheEntry = { fetchedAtMs: now };
  routeCache.set(callsign, miss);
  return miss;
}

function applyRouteMetrics(flight: TrackableAsset, entry: RouteCacheEntry): void {
  if (!entry.origin || !entry.destination) {
    flight.origin = undefined;
    flight.destination = undefined;
    flight.remainingNm = undefined;
    flight.etaMinutes = undefined;
    return;
  }

  const verified = validateAndOrientRoute(
    flight.lat,
    flight.lon,
    flight.headingDeg,
    entry.origin,
    entry.destination,
    flight.altitudeFt,
    flight.verticalRateFpm,
  );
  if (!verified) {
    // Reject stale/mismatched static callsign route so we never plot a detached line
    flight.origin = undefined;
    flight.destination = undefined;
    flight.remainingNm = undefined;
    flight.etaMinutes = undefined;
    return;
  }

  flight.origin = verified.origin;
  flight.destination = verified.destination;
  if (entry.carrierName && flight.carrierName === flight.carrierIcao) {
    flight.carrierName = entry.carrierName;
  }
  const remNm = Math.round(
    haversineNm(flight.lat, flight.lon, verified.destination.lat, verified.destination.lon),
  );
  flight.remainingNm = remNm;
  if (flight.groundSpeedKts > 60) {
    flight.etaMinutes = Math.round((remNm / flight.groundSpeedKts) * 60);
  }
}

export async function enrichFlightRoutes(flights: TrackableAsset[], maxBatch = 12): Promise<void> {
  const now = Date.now();
  const toQuery: TrackableAsset[] = [];

  for (const f of flights) {
    const cached = routeCache.get(f.callsign);
    if (cached) {
      const ttl = cached.origin && cached.destination ? ROUTE_HIT_TTL_MS : ROUTE_MISS_TTL_MS;
      if (now - cached.fetchedAtMs < ttl) {
        applyRouteMetrics(f, cached);
        continue;
      }
    }
    if (!/^[A-Z]{3}\d/.test(f.callsign)) continue;
    if (toQuery.length < maxBatch) {
      toQuery.push(f);
    }
  }

  if (toQuery.length === 0) return;

  const warmPromise = Promise.allSettled(
    toQuery.map(async (f) => {
      const entry = await lookupFlightRoute(f.callsign);
      applyRouteMetrics(f, entry);
    }),
  );
  warmPromise.catch(() => {});

  let budgetTimer: ReturnType<typeof setTimeout> | undefined;
  const budgetPromise = new Promise<void>((resolve) => {
    budgetTimer = setTimeout(resolve, ROUTE_ENRICH_BUDGET_MS);
  });

  try {
    await Promise.race([warmPromise, budgetPromise]);
  } finally {
    if (budgetTimer !== undefined) {
      clearTimeout(budgetTimer);
    }
  }
}

function recordFlightTrail(
  hex: string,
  callsign: string,
  lon: number,
  lat: number,
  nowMs: number,
): [number, number][] | undefined {
  const pt: [number, number] = [Math.round(lon * 1e4) / 1e4, Math.round(lat * 1e4) / 1e4];
  let entry = flightTrailStore.get(hex);

  if (
    !entry ||
    entry.callsign !== callsign ||
    nowMs - entry.lastSeenMs > TRAIL_STALE_MS ||
    entry.points.length === 0
  ) {
    entry = { callsign, points: [pt], lastSeenMs: nowMs };
    flightTrailStore.set(hex, entry);
    return undefined;
  }

  const last = entry.points[entry.points.length - 1];
  const stepNm = haversineNm(last[1], last[0], lat, lon);
  if (stepNm > TRAIL_MAX_JUMP_NM) {
    entry = { callsign, points: [pt], lastSeenMs: nowMs };
    flightTrailStore.set(hex, entry);
    return undefined;
  }

  if (stepNm >= TRAIL_MIN_STEP_NM) {
    entry.points.push(pt);
    if (entry.points.length > MAX_TRAIL_POINTS) {
      entry.points.splice(0, entry.points.length - MAX_TRAIL_POINTS);
    }
  }

  entry.lastSeenMs = nowMs;
  flightTrailStore.set(hex, entry);
  return entry.points.length >= 2 ? entry.points.slice() : undefined;
}

export interface CorridorMergeOutcome {
  flights: TrackableAsset[];
  freshCorridors: number;
  carriedCorridors: number;
}

export function mergeCorridorSnapshots(
  corridorNames: readonly string[],
  freshByCorridor: ReadonlyMap<string, TrackableAsset[] | null>,
  cache: Map<string, CorridorCacheEntry>,
  nowMs: number,
  graceMs = CORRIDOR_STALE_GRACE_MS,
): CorridorMergeOutcome {
  let freshCorridors = 0;
  let carriedCorridors = 0;

  for (const name of corridorNames) {
    const fresh = freshByCorridor.get(name) ?? null;
    const prev = cache.get(name);
    const prevWithinGrace = Boolean(prev && nowMs - prev.fetchedAtMs <= graceMs);

    if (fresh !== null && fresh.length > 0) {
      cache.set(name, { flights: fresh, fetchedAtMs: nowMs });
      freshCorridors += 1;
    } else if (fresh !== null && fresh.length === 0) {
      if (prevWithinGrace && prev && prev.flights.length > 0) {
        // Hold last known aircraft during a transient empty response
        carriedCorridors += 1;
      } else {
        cache.set(name, { flights: [], fetchedAtMs: nowMs });
        freshCorridors += 1;
      }
    } else if (prevWithinGrace && prev) {
      carriedCorridors += 1;
    } else {
      cache.delete(name);
    }
  }

  const byHex = new Map<string, { flight: TrackableAsset; fetchedAtMs: number }>();
  for (const entry of cache.values()) {
    for (const flight of entry.flights) {
      const existing = byHex.get(flight.id);
      if (!existing || entry.fetchedAtMs >= existing.fetchedAtMs) {
        byHex.set(flight.id, { flight, fetchedAtMs: entry.fetchedAtMs });
      }
    }
  }

  return {
    flights: Array.from(byHex.values(), (v) => v.flight),
    freshCorridors,
    carriedCorridors,
  };
}

function parseCorridorAircraft(rawList: RawAdsbAircraft[], nowMs: number): TrackableAsset[] {
  const flights: TrackableAsset[] = [];

  for (const ac of rawList) {
    if (!ac.hex || typeof ac.lat !== 'number' || typeof ac.lon !== 'number') continue;
    if (ac.alt_baro === 'ground') continue;

    const altFt =
      typeof ac.alt_baro === 'number'
        ? Math.round(ac.alt_baro)
        : typeof ac.alt_geom === 'number'
          ? Math.round(ac.alt_geom)
          : 0;
    if (altFt < 800) continue; // skip surface/taxi traffic

    const callsign = (ac.flight || '').trim().toUpperCase();
    if (!callsign) continue;

    const carrierMatch = callsign.match(/^([A-Z]{3})\d/);
    const carrierIcao = carrierMatch ? carrierMatch[1] : callsign.slice(0, 3);
    const carrierName = CARRIER_DIRECTORY[carrierIcao] || carrierIcao;
    const vRate = typeof ac.baro_rate === 'number' ? Math.round(ac.baro_rate) : 0;
    const gs = typeof ac.gs === 'number' ? Math.round(ac.gs) : 0;
    const heading =
      typeof ac.track === 'number' ? ((Math.round(ac.track) % 360) + 360) % 360 : 0;
    const { alerts, severity } = evaluateLiveAlerts(ac, altFt, vRate);

    flights.push({
      id: ac.hex,
      callsign,
      carrierIcao,
      carrierName,
      vehicleClass: inferVehicleClass(carrierIcao, callsign),
      aircraftType: (ac.t || 'JET').toUpperCase(),
      registration: ac.r,
      lat: ac.lat,
      lon: ac.lon,
      altitudeFt: altFt,
      verticalRateFpm: vRate,
      groundSpeedKts: gs,
      headingDeg: heading,
      squawk: ac.squawk?.trim(),
      phase: inferPhase(altFt, vRate),
      severity,
      alerts,
      source: 'adsb-live',
      updatedAtMs: nowMs,
    });
  }

  return flights;
}

async function refreshAdsbCache(): Promise<void> {
  const now = Date.now();
  const freshByCorridor = new Map<string, TrackableAsset[] | null>();

  for (let i = 0; i < ADSB_CORRIDORS.length; i += ADSB_CORRIDOR_CONCURRENCY) {
    if (i > 0) {
      await new Promise<void>((resolve) => setTimeout(resolve, ADSB_BATCH_DELAY_MS));
    }
    const batch = ADSB_CORRIDORS.slice(i, i + ADSB_CORRIDOR_CONCURRENCY);
    const results = await Promise.allSettled(
      batch.map((c) =>
        fetchJson<{ ac?: RawAdsbAircraft[] }>(
          `https://api.adsb.lol/v2/lat/${c.lat}/lon/${c.lon}/dist/${c.dist}`,
          undefined,
          5000,
        ),
      ),
    );

    for (let j = 0; j < batch.length; j += 1) {
      const corridor = batch[j];
      const r = results[j];
      if (r.status === 'fulfilled' && Array.isArray(r.value?.ac)) {
        freshByCorridor.set(corridor.name, parseCorridorAircraft(r.value.ac, now));
      } else {
        freshByCorridor.set(corridor.name, null);
      }
    }
  }

  const merged = mergeCorridorSnapshots(
    ADSB_CORRIDORS.map((c) => c.name),
    freshByCorridor,
    corridorCache,
    now,
  );

  for (const flight of merged.flights) {
    if (flight.updatedAtMs !== now) continue;
    const trail = recordFlightTrail(flight.id, flight.callsign, flight.lon, flight.lat, now);
    if (trail) {
      flight.trail = trail;
    }
  }
  for (const [hex, entry] of flightTrailStore) {
    if (now - entry.lastSeenMs > TRAIL_STALE_MS) {
      flightTrailStore.delete(hex);
    }
  }

  if (merged.flights.length > 0 || merged.freshCorridors > 0) {
    cachedAdsbFlights = merged.flights;
    adsbFetchedAtMs = now;
    adsbUpstreamOk = merged.freshCorridors > 0 || merged.carriedCorridors > 0;
    if (merged.freshCorridors === ADSB_CORRIDORS.length) {
      adsbUpstreamNote = `Live adsb.lol (${merged.freshCorridors}/${ADSB_CORRIDORS.length} global corridors)`;
    } else if (merged.freshCorridors > 0 && merged.carriedCorridors > 0) {
      adsbUpstreamNote = `Live adsb.lol (${merged.freshCorridors}/${ADSB_CORRIDORS.length} live · ${merged.carriedCorridors} cached)`;
    } else if (merged.freshCorridors > 0) {
      adsbUpstreamNote = `Live adsb.lol (${merged.freshCorridors}/${ADSB_CORRIDORS.length} global corridors)`;
    } else {
      adsbUpstreamNote = `Live adsb.lol (reconnecting — holding ${merged.carriedCorridors} cached corridors)`;
    }
  } else {
    if (now - adsbFetchedAtMs > CORRIDOR_STALE_GRACE_MS) {
      cachedAdsbFlights = [];
    }
    adsbUpstreamOk = false;
    adsbUpstreamNote = 'Live ADS-B upstream temporarily unavailable — try Simulator mode';
  }
}

export async function getLiveFlights(options: {
  carriers: string[];
  includeAll: boolean;
  limit?: number;
}): Promise<LiveFlightsResponse> {
  const now = Date.now();
  if (now - adsbFetchedAtMs > ADSB_CACHE_TTL_MS || cachedAdsbFlights.length === 0) {
    if (!adsbFetchInFlight) {
      adsbFetchInFlight = refreshAdsbCache().finally(() => {
        adsbFetchInFlight = null;
      });
    }
    await adsbFetchInFlight;
  }

  const carrierSet = new Set(options.carriers.map((c) => c.trim().toUpperCase()).filter(Boolean));
  let filtered = options.includeAll || carrierSet.size === 0
    ? cachedAdsbFlights
    : cachedAdsbFlights.filter((f) => carrierSet.has(f.carrierIcao));

  // Sort: critical/warning alerts first, then commercial airliners at cruise altitude
  const sevRank: Record<AlertSeverity, number> = {
    critical: 3,
    warning: 2,
    advisory: 1,
    nominal: 0,
  };
  filtered = [...filtered].sort(
    (a, b) =>
      sevRank[b.severity] - sevRank[a.severity] ||
      (a.vehicleClass === 'commercial' ? -1 : 1) - (b.vehicleClass === 'commercial' ? -1 : 1) ||
      b.altitudeFt - a.altitudeFt,
  );

  const maxItems = Math.min(options.limit ?? 220, 450);
  const sliced = filtered.slice(0, maxItems).map((f) => ({ ...f }));

  // Enrich top visible airline flights with Origin/Destination arcs
  await enrichFlightRoutes(sliced, 24);

  return {
    updatedAtMs: adsbFetchedAtMs || now,
    totalTracked: cachedAdsbFlights.length,
    filteredCount: filtered.length,
    upstreamOk: adsbUpstreamOk,
    upstreamNote: adsbUpstreamNote,
    flights: sliced,
  };
}

function mapSigmetHazardType(raw?: string): SigmetHazard['hazard'] {
  const u = (raw || '').toUpperCase();
  if (u.includes('TS') || u.includes('CONV')) return 'TS';
  if (u.includes('TURB')) return 'TURB';
  if (u.includes('ICE') || u.includes('ICING')) return 'ICE';
  if (u.includes('VA') || u.includes('ASH')) return 'ASH';
  return 'OTHER';
}

interface RawMetarCloud {
  cover?: string;
  base?: number | null;
}

interface RawMetarItem {
  icaoId?: string;
  fltCat?: string;
  temp?: number;
  dewp?: number;
  altim?: number;
  wdir?: number | string;
  wspd?: number;
  wgst?: number;
  visib?: number | string;
  wxString?: string;
  cover?: string;
  clouds?: RawMetarCloud[];
  rawOb?: string;
  reportTime?: string;
}

interface RawSigmetResponse {
  features?: Array<{
    id?: string | number;
    properties?: {
      hazard?: string;
      qualifier?: string;
      firName?: string;
      base?: number;
      top?: number;
      rawSigmet?: string;
    };
    geometry?: { type?: string; coordinates?: unknown };
  }>;
}

interface RawRainViewerResponse {
  host?: string;
  generated?: number;
  radar?: { past?: Array<{ path: string; time: number }> };
}

function parseVisibilitySm(raw: number | string | undefined): number | undefined {
  if (typeof raw === 'number') return Number.isFinite(raw) ? raw : undefined;
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw.trim().toUpperCase().replace(/^P/, '').replace(/\+$/, '').replace(/SM$/, '').trim();
  if (!cleaned) return undefined;
  // Handle mixed fraction like "1 1/2"
  const mixed = cleaned.match(/^(\d+)\s+(\d+)\s*\/\s*(\d+)$/);
  if (mixed) {
    const den = Number(mixed[3]);
    return den > 0 ? Number(mixed[1]) + Number(mixed[2]) / den : undefined;
  }
  // Handle simple fraction like "1/2" or "3/4"
  const frac = cleaned.match(/^(\d+)\s*\/\s*(\d+)$/);
  if (frac) {
    const den = Number(frac[2]);
    return den > 0 ? Number(frac[1]) / den : undefined;
  }
  const num = Number.parseFloat(cleaned);
  return Number.isFinite(num) ? num : undefined;
}

function parseCloudsAndCeiling(
  rawClouds: RawMetarCloud[] | undefined,
): { clouds: MetarReport['clouds']; ceilingFt: number | null | undefined } {
  if (!Array.isArray(rawClouds)) {
    return { clouds: undefined, ceilingFt: undefined };
  }
  const clouds = rawClouds
    .filter((c): c is { cover: string; base?: number | null } => typeof c?.cover === 'string' && c.cover.trim().length > 0)
    .map((c) => ({
      cover: c.cover.trim().toUpperCase(),
      baseFt: typeof c.base === 'number' && Number.isFinite(c.base) ? c.base : undefined,
    }));

  let lowestCeiling: number | null = null;
  for (const layer of clouds) {
    if (
      (layer.cover === 'BKN' || layer.cover === 'OVC' || layer.cover === 'VV') &&
      typeof layer.baseFt === 'number'
    ) {
      if (lowestCeiling === null || layer.baseFt < lowestCeiling) {
        lowestCeiling = layer.baseFt;
      }
    }
  }
  return { clouds, ceilingFt: lowestCeiling };
}

function parseMetarMap(raw: RawMetarItem[] | undefined): Map<string, MetarReport> {
  const metarMap = new Map<string, MetarReport>();
  if (!Array.isArray(raw)) return metarMap;
  for (const m of raw) {
    if (!m?.icaoId) continue;
    const cat = (m.fltCat || 'UNKNOWN').toUpperCase();
    const fltCat: MetarReport['fltCat'] =
      cat === 'VFR' || cat === 'MVFR' || cat === 'IFR' || cat === 'LIFR' ? cat : 'UNKNOWN';
    const visibSm = parseVisibilitySm(m.visib);
    const { clouds, ceilingFt } = parseCloudsAndCeiling(m.clouds);
    const wdirNum =
      typeof m.wdir === 'number' && Number.isFinite(m.wdir) ? m.wdir : undefined;
    const icaoId = m.icaoId.toUpperCase();
    metarMap.set(icaoId, {
      icaoId,
      fltCat,
      tempC: typeof m.temp === 'number' && Number.isFinite(m.temp) ? m.temp : undefined,
      dewpC: typeof m.dewp === 'number' && Number.isFinite(m.dewp) ? m.dewp : undefined,
      altimHpa: typeof m.altim === 'number' && Number.isFinite(m.altim) ? m.altim : undefined,
      windDir: wdirNum,
      windKt: typeof m.wspd === 'number' && Number.isFinite(m.wspd) ? m.wspd : undefined,
      windGustKt: typeof m.wgst === 'number' && Number.isFinite(m.wgst) ? m.wgst : undefined,
      visibSm,
      wxString: m.wxString,
      cover: typeof m.cover === 'string' ? m.cover.trim().toUpperCase() : undefined,
      clouds,
      ceilingFt,
      rawOb: m.rawOb || '',
      reportTime: m.reportTime,
    });
  }
  return metarMap;
}

function extractSigmetRing(geom: { type?: string; coordinates?: unknown } | undefined): [number, number][] | null {
  if (!geom || !geom.coordinates) return null;
  if (geom.type === 'Polygon') {
    const coords = geom.coordinates as [number, number][][];
    return Array.isArray(coords[0]) && coords[0].length >= 4 ? coords[0] : null;
  }
  if (geom.type === 'MultiPolygon') {
    const coords = geom.coordinates as [number, number][][][];
    return Array.isArray(coords[0]?.[0]) && coords[0][0].length >= 4 ? coords[0][0] : null;
  }
  return null;
}

function parseSigmetHazards(raw: RawSigmetResponse | undefined): SigmetHazard[] {
  if (!Array.isArray(raw?.features)) return [];
  const sigmets: SigmetHazard[] = [];
  for (let i = 0; i < raw.features.length; i++) {
    const f = raw.features[i];
    const ring = extractSigmetRing(f.geometry);
    if (!ring) continue;
    const hazard = mapSigmetHazardType(f.properties?.hazard);
    const topFl = typeof f.properties?.top === 'number' ? Math.round(f.properties.top / 100) : undefined;
    const baseFl = typeof f.properties?.base === 'number' ? Math.round(f.properties.base / 100) : undefined;
    sigmets.push({
      id: `sigmet-${f.id ?? i}`,
      hazard,
      severity: hazard === 'TS' || hazard === 'ASH' ? 'critical' : 'warning',
      label: `${hazard} SIGMET${topFl ? ` · TOPS FL${topFl}` : ''}`,
      detail: f.properties?.firName || f.properties?.rawSigmet?.slice(0, 120) || 'Active SIGMET',
      minFl: baseFl,
      maxFl: topFl,
      polygon: ring,
      source: 'live',
    });
  }
  return sigmets;
}

function parseRainViewerRadar(raw: RawRainViewerResponse | undefined): RadarLayerMeta | null {
  const past = raw?.radar?.past;
  if (!raw?.host || !Array.isArray(past) || past.length === 0) return null;
  const latest = past[past.length - 1];
  return {
    host: raw.host,
    latestPath: latest.path,
    tileUrlTemplate: `${raw.host}${latest.path}/256/{z}/{x}/{y}/6/1_1.png`,
    generatedAt: latest.time * 1000,
  };
}

async function fetchLiveWeather(): Promise<AviationWeatherPayload> {
  const now = Date.now();
  const icaoIds = MAJOR_AIRPORTS.map((a) => a.icao).join(',');

  const [metarRes, sigmetRes, radarRes] = await Promise.allSettled([
    fetchJson<RawMetarItem[]>(
      `https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(icaoIds)}&format=json`,
      undefined,
      6000,
    ),
    fetchJson<RawSigmetResponse>('https://aviationweather.gov/api/data/isigmet?format=geojson', undefined, 6000),
    fetchJson<RawRainViewerResponse>('https://api.rainviewer.com/public/weather-maps.json', undefined, 5000),
  ]);

  const metarMap = parseMetarMap(metarRes.status === 'fulfilled' ? metarRes.value : undefined);
  const airports: AirportStation[] = MAJOR_AIRPORTS.map((ap) => ({
    ...ap,
    metar: metarMap.get(ap.icao),
  }));
  const sigmets = parseSigmetHazards(sigmetRes.status === 'fulfilled' ? sigmetRes.value : undefined);
  const radar = parseRainViewerRadar(radarRes.status === 'fulfilled' ? radarRes.value : undefined);

  cachedWeather = { updatedAtMs: now, airports, sigmets, radar };
  weatherFetchedAtMs = now;
  return cachedWeather;
}

export async function getAviationWeather(): Promise<AviationWeatherPayload> {
  const now = Date.now();
  if (cachedWeather && now - weatherFetchedAtMs < WEATHER_CACHE_TTL_MS) {
    return cachedWeather;
  }
  if (!weatherFetchInFlight) {
    weatherFetchInFlight = fetchLiveWeather().finally(() => {
      weatherFetchInFlight = null;
    });
  }
  return weatherFetchInFlight;
}

const singleMetarCache = new Map<string, { metar: MetarReport | null; fetchedAtMs: number }>();

export async function lookupAirportMetar(rawIcao: string): Promise<MetarReport | null> {
  const icao = rawIcao.trim().toUpperCase();
  if (!icao) return null;
  const now = Date.now();

  if (cachedWeather && now - weatherFetchedAtMs < WEATHER_CACHE_TTL_MS) {
    const known = cachedWeather.airports.find((a) => a.icao === icao);
    if (known?.metar) return known.metar;
  }

  const cached = singleMetarCache.get(icao);
  if (cached && now - cached.fetchedAtMs < WEATHER_CACHE_TTL_MS) {
    return cached.metar;
  }

  try {
    const raw = await fetchJson<RawMetarItem[]>(
      `https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(icao)}&format=json`,
      undefined,
      4500,
    );
    const metarMap = parseMetarMap(raw);
    const metar = metarMap.get(icao) ?? null;
    singleMetarCache.set(icao, { metar, fetchedAtMs: now });
    return metar;
  } catch {
    singleMetarCache.set(icao, { metar: null, fetchedAtMs: now });
    return null;
  }
}
