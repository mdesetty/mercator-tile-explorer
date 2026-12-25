import { CARRIER_DIRECTORY, MAJOR_AIRPORTS, findAirportByCode } from './airports.js';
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
} from './types.js';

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

let cachedAdsbFlights: TrackableAsset[] = [];
let adsbFetchedAtMs = 0;
let adsbUpstreamOk = false;
let adsbUpstreamNote: string | undefined;
let adsbFetchInFlight: Promise<void> | null = null;

const routeCache = new Map<string, RouteCacheEntry>();
const airportLookupCache = new Map<string, AirportRef | null>();
const ROUTE_HIT_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours for matched callsigns
const ROUTE_MISS_TTL_MS = 30 * 60 * 1000; // 30 minutes for unknown callsigns
const ADSB_CACHE_TTL_MS = 10 * 1000;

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
  const excessNm = dOrig + dDest - legNm;

  // Corridor ellipse envelope: accommodates ATC airways & weather deviations while
  // rejecting stale routes from completely different city pairs.
  const maxExcessNm = Math.min(180, Math.max(45, legNm * 0.18));
  if (excessNm > maxExcessNm || dOrig > legNm + maxExcessNm || dDest > legNm + maxExcessNm) {
    return null;
  }

  const hasHeading = Number.isFinite(headingDeg);
  const brgToDest = hasHeading ? bearingDeg(lat, lon, destination.lat, destination.lon) : NaN;
  const brgToOrig = hasHeading ? bearingDeg(lat, lon, origin.lat, origin.lon) : NaN;
  const diffToDest = hasHeading ? angleDiffDeg(headingDeg, brgToDest) : NaN;
  const diffToOrig = hasHeading ? angleDiffDeg(headingDeg, brgToOrig) : NaN;

  const hasAlt = typeof altitudeFt === 'number' && Number.isFinite(altitudeFt);
  const hasVRate = typeof verticalRateFpm === 'number' && Number.isFinite(verticalRateFpm);

  // Terminal area near claimed origin (<= 45 NM): detect descending arrivals tagged backwards
  if (dOrig <= 45 && dDest > 60) {
    if (hasAlt && altitudeFt < 20000 && hasVRate && verticalRateFpm <= -250) {
      return { origin: destination, destination: origin };
    }
    if (dOrig > 12 && hasHeading && diffToOrig <= 55 && diffToDest > 95) {
      if (hasVRate && verticalRateFpm >= 300) {
        return null;
      }
      return { origin: destination, destination: origin };
    }
  }

  // Terminal area near claimed destination (<= 45 NM): detect climbing departures tagged backwards
  if (dDest <= 45 && dOrig > 60) {
    if (hasAlt && altitudeFt < 20000 && hasVRate && verticalRateFpm >= 250) {
      return { origin: destination, destination: origin };
    }
    if (dDest > 12 && hasHeading && diffToDest > 105 && diffToOrig <= 65) {
      return { origin: destination, destination: origin };
    }
  }

  // En-route (> 30 NM from both endpoints): verify track aligns with destination or return leg
  if (dOrig > 30 && dDest > 30 && hasHeading) {
    if (diffToDest > 105 && diffToOrig <= 65) {
      return { origin: destination, destination: origin };
    }
    if (diffToDest > 75) {
      return null;
    }
  }

  return { origin, destination };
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

  await Promise.allSettled(
    toQuery.map(async (f) => {
      const entry = await lookupFlightRoute(f.callsign);
      applyRouteMetrics(f, entry);
    }),
  );
}

