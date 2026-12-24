import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import type {
  LayerSpecification,
  ProjectionSpecification,
  StyleSpecification,
} from 'maplibre-gl';
import type { Feature, FeatureCollection, LineString, Point, Polygon } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import { layers, namedFlavor } from '@protomaps/basemaps';
import { buildGreatCircleArc, polygonCentroid, splitPolylineAtAntimeridian } from '../lib/geodesy';
import {
  generateMercatorGridGeoJson,
  latLonToTile,
  tileToBounds,
  tileToCenter,
  tileToLabelFeature,
  tileToPolygonFeature,
  type TileCoord,
} from '../lib/mercator';
import type {
  AirportStation,
  AlertSeverity,
  SigmetHazard,
  TrackableAsset,
} from '../types/dispatch';

export type BasemapTheme = 'light' | 'grayscale' | 'white' | 'dark';
export type ProjectionMode = 'globe' | 'mercator';

export type AnimationPhase =
  | 'idle'
  | 'world-overview'
  | 'rotating-globe'
  | 'highlighting'
  | 'zooming'
  | 'focused';

export interface SelectionTarget {
  id: number;
  lat: number;
  lon: number;
  label: string;
  tile: TileCoord;
  animateFromWorld: boolean;
  flightId?: string;
}

export interface HoverInfo {
  lat: number;
  lon: number;
  tile: TileCoord;
}

interface MapCanvasProps {
  tilesetId: string;
  theme: BasemapTheme;
  gridZoom: number;
  showGrid: boolean;
  showTileLabels: boolean;
  showSigmets: boolean;
  showRadar: boolean;
  showAirports: boolean;
  hasRadarData: boolean;
  flights: TrackableAsset[];
  sectorFlights: TrackableAsset[];
  selectedFlightId: string | null;
  selectedTileFilter: TileCoord | null;
  sigmets: SigmetHazard[];
  airports: AirportStation[];
  selection: SelectionTarget | null;
  markerLabel?: string;
  worldResetNonce: number;
  fitTileNonce: number;
  bottomInsetPx?: number;
  onMapClick: (lat: number, lon: number, tile: TileCoord, mapZoom: number) => void;
  onSelectFlight: (flight: TrackableAsset) => void;
  onSelectAirport: (airport: AirportStation) => void;
  onHoverChange: (info: HoverInfo | null) => void;
  onPhaseChange: (phase: AnimationPhase, detail?: string) => void;
  onProjectionChange: (mode: ProjectionMode) => void;
}

const EMPTY_FC: FeatureCollection = {
  type: 'FeatureCollection',
  features: [],
};

const SOURCE_GRID_LINES = 'mercator-grid-lines-src';
const SOURCE_GRID_LABELS = 'mercator-grid-labels-src';
const SOURCE_SECTOR_HEAT = 'mercator-sector-heat-src';
const SOURCE_HOVER = 'mercator-hover-src';
const SOURCE_SELECTED = 'mercator-selected-src';
const SOURCE_SELECTED_LABEL = 'mercator-selected-label-src';
const SOURCE_SIGMETS = 'aviation-sigmets-src';
const SOURCE_SIGMET_LABELS = 'aviation-sigmet-labels-src';
const SOURCE_ROUTES_ACTIVE = 'aviation-routes-active-src';
const SOURCE_ROUTES_REMAINING = 'aviation-routes-remaining-src';
const SOURCE_ROUTES_ORIGINAL = 'aviation-routes-original-src';
const SOURCE_ROUTE_ENDPOINTS = 'aviation-route-endpoints-src';
const SOURCE_AIRPORTS = 'aviation-airports-src';
const SOURCE_SELECTED_BEACON = 'aviation-selected-beacon-src';
const SOURCE_FLIGHTS = 'aviation-flights-src';
const SOURCE_RADAR = 'aviation-radar-src';

const AIRCRAFT_ICON_ID = 'aircraft-jet';

const GLOBE_WORLD_ZOOM = 1.85;
const GLOBE_FOCUS_ZOOM = 2.08;
const GLOBE_TO_2D_START_ZOOM = 2.3;
const GLOBE_TO_2D_END_ZOOM = 3.5;

const SMOOTH_GLOBE_PROJECTION: ProjectionSpecification = {
  type: [
    'interpolate',
    ['linear'],
    ['zoom'],
    GLOBE_TO_2D_START_ZOOM,
    'vertical-perspective',
    GLOBE_TO_2D_END_ZOOM,
    'mercator',
  ],
};

function registerAircraftIcon(map: maplibregl.Map): void {
  if (map.hasImage(AIRCRAFT_ICON_ID)) return;
  const size = 64;
  const canvas = document.createElement('canvas');
  canvas.width = size;
  canvas.height = size;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, size, size);
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  // Crisp swept-wing commercial jet silhouette pointing North (0 deg)
  ctx.moveTo(32, 5);
  ctx.lineTo(36, 15);
  ctx.lineTo(36, 25);
  ctx.lineTo(57, 36);
  ctx.lineTo(57, 42);
  ctx.lineTo(36, 36);
  ctx.lineTo(35, 49);
  ctx.lineTo(43, 55);
  ctx.lineTo(43, 59);
  ctx.lineTo(32, 55.5);
  ctx.lineTo(21, 59);
  ctx.lineTo(21, 55);
  ctx.lineTo(29, 49);
  ctx.lineTo(28, 36);
  ctx.lineTo(7, 42);
  ctx.lineTo(7, 36);
  ctx.lineTo(28, 25);
  ctx.lineTo(28, 15);
  ctx.closePath();
  ctx.fill();

  const imgData = ctx.getImageData(0, 0, size, size);
  map.addImage(
    AIRCRAFT_ICON_ID,
    {
      width: size,
      height: size,
      data: imgData.data,
    },
    { sdf: true, pixelRatio: 2 },
  );
}

function buildSectorHeatGeoJson(
  z: number,
  flights: TrackableAsset[],
  sigmets: SigmetHazard[],
): {
  heat: FeatureCollection<Polygon>;
  countsByKey: Map<string, { count: number; maxSeverity: AlertSeverity; hasSigmet: boolean }>;
} {
  const sevRank: Record<AlertSeverity, number> = {
    nominal: 0,
    advisory: 1,
    warning: 2,
    critical: 3,
  };

  const agg = new Map<
    string,
    { tile: TileCoord; count: number; maxSeverity: AlertSeverity; hasSigmet: boolean }
  >();

  const touch = (tile: TileCoord, sev: AlertSeverity, addCount: number, isSigmet: boolean) => {
    const key = `${tile.z}/${tile.x}/${tile.y}`;
    const existing = agg.get(key);
    if (!existing) {
      agg.set(key, {
        tile,
        count: addCount,
        maxSeverity: sev,
        hasSigmet: isSigmet,
      });
    } else {
      existing.count += addCount;
      if (sevRank[sev] > sevRank[existing.maxSeverity]) {
        existing.maxSeverity = sev;
      }
      if (isSigmet) existing.hasSigmet = true;
    }
  };

  for (const f of flights) {
    const tile = latLonToTile(f.lat, f.lon, z);
    touch(tile, f.severity, 1, false);
  }

  for (const s of sigmets) {
    if (s.polygon.length < 3) continue;
    const centroid = polygonCentroid(s.polygon);
    touch(latLonToTile(centroid[1], centroid[0], z), s.severity, 0, true);
    // Also mark vertices for large convective cells
    const step = Math.max(1, Math.floor(s.polygon.length / 6));
    for (let i = 0; i < s.polygon.length; i += step) {
      const [lon, lat] = s.polygon[i];
      if (Math.abs(lat) <= 85) {
        touch(latLonToTile(lat, lon, z), s.severity, 0, true);
      }
    }
  }

  const features: Feature<Polygon>[] = [];
  const countsByKey = new Map<
    string,
    { count: number; maxSeverity: AlertSeverity; hasSigmet: boolean }
  >();

  for (const [key, item] of agg.entries()) {
    countsByKey.set(key, {
      count: item.count,
      maxSeverity: item.maxSeverity,
      hasSigmet: item.hasSigmet,
    });
    if (item.hasSigmet || item.maxSeverity !== 'nominal' || item.count >= 2) {
      const poly = tileToPolygonFeature(item.tile);
      poly.properties = {
        ...poly.properties,
        count: item.count,
        severity: item.maxSeverity,
        hasSigmet: item.hasSigmet,
      };
      features.push(poly);
    }
  }

  return {
    heat: { type: 'FeatureCollection', features },
    countsByKey,
  };
}

