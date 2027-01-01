import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import type { Feature, FeatureCollection, Polygon } from 'geojson';
import { layers, namedFlavor } from '@protomaps/basemaps';
import { buildAltitudeColorExpression } from '../../lib/altitudeColors';
import { polygonCentroid } from '../../lib/geodesy';
import { generateMercatorGridGeoJson, latLonToTile, tileToLabelFeature, tileToPolygonFeature, type TileCoord } from '../../lib/mercator';
import { getAirspaceName } from '../../lib/sectorNames';
import type { AlertSeverity, SigmetHazard, TrackableAsset } from '../../types/dispatch';
import {
  EMPTY_FC,
  SMOOTH_GLOBE_PROJECTION,
  SOURCE_AIRPORTS,
  SOURCE_FLIGHTS,
  SOURCE_GRID_LABELS,
  SOURCE_GRID_LINES,
  SOURCE_HOVER,
  SOURCE_RADAR,
  SOURCE_ROUTES_ACTIVE,
  SOURCE_ROUTES_ORIGINAL,
  SOURCE_ROUTES_REMAINING,
  SOURCE_ROUTE_ENDPOINTS,
  SOURCE_SECTOR_HEAT,
  SOURCE_SELECTED,
  SOURCE_SELECTED_BEACON,
  SOURCE_SELECTED_LABEL,
  SOURCE_SIGMETS,
  SOURCE_SIGMET_LABELS,
  AIRCRAFT_ICON_ID,
  SELECTION_BOX_ICON_ID,
  type BasemapTheme,
} from './constants';

export function buildSectorHeatGeoJson(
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

export function buildProtomapsStyle(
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

  const initialSelectedLabelFeature = initialSelectedTile
    ? tileToLabelFeature(initialSelectedTile)
    : null;
  const initialSelectedLabel: FeatureCollection =
    initialSelectedTile && initialSelectedLabelFeature && showTileLabels
      ? {
          type: 'FeatureCollection',
          features: [
            {
              ...initialSelectedLabelFeature,
              properties: {
                ...initialSelectedLabelFeature.properties,
                displayLabel: getAirspaceName(initialSelectedTile).displayName,
              },
            },
          ],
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
        'text-field': ['coalesce', ['get', 'displayLabel'], ['get', 'label']],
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

    // Pulsating Radar Beacon underneath Selected Aircraft (hidden unless user chooses 'pulse')
    {
      id: 'aviation-selected-beacon-pulse',
      type: 'circle',
      source: SOURCE_SELECTED_BEACON,
      layout: {
        visibility: 'none',
      },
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
      layout: {
        visibility: 'none',
      },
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
            ['==', ['get', 'isSelected'], true],
            '',
            ['!=', ['get', 'severity'], 'nominal'],
            ['get', 'callsign'],
            '',
          ],
          3.8,
          [
            'case',
            ['==', ['get', 'isSelected'], true],
            '',
            ['get', 'callsign'],
          ],
        ],
        'text-font': ['Noto Sans Medium'],
        'text-size': 10,
        'text-offset': [0, 1.35],
        'text-anchor': 'top',
        'text-allow-overlap': false,
      },
      paint: {
        'icon-color': [
          'case',
          ['==', ['get', 'severity'], 'critical'],
          '#f43f5e',
          ['==', ['get', 'severity'], 'warning'],
          '#f59e0b',
          ['==', ['get', 'phase'], 'rerouted'],
          '#10b981',
          ['==', ['get', 'phase'], 'diverting'],
          '#10b981',
          buildAltitudeColorExpression(),
        ],
        'icon-halo-color': isDark ? '#020617' : '#ffffff',
        'icon-halo-width': 1.2,
        'text-color': [
          'case',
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

    // Corner-bracket Reticle Box around Selected Aircraft (default selection indicator)
    {
      id: 'aviation-selected-box',
      type: 'symbol',
      source: SOURCE_SELECTED_BEACON,
      layout: {
        'icon-image': SELECTION_BOX_ICON_ID,
        'icon-size': 0.96,
        'icon-rotation-alignment': 'viewport',
        'icon-pitch-alignment': 'viewport',
        'icon-allow-overlap': true,
        'icon-ignore-placement': true,
        visibility: 'visible',
      },
      paint: {
        'icon-color': [
          'match',
          ['get', 'phase'],
          'rerouted',
          '#34d399',
          'diverting',
          '#34d399',
          [
            'match',
            ['get', 'severity'],
            'critical',
            '#fb7185',
            'warning',
            '#fbbf24',
            isDark ? '#5eead4' : '#0d9488',
          ],
        ],
        'icon-halo-color': isDark ? 'rgba(2, 6, 23, 0.8)' : 'rgba(255, 255, 255, 0.88)',
        'icon-halo-width': 1.6,
      },
    },

    // Dedicated Callsign Label above Selected Aircraft (never collides with reticle box)
    {
      id: 'aviation-selected-callsign',
      type: 'symbol',
      source: SOURCE_SELECTED_BEACON,
      layout: {
        'text-field': ['get', 'callsign'],
        'text-font': ['Noto Sans Medium'],
        'text-size': 12,
        'text-offset': [0, -2.15],
        'text-anchor': 'bottom',
        'text-allow-overlap': true,
        'text-ignore-placement': true,
      },
      paint: {
        'text-color': [
          'match',
          ['get', 'phase'],
          'rerouted',
          isDark ? '#34d399' : '#047857',
          'diverting',
          isDark ? '#34d399' : '#047857',
          [
            'match',
            ['get', 'severity'],
            'critical',
            isDark ? '#fda4af' : '#be123c',
            'warning',
            isDark ? '#fcd34d' : '#b45309',
            isDark ? '#5eead4' : '#0f766e',
          ],
        ],
        'text-halo-color': isDark ? 'rgba(2, 6, 23, 0.94)' : 'rgba(255, 255, 255, 0.95)',
        'text-halo-width': 2.2,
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
        maxzoom: 7,
      },
      [SOURCE_GRID_LINES]: { type: 'geojson', data: initialGrid.lines },
      [SOURCE_GRID_LABELS]: {
        type: 'geojson',
        data: {
          type: 'FeatureCollection',
          features: initialGrid.labels.features.map((f) => ({
            ...f,
            properties: {
              ...f.properties,
              displayLabel: getAirspaceName({
                z: Number(f.properties?.z),
                x: Number(f.properties?.x),
                y: Number(f.properties?.y),
              }).shortLabel,
            },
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
