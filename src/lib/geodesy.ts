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

const MAX_SAFE_LAT = 85.0511;

function clampSafeLat(lat: number): number {
  return Math.max(-MAX_SAFE_LAT, Math.min(MAX_SAFE_LAT, lat));
}

function normalizeLon(lon: number, preferPositive180 = false): number {
  let w = ((lon + 180) % 360 + 360) % 360 - 180;
  if (w === -180 && (preferPositive180 || lon > 0)) {
    w = 180;
  }
  return w;
}

function toUnitVec(lonDeg: number, latDeg: number): [number, number, number] {
  const phi = latDeg * DEG_TO_RAD;
  const lam = lonDeg * DEG_TO_RAD;
  const cosPhi = Math.cos(phi);
  return [cosPhi * Math.cos(lam), cosPhi * Math.sin(lam), Math.sin(phi)];
}

function slerpUnitVec(
  a: [number, number, number],
  b: [number, number, number],
  t: number,
): [number, number, number] {
  const dot = Math.max(-1, Math.min(1, a[0] * b[0] + a[1] * b[1] + a[2] * b[2]));
  const omega = Math.acos(dot);
  if (omega < 1e-6) {
    const x = (1 - t) * a[0] + t * b[0];
    const y = (1 - t) * a[1] + t * b[1];
    const z = (1 - t) * a[2] + t * b[2];
    const mag = Math.hypot(x, y, z) || 1;
    return [x / mag, y / mag, z / mag];
  }
  if (Math.PI - omega < 1e-6) {
    const refX = Math.abs(a[0]) < 0.9 ? 1 : 0;
    const refY = Math.abs(a[0]) < 0.9 ? 0 : 1;
    const cx = -a[2] * refY;
    const cy = a[2] * refX;
    const cz = a[0] * refY - a[1] * refX;
    const len = Math.hypot(cx, cy, cz) || 1;
    const angle = t * Math.PI;
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    return [c * a[0] + s * (cx / len), c * a[1] + s * (cy / len), c * a[2] + s * (cz / len)];
  }
  const sinOmega = Math.sin(omega);
  const wa = Math.sin((1 - t) * omega) / sinOmega;
  const wb = Math.sin(t * omega) / sinOmega;
  return [wa * a[0] + wb * b[0], wa * a[1] + wb * b[1], wa * a[2] + wb * b[2]];
}

function headingTangentVec(
  lonDeg: number,
  latDeg: number,
  headingDeg: number,
): [number, number, number] {
  const phi = latDeg * DEG_TO_RAD;
  const lam = lonDeg * DEG_TO_RAD;
  const theta = headingDeg * DEG_TO_RAD;
  const ex = -Math.sin(lam);
  const ey = Math.cos(lam);
  const ez = 0;
  const nx = -Math.sin(phi) * Math.cos(lam);
  const ny = -Math.sin(phi) * Math.sin(lam);
  const nz = Math.cos(phi);
  const c = Math.cos(theta);
  const s = Math.sin(theta);
  return [c * nx + s * ex, c * ny + s * ey, c * nz + s * ez];
}

function angleDiffDeg(a: number, b: number): number {
  return Math.abs(((a - b + 540) % 360) - 180);
}