function buildProtomapsStyle(
  tilesetId: string,
  theme: BasemapTheme,
  initialGridZoom: number,
  showGrid: boolean,
  showTileLabels: boolean,
  showRadar: boolean,
  initialSelectedTile: TileCoord | null,
  forceMercator = false,
): StyleSpecification {
  const origin = window.location.origin;
  const isDark = theme === 'dark';
  const flavor = namedFlavor(theme);
  const baseLayers = layers('protomaps', flavor, {
    lang: 'en',
  }) as unknown as LayerSpecification[];

  const initialGrid = showGrid
    ? generateMercatorGridGeoJson(initialGridZoom, undefined, showTileLabels)
    : { lines: EMPTY_FC, labels: EMPTY_FC };

  const initialSelectedPoly: FeatureCollection = initialSelectedTile
    ? {
        type: 'FeatureCollection',
        features: [tileToPolygonFeature(initialSelectedTile)],
      }
    : EMPTY_FC;

  const initialSelectedLabel: FeatureCollection =
    initialSelectedTile && showTileLabels
      ? {
          type: 'FeatureCollection',
          features: [tileToLabelFeature(initialSelectedTile)],
        }
      : EMPTY_FC;

  const radarLayer: LayerSpecification = {
    id: 'aviation-radar-layer',
    type: 'raster',
    source: SOURCE_RADAR,
    layout: {
      visibility: showRadar ? 'visible' : 'none',
    },
    paint: {
      'raster-opacity': isDark ? 0.5 : 0.45,
      'raster-fade-duration': 200,
    },
  };

  const underlayLayers: LayerSpecification[] = [
    radarLayer,
    {
      id: 'mercator-sector-heat',
      type: 'fill',
      source: SOURCE_SECTOR_HEAT,
      paint: {
        'fill-color': [
          'match',
          ['get', 'severity'],
          'critical',
          '#f43f5e',
          'warning',
          '#f59e0b',
          'advisory',
          '#eab308',
          '#0ea5e9',
        ],
        'fill-opacity': [
          'match',
          ['get', 'severity'],
          'critical',
          isDark ? 0.2 : 0.16,
          'warning',
          isDark ? 0.16 : 0.13,
          'advisory',
          isDark ? 0.12 : 0.1,
          isDark ? 0.06 : 0.05,
        ],
      },
    },
    {
      id: 'mercator-grid-lines',
      type: 'line',
      source: SOURCE_GRID_LINES,
      paint: {
        'line-color': isDark ? '#94a3b8' : '#64748b',
        'line-width': [
          'interpolate',
          ['linear'],
          ['zoom'],
          1,
          0.85,
          4,
          1.05,
          9,
          1.35,
        ],
        'line-opacity': isDark ? 0.34 : 0.44,
      },
    },
    {
      id: 'mercator-hover-fill',
      type: 'fill',
      source: SOURCE_HOVER,
      paint: {
        'fill-color': '#2563eb',
        'fill-opacity': isDark ? 0.12 : 0.08,
      },
    },
    {
      id: 'mercator-selected-fill',
      type: 'fill',
      source: SOURCE_SELECTED,
      paint: {
        'fill-color': '#2563eb',
        'fill-opacity': 0.26,
      },
    },
  ];

  const overlayLayers: LayerSpecification[] = [
    // SIGMET / Convective Weather Cells
    {
      id: 'aviation-sigmets-fill',
      type: 'fill',
      source: SOURCE_SIGMETS,
      paint: {
        'fill-color': [
          'match',
          ['get', 'hazard'],
          'CONVECTIVE',
          '#ef4444',
          'TS',
          '#f43f5e',
          'TURB',
          '#f59e0b',
          'ICE',
          '#38bdf8',
          'ASH',
          '#a855f7',
          '#f59e0b',
        ],
        'fill-opacity': [
          'case',
          ['==', ['get', 'source'], 'simulator'],
          0.32,
          0.16,
        ],
      },
    },
    {
      id: 'aviation-sigmets-outline',
      type: 'line',
      source: SOURCE_SIGMETS,
      paint: {
        'line-color': [
          'match',
          ['get', 'hazard'],
          'CONVECTIVE',
          '#ff4d6d',
          'TS',
          '#fb7185',
          'TURB',
          '#fbbf24',
          'ICE',
          '#7dd3fc',
          '#fbbf24',
        ],
        'line-width': [
          'case',
          ['==', ['get', 'source'], 'simulator'],
          2.6,
          1.4,
        ],
        'line-opacity': 0.85,
        'line-dasharray': [4, 2],
      },
    },
    {
      id: 'aviation-sigmets-label',
      type: 'symbol',
      source: SOURCE_SIGMET_LABELS,
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Medium'],
        'text-size': 10.5,
        'text-allow-overlap': false,
        'text-padding': 6,
      },
      paint: {
        'text-color': isDark ? '#fecdd3' : '#9f1239',
        'text-halo-color': isDark ? 'rgba(15, 23, 42, 0.92)' : 'rgba(255, 255, 255, 0.92)',
        'text-halo-width': 1.8,
      },
    },

    // Hover & Selected Web Mercator tile borders
    {
      id: 'mercator-hover-outline',
      type: 'line',
      source: SOURCE_HOVER,
      paint: {
        'line-color': isDark ? '#93c5fd' : '#475569',
        'line-width': 1.2,
        'line-opacity': 0.55,
        'line-dasharray': [3, 2],
      },
    },
    {
      id: 'mercator-selected-pulse',
      type: 'line',
      source: SOURCE_SELECTED,
      paint: {
        'line-color': '#3b82f6',
        'line-width': 8,
        'line-opacity': 0.34,
        'line-blur': 4,
      },
    },
    {
      id: 'mercator-selected-outline',
      type: 'line',
      source: SOURCE_SELECTED,
      paint: {
        'line-color': isDark ? '#60a5fa' : '#1d4ed8',
        'line-width': 3,
        'line-opacity': 0.98,
      },
    },

    // Tile coordinate + live aircraft count labels
    {
      id: 'mercator-grid-labels',
      type: 'symbol',
      source: SOURCE_GRID_LABELS,
      layout: {
        'text-field': ['get', 'displayLabel'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 10,
        'text-allow-overlap': false,
        'text-ignore-placement': false,
        'text-padding': 8,
      },
      paint: {
        'text-color': isDark
          ? 'rgba(203, 213, 225, 0.58)'
          : 'rgba(71, 85, 105, 0.7)',
        'text-halo-color': isDark
          ? 'rgba(15, 23, 42, 0.8)'
          : 'rgba(255, 255, 255, 0.86)',
        'text-halo-width': 1.2,
      },
    },
    {
      id: 'mercator-selected-label',
      type: 'symbol',
      source: SOURCE_SELECTED_LABEL,
      layout: {
        'text-field': ['concat', 'Sector ', ['get', 'label']],
        'text-font': ['Noto Sans Medium'],
        'text-size': 11.5,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-offset': [0, 1.8],
      },
      paint: {
        'text-color': isDark ? '#eff6ff' : '#1e3a8a',
        'text-halo-color': isDark
          ? 'rgba(29, 78, 216, 0.92)'
          : 'rgba(255, 255, 255, 0.96)',
        'text-halo-width': 2.2,
      },
    },

    // Selected Flight Route Arc (glowing O/D connecting line + superseded dashed original route)
    {
      id: 'aviation-routes-original',
      type: 'line',
      source: SOURCE_ROUTES_ORIGINAL,
      paint: {
        'line-color': '#94a3b8',
        'line-width': 1.8,
        'line-opacity': 0.65,
        'line-dasharray': [4, 4],
      },
    },
    {
      id: 'aviation-routes-active-glow',
      type: 'line',
      source: SOURCE_ROUTES_ACTIVE,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': [
          'match',
          ['get', 'phase'],
          'rerouted',
          '#10b981',
          'diverting',
          '#10b981',
          ['match', ['get', 'severity'], 'critical', '#f43f5e', 'warning', '#f59e0b', '#38bdf8'],
        ],
        'line-width': 8.5,
        'line-opacity': 0.34,
        'line-blur': 4.5,
      },
    },
    {
      id: 'aviation-routes-active',
      type: 'line',
      source: SOURCE_ROUTES_ACTIVE,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': [
          'match',
          ['get', 'phase'],
          'rerouted',
          '#34d399',
          'diverting',
          '#34d399',
          ['match', ['get', 'severity'], 'critical', '#fb7185', 'warning', '#fbbf24', '#38bdf8'],
        ],
        'line-width': 3.1,
        'line-opacity': 0.96,
      },
    },
    {
      id: 'aviation-routes-remaining-glow',
      type: 'line',
      source: SOURCE_ROUTES_REMAINING,
      layout: {
        'line-cap': 'round',
        'line-join': 'round',
      },
      paint: {
        'line-color': [
          'match',
          ['get', 'phase'],
          'rerouted',
          '#10b981',
          'diverting',
          '#10b981',
          ['match', ['get', 'severity'], 'critical', '#f43f5e', 'warning', '#f59e0b', '#38bdf8'],
        ],
        'line-width': 7,
        'line-opacity': 0.24,
        'line-blur': 4,
      },
    },
    {
      id: 'aviation-routes-remaining',
      type: 'line',
      source: SOURCE_ROUTES_REMAINING,
      layout: {
        'line-join': 'round',
      },
      paint: {
        'line-color': [
          'match',
          ['get', 'phase'],
          'rerouted',
          '#6ee7b7',
          'diverting',
          '#6ee7b7',
          ['match', ['get', 'severity'], 'critical', '#fda4af', 'warning', '#fcd34d', '#7dd3fc'],
        ],
        'line-width': 2.6,
        'line-opacity': 0.9,
        'line-dasharray': [5, 3.5],
      },
    },

    // Airport METAR Stations
    {
      id: 'aviation-airports-circle',
      type: 'circle',
      source: SOURCE_AIRPORTS,
      paint: {
        'circle-radius': ['interpolate', ['linear'], ['zoom'], 1.5, 3.2, 5, 5.2, 8, 6.5],
        'circle-color': [
          'match',
          ['get', 'fltCat'],
          'VFR',
          '#22c55e',
          'MVFR',
          '#38bdf8',
          'IFR',
          '#ef4444',
          'LIFR',
          '#e879f9',
          '#94a3b8',
        ],
        'circle-stroke-color': isDark ? '#0f172a' : '#ffffff',
        'circle-stroke-width': 1.5,
      },
    },
    {
      id: 'aviation-airports-label',
      type: 'symbol',
      source: SOURCE_AIRPORTS,
      minzoom: 2.2,
      layout: {
        'text-field': ['get', 'icao'],
        'text-font': ['Noto Sans Medium'],
        'text-size': 10,
        'text-offset': [0, 1.15],
        'text-anchor': 'top',
        'text-allow-overlap': false,
      },
      paint: {
        'text-color': isDark ? '#cbd5e1' : '#334155',
        'text-halo-color': isDark ? 'rgba(15, 23, 42, 0.9)' : 'rgba(255, 255, 255, 0.92)',
        'text-halo-width': 1.4,
      },
    },

    // Highlighted Origin & Destination Endpoints for Selected Flight
    {
      id: 'aviation-route-endpoints-circle',
      type: 'circle',
      source: SOURCE_ROUTE_ENDPOINTS,
      paint: {
        'circle-radius': 7,
        'circle-color': [
          'match',
          ['get', 'role'],
          'origin',
          '#38bdf8',
          'destination',
          '#10b981',
          '#38bdf8',
        ],
        'circle-stroke-color': '#ffffff',
        'circle-stroke-width': 2.2,
      },
    },
    {
      id: 'aviation-route-endpoints-label',
      type: 'symbol',
      source: SOURCE_ROUTE_ENDPOINTS,
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Medium'],
        'text-size': 11,
        'text-offset': [0, -1.55],
        'text-anchor': 'bottom',
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': '#f8fafc',
        'text-halo-color': 'rgba(2, 6, 23, 0.94)',
        'text-halo-width': 2.2,
      },
    },

    // Pulsating Radar Beacon underneath Selected Aircraft
    {
      id: 'aviation-selected-beacon-pulse',
      type: 'circle',
      source: SOURCE_SELECTED_BEACON,
      paint: {
        'circle-radius': 18,
        'circle-color': [
          'match',
          ['get', 'phase'],
          'rerouted',
          '#10b981',
          'diverting',
          '#10b981',
          ['match', ['get', 'severity'], 'critical', '#f43f5e', 'warning', '#f59e0b', '#38bdf8'],
        ],
        'circle-opacity': 0.25,
        'circle-stroke-width': 2.4,
        'circle-stroke-color': [
          'match',
          ['get', 'phase'],
          'rerouted',
          '#34d399',
          'diverting',
          '#34d399',
          ['match', ['get', 'severity'], 'critical', '#fb7185', 'warning', '#fbbf24', '#7dd3fc'],
        ],
        'circle-stroke-opacity': 0.85,
      },
    },
    {
      id: 'aviation-selected-beacon-halo',
      type: 'circle',
      source: SOURCE_SELECTED_BEACON,
      paint: {
        'circle-radius': 13,
        'circle-color': [
          'match',
          ['get', 'phase'],
          'rerouted',
          '#10b981',
          'diverting',
          '#10b981',
          ['match', ['get', 'severity'], 'critical', '#f43f5e', 'warning', '#f59e0b', '#38bdf8'],
        ],
        'circle-opacity': 0.22,
        'circle-stroke-width': 1.5,
        'circle-stroke-color': '#ffffff',
        'circle-stroke-opacity': 0.65,
      },
    },

    // Live / Simulated Aircraft Icons
    {
      id: 'aviation-flights-layer',
      type: 'symbol',
      source: SOURCE_FLIGHTS,
      layout: {
        'icon-image': AIRCRAFT_ICON_ID,
        'icon-size': [
          'case',
          ['==', ['get', 'isSelected'], true],
          0.95,
          ['!=', ['get', 'severity'], 'nominal'],
          0.74,
          0.58,
        ],
        'icon-rotate': ['get', 'heading'],
        'icon-rotation-alignment': 'map',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        'text-field': [
          'step',
          ['zoom'],
          [
            'case',
            ['any', ['==', ['get', 'isSelected'], true], ['!=', ['get', 'severity'], 'nominal']],
            ['get', 'callsign'],
            '',
          ],
          3.8,
          ['get', 'callsign'],
        ],
        'text-font': ['Noto Sans Medium'],
        'text-size': ['case', ['==', ['get', 'isSelected'], true], 12, 10],
        'text-offset': [0, 1.35],
        'text-anchor': 'top',
        'text-allow-overlap': false,
      },
      paint: {
        'icon-color': [
          'case',
          ['==', ['get', 'isSelected'], true],
          '#38bdf8',
          ['==', ['get', 'phase'], 'rerouted'],
          '#10b981',
          ['==', ['get', 'phase'], 'diverting'],
          '#10b981',
          ['==', ['get', 'severity'], 'critical'],
          '#f43f5e',
          ['==', ['get', 'severity'], 'warning'],
          '#f59e0b',
          ['==', ['get', 'severity'], 'advisory'],
          '#fbbf24',
          isDark ? '#e2e8f0' : '#0f172a',
        ],
        'icon-halo-color': isDark ? '#020617' : '#ffffff',
        'icon-halo-width': 1.2,
        'text-color': [
          'case',
          ['==', ['get', 'isSelected'], true],
          '#7dd3fc',
          ['==', ['get', 'severity'], 'critical'],
          '#fda4af',
          ['==', ['get', 'severity'], 'warning'],
          '#fcd34d',
          isDark ? '#e2e8f0' : '#0f172a',
        ],
        'text-halo-color': isDark ? 'rgba(2, 6, 23, 0.92)' : 'rgba(255, 255, 255, 0.92)',
        'text-halo-width': 1.6,
      },
    },
  ];

  const firstPlaceIdx = baseLayers.findIndex(
    (layer) => layer.id.startsWith('places_') || layer.id === 'boundaries_country',
  );
  const combinedLayers =
    firstPlaceIdx >= 0
      ? [
          ...baseLayers.slice(0, firstPlaceIdx),
          ...underlayLayers,
          ...baseLayers.slice(firstPlaceIdx),
          ...overlayLayers,
        ]
      : [...baseLayers, ...underlayLayers, ...overlayLayers];

  return {
    version: 8,
    projection: forceMercator ? { type: 'mercator' } : SMOOTH_GLOBE_PROJECTION,
    sky: {
      'sky-color': isDark ? '#070b14' : '#1e293b',
      'horizon-color': isDark ? '#172554' : '#60a5fa',
      'fog-color': isDark ? '#0f172a' : '#dbeafe',
      'fog-ground-blend': 0.15,
      'horizon-fog-blend': 0.5,
      'sky-horizon-blend': 0.6,
      'atmosphere-blend': ['interpolate', ['linear'], ['zoom'], 1.5, 0.85, 3.4, 0],
    },
    glyphs: `${origin}/basemap-assets/fonts/{fontstack}/{range}.pbf`,
    sprite: `${origin}/basemap-assets/sprites/v4/${theme}`,
    sources: {
      protomaps: {
        type: 'vector',
        url: `${origin}/tiles/${encodeURIComponent(tilesetId)}/tilejson.json`,
      },
      [SOURCE_RADAR]: {
        type: 'raster',
        tiles: [`${origin}/api/aviation/radar/{z}/{x}/{y}.png`],
        tileSize: 256,
        maxzoom: 8,
      },
      [SOURCE_GRID_LINES]: { type: 'geojson', data: initialGrid.lines },
      [SOURCE_GRID_LABELS]: {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: initialGrid.labels.features.map((f) => ({
            ...f,
            properties: { ...f.properties, displayLabel: f.properties?.label || '' },
          })),
        },
      },
      [SOURCE_SECTOR_HEAT]: { type: 'geojson', data: EMPTY_FC },
      [SOURCE_HOVER]: { type: 'geojson', data: EMPTY_FC },
      [SOURCE_SELECTED]: { type: 'geojson', data: initialSelectedPoly },
      [SOURCE_SELECTED_LABEL]: { type: 'geojson', data: initialSelectedLabel },
      [SOURCE_SIGMETS]: { type: 'geojson', data: EMPTY_FC },
      [SOURCE_SIGMET_LABELS]: { type: 'geojson', data: EMPTY_FC },
      [SOURCE_ROUTES_ACTIVE]: { type: 'geojson', data: EMPTY_FC },
      [SOURCE_ROUTES_REMAINING]: { type: 'geojson', data: EMPTY_FC },
      [SOURCE_ROUTES_ORIGINAL]: { type: 'geojson', data: EMPTY_FC },
      [SOURCE_ROUTE_ENDPOINTS]: { type: 'geojson', data: EMPTY_FC },
      [SOURCE_AIRPORTS]: { type: 'geojson', data: EMPTY_FC },
      [SOURCE_SELECTED_BEACON]: { type: 'geojson', data: EMPTY_FC },
      [SOURCE_FLIGHTS]: { type: 'geojson', data: EMPTY_FC },
    },
    layers: combinedLayers,
  };
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => window.setTimeout(resolve, ms));
}

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

