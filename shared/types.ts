export type VehicleClass = 'commercial' | 'charter' | 'cargo' | 'uav';

export type AlertSeverity = 'nominal' | 'advisory' | 'warning' | 'critical';

export type FlightPhase =
  | 'cruise'
  | 'climb'
  | 'descent'
  | 'holding'
  | 'rerouted'
  | 'diverting';

export type OpsMode = 'live' | 'simulator';

export type SimulatorScenarioId = 'convective-storm' | 'holding-fuel';

export interface DispatchAlert {
  id: string;
  code:
    | 'CONVECTIVE_INTERSECT'
    | 'SIGMET_PROXIMITY'
    | 'HOLDING_DELAY'
    | 'FUEL_ADVISORY'
    | 'MINIMUM_FUEL'
    | 'EMERGENCY_SQUAWK'
    | 'RAPID_DESCENT'
    | 'HUB_GROUND_STOP';
  severity: Exclude<AlertSeverity, 'nominal'>;
  title: string;
  detail: string;
}

export interface AirportRef {
  icao: string;
  iata?: string;
  name: string;
  lat: number;
  lon: number;
}

export interface MetarCloudLayer {
  cover: string;
  baseFt?: number;
}

export interface MetarReport {
  icaoId: string;
  fltCat: 'VFR' | 'MVFR' | 'IFR' | 'LIFR' | 'UNKNOWN';
  tempC?: number;
  dewpC?: number;
  altimHpa?: number;
  windDir?: number;
  windKt?: number;
  windGustKt?: number;
  visibSm?: number;
  wxString?: string;
  cover?: string;
  clouds?: MetarCloudLayer[];
  ceilingFt?: number | null;
  rawOb: string;
  reportTime?: string;
}

export interface AirportStation extends AirportRef {
  city: string;
  country: string;
  runwayMaxFt: number;
  metar?: MetarReport;
}

export interface TrackableAsset {
  id: string;
  callsign: string;
  carrierIcao: string;
  carrierName: string;
  vehicleClass: VehicleClass;
  aircraftType: string;
  registration?: string;
  lat: number;
  lon: number;
  altitudeFt: number;
  verticalRateFpm: number;
  groundSpeedKts: number;
  headingDeg: number;
  squawk?: string;
  origin?: AirportRef;
  destination?: AirportRef;
  alternate?: AirportRef;
  routeWaypoints?: [number, number][];
  originalRouteWaypoints?: [number, number][];
  trail?: [number, number][];
  etaMinutes?: number;
  remainingNm?: number;
  fuelMinutesRemaining?: number;
  phase: FlightPhase;
  severity: AlertSeverity;
  alerts: DispatchAlert[];
  rerouteApplied?: {
    extraNm: number;
    extraMin: number;
    detourWaypoint: [number, number];
  };
  diversionApplied?: {
    alternateIcao: string;
    alternateName: string;
    distanceNm: number;
    etaMinutes: number;
  };
  source: 'adsb-live' | 'simulator';
  updatedAtMs: number;
}

export interface SigmetHazard {
  id: string;
  hazard: 'TS' | 'TURB' | 'ICE' | 'ASH' | 'CONVECTIVE' | 'OTHER';
  severity: 'advisory' | 'warning' | 'critical';
  label: string;
  detail: string;
  minFl?: number;
  maxFl?: number;
  polygon: [number, number][];
  source: 'live' | 'simulator';
}

export interface RadarLayerMeta {
  host: string;
  latestPath: string;
  tileUrlTemplate: string;
  generatedAt: number;
}

export interface AviationWeatherPayload {
  updatedAtMs: number;
  airports: AirportStation[];
  sigmets: SigmetHazard[];
  radar: RadarLayerMeta | null;
}

export interface LiveFlightsResponse {
  updatedAtMs: number;
  totalTracked: number;
  filteredCount: number;
  upstreamOk: boolean;
  upstreamNote?: string;
  flights: TrackableAsset[];
}

export interface AircraftMediaResponse {
  hex: string;
  icaoType: string | null;
  modelName: string | null;
  operatorName: string | null;
  registration: string | null;
  photoUrl: string | null;
  photoPageUrl: string | null;
  photographer: string | null;
  matchKind: 'exact-livery' | 'aircraft-type' | 'none';
  liveryImageUrl: string | null;
  liveryPageUrl: string | null;
  liveryName: string | null;
}