function buildHeadingAlignedArc(
  start: [number, number],
  end: [number, number],
  anchorIsStart: boolean,
  headingDeg: number,
): [number, number][] {
  const v0 = toUnitVec(start[0], start[1]);
  const v1 = toUnitVec(end[0], end[1]);
  const dot = Math.max(-1, Math.min(1, v0[0] * v1[0] + v0[1] * v1[1] + v0[2] * v1[2]));
  const alpha = Math.acos(dot);

  if (alpha < 1e-4) {
    return [start, end];
  }
  if (Math.PI - alpha < 1e-4) {
    return buildGreatCircleArc(start, end, 32);
  }

  let anchor: [number, number, number];
  let sign: number;
  let tVec: [number, number, number];
  let delta: number;

  if (anchorIsStart) {
    anchor = v0;
    sign = 1;
    tVec = headingTangentVec(start[0], start[1], headingDeg);
    delta = angleDiffDeg(headingDeg, bearingDeg(start[1], start[0], end[1], end[0]));
  } else {
    anchor = v1;
    sign = -1;
    tVec = headingTangentVec(end[0], end[1], headingDeg);
    delta = angleDiffDeg((headingDeg + 180) % 360, bearingDeg(end[1], end[0], start[1], start[0]));
  }

  const turnScale = Math.max(0.45, 0.5 + 0.5 * Math.cos(Math.min(delta, 135) * DEG_TO_RAD));
  let d = Math.min(alpha * 0.42 * turnScale, 0.12);
  d = Math.max(d, Math.min(alpha * 0.15, 0.015));

  const cd = Math.cos(d);
  const sd = Math.sin(d);
  const cx = cd * anchor[0] + sign * sd * tVec[0];
  const cy = cd * anchor[1] + sign * sd * tVec[1];
  const cz = cd * anchor[2] + sign * sd * tVec[2];
  const cMag = Math.hypot(cx, cy, cz) || 1;
  const ctrl: [number, number, number] = [cx / cMag, cy / cMag, cz / cMag];

  const sampleAt = (u: number): [number, number] => {
    if (u <= 0) return [start[0], start[1]];
    if (u >= 1) return [end[0], end[1]];
    const evalVec = (t: number): [number, number, number] =>
      slerpUnitVec(slerpUnitVec(v0, ctrl, t), slerpUnitVec(ctrl, v1, t), t);

    let [x, y, z] = evalVec(u);
    if (Math.hypot(x, y) < 1e-9) {
      const nudged = u < 0.5 ? u + 1e-4 : u - 1e-4;
      [x, y, z] = evalVec(nudged);
    }
    return [Math.atan2(y, x) * RAD_TO_DEG, Math.atan2(z, Math.hypot(x, y)) * RAD_TO_DEG];
  };

  const shortestDlon = (a: number, b: number): number => {
    const raw = Math.abs(b - a);
    return raw > 180 ? 360 - raw : raw;
  };

  const baseSteps = Math.max(28, Math.min(96, Math.ceil(alpha * RAD_TO_DEG * 1.4)));
  const pts: [number, number][] = [];

  const subdivide = (
    u0: number,
    p0: [number, number],
    u1: number,
    p1: [number, number],
    depth: number,
  ) => {
    if (depth < 6 && shortestDlon(p0[0], p1[0]) > 6) {
      const um = (u0 + u1) / 2;
      const pm = sampleAt(um);
      subdivide(u0, p0, um, pm, depth + 1);
      subdivide(um, pm, u1, p1, depth + 1);
      return;
    }
    pts.push(p1);
  };

  let prevU = 0;
  let prevP = sampleAt(0);
  pts.push(prevP);
  for (let i = 1; i <= baseSteps; i++) {
    const currU = i / baseSteps;
    const currP = sampleAt(currU);
    subdivide(prevU, prevP, currU, currP, 0);
    prevU = currU;
    prevP = currP;
  }

  return pts;
}

/**
 * Computes a smooth spherical great-circle polyline `[lon, lat][]` between two points.
 * - Handles nearly antipodal endpoints via an orthogonal axis.
 * - Adapts base segment density to angular distance.
 * - Guards against exact-pole `atan2(0, 0)` longitude singularities.
 * - Recursively bisects high-latitude steps whose shortest longitude delta exceeds 6°.
 */
