import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import {
  buildAnchoredRouteArcs,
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
      const { flown, remaining } = buildAnchoredRouteArcs(
        [f.origin.lon, f.origin.lat],
        [f.lon, f.lat],
        [f.destination.lon, f.destination.lat],
      );
      if (flown.length >= 2) pushSplitRoute(activeLines, flown, routeProps);
      if (remaining.length >= 2) pushSplitRoute(remainingLines, remaining, routeProps);
    } else if (f.trail && f.trail.length >= 2) {
      pushSplitRoute(activeLines, f.trail, routeProps);
    }

    if (f.origin && f.destination) {
      endpointFeatures.push(
        {
          type: 'Feature',
          properties: { role: 'origin', label: `DEP · ${f.origin.icao}` },
          geometry: { type: 'Point', coordinates: [f.origin.lon, f.origin.lat] },
        },
        {
          type: 'Feature',
          properties: { role: 'destination', label: `ARR · ${f.destination.icao}` },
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