async function refreshAdsbCache(): Promise<void> {
  const now = Date.now();
  const results = await Promise.allSettled(
    ADSB_CORRIDORS.map((c) =>
      fetchJson<{ ac?: RawAdsbAircraft[] }>(
        `https://api.adsb.lol/v2/lat/${c.lat}/lon/${c.lon}/dist/${c.dist}`,
        undefined,
        5000,
      ),
    ),
  );

  const byHex = new Map<string, TrackableAsset>();
  let succeeded = 0;

  for (const r of results) {
    if (r.status !== 'fulfilled' || !Array.isArray(r.value?.ac)) continue;
    succeeded += 1;

    for (const ac of r.value.ac) {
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
      const heading = typeof ac.track === 'number' ? Math.round(ac.track) % 360 : 0;
      const { alerts, severity } = evaluateLiveAlerts(ac, altFt, vRate);

      byHex.set(ac.hex, {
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
        updatedAtMs: now,
      });
    }
  }

  if (succeeded > 0) {
    cachedAdsbFlights = Array.from(byHex.values());
    adsbFetchedAtMs = now;
    adsbUpstreamOk = true;
    adsbUpstreamNote = `Live adsb.lol (${succeeded}/${ADSB_CORRIDORS.length} global corridors)`;
  } else {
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

async function fetchLiveWeather(): Promise<AviationWeatherPayload> {
  const now = Date.now();
  const icaoIds = MAJOR_AIRPORTS.map((a) => a.icao).join(',');

  const [metarRes, sigmetRes, radarRes] = await Promise.allSettled([
    fetchJson<
      Array<{
        icaoId?: string;
        fltCat?: string;
        temp?: number;
        wdir?: number;
        wspd?: number;
        wgst?: number;
        visib?: number | string;
        wxString?: string;
        rawOb?: string;
        reportTime?: string;
      }>
    >(`https://aviationweather.gov/api/data/metar?ids=${encodeURIComponent(icaoIds)}&format=json`, undefined, 6000),
    fetchJson<{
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
        geometry?: {
          type?: string;
          coordinates?: unknown;
        };
      }>;
    }>('https://aviationweather.gov/api/data/isigmet?format=geojson', undefined, 6000),
    fetchJson<{
      host?: string;
      generated?: number;
      radar?: { past?: Array<{ path: string; time: number }> };
    }>('https://api.rainviewer.com/public/weather-maps.json', undefined, 5000),
  ]);

  // 1. Attach live METARs to airports
  const metarMap = new Map<string, MetarReport>();
  if (metarRes.status === 'fulfilled' && Array.isArray(metarRes.value)) {
    for (const m of metarRes.value) {
      if (!m?.icaoId) continue;
      const cat = (m.fltCat || 'UNKNOWN').toUpperCase();
      const fltCat: MetarReport['fltCat'] =
        cat === 'VFR' || cat === 'MVFR' || cat === 'IFR' || cat === 'LIFR' ? cat : 'UNKNOWN';
      const visibNum =
        typeof m.visib === 'number'
          ? m.visib
          : typeof m.visib === 'string'
            ? Number.parseFloat(m.visib.replace('+', ''))
            : undefined;
      metarMap.set(m.icaoId.toUpperCase(), {
        icaoId: m.icaoId.toUpperCase(),
        fltCat,
        tempC: typeof m.temp === 'number' ? m.temp : undefined,
        windDir: typeof m.wdir === 'number' ? m.wdir : undefined,
        windKt: typeof m.wspd === 'number' ? m.wspd : undefined,
        windGustKt: typeof m.wgst === 'number' ? m.wgst : undefined,
        visibSm: Number.isFinite(visibNum) ? visibNum : undefined,
        wxString: m.wxString,
        rawOb: m.rawOb || '',
        reportTime: m.reportTime,
      });
    }
  }

  const airports: AirportStation[] = MAJOR_AIRPORTS.map((ap) => ({
    ...ap,
    metar: metarMap.get(ap.icao),
  }));

  // 2. Parse global SIGMET polygons
  const sigmets: SigmetHazard[] = [];
  if (sigmetRes.status === 'fulfilled' && Array.isArray(sigmetRes.value?.features)) {
    for (let i = 0; i < sigmetRes.value.features.length; i++) {
      const f = sigmetRes.value.features[i];
      const geom = f.geometry;
      if (!geom || !geom.coordinates) continue;

      let ring: [number, number][] | null = null;
      if (geom.type === 'Polygon') {
        const coords = geom.coordinates as [number, number][][];
        if (Array.isArray(coords[0]) && coords[0].length >= 4) {
          ring = coords[0];
        }
      } else if (geom.type === 'MultiPolygon') {
        const coords = geom.coordinates as [number, number][][][];
        if (Array.isArray(coords[0]?.[0]) && coords[0][0].length >= 4) {
          ring = coords[0][0];
        }
      }

      if (!ring) continue;
      const hazard = mapSigmetHazardType(f.properties?.hazard);
      const topFl =
        typeof f.properties?.top === 'number' ? Math.round(f.properties.top / 100) : undefined;
      const baseFl =
        typeof f.properties?.base === 'number' ? Math.round(f.properties.base / 100) : undefined;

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
  }

  // 3. Parse latest RainViewer live radar tile template
  let radar: RadarLayerMeta | null = null;
  if (
    radarRes.status === 'fulfilled' &&
    radarRes.value?.host &&
    Array.isArray(radarRes.value?.radar?.past) &&
    radarRes.value.radar.past.length > 0
  ) {
    const latest = radarRes.value.radar.past[radarRes.value.radar.past.length - 1];
    radar = {
      host: radarRes.value.host,
      latestPath: latest.path,
      tileUrlTemplate: `${radarRes.value.host}${latest.path}/256/{z}/{x}/{y}/6/1_1.png`,
      generatedAt: latest.time * 1000,
    };
  }

  cachedWeather = {
    updatedAtMs: now,
    airports,
    sigmets,
    radar,
  };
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
