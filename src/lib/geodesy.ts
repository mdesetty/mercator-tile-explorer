import type { TrackableAsset } from '../types/dispatch';

const DEG_TO_RAD = Math.PI / 180;
const RAD_TO_DEG = 180 / Math.PI;
const EARTH_RADIUS_NM = 3440.065;

export function distanceNm(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const dLat = (lat2 - lat1) * DEG_TO_RAD;
  const dLon = (lon2 - lon1) * DEG_TO_RAD;
  const a =
    Math.sin(dLat / 2) * Math.sin(dLat / 2) +
    Math.cos(lat1 * DEG_TO_RAD) *
      Math.cos(lat2 * DEG_TO_RAD) *
      Math.sin(dLon / 2) *
      Math.sin(dLon / 2);
  return EARTH_RADIUS_NM * 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
}

export function bearingDeg(lat1: number, lon1: number, lat2: number, lon2: number): number {
  const phi1 = lat1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const dLambda = (lon2 - lon1) * DEG_TO_RAD;
  const y = Math.sin(dLambda) * Math.cos(phi2);
  const x =
    Math.cos(phi1) * Math.sin(phi2) -
    Math.sin(phi1) * Math.cos(phi2) * Math.cos(dLambda);
  return ((Math.atan2(y, x) * RAD_TO_DEG) + 360) % 360;
}

export function movePoint(
  lat: number,
  lon: number,
  headingDeg: number,
  distNm: number,
): { lat: number; lon: number } {
  const delta = distNm / EARTH_RADIUS_NM;
  const theta = headingDeg * DEG_TO_RAD;
  const phi1 = lat * DEG_TO_RAD;
  const lambda1 = lon * DEG_TO_RAD;

  const sinPhi2 =
    Math.sin(phi1) * Math.cos(delta) +
    Math.cos(phi1) * Math.sin(delta) * Math.cos(theta);
  const phi2 = Math.asin(Math.max(-1, Math.min(1, sinPhi2)));

  const y = Math.sin(theta) * Math.sin(delta) * Math.cos(phi1);
  const x = Math.cos(delta) - Math.sin(phi1) * Math.sin(phi2);
  const lambda2 = lambda1 + Math.atan2(y, x);

  let nextLon = ((lambda2 * RAD_TO_DEG + 540) % 360) - 180;
  if (nextLon === -180 && lon > 0) nextLon = 180;
  const nextLat = Math.max(-85, Math.min(85, phi2 * RAD_TO_DEG));
  return { lat: nextLat, lon: nextLon };
}

/**
 * Computes a smooth spherical great-circle polyline `[lon, lat][]` between two points.
 */
export function buildGreatCircleArc(
  from: [number, number],
  to: [number, number],
  segments = 28,
): [number, number][] {
  const [lon1, lat1] = from;
  const [lon2, lat2] = to;

  const phi1 = lat1 * DEG_TO_RAD;
  const lam1 = lon1 * DEG_TO_RAD;
  const phi2 = lat2 * DEG_TO_RAD;
  const lam2 = lon2 * DEG_TO_RAD;

  const x1 = Math.cos(phi1) * Math.cos(lam1);
  const y1 = Math.cos(phi1) * Math.sin(lam1);
  const z1 = Math.sin(phi1);

  const x2 = Math.cos(phi2) * Math.cos(lam2);
  const y2 = Math.cos(phi2) * Math.sin(lam2);
  const z2 = Math.sin(phi2);

  const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
  const omega = Math.acos(dot);

  if (omega < 1e-5) {
    return [from, to];
  }

  const sinOmega = Math.sin(omega);
  const pts: [number, number][] = [];
  for (let i = 0; i <= segments; i++) {
    const t = i / segments;
    const a = Math.sin((1 - t) * omega) / sinOmega;
    const b = Math.sin(t * omega) / sinOmega;
    const x = a * x1 + b * x2;
    const y = a * y1 + b * y2;
    const z = a * z1 + b * z2;
    const lat = Math.atan2(z, Math.sqrt(x * x + y * y)) * RAD_TO_DEG;
    const lon = Math.atan2(y, x) * RAD_TO_DEG;
    pts.push([lon, lat]);
  }
  return pts;
}