export function MapCanvas({
  tilesetId,
  theme,
  gridZoom,
  showGrid,
  showTileLabels,
  showSigmets,
  showRadar,
  showAirports,
  flights,
  sectorFlights,
  selectedFlightId,
  selectedTileFilter,
  sigmets,
  airports,
  selection,
  markerLabel,
  worldResetNonce,
  fitTileNonce,
  bottomInsetPx,
  onMapClick,
  onSelectFlight,
  onSelectAirport,
  onHoverChange,
  onPhaseChange,
  onProjectionChange,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const styleReadyRef = useRef(false);
  const forcedMercatorRef = useRef(false);
  const animationRunIdRef = useRef(0);
  const pulseFrameRef = useRef<number | null>(null);
  const lastReportedProjectionRef = useRef<ProjectionMode>('globe');

  const gridZoomRef = useRef(gridZoom);
  const showGridRef = useRef(showGrid);
  const showTileLabelsRef = useRef(showTileLabels);
  const showSigmetsRef = useRef(showSigmets);
  const showRadarRef = useRef(showRadar);
  const showAirportsRef = useRef(showAirports);
  const flightsRef = useRef(flights);
  const sectorFlightsRef = useRef(sectorFlights);
  const selectedFlightIdRef = useRef(selectedFlightId);
  const selectedTileFilterRef = useRef(selectedTileFilter);
  const sigmetsRef = useRef(sigmets);
  const airportsRef = useRef(airports);
  const selectionRef = useRef(selection);
  const bottomInsetPxRef = useRef(bottomInsetPx);
  const onMapClickRef = useRef(onMapClick);
  const onSelectFlightRef = useRef(onSelectFlight);
  const onSelectAirportRef = useRef(onSelectAirport);
  const onHoverChangeRef = useRef(onHoverChange);
  const onPhaseChangeRef = useRef(onPhaseChange);
  const onProjectionChangeRef = useRef(onProjectionChange);

  gridZoomRef.current = gridZoom;
  showGridRef.current = showGrid;
  showTileLabelsRef.current = showTileLabels;
  showSigmetsRef.current = showSigmets;
  showRadarRef.current = showRadar;
  showAirportsRef.current = showAirports;
  flightsRef.current = flights;
  sectorFlightsRef.current = sectorFlights;
  selectedFlightIdRef.current = selectedFlightId;
  selectedTileFilterRef.current = selectedTileFilter;
  bottomInsetPxRef.current = bottomInsetPx;

  const getFitPadding = () =>
    window.innerWidth <= 860
      ? {
          top: 118,
          right: 24,
          bottom: Math.max(96, (bottomInsetPxRef.current ?? 84) + 24),
          left: 24,
        }
      : { top: 120, right: 250, bottom: 180, left: 350 };
  sigmetsRef.current = sigmets;
  airportsRef.current = airports;
  selectionRef.current = selection;
  onMapClickRef.current = onMapClick;
  onSelectFlightRef.current = onSelectFlight;
  onSelectAirportRef.current = onSelectAirport;
  onHoverChangeRef.current = onHoverChange;
  onPhaseChangeRef.current = onPhaseChange;
  onProjectionChangeRef.current = onProjectionChange;

  const stopPulse = () => {
    if (pulseFrameRef.current !== null) {
      cancelAnimationFrame(pulseFrameRef.current);
      pulseFrameRef.current = null;
    }
  };

  const clearMarker = () => {
    if (markerRef.current) {
      markerRef.current.remove();
      markerRef.current = null;
    }
  };

  const setMarker = (lat: number, lon: number, label: string) => {
    const map = mapRef.current;
    if (!map) return;
    clearMarker();

    const el = document.createElement('div');
    el.className = 'location-marker-wrap';
    el.innerHTML = `
      <div class="location-marker-ring"></div>
      <div class="location-marker-dot"></div>
      <div class="location-marker-tag">${escapeHtml(label)}</div>
    `;

    markerRef.current = new maplibregl.Marker({
      element: el,
      anchor: 'center',
    })
      .setLngLat([lon, lat])
      .addTo(map);
  };

  const reportProjectionForZoom = (zoom: number) => {
    const mode: ProjectionMode =
      forcedMercatorRef.current || zoom >= (GLOBE_TO_2D_START_ZOOM + GLOBE_TO_2D_END_ZOOM) / 2
        ? 'mercator'
        : 'globe';
    if (mode !== lastReportedProjectionRef.current) {
      lastReportedProjectionRef.current = mode;
      onProjectionChangeRef.current(mode);
    }
  };

  const restoreSmoothGlobeProjection = (map: maplibregl.Map) => {
    if (forcedMercatorRef.current) {
      forcedMercatorRef.current = false;
      map.setProjection(SMOOTH_GLOBE_PROJECTION);
    }
  };

  const refreshGridAndSectorHeat = () => {
    const map = mapRef.current;
    if (!map) return;

    const lineSrc = map.getSource(SOURCE_GRID_LINES) as maplibregl.GeoJSONSource | undefined;
    const labelSrc = map.getSource(SOURCE_GRID_LABELS) as maplibregl.GeoJSONSource | undefined;
    const heatSrc = map.getSource(SOURCE_SECTOR_HEAT) as maplibregl.GeoJSONSource | undefined;
    if (!lineSrc || !labelSrc || !heatSrc) return;

    if (!showGridRef.current) {
      lineSrc.setData(EMPTY_FC);
      labelSrc.setData(EMPTY_FC);
      heatSrc.setData(EMPTY_FC);
      return;
    }

    const activeSigmets = showSigmetsRef.current ? sigmetsRef.current : [];
    const { heat, countsByKey } = buildSectorHeatGeoJson(
      gridZoomRef.current,
      sectorFlightsRef.current,
      activeSigmets,
    );
    heatSrc.setData(heat);

    const bounds = map.getBounds();
    const center = map.getCenter();
    const bundle = generateMercatorGridGeoJson(
      gridZoomRef.current,
      {
        west: bounds.getWest(),
        south: bounds.getSouth(),
        east: bounds.getEast(),
        north: bounds.getNorth(),
      },
      showTileLabelsRef.current,
      { lat: center.lat, lon: center.lng },
    );

    lineSrc.setData(bundle.lines);
    labelSrc.setData({
      type: 'FeatureCollection',
      features: bundle.labels.features.map((f) => {
        const key = String(f.properties?.label || '');
        const stats = countsByKey.get(key);
        const displayLabel =
          stats && stats.count > 0 ? `${key} · ${stats.count}✈` : key;
        return {
          ...f,
          properties: {
            ...f.properties,
            displayLabel,
          },
        };
      }),
    });
  };

  const refreshAviationLayers = () => {
    const map = mapRef.current;
    if (!map) return;

    // 1. Flights points + Selected Aircraft Pulsating Beacon
    const flightSrc = map.getSource(SOURCE_FLIGHTS) as maplibregl.GeoJSONSource | undefined;
    const beaconSrc = map.getSource(SOURCE_SELECTED_BEACON) as maplibregl.GeoJSONSource | undefined;
    const selId = selectedFlightIdRef.current;
    let selectedFlightAsset: TrackableAsset | undefined;

    if (flightSrc) {
      const features: Feature<Point>[] = [];
      const beaconFeatures: Feature<Point>[] = [];

      for (const f of flightsRef.current) {
        const isSel = f.id === selId;
        if (isSel) selectedFlightAsset = f;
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

      flightSrc.setData({ type: 'FeatureCollection', features });
      if (beaconSrc) {
        beaconSrc.setData({ type: 'FeatureCollection', features: beaconFeatures });
      }
    }

    // 2. Route line + DEP/ARR endpoint markers ONLY for the selected flight (zero fleet clutter)
    const activeRouteSrc = map.getSource(SOURCE_ROUTES_ACTIVE) as maplibregl.GeoJSONSource | undefined;
    const remainingRouteSrc = map.getSource(SOURCE_ROUTES_REMAINING) as
      | maplibregl.GeoJSONSource
      | undefined;
    const origRouteSrc = map.getSource(SOURCE_ROUTES_ORIGINAL) as maplibregl.GeoJSONSource | undefined;
    const endpointsSrc = map.getSource(SOURCE_ROUTE_ENDPOINTS) as maplibregl.GeoJSONSource | undefined;

    if (activeRouteSrc && origRouteSrc) {
      const activeLines: Feature<LineString>[] = [];
      const remainingLines: Feature<LineString>[] = [];
      const originalLines: Feature<LineString>[] = [];
      const endpointFeatures: Feature<Point>[] = [];

      const pushSplitRoute = (
        target: Feature<LineString>[],
        coords: [number, number][],
        properties: Record<string, unknown>,
      ) => {
        for (const seg of splitPolylineAtAntimeridian(coords)) {
          target.push({
            type: 'Feature',
            properties,
            geometry: { type: 'LineString', coordinates: seg },
          });
        }
      };

      if (selectedFlightAsset) {
        const f = selectedFlightAsset;
        const routeProps = {
          id: f.id,
          severity: f.severity,
          phase: f.phase,
        };

        if (f.routeWaypoints && f.routeWaypoints.length >= 2) {
          // Simulator flights follow exact planned/rerouted waypoints directly
          pushSplitRoute(activeLines, f.routeWaypoints, routeProps);
        } else if (f.origin && f.destination) {
          // Live ADS-B flights: anchor both legs directly through the aircraft's live position
          // Solid arc (DEP -> aircraft) + dashed arc (aircraft -> ARR)
          const flownArc = buildGreatCircleArc(
            [f.origin.lon, f.origin.lat],
            [f.lon, f.lat],
            28,
          );
          const remainingArc = buildGreatCircleArc(
            [f.lon, f.lat],
            [f.destination.lon, f.destination.lat],
            28,
          );
          if (flownArc.length >= 2) {
            pushSplitRoute(activeLines, flownArc, routeProps);
          }
          if (remainingArc.length >= 2) {
            pushSplitRoute(remainingLines, remainingArc, routeProps);
          }
        } else if (f.trail && f.trail.length >= 2) {
          pushSplitRoute(activeLines, f.trail, routeProps);
        }

        if (f.origin && f.destination) {
          endpointFeatures.push(
            {
              type: 'Feature',
              properties: {
                role: 'origin',
                label: `DEP · ${f.origin.icao}`,
              },
              geometry: {
                type: 'Point',
                coordinates: [f.origin.lon, f.origin.lat],
              },
            },
            {
              type: 'Feature',
              properties: {
                role: 'destination',
                label: `ARR · ${f.destination.icao}`,
              },
              geometry: {
                type: 'Point',
                coordinates: [f.destination.lon, f.destination.lat],
              },
            },
          );
        }

        if (f.originalRouteWaypoints && f.originalRouteWaypoints.length >= 2) {
          pushSplitRoute(originalLines, f.originalRouteWaypoints, { id: f.id });
        }
      }

      activeRouteSrc.setData({ type: 'FeatureCollection', features: activeLines });
      if (remainingRouteSrc) {
        remainingRouteSrc.setData({ type: 'FeatureCollection', features: remainingLines });
      }
      origRouteSrc.setData({ type: 'FeatureCollection', features: originalLines });
      if (endpointsSrc) {
        endpointsSrc.setData({ type: 'FeatureCollection', features: endpointFeatures });
      }
    }

    // 3. SIGMET / Convective Storm polygons
    const sigmetSrc = map.getSource(SOURCE_SIGMETS) as maplibregl.GeoJSONSource | undefined;
    const sigmetLabelSrc = map.getSource(SOURCE_SIGMET_LABELS) as maplibregl.GeoJSONSource | undefined;
    if (sigmetSrc && sigmetLabelSrc) {
      if (!showSigmetsRef.current) {
        sigmetSrc.setData(EMPTY_FC);
        sigmetLabelSrc.setData(EMPTY_FC);
      } else {
        const polyFeatures: Feature<Polygon>[] = [];
        const labelFeatures: Feature<Point>[] = [];
        for (const s of sigmetsRef.current) {
          if (s.polygon.length < 4) continue;
          polyFeatures.push({
            type: 'Feature',
            properties: {
              id: s.id,
              hazard: s.hazard,
              severity: s.severity,
              source: s.source,
            },
            geometry: {
              type: 'Polygon',
              coordinates: [s.polygon],
            },
          });
          const centroid = polygonCentroid(s.polygon);
          labelFeatures.push({
            type: 'Feature',
            properties: {
              id: s.id,
              label: s.label,
            },
            geometry: {
              type: 'Point',
              coordinates: centroid,
            },
          });
        }
        sigmetSrc.setData({ type: 'FeatureCollection', features: polyFeatures });
        sigmetLabelSrc.setData({ type: 'FeatureCollection', features: labelFeatures });
      }
    }

    // 4. Airport METAR stations
    const apSrc = map.getSource(SOURCE_AIRPORTS) as maplibregl.GeoJSONSource | undefined;
    if (apSrc) {
      if (!showAirportsRef.current) {
        apSrc.setData(EMPTY_FC);
      } else {
        const features: Feature<Point>[] = airportsRef.current.map((ap) => ({
          type: 'Feature',
          properties: {
            icao: ap.icao,
            iata: ap.iata || '',
            name: ap.name,
            fltCat: ap.metar?.fltCat || 'UNKNOWN',
          },
          geometry: {
            type: 'Point',
            coordinates: [ap.lon, ap.lat],
          },
        }));
        apSrc.setData({ type: 'FeatureCollection', features });
      }
    }

    // 5. Radar visibility
    if (map.getLayer('aviation-radar-layer')) {
      map.setLayoutProperty(
        'aviation-radar-layer',
        'visibility',
        showRadarRef.current ? 'visible' : 'none',
      );
    }
  };

  const applySelectionHighlight = (tile: TileCoord | null) => {
    const map = mapRef.current;
    if (!map) return;

    const polySrc = map.getSource(SOURCE_SELECTED) as maplibregl.GeoJSONSource | undefined;
    const labelSrc = map.getSource(SOURCE_SELECTED_LABEL) as maplibregl.GeoJSONSource | undefined;
    if (!polySrc || !labelSrc) return;

    if (!tile) {
      polySrc.setData(EMPTY_FC);
      labelSrc.setData(EMPTY_FC);
      return;
    }

    polySrc.setData({
      type: 'FeatureCollection',
      features: [tileToPolygonFeature(tile)],
    });
    labelSrc.setData(
      showTileLabelsRef.current
        ? {
            type: 'FeatureCollection',
            features: [tileToLabelFeature(tile)],
          }
        : EMPTY_FC,
    );
  };

  // Initialize MapLibre on 3D Globe
  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    maplibregl.setWorkerUrl(
      `${window.location.origin}/basemap-assets/maplibre-gl-worker.mjs`,
    );

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: buildProtomapsStyle(
        tilesetId,
        theme,
        gridZoomRef.current,
        showGridRef.current,
        showTileLabelsRef.current,
        showRadarRef.current,
        selectedTileFilterRef.current,
        forcedMercatorRef.current,
      ),
      center: [-68, 36],
      zoom: GLOBE_WORLD_ZOOM,
      minZoom: 0.9,
      maxZoom: 15,
      attributionControl: { compact: true },
    });

    mapRef.current = map;

    const syncReady = () => {
      styleReadyRef.current = true;
      registerAircraftIcon(map);
      refreshAviationLayers();
      refreshGridAndSectorHeat();
      applySelectionHighlight(selectedTileFilterRef.current);
      reportProjectionForZoom(map.getZoom());
    };

    map.on('style.load', syncReady);
    map.on('load', syncReady);
    map.on('error', (e) => {
      console.error('[MapLibre]', e.error?.message || e);
    });

    map.on('zoom', () => {
      reportProjectionForZoom(map.getZoom());
    });

    map.on('moveend', () => {
      refreshGridAndSectorHeat();
      reportProjectionForZoom(map.getZoom());
    });

    map.on('mousemove', (e) => {
      const hitFeatures = map.queryRenderedFeatures(e.point, {
        layers: ['aviation-flights-layer', 'aviation-airports-circle'].filter((id) =>
          Boolean(map.getLayer(id)),
        ),
      });
      map.getCanvas().style.cursor = hitFeatures.length > 0 ? 'pointer' : '';

      const { lat, lng } = e.lngLat;
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85.0511) {
        onHoverChangeRef.current(null);
        return;
      }
      const tile = latLonToTile(lat, lng, gridZoomRef.current);
      const hoverSrc = map.getSource(SOURCE_HOVER) as maplibregl.GeoJSONSource | undefined;
      if (hoverSrc && showGridRef.current) {
        hoverSrc.setData({
          type: 'FeatureCollection',
          features: [tileToPolygonFeature(tile)],
        });
      }
      onHoverChangeRef.current({ lat, lon: lng, tile });
    });

    map.on('mouseout', () => {
      const hoverSrc = map.getSource(SOURCE_HOVER) as maplibregl.GeoJSONSource | undefined;
      if (hoverSrc) hoverSrc.setData(EMPTY_FC);
      onHoverChangeRef.current(null);
    });

    map.on('click', (e) => {
      // 1. Check if user clicked an aircraft icon
      if (map.getLayer('aviation-flights-layer')) {
        const hitFlights = map.queryRenderedFeatures(e.point, {
          layers: ['aviation-flights-layer'],
        });
        if (hitFlights.length > 0) {
          const hitId = String(hitFlights[0].properties?.id || '');
          const match = flightsRef.current.find((f) => f.id === hitId);
          if (match) {
            onSelectFlightRef.current(match);
            return;
          }
        }
      }

      // 2. Check if user clicked an airport METAR station
      if (map.getLayer('aviation-airports-circle')) {
        const hitAirports = map.queryRenderedFeatures(e.point, {
          layers: ['aviation-airports-circle'],
        });
        if (hitAirports.length > 0) {
          const icao = String(hitAirports[0].properties?.icao || '');
          const match = airportsRef.current.find((a) => a.icao === icao);
          if (match) {
            onSelectAirportRef.current(match);
            return;
          }
        }
      }

      // 3. Otherwise select the clicked Web Mercator sector tile & reverse-geocode
      const { lat, lng } = e.lngLat;
      if (!Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat) > 85.0511) return;
      const tile = latLonToTile(lat, lng, gridZoomRef.current);
      onMapClickRef.current(lat, lng, tile, map.getZoom());
    });

    return () => {
      stopPulse();
      clearMarker();
      map.remove();
      mapRef.current = null;
      styleReadyRef.current = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Reload Protomaps style when tileset or theme changes
  const prevStyleKeyRef = useRef(`${tilesetId}|${theme}`);
  useEffect(() => {
    const key = `${tilesetId}|${theme}`;
    if (key === prevStyleKeyRef.current) return;
    prevStyleKeyRef.current = key;

    const map = mapRef.current;
    if (!map) return;

    styleReadyRef.current = false;
    map.setStyle(
      buildProtomapsStyle(
        tilesetId,
        theme,
        gridZoomRef.current,
        showGridRef.current,
        showTileLabelsRef.current,
        showRadarRef.current,
        selectedTileFilterRef.current,
        forcedMercatorRef.current,
      ),
    );
  }, [tilesetId, theme]);

  // Sync live flights, routes, SIGMETs, airports, radar, and sector heat efficiently
  useEffect(() => {
    refreshAviationLayers();
    refreshGridAndSectorHeat();
    const map = mapRef.current;
    if (map && !showGrid) {
      const hoverSrc = map.getSource(SOURCE_HOVER) as maplibregl.GeoJSONSource | undefined;
      if (hoverSrc) hoverSrc.setData(EMPTY_FC);
    }
  }, [
    flights,
    sectorFlights,
    selectedFlightId,
    sigmets,
    airports,
    gridZoom,
    showGrid,
    showTileLabels,
    showSigmets,
    showRadar,
    showAirports,
  ]);

  // Keep blue Web Mercator tile highlight strictly synced to the active cell/tile filter
  useEffect(() => {
    applySelectionHighlight(selectedTileFilter);
    if (!selectedTileFilter) {
      clearMarker();
    }
  }, [selectedTileFilter, showTileLabels]);

  // Continuous 60fps pulsating radar beacon animation around the selected aircraft
  useEffect(() => {
    if (!selectedFlightId) return;

    let rafId: number | null = null;
    const cycleMs = 1550;

    const tick = (now: number) => {
      const map = mapRef.current;
      if (map) {
        const progress = (now % cycleMs) / cycleMs;
        const easeOut = 1 - Math.pow(1 - progress, 2);
        const breathe = (Math.sin(progress * Math.PI * 2) + 1) / 2;

        if (map.getLayer('aviation-selected-beacon-pulse')) {
          map.setPaintProperty('aviation-selected-beacon-pulse', 'circle-radius', 10 + easeOut * 28);
          map.setPaintProperty(
            'aviation-selected-beacon-pulse',
            'circle-opacity',
            (1 - progress) * 0.4,
          );
          map.setPaintProperty(
            'aviation-selected-beacon-pulse',
            'circle-stroke-opacity',
            (1 - progress) * 0.95,
          );
        }

        if (map.getLayer('aviation-selected-beacon-halo')) {
          map.setPaintProperty('aviation-selected-beacon-halo', 'circle-radius', 11.5 + breathe * 3.5);
          map.setPaintProperty(
            'aviation-selected-beacon-halo',
            'circle-opacity',
            0.18 + breathe * 0.14,
          );
          map.setPaintProperty(
            'aviation-selected-beacon-halo',
            'circle-stroke-opacity',
            0.5 + breathe * 0.42,
          );
        }
      }
      rafId = requestAnimationFrame(tick);
    };

    rafId = requestAnimationFrame(tick);
    return () => {
      if (rafId !== null) {
        cancelAnimationFrame(rafId);
      }
    };
  }, [selectedFlightId]);

  // Three-Stage 3D Globe Rotate -> Blue Sector Highlight -> Smooth 2D Tactical Map Choreography
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;

    animationRunIdRef.current += 1;
    const runId = animationRunIdRef.current;
    stopPulse();

    if (!selection) {
      applySelectionHighlight(null);
      clearMarker();
      onPhaseChangeRef.current('idle');
      return;
    }

    const waitForMoveEnd = (fallbackMs: number) =>
      new Promise<void>((resolve) => {
        let settled = false;
        const done = () => {
          if (settled) return;
          settled = true;
          map.off('moveend', done);
          resolve();
        };
        map.once('moveend', done);
        window.setTimeout(done, fallbackMs);
      });

    const runPulseAnimation = (durationMs: number) => {
      stopPulse();
      const start = performance.now();
      const tick = (now: number) => {
        if (animationRunIdRef.current !== runId) return;
        const elapsed = now - start;
        const t = Math.min(1, elapsed / durationMs);
        const wave = Math.sin(t * Math.PI * 4);

        if (map.getLayer('mercator-selected-pulse')) {
          map.setPaintProperty('mercator-selected-pulse', 'line-width', 7 + (wave + 1) * 5.5);
          map.setPaintProperty('mercator-selected-pulse', 'line-opacity', 0.24 + (wave + 1) * 0.26);
        }
        if (map.getLayer('mercator-selected-fill')) {
          map.setPaintProperty('mercator-selected-fill', 'fill-opacity', 0.22 + (wave + 1) * 0.13);
        }

        if (t < 1) {
          pulseFrameRef.current = requestAnimationFrame(tick);
        } else {
          if (map.getLayer('mercator-selected-pulse')) {
            map.setPaintProperty('mercator-selected-pulse', 'line-width', 7);
            map.setPaintProperty('mercator-selected-pulse', 'line-opacity', 0.22);
          }
          if (map.getLayer('mercator-selected-fill')) {
            map.setPaintProperty('mercator-selected-fill', 'fill-opacity', 0.14);
          }
          pulseFrameRef.current = null;
        }
      };
      pulseFrameRef.current = requestAnimationFrame(tick);
    };

    const zoomIntoTileAs2D = async (
      tile: TileCoord,
      lat: number,
      lon: number,
      label: string,
      isFlight: boolean,
      durationMs: number,
    ) => {
      const bounds = tileToBounds(tile);
      const fitPadding = getFitPadding();

      if (!isFlight) {
        setMarker(lat, lon, label);
      } else {
        clearMarker();
      }

      const camera = map.cameraForBounds(
        [
          [bounds.west, bounds.south],
          [bounds.east, bounds.north],
        ],
        {
          padding: fitPadding,
          maxZoom: Math.min(tile.z + 2.4, 12.5),
        },
      );

      const targetZoom = Math.max(camera?.zoom ?? tile.z + 0.8, GLOBE_TO_2D_END_ZOOM + 0.35);
      const targetCenter = isFlight
        ? ([lon, lat] as [number, number])
        : camera?.center ?? [(bounds.west + bounds.east) / 2, (bounds.south + bounds.north) / 2];

      map.easeTo({
        center: targetCenter,
        zoom: isFlight ? Math.max(targetZoom, 5.1) : targetZoom,
        pitch: 0,
        bearing: 0,
        padding: fitPadding,
        duration: durationMs,
        essential: true,
      });

      await waitForMoveEnd(durationMs + 120);
      if (animationRunIdRef.current !== runId) return;

      if (tile.z <= 2 && !isFlight && (camera?.zoom ?? 4) < GLOBE_TO_2D_END_ZOOM) {
        forcedMercatorRef.current = true;
        map.setProjection({ type: 'mercator' });
        reportProjectionForZoom(map.getZoom());
        map.fitBounds(
          [
            [bounds.west, bounds.south],
            [bounds.east, bounds.north],
          ],
          { padding: fitPadding, duration: 500, essential: true },
        );
        await waitForMoveEnd(580);
      }
    };

    const runChoreography = async () => {
      const { tile, lat, lon, label, animateFromWorld, flightId } = selection;
      const isFlight = Boolean(flightId);
      const tileLabel = `${tile.z}/${tile.x}/${tile.y}`;
      const tileCenter = tileToCenter(tile);

      if (!styleReadyRef.current && !map.getSource(SOURCE_SELECTED)) {
        await new Promise<void>((resolve) => {
          map.once('style.load', () => resolve());
          window.setTimeout(resolve, 600);
        });
      }
      if (animationRunIdRef.current !== runId) return;

      if (animateFromWorld) {
        restoreSmoothGlobeProjection(map);

        // Stage 0: Pull out to 3D Globe if zoomed into 2D
        if (map.getZoom() > GLOBE_TO_2D_START_ZOOM) {
          onPhaseChangeRef.current(
            'world-overview',
            `Returning to 3D globe before focusing ${label}…`,
          );
          clearMarker();
          applySelectionHighlight(null);

          const cur = map.getCenter();
          map.easeTo({
            center: [cur.lng, Math.max(-45, Math.min(45, cur.lat))],
            zoom: GLOBE_WORLD_ZOOM,
            pitch: 0,
            bearing: 0,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            duration: 750,
            essential: true,
          });
          await waitForMoveEnd(850);
          if (animationRunIdRef.current !== runId) return;
        }

        // Stage 1: Rotate 3D globe directly to target location/flight + highlight sector in blue
        onPhaseChangeRef.current(
          'rotating-globe',
          `Step 1/3 · Rotating 3D globe to ${label} (sector ${tileLabel})`,
        );
        clearMarker();
        applySelectionHighlight(tile);

        map.easeTo({
          center: [tileCenter.lon, Math.max(-62, Math.min(62, tileCenter.lat))],
          zoom: GLOBE_FOCUS_ZOOM,
          pitch: 0,
          bearing: 0,
          padding: { top: 0, right: 0, bottom: 0, left: 0 },
          duration: 1050,
          essential: true,
        });
        await waitForMoveEnd(1150);
        if (animationRunIdRef.current !== runId) return;

        // Stage 2: Pulse blue sector highlight on 3D globe
        onPhaseChangeRef.current(
          'highlighting',
          `Step 2/3 · Highlighting Web Mercator sector ${tileLabel} on 3D globe`,
        );
        runPulseAnimation(850);
        await sleep(850);
        if (animationRunIdRef.current !== runId) return;

        // Stage 3: Smoothly unwrap to 2D tactical map & zoom in
        onPhaseChangeRef.current(
          'zooming',
          `Step 3/3 · Transitioning to 2D tactical map (${label})`,
        );
        await zoomIntoTileAs2D(tile, lat, lon, label, isFlight, 1750);
        if (animationRunIdRef.current !== runId) return;

        // Restore persistent cell filter highlight (if any) once flight replay finishes
        if (isFlight) {
          applySelectionHighlight(selectedTileFilterRef.current);
        }
        onPhaseChangeRef.current('focused', `Focused on ${label}`);
      } else {
        const fitPadding = getFitPadding();

        if (!isFlight) {
          applySelectionHighlight(tile);
          setMarker(lat, lon, label);
          runPulseAnimation(550);
        } else {
          applySelectionHighlight(selectedTileFilterRef.current);
          clearMarker();
        }

        const isOnGlobe = map.getZoom() < GLOBE_TO_2D_END_ZOOM && !forcedMercatorRef.current;

        if (isOnGlobe) {
          // Only transition 3D -> 2D when the map is currently in 3D globe view
          onPhaseChangeRef.current(
            'rotating-globe',
            `Rotating globe to ${label} & transitioning to 2D map…`,
          );
          map.easeTo({
            center: isFlight
              ? [lon, Math.max(-62, Math.min(62, lat))]
              : [tileCenter.lon, Math.max(-62, Math.min(62, tileCenter.lat))],
            zoom: GLOBE_FOCUS_ZOOM,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            duration: 600,
            essential: true,
          });
          await waitForMoveEnd(680);
          if (animationRunIdRef.current !== runId) return;

          onPhaseChangeRef.current('zooming', `Transitioning to 2D map (${label})…`);
          await zoomIntoTileAs2D(tile, lat, lon, label, isFlight, 1350);
          if (animationRunIdRef.current !== runId) return;
        } else if (isFlight) {
          // Already in 2D: smoothly pan directly to the selected flight without bouncing to 3D
          map.easeTo({
            center: [lon, lat],
            zoom: Math.max(map.getZoom(), 4.8),
            pitch: 0,
            bearing: 0,
            padding: fitPadding,
            duration: 600,
            essential: true,
          });
          await waitForMoveEnd(660);
          if (animationRunIdRef.current !== runId) return;
        } else {
          // Already in 2D and a cell/place was selected: pan smoothly in 2D if outside current view
          const cur = map.getCenter();
          const rawDLon = Math.abs(cur.lng - tileCenter.lon);
          const dLon = rawDLon > 180 ? 360 - rawDLon : rawDLon;
          const distDeg = Math.hypot(dLon, cur.lat - tileCenter.lat);
          if (distDeg > 10) {
            await zoomIntoTileAs2D(tile, lat, lon, label, false, 780);
            if (animationRunIdRef.current !== runId) return;
          }
        }

        onPhaseChangeRef.current('focused', `Focused on ${label}`);
      }
    };

    void runChoreography();

    return () => {
      stopPulse();
    };
  }, [selection]);

  // Explicit "3D Globe" reset
  const lastResetRef = useRef(worldResetNonce);
  useEffect(() => {
    if (worldResetNonce === lastResetRef.current) return;
    lastResetRef.current = worldResetNonce;

    const map = mapRef.current;
    if (!map) return;

    animationRunIdRef.current += 1;
    stopPulse();
    restoreSmoothGlobeProjection(map);

    const cur = map.getCenter();
    map.easeTo({
      center: [cur.lng, 28],
      zoom: GLOBE_WORLD_ZOOM,
      pitch: 0,
      bearing: 0,
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      duration: 1250,
      essential: true,
    });
    onPhaseChangeRef.current('idle');
  }, [worldResetNonce]);

  // Explicit "Fit Tile" action
  const lastFitRef = useRef(fitTileNonce);
  useEffect(() => {
    if (fitTileNonce === lastFitRef.current) return;
    lastFitRef.current = fitTileNonce;

    const map = mapRef.current;
    const active = selectionRef.current;
    if (!map || !active) return;

    const bounds = tileToBounds(active.tile);
    const fitPadding = getFitPadding();

    const camera = map.cameraForBounds(
      [
        [bounds.west, bounds.south],
        [bounds.east, bounds.north],
      ],
      { padding: fitPadding, maxZoom: Math.min(active.tile.z + 2.4, 12.5) },
    );

    map.easeTo({
      center: camera?.center ?? [active.lon, active.lat],
      zoom: Math.max(camera?.zoom ?? active.tile.z + 0.6, GLOBE_TO_2D_END_ZOOM + 0.2),
      pitch: 0,
      bearing: 0,
      padding: fitPadding,
      duration: 1100,
      essential: true,
    });
  }, [fitTileNonce]);

  // Live reverse-geocode label sync on DOM marker
  useEffect(() => {
    if (!markerLabel || !markerRef.current) return;
    const tag = markerRef.current.getElement().querySelector('.location-marker-tag');
    if (tag) tag.textContent = markerLabel;
  }, [markerLabel]);

  return (
    <div
      id="maplibre-canvas"
      ref={containerRef}
      className="map-viewport"
      aria-label="Interactive 3D globe and 2D flight dispatch radar map powered by local Protomaps"
    />
  );
}