export function buildGreatCircleArc(
  from: [number, number],
  to: [number, number],
  segments = 28,
): [number, number][] {
  const [lon1, lat1] = from;
  const [lon2, lat2] = to;

  const [x1, y1, z1] = toUnitVec(lon1, lat1);
  const [x2, y2, z2] = toUnitVec(lon2, lat2);

  const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
  const omega = Math.acos(dot);

  if (omega < 1e-5) {
    return [from, to];
  }

  const isAntipodal = Math.PI - omega < 1e-5;
  let ox = 0;
  let oy = 0;
  let oz = 0;
  if (isAntipodal) {
    // Pick a stable unit vector orthogonal to v1 (prefer non-parallel axis)
    const refX = Math.abs(x1) < 0.9 ? 1 : 0;
    const refY = Math.abs(x1) < 0.9 ? 0 : 1;
    const refZ = 0;
    const cx = y1 * refZ - z1 * refY;
    const cy = z1 * refX - x1 * refZ;
    const cz = x1 * refY - y1 * refX;
    const len = Math.hypot(cx, cy, cz) || 1;
    ox = cx / len;
    oy = cy / len;
    oz = cz / len;
  }

  const sinOmega = Math.sin(omega);

  const sampleAt = (t: number): [number, number] => {
    const sampleVec = (u: number): [number, number, number] => {
      if (isAntipodal) {
        const angle = u * Math.PI;
        const c = Math.cos(angle);
        const s = Math.sin(angle);
        return [c * x1 + s * ox, c * y1 + s * oy, c * z1 + s * oz];
      }
      const a = Math.sin((1 - u) * omega) / sinOmega;
      const b = Math.sin(u * omega) / sinOmega;
      return [a * x1 + b * x2, a * y1 + b * y2, a * z1 + b * z2];
    };

    let [x, y, z] = sampleVec(t);
    if (Math.hypot(x, y) < 1e-9) {
      // Avoid atan2(0, 0) longitude spike when a point hits an exact ±90° pole
      const nudgedT = t < 0.5 ? t + 1e-4 : t - 1e-4;
      [x, y, z] = sampleVec(nudgedT);
    }

    const lat = Math.atan2(z, Math.hypot(x, y)) * RAD_TO_DEG;
    const lon = Math.atan2(y, x) * RAD_TO_DEG;
    return [lon, lat];
  };

  const shortestDlon = (a: number, b: number): number => {
    const raw = Math.abs(b - a);
    return raw > 180 ? 360 - raw : raw;
  };

  const baseSegments = Math.max(segments, Math.min(128, Math.ceil(omega * RAD_TO_DEG * 1.2)));
  const pts: [number, number][] = [];

  const subdivide = (t0: number, p0: [number, number], t1: number, p1: [number, number], depth: number) => {
    if (depth < 6 && shortestDlon(p0[0], p1[0]) > 6) {
      const tm = (t0 + t1) / 2;
      const pm = sampleAt(tm);
      subdivide(t0, p0, tm, pm, depth + 1);
      subdivide(tm, pm, t1, p1, depth + 1);
      return;
    }
    pts.push(p1);
  };

  let prevT = 0;
  let prevP = sampleAt(0);
  pts.push(prevP);

  for (let i = 1; i <= baseSegments; i++) {
    const currT = i / baseSegments;
    const currP = sampleAt(currT);
    subdivide(prevT, prevP, currT, currP, 0);
    prevT = currT;
    prevP = currP;
  }

  return pts;
}

/**
 * Builds smooth, tangent-continuous (C¹) flown and remaining arcs from `origin` through
 * `aircraft` to `destination` using a 3D spherical cosine-bell blend of the great-circle
 * corridor. Eliminates sharp angular V-kinks on off-axis airways/approaches and avoids
 * folded hairpins when an aircraft is briefly behind its departure airport on climbout.
 */
