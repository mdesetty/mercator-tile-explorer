import { CARRIER_DIRECTORY, MAJOR_AIRPORTS } from '../../shared/airports';
import type {
  AirportRef,
  AirportStation,
  AlertSeverity,
  DispatchAlert,
  SigmetHazard,
  SimulatorScenarioId,
  TrackableAsset,
} from '../types/dispatch';
import {
  bearingDeg,
  buildGreatCircleArc,
  buildMultiLegArc,
  distanceNm,
  movePoint,
  pointInPolygon,
  polylineIntersectsPolygon,
} from './geodesy';

export interface RankedAlternate {
  airport: AirportStation;
  distanceNm: number;
  etaMinutes: number;
  suitabilityScore: number;
  weatherCat: string;
  reason: string;
}

interface SimFlightInternal extends TrackableAsset {
  waypoints: [number, number][]; // remaining [lon, lat] waypoints from current position
  waypointIndex: number;
  holdingFix?: [number, number]; // [lon, lat]
  holdingPhaseRad?: number;
}

export interface SimulatorState {
  scenarioId: SimulatorScenarioId;
  simElapsedSec: number;
  stormCenter: [number, number]; // [lon, lat]
  stormRadiusDegLon: number;
  stormRadiusDegLat: number;
  flights: SimFlightInternal[];
  hazards: SigmetHazard[];
  airports: AirportStation[];
}

function apRef(icao: string): AirportRef {
  const found = MAJOR_AIRPORTS.find((a) => a.icao === icao);
  if (!found) {
    return { icao, name: icao, lat: 40.6413, lon: -73.7781 };
  }
  return {
    icao: found.icao,
    iata: found.iata,
    name: found.name,
    lat: found.lat,
    lon: found.lon,
  };
}

function buildEllipsePolygon(
  centerLon: number,
  centerLat: number,
  rxLon: number,
  ryLat: number,
  steps = 20,
): [number, number][] {
  const ring: [number, number][] = [];
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI * 2;
    // Slight organic squall-line asymmetry so it looks like a real convective SIGMET
    const jitter = 1 + 0.14 * Math.sin(a * 3 + 0.6) + 0.08 * Math.cos(a * 2 - 0.3);
    ring.push([
      centerLon + Math.cos(a) * rxLon * jitter,
      centerLat + Math.sin(a) * ryLat * jitter,
    ]);
  }
  return ring;
}

function createSimAirports(scenarioId: SimulatorScenarioId): AirportStation[] {
  return MAJOR_AIRPORTS.map((ap) => {
    if (scenarioId === 'holding-fuel' && ap.icao === 'KJFK') {
      return {
        ...ap,
        metar: {
          icaoId: 'KJFK',
          fltCat: 'LIFR',
          tempC: 16,
          dewpC: 15,
          altimHpa: 1005,
          windDir: 190,
          windKt: 32,
          windGustKt: 46,
          visibSm: 0.75,
          wxString: '+TSRA',
          cover: 'OVC',
          clouds: [
            { cover: 'BKN', baseFt: 300 },
            { cover: 'OVC', baseFt: 1200 },
          ],
          ceilingFt: 300,
          rawOb: 'SPECI KJFK 241650Z 19032G46KT 3/4SM +TSRA BKN003 OVC012CB 16/15 A2968',
        },
      };
    }
    if (scenarioId === 'holding-fuel' && (ap.icao === 'KEWR' || ap.icao === 'KLGA')) {
      return {
        ...ap,
        metar: {
          icaoId: ap.icao,
          fltCat: 'IFR',
          tempC: 15,
          dewpC: 14,
          altimHpa: 1006,
          windDir: 200,
          windKt: 24,
          windGustKt: 36,
          visibSm: 2,
          wxString: 'RA BR',
          cover: 'OVC',
          clouds: [{ cover: 'OVC', baseFt: 700 }],
          ceilingFt: 700,
          rawOb: `METAR ${ap.icao} 241651Z 20024G36KT 2SM RA BR OVC007 15/14 A2971`,
        },
      };
    }
    if (scenarioId === 'convective-storm' && (ap.icao === 'KPIT' || ap.icao === 'KCLE')) {
      return {
        ...ap,
        metar: {
          icaoId: ap.icao,
          fltCat: 'IFR',
          tempC: 21,
          dewpC: 19,
          altimHpa: 1008,
          windDir: 240,
          windKt: 26,
          windGustKt: 42,
          visibSm: 1.5,
          wxString: '+TSRA',
          cover: 'BKN',
          clouds: [{ cover: 'BKN', baseFt: 900 }],
          ceilingFt: 900,
          rawOb: `SPECI ${ap.icao} 241650Z 24026G42KT 1 1/2SM +TSRA BKN009CB 21/19 A2978`,
        },
      };
    }
    return {
      ...ap,
      metar: {
        icaoId: ap.icao,
        fltCat: ap.icao === 'KPHL' ? 'MVFR' : 'VFR',
        tempC: 18,
        dewpC: 9,
        altimHpa: 1017,
        windDir: 270,
        windKt: 11,
        visibSm: 10,
        cover: ap.icao === 'KPHL' ? 'BKN' : 'SCT',
        clouds: ap.icao === 'KPHL'
          ? [{ cover: 'BKN', baseFt: 2400 }]
          : [{ cover: 'FEW', baseFt: 4500 }, { cover: 'SCT', baseFt: 9000 }],
        ceilingFt: ap.icao === 'KPHL' ? 2400 : null,
        rawOb: `METAR ${ap.icao} 241651Z 27011KT 10SM FEW045 SCT090 18/09 A3004`,
      },
    };
  });
}