export function buildMultiLegArc(
  waypoints: [number, number][],
  segmentsPerLeg = 22,
): [number, number][] {
  if (waypoints.length < 2) return waypoints;
  const result: [number, number][] = [];
  for (let i = 0; i < waypoints.length - 1; i++) {
    const leg = buildGreatCircleArc(waypoints[i], waypoints[i + 1], segmentsPerLeg);
    if (i > 0) leg.shift();
    result.push(...leg);
  }
  return result;
}

export function pointInPolygon(point: [number, number], ring: [number, number][]): boolean {
  const [x, y] = point;
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i];
    const [xj, yj] = ring[j];
    const intersect =
      yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi + 1e-12) + xi;
    if (intersect) inside = !inside;
  }
  return inside;
}

function ccw(a: [number, number], b: [number, number], c: [number, number]): boolean {
  return (c[1] - a[1]) * (b[0] - a[0]) > (b[1] - a[1]) * (c[0] - a[0]);
}

function segmentsIntersect(
  a: [number, number],
  b: [number, number],
  c: [number, number],
  d: [number, number],
): boolean {
  return ccw(a, c, d) !== ccw(b, c, d) && ccw(a, b, c) !== ccw(a, b, d);
}

export function polylineIntersectsPolygon(
  polyline: [number, number][],
  ring: [number, number][],
): boolean {
  if (polyline.length < 2 || ring.length < 3) return false;
  for (const pt of polyline) {
    if (pointInPolygon(pt, ring)) return true;
  }
  for (let i = 0; i < polyline.length - 1; i++) {
    for (let j = 0; j < ring.length - 1; j++) {
      if (segmentsIntersect(polyline[i], polyline[i + 1], ring[j], ring[j + 1])) {
        return true;
      }
    }
  }
  return false;
}

export function polygonCentroid(ring: [number, number][]): [number, number] {
  if (ring.length === 0) return [0, 0];
  let sumLon = 0;
  let sumLat = 0;
  const count = ring.length > 1 && ring[0][0] === ring[ring.length - 1][0] && ring[0][1] === ring[ring.length - 1][1]
    ? ring.length - 1
    : ring.length;
  for (let i = 0; i < count; i++) {
    sumLon += ring[i][0];
    sumLat += ring[i][1];
  }
  return [sumLon / Math.max(1, count), sumLat / Math.max(1, count)];
}

/**
 * Smooth dead-reckoning interpolation for live ADS-B flights between server polls.
 */
export function deadReckonLiveFlights(
  flights: TrackableAsset[],
  nowMs: number,
): TrackableAsset[] {
  return flights.map((f) => {
    if (f.source !== 'adsb-live' || f.groundSpeedKts < 40) return f;
    const elapsedSec = Math.max(0, Math.min(25, (nowMs - f.updatedAtMs) / 1000));
    if (elapsedSec < 0.05) return f;
    const distNm = (f.groundSpeedKts / 3600) * elapsedSec;
    const moved = movePoint(f.lat, f.lon, f.headingDeg, distNm);

    let remainingNm = f.remainingNm;
    let etaMinutes = f.etaMinutes;
    if (f.destination) {
      remainingNm = Math.round(distanceNm(moved.lat, moved.lon, f.destination.lat, f.destination.lon));
      etaMinutes = f.groundSpeedKts > 60 ? Math.round((remainingNm / f.groundSpeedKts) * 60) : undefined;
    }

    return {
      ...f,
      lat: moved.lat,
      lon: moved.lon,
      remainingNm,
      etaMinutes,
    };
  });
}