export function buildAnchoredRouteArcs(
  origin: [number, number],
  aircraft: [number, number],
  destination: [number, number],
  headingDeg?: number,
): { flown: [number, number][]; remaining: [number, number][] } {
  const hasHeading = typeof headingDeg === 'number' && Number.isFinite(headingDeg);
  const [x1, y1, z1] = toUnitVec(origin[0], origin[1]);
  const [x2, y2, z2] = toUnitVec(destination[0], destination[1]);
  const [xa, ya, za] = toUnitVec(aircraft[0], aircraft[1]);

  const dot = Math.max(-1, Math.min(1, x1 * x2 + y1 * y2 + z1 * z2));
  const omega = Math.acos(dot);

  if (omega < 1e-5 || Math.PI - omega < 1e-5) {
    if (hasHeading) {
      return {
        flown: buildHeadingAlignedArc(origin, aircraft, false, headingDeg),
        remaining: buildHeadingAlignedArc(aircraft, destination, true, headingDeg),
      };
    }
    return {
      flown: buildGreatCircleArc(origin, aircraft, 24),
      remaining: buildGreatCircleArc(aircraft, destination, 24),
    };
  }

  const sinOmega = Math.sin(omega);
  const gcVec = (t: number): [number, number, number] => {
    const a = Math.sin((1 - t) * omega) / sinOmega;
    const b = Math.sin(t * omega) / sinOmega;
    return [a * x1 + b * x2, a * y1 + b * y2, a * z1 + b * z2];
  };

  // Locate closest corridor parameter tRaw in [0, 1] along origin -> destination
  let bestT = 0.5;
  let bestDot = -2;
  for (let i = 0; i <= 200; i++) {
    const t = i / 200;
    const [vx, vy, vz] = gcVec(t);
    const d = vx * xa + vy * ya + vz * za;
    if (d > bestDot) {
      bestDot = d;
      bestT = t;
    }
  }

  let lo = Math.max(0, bestT - 0.01);
  let hi = Math.min(1, bestT + 0.01);
  for (let k = 0; k < 20; k++) {
    const m1 = lo + (hi - lo) / 3;
    const m2 = hi - (hi - lo) / 3;
    const p1 = gcVec(m1);
    const p2 = gcVec(m2);
    const d1 = p1[0] * xa + p1[1] * ya + p1[2] * za;
    const d2 = p2[0] * xa + p2[1] * ya + p2[2] * za;
    if (d1 < d2) lo = m1;
    else hi = m2;
  }

  const tRaw = (lo + hi) / 2;

  // Aircraft is behind departure (e.g., opposite-runway climbout): avoid folded hairpin
  if (tRaw <= 0.003) {
    return {
      flown: [],
      remaining: hasHeading
        ? buildHeadingAlignedArc(aircraft, destination, true, headingDeg)
        : buildGreatCircleArc(aircraft, destination, 36),
    };
  }

  // Aircraft is right at or past destination on final: avoid folded arrival hook
  if (tRaw >= 0.997) {
    return {
      flown: hasHeading
        ? buildHeadingAlignedArc(origin, aircraft, false, headingDeg)
        : buildGreatCircleArc(origin, aircraft, 36),
      remaining: [],
    };
  }

  if (hasHeading) {
    return {
      flown: buildHeadingAlignedArc(origin, aircraft, false, headingDeg),
      remaining: buildHeadingAlignedArc(aircraft, destination, true, headingDeg),
    };
  }

  const vStar = gcVec(tRaw);
  const dx = xa - vStar[0];
  const dy = ya - vStar[1];
  const dz = za - vStar[2];

  const sampleBlended = (t: number): [number, number] => {
    if (Math.abs(t - tRaw) < 1e-12) {
      return [aircraft[0], aircraft[1]];
    }
    const evalVec = (u: number): [number, number, number] => {
      const [px, py, pz] = gcVec(u);
      const w =
        u <= tRaw
          ? 0.5 * (1 - Math.cos(Math.PI * (u / tRaw)))
          : 0.5 * (1 + Math.cos(Math.PI * ((u - tRaw) / (1 - tRaw))));
      const qx = px + w * dx;
      const qy = py + w * dy;
      const qz = pz + w * dz;
      const mag = Math.hypot(qx, qy, qz) || 1;
      return [qx / mag, qy / mag, qz / mag];
    };

    let [x, y, z] = evalVec(t);
    if (Math.hypot(x, y) < 1e-9) {
      const nudged = t < 0.5 ? t + 1e-4 : t - 1e-4;
      [x, y, z] = evalVec(nudged);
    }
    return [Math.atan2(y, x) * RAD_TO_DEG, Math.atan2(z, Math.hypot(x, y)) * RAD_TO_DEG];
  };

  const shortestDlon = (a: number, b: number): number => {
    const raw = Math.abs(b - a);
    return raw > 180 ? 360 - raw : raw;
  };

  const sampleSpan = (tStart: number, tEnd: number, baseSteps: number): [number, number][] => {
    const pts: [number, number][] = [];
    const subdivide = (
      a: number,
      pa: [number, number],
      b: number,
      pb: [number, number],
      depth: number,
    ) => {
      if (depth < 6 && shortestDlon(pa[0], pb[0]) > 6) {
        const m = (a + b) / 2;
        const pm = sampleBlended(m);
        subdivide(a, pa, m, pm, depth + 1);
        subdivide(m, pm, b, pb, depth + 1);
        return;
      }
      pts.push(pb);
    };

    let prevT = tStart;
    let prevP = sampleBlended(tStart);
    pts.push(prevP);
    for (let i = 1; i <= baseSteps; i++) {
      const currT = tStart + ((tEnd - tStart) * i) / baseSteps;
      const currP = sampleBlended(currT);
      subdivide(prevT, prevP, currT, currP, 0);
      prevT = currT;
      prevP = currP;
    }
    return pts;
  };

  const totalSteps = Math.max(48, Math.min(128, Math.ceil(omega * RAD_TO_DEG * 1.2)));
  const flownSteps = Math.max(24, Math.round(totalSteps * tRaw));
  const remSteps = Math.max(24, Math.round(totalSteps * (1 - tRaw)));

  return {
    flown: sampleSpan(0, tRaw, flownSteps),
    remaining: sampleSpan(tRaw, 1, remSteps),
  };
}