function makeEnrouteFlight(params: {
  id: string;
  callsign: string;
  type: string;
  originIcao: string;
  destIcao: string;
  progress: number;
  altFt: number;
  gsKts: number;
  fuelMin: number;
  squawk: string;
  vehicleClass?: TrackableAsset['vehicleClass'];
}): SimFlightInternal {
  const origin = apRef(params.originIcao);
  const destination = apRef(params.destIcao);
  const fullArc = buildGreatCircleArc([origin.lon, origin.lat], [destination.lon, destination.lat], 32);
  const idx = Math.max(1, Math.min(fullArc.length - 2, Math.floor(params.progress * (fullArc.length - 1))));
  const [lon, lat] = fullArc[idx];
  const [nextLon, nextLat] = fullArc[Math.min(fullArc.length - 1, idx + 1)];
  const hdg = Math.round(bearingDeg(lat, lon, nextLat, nextLon));
  const remNm = Math.round(distanceNm(lat, lon, destination.lat, destination.lon));
  const carrierIcao = params.callsign.slice(0, 3);

  return {
    id: params.id,
    callsign: params.callsign,
    carrierIcao,
    carrierName: CARRIER_DIRECTORY[carrierIcao] || carrierIcao,
    vehicleClass: params.vehicleClass ?? 'commercial',
    aircraftType: params.type,
    lat,
    lon,
    altitudeFt: params.altFt,
    verticalRateFpm: 0,
    groundSpeedKts: params.gsKts,
    headingDeg: hdg,
    squawk: params.squawk,
    origin,
    destination,
    routeWaypoints: fullArc,
    trail: fullArc.slice(0, idx + 1),
    waypoints: [
      [lon, lat],
      [destination.lon, destination.lat],
    ],
    waypointIndex: 1,
    remainingNm: remNm,
    etaMinutes: Math.round((remNm / params.gsKts) * 60),
    fuelMinutesRemaining: params.fuelMin,
    phase: 'cruise',
    severity: 'nominal',
    alerts: [],
    source: 'simulator',
    updatedAtMs: Date.now(),
  };
}

