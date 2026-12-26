import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import {
  bearingDeg,
  buildAnchoredRouteArcs,
  distanceNm,
  polygonCentroid,
  splitPolylineAtAntimeridian,
} from '../../lib/geodesy';
import type { AirportStation, SigmetHazard, TrackableAsset } from '../../types/dispatch';

export function buildFlightGeoJson(
  flights: TrackableAsset[],
  selectedFlightId: string | null,
): {
  flightsFc: FeatureCollection<Point>;
  beaconFc: FeatureCollection<Point>;
  selectedFlight: TrackableAsset | undefined;
} {
  const features: Feature<Point>[] = [];
  const beaconFeatures: Feature<Point>[] = [];
  let selectedFlight: TrackableAsset | undefined;

  for (const f of flights) {
    const isSel = f.id === selectedFlightId;
    if (isSel) selectedFlight = f;
    const pt: Feature<Point> = {
      type: 'Feature',
      properties: {
        id: f.id,
        callsign: f.callsign,
        heading: f.headingDeg,
        altitudeFt: f.altitudeFt,
        severity: f.severity,
        phase: f.phase,
        isSelected: isSel,
      },
      geometry: {
        type: 'Point',
        coordinates: [f.lon, f.lat],
      },
    };
    features.push(pt);
    if (isSel) beaconFeatures.push(pt);
  }

  return {
    flightsFc: { type: 'FeatureCollection', features },
    beaconFc: { type: 'FeatureCollection', features: beaconFeatures },
    selectedFlight,
  };
}

function pushSplitRoute(
  target: Feature<LineString>[],
  coords: [number, number][],
  properties: Record<string, unknown>,
): void {
  for (const seg of splitPolylineAtAntimeridian(coords)) {
    target.push({
      type: 'Feature',
      properties,
      geometry: { type: 'LineString', coordinates: seg },
    });
  }
}

function buildObservedTrail(f: TrackableAsset): [number, number][] | null {
  if (!f.trail || f.trail.length < 2) return null;
  const pts: [number, number][] = f.trail.slice();
  const last = pts[pts.length - 1];
  if (Math.abs(last[0] - f.lon) > 1e-5 || Math.abs(last[1] - f.lat) > 1e-5) {
    pts.push([f.lon, f.lat]);
  }
  return pts;
}