/**
 * Splits a `[lon, lat][]` polyline into clean GeoJSON LineString segments whenever it
 * crosses the ±180° antimeridian or the ±85.0511° Web Mercator polar cap boundary,
 * preventing MapLibre from drawing horizontal wrap-around streaks or polar rings.
 */
export function splitPolylineAtAntimeridian(coords: [number, number][]): [number, number][][] {
  if (coords.length < 2) return [];

  const rawPts: [number, number][] = coords.map(([lon, lat]) => [
    normalizeLon(lon),
    lat,
  ]);

  const segments: [number, number][][] = [];

  const computeCrossingLat = (p1: [number, number], p2: [number, number]): number => {
    const [x1, y1, z1] = toUnitVec(p1[0], p1[1]);
    const [x2, y2, z2] = toUnitVec(p2[0], p2[1]);
    const dy = y1 - y2;
    if (Math.abs(dy) > 1e-12) {
      const u = Math.max(0, Math.min(1, y1 / dy));
      const cx = (1 - u) * x1 + u * x2;
      const cz = (1 - u) * z1 + u * z2;
      return clampSafeLat(Math.atan2(cz, Math.abs(cx)) * RAD_TO_DEG);
    }
    return clampSafeLat((p1[1] + p2[1]) / 2);
  };

  const polarCapCrossLon = (
    p1: [number, number],
    p2: [number, number],
    capLat: number,
  ): number => {
    const dLat = p2[1] - p1[1];
    const t = Math.abs(dLat) > 1e-12 ? Math.max(0, Math.min(1, (capLat - p1[1]) / dLat)) : 0;
    const dLonShort = ((p2[0] - p1[0] + 540) % 360) - 180;
    return normalizeLon(p1[0] + t * dLonShort);
  };

  const pushUnique = (line: [number, number][], pt: [number, number]) => {
    const last = line[line.length - 1];
    if (!last || Math.abs(last[0] - pt[0]) > 1e-9 || Math.abs(last[1] - pt[1]) > 1e-9) {
      line.push(pt);
    }
  };

  let current: [number, number][] =
    Math.abs(rawPts[0][1]) <= MAX_SAFE_LAT ? [rawPts[0]] : [];

  const appendInsideSegment = (prev: [number, number], curr: [number, number]) => {
    const dLon = curr[0] - prev[0];
    if (Math.abs(dLon) > 180) {
      const crossLat = computeCrossingLat(prev, curr);
      // Eastward crossing (e.g., +178 -> -178): exit at +180, re-enter at -180
      // Westward crossing (e.g., -178 -> +178): exit at -180, re-enter at +180
      const exitLon = dLon < -180 ? 180 : -180;
      const enterLon = -exitLon;

      pushUnique(current, [exitLon, crossLat]);
      if (current.length >= 2) {
        segments.push(current);
      }
      current = [[enterLon, crossLat]];
      pushUnique(current, curr);
    } else {
      pushUnique(current, curr);
    }
  };

  for (let i = 1; i < rawPts.length; i++) {
    const prev = rawPts[i - 1];
    const curr = rawPts[i];
    const prevIn = Math.abs(prev[1]) <= MAX_SAFE_LAT;
    const currIn = Math.abs(curr[1]) <= MAX_SAFE_LAT;

    if (!prevIn && !currIn) {
      continue;
    }

    if (prevIn && !currIn) {
      const capLat = curr[1] > 0 ? MAX_SAFE_LAT : -MAX_SAFE_LAT;
      const capPt: [number, number] = [polarCapCrossLon(prev, curr, capLat), capLat];
      if (current.length === 0) current = [prev];
      appendInsideSegment(prev, capPt);
      if (current.length >= 2) {
        segments.push(current);
      }
      current = [];
    } else if (!prevIn && currIn) {
      const capLat = prev[1] > 0 ? MAX_SAFE_LAT : -MAX_SAFE_LAT;
      const capPt: [number, number] = [polarCapCrossLon(prev, curr, capLat), capLat];
      current = [capPt];
      appendInsideSegment(capPt, curr);
    } else {
      if (current.length === 0) current = [prev];
      appendInsideSegment(prev, curr);
    }
  }

  if (current.length >= 2) {
    segments.push(current);
  }

  return segments;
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