function makeHoldingFlight(params: {
  id: string;
  callsign: string;
  type: string;
  originIcao: string;
  destIcao: string;
  fixLon: number;
  fixLat: number;
  startAngleRad: number;
  altFt: number;
  gsKts: number;
  fuelMin: number;
  squawk: string;
}): SimFlightInternal {
  const origin = apRef(params.originIcao);
  const destination = apRef(params.destIcao);
  const radiusLon = 0.36;
  const radiusLat = 0.2;
  const lon = params.fixLon + Math.cos(params.startAngleRad) * radiusLon;
  const lat = params.fixLat + Math.sin(params.startAngleRad) * radiusLat;
  const nextAngle = params.startAngleRad + 0.25;
  const nLon = params.fixLon + Math.cos(nextAngle) * radiusLon;
  const nLat = params.fixLat + Math.sin(nextAngle) * radiusLat;
  const hdg = Math.round(bearingDeg(lat, lon, nLat, nLon));
  const remNm = Math.round(distanceNm(lat, lon, destination.lat, destination.lon));
  const carrierIcao = params.callsign.slice(0, 3);
  const routeArc = buildGreatCircleArc([origin.lon, origin.lat], [destination.lon, destination.lat], 28);

  return {
    id: params.id,
    callsign: params.callsign,
    carrierIcao,
    carrierName: CARRIER_DIRECTORY[carrierIcao] || carrierIcao,
    vehicleClass: 'commercial',
    aircraftType: params.type,
    lat,
    lon,
    altitudeFt: params.altFt,
    verticalRateFpm: 0,
    groundSpeedKts: params.gsKts,
    headingDeg: hdg,
    squawk: params.squawk,
    origin,
    destination,
    routeWaypoints: routeArc,
    trail: [[lon, lat]],
    waypoints: [
      [lon, lat],
      [destination.lon, destination.lat],
    ],
    waypointIndex: 1,
    holdingFix: [params.fixLon, params.fixLat],
    holdingPhaseRad: params.startAngleRad,
    remainingNm: remNm,
    etaMinutes: Math.round((remNm / params.gsKts) * 60) + 32,
    fuelMinutesRemaining: params.fuelMin,
    phase: 'holding',
    severity: 'advisory',
    alerts: [],
    source: 'simulator',
    updatedAtMs: Date.now(),
  };
}

function evaluateSimAlerts(state: SimulatorState): void {
  const primaryHazard = state.hazards[0];

  for (const flight of state.flights) {
    const alerts: DispatchAlert[] = [];

    if (state.scenarioId === 'convective-storm' && primaryHazard) {
      if (flight.phase !== 'rerouted' && flight.phase !== 'diverting' && flight.destination) {
        const remainingPath = buildMultiLegArc(
          [[flight.lon, flight.lat], ...flight.waypoints.slice(flight.waypointIndex)],
          18,
        );
        const intersects = polylineIntersectsPolygon(remainingPath, primaryHazard.polygon);
        const insideNow = pointInPolygon([flight.lon, flight.lat], primaryHazard.polygon);

        if (intersects || insideNow) {
          const distToStorm = Math.round(
            distanceNm(flight.lat, flight.lon, state.stormCenter[1], state.stormCenter[0]),
          );
          const isClose = insideNow || distToStorm < 185;
          alerts.push({
            id: `${flight.id}-storm`,
            code: 'CONVECTIVE_INTERSECT',
            severity: isClose ? 'critical' : 'warning',
            title: isClose
              ? 'Imminent Convective SIGMET Penetration'
              : 'Route Intersects Growing Storm Cell',
            detail: `Active supercell (tops FL450) lies ${distToStorm} NM ahead along ${flight.origin?.icao ?? ''}→${flight.destination.icao}. Suggest reroute.`,
          });
        }
      }
    }

    if (state.scenarioId === 'holding-fuel') {
      if (flight.phase === 'holding') {
        const fuel = Math.round(flight.fuelMinutesRemaining ?? 60);
        if (fuel <= 38) {
          alerts.push({
            id: `${flight.id}-minfuel`,
            code: 'MINIMUM_FUEL',
            severity: 'critical',
            title: `MINIMUM FUEL · ${fuel} min endurance`,
            detail: `Holding for KJFK ground stop (LIFR +TSRA). Immediate alternate diversion recommended.`,
          });
        } else if (fuel <= 54) {
          alerts.push({
            id: `${flight.id}-fueladv`,
            code: 'FUEL_ADVISORY',
            severity: 'warning',
            title: `Fuel Advisory · ${fuel} min remaining`,
            detail: `Extended holding loop outside KJFK (expect +35 min delay). Prepare alternate diversion.`,
          });
        } else {
          alerts.push({
            id: `${flight.id}-hold`,
            code: 'HOLDING_DELAY',
            severity: 'advisory',
            title: `Holding Pattern · KJFK Ground Stop`,
            detail: `Orbiting arrival fix at FL${Math.round(flight.altitudeFt / 100)} (${fuel} min fuel remaining).`,
          });
        }
      }
    }

    let severity: AlertSeverity = 'nominal';
    for (const a of alerts) {
      if (a.severity === 'critical') severity = 'critical';
      else if (a.severity === 'warning' && severity !== 'critical') severity = 'warning';
      else if (a.severity === 'advisory' && severity === 'nominal') severity = 'advisory';
    }

    flight.alerts = alerts;
    flight.severity = severity;
  }
}