export function buildSelectedRouteGeoJson(selectedFlight: TrackableAsset | undefined): {
  activeFc: FeatureCollection<LineString>;
  remainingFc: FeatureCollection<LineString>;
  originalFc: FeatureCollection<LineString>;
  endpointsFc: FeatureCollection<Point>;
} {
  const activeLines: Feature<LineString>[] = [];
  const remainingLines: Feature<LineString>[] = [];
  const originalLines: Feature<LineString>[] = [];
  const endpointFeatures: Feature<Point>[] = [];

  if (selectedFlight) {
    const f = selectedFlight;
    const routeProps = {
      id: f.id,
      severity: f.severity,
      phase: f.phase,
    };

    if (f.routeWaypoints && f.routeWaypoints.length >= 2) {
      pushSplitRoute(activeLines, f.routeWaypoints, routeProps);
    } else if (f.origin && f.destination) {
      const anchored = buildAnchoredRouteArcs(
        [f.origin.lon, f.origin.lat],
        [f.lon, f.lat],
        [f.destination.lon, f.destination.lat],
        f.headingDeg,
      );
      const observedTrail = buildObservedTrail(f);
      let flown: [number, number][];
      if (
        observedTrail &&
        distanceNm(observedTrail[0][1], observedTrail[0][0], f.lat, f.lon) >= 1.0
      ) {
        const trailStart = observedTrail[0];
        const trailNext =
          observedTrail
            .slice(1)
            .find((pt) => distanceNm(trailStart[1], trailStart[0], pt[1], pt[0]) >= 1.0) ||
          observedTrail[1];
        const joinHeading = bearingDeg(
          trailStart[1],
          trailStart[0],
          trailNext[1],
          trailNext[0],
        );
        if (distanceNm(f.origin.lat, f.origin.lon, trailStart[1], trailStart[0]) < 2) {
          flown = observedTrail;
        } else {
          const prefix = buildAnchoredRouteArcs(
            [f.origin.lon, f.origin.lat],
            trailStart,
            [f.destination.lon, f.destination.lat],
            joinHeading,
          ).flown;
          flown = prefix.length >= 2 ? [...prefix, ...observedTrail.slice(1)] : observedTrail;
        }
      } else {
        flown = anchored.flown;
      }
      if (flown.length >= 2) pushSplitRoute(activeLines, flown, routeProps);
      if (anchored.remaining.length >= 2) {
        pushSplitRoute(remainingLines, anchored.remaining, routeProps);
      }
    } else {
      const observedTrail = buildObservedTrail(f);
      if (observedTrail) {
        pushSplitRoute(activeLines, observedTrail, routeProps);
      }
    }

    if (f.origin && f.destination) {
      endpointFeatures.push(
        {
          type: 'Feature',
          properties: {
            role: 'origin',
            label: `DEP · ${f.origin.icao}`,
            icao: f.origin.icao,
            iata: f.origin.iata || '',
            name: f.origin.name || f.origin.icao,
            lat: f.origin.lat,
            lon: f.origin.lon,
          },
          geometry: { type: 'Point', coordinates: [f.origin.lon, f.origin.lat] },
        },
        {
          type: 'Feature',
          properties: {
            role: 'destination',
            label: `ARR · ${f.destination.icao}`,
            icao: f.destination.icao,
            iata: f.destination.iata || '',
            name: f.destination.name || f.destination.icao,
            lat: f.destination.lat,
            lon: f.destination.lon,
          },
          geometry: { type: 'Point', coordinates: [f.destination.lon, f.destination.lat] },
        },
      );
    }

    if (f.originalRouteWaypoints && f.originalRouteWaypoints.length >= 2) {
      pushSplitRoute(originalLines, f.originalRouteWaypoints, { id: f.id });
    }
  }

  return {
    activeFc: { type: 'FeatureCollection', features: activeLines },
    remainingFc: { type: 'FeatureCollection', features: remainingLines },
    originalFc: { type: 'FeatureCollection', features: originalLines },
    endpointsFc: { type: 'FeatureCollection', features: endpointFeatures },
  };
}

export function buildSigmetGeoJson(sigmets: SigmetHazard[]): {
  polygonsFc: FeatureCollection<Polygon>;
  labelsFc: FeatureCollection<Point>;
} {
  const polyFeatures: Feature<Polygon>[] = [];
  const labelFeatures: Feature<Point>[] = [];

  for (const s of sigmets) {
    if (s.polygon.length < 4) continue;
    polyFeatures.push({
      type: 'Feature',
      properties: {
        id: s.id,
        hazard: s.hazard,
        severity: s.severity,
        source: s.source,
      },
      geometry: { type: 'Polygon', coordinates: [s.polygon] },
    });
    labelFeatures.push({
      type: 'Feature',
      properties: { id: s.id, label: s.label },
      geometry: { type: 'Point', coordinates: polygonCentroid(s.polygon) },
    });
  }

  return {
    polygonsFc: { type: 'FeatureCollection', features: polyFeatures },
    labelsFc: { type: 'FeatureCollection', features: labelFeatures },
  };
}

export function buildAirportGeoJson(airports: AirportStation[]): FeatureCollection<Point> {
  return {
    type: 'FeatureCollection',
    features: airports.map((ap) => ({
      type: 'Feature',
      properties: {
        icao: ap.icao,
        iata: ap.iata || '',
        name: ap.name,
        fltCat: ap.metar?.fltCat || 'UNKNOWN',
      },
      geometry: { type: 'Point', coordinates: [ap.lon, ap.lat] },
    })),
  };
}