export function createSimulatorState(scenarioId: SimulatorScenarioId): SimulatorState {
  const airports = createSimAirports(scenarioId);

  if (scenarioId === 'convective-storm') {
    const stormCenter: [number, number] = [-80.4, 40.9];
    const rxLon = 2.15;
    const ryLat = 1.35;
    const stormPoly = buildEllipsePolygon(stormCenter[0], stormCenter[1], rxLon, ryLat);

    const flights: SimFlightInternal[] = [
      makeEnrouteFlight({ id: 'sim-ual418', callsign: 'UAL418', type: 'B39M', originIcao: 'KORD', destIcao: 'KJFK', progress: 0.24, altFt: 37000, gsKts: 518, fuelMin: 145, squawk: '4211' }),
      makeEnrouteFlight({ id: 'sim-dal892', callsign: 'DAL892', type: 'A321', originIcao: 'KDTW', destIcao: 'KEWR', progress: 0.19, altFt: 35000, gsKts: 492, fuelMin: 120, squawk: '3304' }),
      makeEnrouteFlight({ id: 'sim-aal114', callsign: 'AAL114', type: 'B738', originIcao: 'KORD', destIcao: 'KPHL', progress: 0.31, altFt: 33000, gsKts: 486, fuelMin: 112, squawk: '2156' }),
      makeEnrouteFlight({ id: 'sim-jbu604', callsign: 'JBU604', type: 'A223', originIcao: 'KSTL', destIcao: 'KBOS', progress: 0.34, altFt: 37000, gsKts: 505, fuelMin: 165, squawk: '5412' }),
      makeEnrouteFlight({ id: 'sim-ual901', callsign: 'UAL901', type: 'B77W', originIcao: 'KDEN', destIcao: 'KJFK', progress: 0.56, altFt: 39000, gsKts: 540, fuelMin: 190, squawk: '1644' }),
      makeEnrouteFlight({ id: 'sim-swa204', callsign: 'SWA204', type: 'B738', originIcao: 'KMDW' === 'KMDW' ? 'KORD' : 'KORD', destIcao: 'KIAD', progress: 0.28, altFt: 35000, gsKts: 478, fuelMin: 130, squawk: '4720' }),
      makeEnrouteFlight({ id: 'sim-dal405', callsign: 'DAL405', type: 'A320', originIcao: 'KATL', destIcao: 'CYYZ', progress: 0.42, altFt: 36000, gsKts: 465, fuelMin: 140, squawk: '6201' }),
      makeEnrouteFlight({ id: 'sim-baw178', callsign: 'BAW178', type: 'B789', originIcao: 'KJFK', destIcao: 'EGLL', progress: 0.22, altFt: 39000, gsKts: 552, fuelMin: 390, squawk: '2014' }),
      makeEnrouteFlight({ id: 'sim-aal290', callsign: 'AAL290', type: 'B788', originIcao: 'KDFW', destIcao: 'KLAX', progress: 0.46, altFt: 38000, gsKts: 468, fuelMin: 210, squawk: '5132' }),
      makeEnrouteFlight({ id: 'sim-ual550', callsign: 'UAL550', type: 'B752', originIcao: 'KSFO', destIcao: 'KDEN', progress: 0.52, altFt: 37000, gsKts: 512, fuelMin: 160, squawk: '3418' }),
      makeEnrouteFlight({ id: 'sim-dlh401', callsign: 'DLH401', type: 'A359', originIcao: 'EDDF', destIcao: 'KJFK', progress: 0.62, altFt: 38000, gsKts: 488, fuelMin: 260, squawk: '2241' }),
      makeEnrouteFlight({ id: 'sim-fdx108', callsign: 'FDX108', type: 'B77L', originIcao: 'KDFW', destIcao: 'KMEM' === 'KMEM' ? 'KATL' : 'KATL', progress: 0.48, altFt: 35000, gsKts: 510, fuelMin: 185, squawk: '6110', vehicleClass: 'cargo' }),
    ];

    const state: SimulatorState = {
      scenarioId,
      simElapsedSec: 0,
      stormCenter,
      stormRadiusDegLon: rxLon,
      stormRadiusDegLat: ryLat,
      flights,
      hazards: [
        {
          id: 'sim-convective-cell-1',
          hazard: 'CONVECTIVE',
          severity: 'critical',
          label: 'CONVECTIVE CELL · TOPS FL450',
          detail: 'Intense squall line moving ENE at 28 kt with severe turbulence & hail across Ohio Valley / PA.',
          minFl: 120,
          maxFl: 450,
          polygon: stormPoly,
          source: 'simulator',
        },
      ],
      airports,
    };

    evaluateSimAlerts(state);
    return state;
  }

  // Scenario 2: Holding Pattern & Fuel-Alert Escalation (KJFK Ground Stop)
  const stormCenter: [number, number] = [-73.78, 40.64];
  const rxLon = 0.72;
  const ryLat = 0.45;
  const terminalStorm = buildEllipsePolygon(stormCenter[0], stormCenter[1], rxLon, ryLat);

  const flights: SimFlightInternal[] = [
    makeHoldingFlight({ id: 'sim-ual418', callsign: 'UAL418', type: 'B39M', originIcao: 'KSFO', destIcao: 'KJFK', fixLon: -75.05, fixLat: 40.38, startAngleRad: 0.2, altFt: 14000, gsKts: 235, fuelMin: 36, squawk: '4211' }),
    makeHoldingFlight({ id: 'sim-dal892', callsign: 'DAL892', type: 'A339', originIcao: 'EGLL', destIcao: 'KJFK', fixLon: -72.45, fixLat: 40.95, startAngleRad: 2.1, altFt: 16000, gsKts: 245, fuelMin: 48, squawk: '2114' }),
    makeHoldingFlight({ id: 'sim-aal114', callsign: 'AAL114', type: 'B772', originIcao: 'KLAX', destIcao: 'KJFK', fixLon: -74.55, fixLat: 39.42, startAngleRad: 4.1, altFt: 18000, gsKts: 240, fuelMin: 53, squawk: '3318' }),
    makeHoldingFlight({ id: 'sim-baw177', callsign: 'BAW177', type: 'B78X', originIcao: 'EGLL', destIcao: 'KJFK', fixLon: -71.95, fixLat: 40.22, startAngleRad: 1.0, altFt: 20000, gsKts: 250, fuelMin: 64, squawk: '2047' }),
    makeHoldingFlight({ id: 'sim-jbu604', callsign: 'JBU604', type: 'A321', originIcao: 'KMIA', destIcao: 'KJFK', fixLon: -73.85, fixLat: 39.18, startAngleRad: 5.2, altFt: 15000, gsKts: 230, fuelMin: 42, squawk: '5420' }),
    makeEnrouteFlight({ id: 'sim-ual837', callsign: 'UAL837', type: 'B789', originIcao: 'KSFO', destIcao: 'RJTT', progress: 0.34, altFt: 38000, gsKts: 495, fuelMin: 420, squawk: '1422' }),
    makeEnrouteFlight({ id: 'sim-dal405', callsign: 'DAL405', type: 'A321', originIcao: 'KATL', destIcao: 'KORD', progress: 0.45, altFt: 36000, gsKts: 472, fuelMin: 135, squawk: '6114' }),
    makeEnrouteFlight({ id: 'sim-aal290', callsign: 'AAL290', type: 'B738', originIcao: 'KDFW', destIcao: 'KDEN', progress: 0.51, altFt: 37000, gsKts: 464, fuelMin: 148, squawk: '5190' }),
    makeEnrouteFlight({ id: 'sim-swa815', callsign: 'SWA815', type: 'B738', originIcao: 'KLAS', destIcao: 'KSEA', progress: 0.39, altFt: 38000, gsKts: 478, fuelMin: 155, squawk: '4412' }),
    makeEnrouteFlight({ id: 'sim-afr022', callsign: 'AFR022', type: 'B77W', originIcao: 'LFPG', destIcao: 'KBOS', progress: 0.58, altFt: 38000, gsKts: 482, fuelMin: 245, squawk: '2208' }),
  ];

  const state: SimulatorState = {
    scenarioId,
    simElapsedSec: 0,
    stormCenter,
    stormRadiusDegLon: rxLon,
    stormRadiusDegLat: ryLat,
    flights,
    hazards: [
      {
        id: 'sim-jfk-groundstop',
        hazard: 'TS',
        severity: 'critical',
        label: 'KJFK GROUND STOP · LIFR +TSRA',
        detail: 'Severe terminal thunderstorm over NYC TRACON (400ft BKN, gusts 46kt). Arrivals holding.',
        minFl: 0,
        maxFl: 420,
        polygon: terminalStorm,
        source: 'simulator',
      },
    ],
    airports,
  };

  evaluateSimAlerts(state);
  return state;
}

export function stepSimulatorState(
  prev: SimulatorState,
  deltaSimSeconds: number,
): SimulatorState {
  const nextElapsed = prev.simElapsedSec + deltaSimSeconds;
  let stormCenter: [number, number] = [...prev.stormCenter];
  let rxLon = prev.stormRadiusDegLon;
  let ryLat = prev.stormRadiusDegLat;
  const hazards = prev.hazards.map((h) => ({ ...h }));

  if (prev.scenarioId === 'convective-storm' && hazards[0]) {
    // Storm gradually intensifies & drifts ENE across the corridor
    const growth = Math.min(1.42, 1 + nextElapsed / 900);
    stormCenter = [
      prev.stormCenter[0] + deltaSimSeconds * 0.00055,
      prev.stormCenter[1] + deltaSimSeconds * 0.00022,
    ];
    rxLon = 2.15 * growth;
    ryLat = 1.35 * growth;
    hazards[0].polygon = buildEllipsePolygon(stormCenter[0], stormCenter[1], rxLon, ryLat);
  }

  const now = Date.now();
  const flights: SimFlightInternal[] = prev.flights.map((f) => {
    const copy: SimFlightInternal = {
      ...f,
      trail: f.trail ? [...f.trail] : [],
      waypoints: f.waypoints.map((w) => [...w] as [number, number]),
      updatedAtMs: now,
    };

    // Consume fuel smoothly in simulator time
    if (typeof copy.fuelMinutesRemaining === 'number') {
      copy.fuelMinutesRemaining = Math.max(8, copy.fuelMinutesRemaining - deltaSimSeconds / 60);
    }

    if (copy.phase === 'holding' && copy.holdingFix) {
      // Smooth racetrack oval holding orbit
      const angularRate = 0.045; // rad per sim second (~2.3 min per loop)
      const nextAngle = (copy.holdingPhaseRad ?? 0) + angularRate * deltaSimSeconds;
      const radiusLon = 0.36;
      const radiusLat = 0.2;
      const nextLon = copy.holdingFix[0] + Math.cos(nextAngle) * radiusLon;
      const nextLat = copy.holdingFix[1] + Math.sin(nextAngle) * radiusLat;
      copy.headingDeg = Math.round(bearingDeg(copy.lat, copy.lon, nextLat, nextLon));
      copy.lat = nextLat;
      copy.lon = nextLon;
      copy.holdingPhaseRad = nextAngle;
      if (copy.trail && (copy.trail.length === 0 || distanceNm(copy.lat, copy.lon, copy.trail[copy.trail.length - 1][1], copy.trail[copy.trail.length - 1][0]) > 4)) {
        copy.trail.push([nextLon, nextLat]);
        if (copy.trail.length > 48) copy.trail.shift();
      }
      return copy;
    }

    // En-route / rerouted / diverting flight movement along active waypoints
    const target = copy.waypoints[copy.waypointIndex];
    if (!target) return copy;

    const [tLon, tLat] = target;
    const distToTarget = distanceNm(copy.lat, copy.lon, tLat, tLon);
    const stepNm = (copy.groundSpeedKts / 3600) * deltaSimSeconds;

    if (distToTarget <= Math.max(8, stepNm * 1.2)) {
      if (copy.waypointIndex < copy.waypoints.length - 1) {
        copy.waypointIndex += 1;
      } else if (copy.origin && copy.destination) {
        // Loop gently from 15% along route so demo never runs empty
        const resetArc = buildGreatCircleArc(
          [copy.origin.lon, copy.origin.lat],
          [copy.destination.lon, copy.destination.lat],
          24,
        );
        const startPt = resetArc[3] || [copy.origin.lon, copy.origin.lat];
        copy.lon = startPt[0];
        copy.lat = startPt[1];
        copy.waypoints = [
          [copy.lon, copy.lat],
          [copy.destination.lon, copy.destination.lat],
        ];
        copy.waypointIndex = 1;
        copy.trail = [startPt];
      }
    } else {
      const hdg = bearingDeg(copy.lat, copy.lon, tLat, tLon);
      const moved = movePoint(copy.lat, copy.lon, hdg, stepNm);
      copy.lat = moved.lat;
      copy.lon = moved.lon;
      copy.headingDeg = Math.round(hdg);
      if (copy.trail && (copy.trail.length === 0 || distanceNm(moved.lat, moved.lon, copy.trail[copy.trail.length - 1][1], copy.trail[copy.trail.length - 1][0]) > 10)) {
        copy.trail.push([moved.lon, moved.lat]);
        if (copy.trail.length > 40) copy.trail.shift();
      }
    }

    // Recompute remaining distance & ETA
    let remNm = 0;
    let prevPt: [number, number] = [copy.lon, copy.lat];
    for (let i = copy.waypointIndex; i < copy.waypoints.length; i++) {
      remNm += distanceNm(prevPt[1], prevPt[0], copy.waypoints[i][1], copy.waypoints[i][0]);
      prevPt = copy.waypoints[i];
    }
    copy.remainingNm = Math.round(remNm);
    copy.etaMinutes = copy.groundSpeedKts > 60 ? Math.round((remNm / copy.groundSpeedKts) * 60) : undefined;
    return copy;
  });

  const nextState: SimulatorState = {
    ...prev,
    simElapsedSec: nextElapsed,
    stormCenter,
    stormRadiusDegLon: rxLon,
    stormRadiusDegLat: ryLat,
    flights,
    hazards,
  };

  evaluateSimAlerts(nextState);
  return nextState;
}

/**
 * Computes and applies a clean weather detour around the active convective storm cell.
 */
export function applySuggestedReroute(
  prev: SimulatorState,
  flightId: string,
): SimulatorState {
  const flights = prev.flights.map((f) => {
    if (f.id !== flightId || !f.destination) return f;

    const directNm = distanceNm(f.lat, f.lon, f.destination.lat, f.destination.lon);
    const northLat = Math.min(48.5, prev.stormCenter[1] + prev.stormRadiusDegLat * 1.55 + 0.9);
    const southLat = Math.max(33.5, prev.stormCenter[1] - prev.stormRadiusDegLat * 1.55 - 0.9);
    const detourLon = prev.stormCenter[0] + 0.4;

    const northWaypoint: [number, number] = [detourLon, northLat];
    const southWaypoint: [number, number] = [detourLon, southLat];

    const northTotal =
      distanceNm(f.lat, f.lon, northLat, detourLon) +
      distanceNm(northLat, detourLon, f.destination.lat, f.destination.lon);
    const southTotal =
      distanceNm(f.lat, f.lon, southLat, detourLon) +
      distanceNm(southLat, detourLon, f.destination.lat, f.destination.lon);

    const bestWaypoint = northTotal <= southTotal ? northWaypoint : southWaypoint;
    const bestTotal = Math.min(northTotal, southTotal);
    const extraNm = Math.max(12, Math.round(bestTotal - directNm));
    const extraMin = Math.max(2, Math.round((extraNm / Math.max(320, f.groundSpeedKts)) * 60));

    const newWaypoints: [number, number][] = [
      [f.lon, f.lat],
      bestWaypoint,
      [f.destination.lon, f.destination.lat],
    ];
    const reroutedArc = buildMultiLegArc(newWaypoints, 20);

    return {
      ...f,
      originalRouteWaypoints: f.originalRouteWaypoints || f.routeWaypoints,
      routeWaypoints: reroutedArc,
      waypoints: newWaypoints,
      waypointIndex: 1,
      headingDeg: Math.round(bearingDeg(f.lat, f.lon, bestWaypoint[1], bestWaypoint[0])),
      remainingNm: Math.round(bestTotal),
      etaMinutes: Math.round((bestTotal / Math.max(320, f.groundSpeedKts)) * 60),
      phase: 'rerouted' as const,
      rerouteApplied: {
        extraNm,
        extraMin,
        detourWaypoint: bestWaypoint,
      },
      alerts: [],
      severity: 'nominal' as const,
    };
  });

  const nextState = { ...prev, flights };
  evaluateSimAlerts(nextState);
  return nextState;
}

/**
 * Ranks suitable commercial diversion alternates by distance, runway length, and METAR category.
 */
export function getRankedAlternates(
  flight: TrackableAsset,
  airports: AirportStation[],
  limit = 5,
): RankedAlternate[] {
  const candidates: RankedAlternate[] = [];
  const excludedDest = flight.destination?.icao;

  for (const ap of airports) {
    if (ap.icao === excludedDest) continue;
    if (ap.runwayMaxFt < 9000) continue; // commercial transport minimum runway filter

    const dist = Math.round(distanceNm(flight.lat, flight.lon, ap.lat, ap.lon));
    if (dist > 650 || dist < 15) continue;

    const cat = ap.metar?.fltCat || 'VFR';
    let wxBonus = 0;
    let reason = '';
    if (cat === 'VFR') {
      wxBonus = 100;
      reason = 'VFR clear · ideal runway';
    } else if (cat === 'MVFR') {
      wxBonus = 75;
      reason = 'MVFR · acceptable minimums';
    } else if (cat === 'IFR') {
      wxBonus = 25;
      reason = 'IFR · instrument approach req.';
    } else {
      wxBonus = -60;
      reason = 'LIFR · avoid if possible';
    }

    const etaMin = Math.round((dist / Math.max(260, flight.groundSpeedKts || 340)) * 60);
    const suitabilityScore = wxBonus - dist * 0.22 + (ap.runwayMaxFt >= 11000 ? 12 : 0);

    candidates.push({
      airport: ap,
      distanceNm: dist,
      etaMinutes: etaMin,
      suitabilityScore,
      weatherCat: cat,
      reason,
    });
  }

  candidates.sort((a, b) => b.suitabilityScore - a.suitabilityScore);
  return candidates.slice(0, limit);
}

/**
 * Breaks a holding or alerted flight out to divert immediately to a selected alternate airport.
 */
export function applyDiversion(
  prev: SimulatorState,
  flightId: string,
  alternate: AirportStation,
): SimulatorState {
  const flights = prev.flights.map((f) => {
    if (f.id !== flightId) return f;

    const divSpeed = Math.max(330, f.groundSpeedKts);
    const dist = Math.round(distanceNm(f.lat, f.lon, alternate.lat, alternate.lon));
    const etaMinutes = Math.round((dist / divSpeed) * 60);
    const divWaypoints: [number, number][] = [
      [f.lon, f.lat],
      [alternate.lon, alternate.lat],
    ];
    const divArc = buildGreatCircleArc([f.lon, f.lat], [alternate.lon, alternate.lat], 24);
    const altRef: AirportRef = {
      icao: alternate.icao,
      iata: alternate.iata,
      name: alternate.name,
      lat: alternate.lat,
      lon: alternate.lon,
    };

    return {
      ...f,
      originalRouteWaypoints: f.originalRouteWaypoints || f.routeWaypoints,
      alternate: altRef,
      destination: altRef,
      routeWaypoints: divArc,
      waypoints: divWaypoints,
      waypointIndex: 1,
      holdingFix: undefined,
      groundSpeedKts: divSpeed,
      altitudeFt: Math.max(f.altitudeFt, 22000),
      headingDeg: Math.round(bearingDeg(f.lat, f.lon, alternate.lat, alternate.lon)),
      remainingNm: dist,
      etaMinutes,
      phase: 'diverting' as const,
      diversionApplied: {
        alternateIcao: alternate.icao,
        alternateName: alternate.name,
        distanceNm: dist,
        etaMinutes,
      },
      alerts: [],
      severity: 'nominal' as const,
    };
  });

  const nextState = { ...prev, flights };
  evaluateSimAlerts(nextState);
  return nextState;
}
