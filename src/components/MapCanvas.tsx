import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import type {
  LayerSpecification,
  ProjectionSpecification,
  StyleSpecification,
} from 'maplibre-gl';
import type { FeatureCollection } from 'geojson';
import 'maplibre-gl/dist/maplibre-gl.css';
import { layers, namedFlavor } from '@protomaps/basemaps';
import {
  generateMercatorGridGeoJson,
  latLonToTile,
  tileToBounds,
  tileToCenter,
  tileToLabelFeature,
  tileToPolygonFeature,
  type TileCoord,
} from '../lib/mercator';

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
  selection: SelectionTarget | null;
  markerLabel?: string;
  worldResetNonce: number;
  fitTileNonce: number;
  onMapClick: (lat: number, lon: number, tile: TileCoord, mapZoom: number) => void;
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
const SOURCE_HOVER = 'mercator-hover-src';
const SOURCE_SELECTED = 'mercator-selected-src';
const SOURCE_SELECTED_LABEL = 'mercator-selected-label-src';

const GLOBE_WORLD_ZOOM = 1.85;
const GLOBE_FOCUS_ZOOM = 2.05;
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

function buildProtomapsStyle(
  tilesetId: string,
  theme: BasemapTheme,
  initialGridZoom: number,
  showGrid: boolean,
  showTileLabels: boolean,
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

  const initialSelectedLabel: FeatureCollection = initialSelectedTile
    ? {
        type: 'FeatureCollection',
        features: [tileToLabelFeature(initialSelectedTile)],
      }
    : EMPTY_FC;

  const underlayLayers: LayerSpecification[] = [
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
          0.95,
          4,
          1.15,
          9,
          1.4,
        ],
        'line-opacity': isDark ? 0.44 : 0.48,
      },
    },
    {
      id: 'mercator-hover-fill',
      type: 'fill',
      source: SOURCE_HOVER,
      paint: {
        'fill-color': '#2563eb',
        'fill-opacity': isDark ? 0.13 : 0.08,
      },
    },
    {
      id: 'mercator-selected-fill',
      type: 'fill',
      source: SOURCE_SELECTED,
      paint: {
        'fill-color': '#2563eb',
        'fill-opacity': 0.28,
      },
    },
  ];

  const overlayLayers: LayerSpecification[] = [
    {
      id: 'mercator-hover-outline',
      type: 'line',
      source: SOURCE_HOVER,
      paint: {
        'line-color': isDark ? '#93c5fd' : '#475569',
        'line-width': 1.25,
        'line-opacity': 0.6,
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
    {
      id: 'mercator-grid-labels',
      type: 'symbol',
      source: SOURCE_GRID_LABELS,
      layout: {
        'text-field': ['get', 'label'],
        'text-font': ['Noto Sans Regular'],
        'text-size': 10,
        'text-allow-overlap': false,
        'text-ignore-placement': false,
        'text-padding': 8,
      },
      paint: {
        'text-color': isDark
          ? 'rgba(203, 213, 225, 0.64)'
          : 'rgba(71, 85, 105, 0.72)',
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
        'text-field': ['concat', 'Tile ', ['get', 'label']],
        'text-font': ['Noto Sans Medium'],
        'text-size': 12.5,
        'text-allow-overlap': true,
        'text-ignore-placement': true,
        'text-offset': [0, 1.5],
      },
      paint: {
        'text-color': isDark ? '#eff6ff' : '#1e3a8a',
        'text-halo-color': isDark
          ? 'rgba(29, 78, 216, 0.92)'
          : 'rgba(255, 255, 255, 0.96)',
        'text-halo-width': 2.4,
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
      'sky-color': isDark ? '#0b1120' : '#1e293b',
      'horizon-color': isDark ? '#1e3a5f' : '#60a5fa',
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
      [SOURCE_GRID_LINES]: {
        type: 'geojson',
        data: initialGrid.lines,
      },
      [SOURCE_GRID_LABELS]: {
        type: 'geojson',
        data: initialGrid.labels,
      },
      [SOURCE_HOVER]: {
        type: 'geojson',
        data: EMPTY_FC,
      },
      [SOURCE_SELECTED]: {
        type: 'geojson',
        data: initialSelectedPoly,
      },
      [SOURCE_SELECTED_LABEL]: {
        type: 'geojson',
        data: initialSelectedLabel,
      },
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
  selection,
  markerLabel,
  worldResetNonce,
  fitTileNonce,
  onMapClick,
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
  const selectionRef = useRef(selection);
  const onMapClickRef = useRef(onMapClick);
  const onHoverChangeRef = useRef(onHoverChange);
  const onPhaseChangeRef = useRef(onPhaseChange);
  const onProjectionChangeRef = useRef(onProjectionChange);

  gridZoomRef.current = gridZoom;
  showGridRef.current = showGrid;
  showTileLabelsRef.current = showTileLabels;
  selectionRef.current = selection;
  onMapClickRef.current = onMapClick;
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

  const refreshGridSources = () => {
    const map = mapRef.current;
    if (!map) return;

    const lineSrc = map.getSource(SOURCE_GRID_LINES) as
      | maplibregl.GeoJSONSource
      | undefined;
    const labelSrc = map.getSource(SOURCE_GRID_LABELS) as
      | maplibregl.GeoJSONSource
      | undefined;
    if (!lineSrc || !labelSrc) return;

    if (!showGridRef.current) {
      lineSrc.setData(EMPTY_FC);
      labelSrc.setData(EMPTY_FC);
      return;
    }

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
    labelSrc.setData(bundle.labels);
  };

  const applySelectionHighlight = (tile: TileCoord | null) => {
    const map = mapRef.current;
    if (!map) return;

    const polySrc = map.getSource(SOURCE_SELECTED) as
      | maplibregl.GeoJSONSource
      | undefined;
    const labelSrc = map.getSource(SOURCE_SELECTED_LABEL) as
      | maplibregl.GeoJSONSource
      | undefined;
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
    labelSrc.setData({
      type: 'FeatureCollection',
      features: [tileToLabelFeature(tile)],
    });
  };

  // Initialize MapLibre starting on 3D Globe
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
        selectionRef.current?.tile ?? null,
        forcedMercatorRef.current,
      ),
      center: [15, 22],
      zoom: GLOBE_WORLD_ZOOM,
      minZoom: 0.9,
      maxZoom: 15,
      attributionControl: { compact: true },
    });

    mapRef.current = map;

    const syncReady = () => {
      styleReadyRef.current = true;
      refreshGridSources();
      if (selectionRef.current) {
        applySelectionHighlight(selectionRef.current.tile);
      }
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
      refreshGridSources();
      reportProjectionForZoom(map.getZoom());
    });

    map.on('mousemove', (e) => {
      const { lat, lng } = e.lngLat;
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -85.0511 ||
        lat > 85.0511
      ) {
        onHoverChangeRef.current(null);
        return;
      }
      const tile = latLonToTile(lat, lng, gridZoomRef.current);
      const hoverSrc = map.getSource(SOURCE_HOVER) as
        | maplibregl.GeoJSONSource
        | undefined;
      if (hoverSrc && showGridRef.current) {
        hoverSrc.setData({
          type: 'FeatureCollection',
          features: [tileToPolygonFeature(tile)],
        });
      }
      onHoverChangeRef.current({ lat, lon: lng, tile });
    });

    map.on('mouseout', () => {
      const hoverSrc = map.getSource(SOURCE_HOVER) as
        | maplibregl.GeoJSONSource
        | undefined;
      if (hoverSrc) hoverSrc.setData(EMPTY_FC);
      onHoverChangeRef.current(null);
    });

    map.on('click', (e) => {
      const { lat, lng } = e.lngLat;
      if (
        !Number.isFinite(lat) ||
        !Number.isFinite(lng) ||
        lat < -85.0511 ||
        lat > 85.0511
      ) {
        return;
      }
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
        selectionRef.current?.tile ?? null,
        forcedMercatorRef.current,
      ),
    );
  }, [tilesetId, theme]);

  // Refresh grey Web Mercator grid whenever gridZoom or visibility toggles change
  useEffect(() => {
    refreshGridSources();
    const map = mapRef.current;
    if (map && !showGrid) {
      const hoverSrc = map.getSource(SOURCE_HOVER) as
        | maplibregl.GeoJSONSource
        | undefined;
      if (hoverSrc) hoverSrc.setData(EMPTY_FC);
    }
  }, [gridZoom, showGrid, showTileLabels]);

  // Three-Stage 3D Globe Rotate -> Blue Highlight -> Smooth 2D Map Zoom Choreography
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
          map.setPaintProperty('mercator-selected-fill', 'fill-opacity', 0.24 + (wave + 1) * 0.13);
        }

        if (t < 1) {
          pulseFrameRef.current = requestAnimationFrame(tick);
        } else {
          if (map.getLayer('mercator-selected-pulse')) {
            map.setPaintProperty('mercator-selected-pulse', 'line-width', 7);
            map.setPaintProperty('mercator-selected-pulse', 'line-opacity', 0.24);
          }
          if (map.getLayer('mercator-selected-fill')) {
            map.setPaintProperty('mercator-selected-fill', 'fill-opacity', 0.17);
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
      durationMs: number,
    ) => {
      const bounds = tileToBounds(tile);
      const isCompactViewport = window.innerWidth < 760;
      const fitPadding = isCompactViewport
        ? { top: 110, right: 36, bottom: 230, left: 36 }
        : { top: 115, right: 250, bottom: 115, left: 400 };

      setMarker(lat, lon, label);

      // Compute ideal 2D Mercator camera for the selected tile's bounding box
      const camera = map.cameraForBounds(
        [
          [bounds.west, bounds.south],
          [bounds.east, bounds.north],
        ],
        {
          padding: fitPadding,
          maxZoom: Math.min(tile.z + 2.4, 13),
        },
      );

      // Ensure final zoom crosses GLOBE_TO_2D_END_ZOOM (3.5) so the 3D globe smoothly flattens into a full 2D map
      const targetZoom = Math.max(camera?.zoom ?? tile.z + 0.6, GLOBE_TO_2D_END_ZOOM + 0.15);
      const targetCenter = camera?.center ?? [
        (bounds.west + bounds.east) / 2,
        (bounds.south + bounds.north) / 2,
      ];

      map.easeTo({
        center: targetCenter,
        zoom: targetZoom,
        pitch: 0,
        bearing: 0,
        padding: fitPadding,
        duration: durationMs,
        essential: true,
      });

      await waitForMoveEnd(durationMs + 120);
      if (animationRunIdRef.current !== runId) return;

      // For very coarse Z=2 tiles where zooming past 3.65 crops slightly, switch cleanly to 2D Mercator & refit
      if (tile.z <= 2 && (camera?.zoom ?? 4) < GLOBE_TO_2D_END_ZOOM) {
        forcedMercatorRef.current = true;
        map.setProjection({ type: 'mercator' });
        reportProjectionForZoom(map.getZoom());
        map.fitBounds(
          [
            [bounds.west, bounds.south],
            [bounds.east, bounds.north],
          ],
          {
            padding: fitPadding,
            duration: 500,
            essential: true,
          },
        );
        await waitForMoveEnd(580);
      }
    };

    const runChoreography = async () => {
      const { tile, lat, lon, label, animateFromWorld } = selection;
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
        // Restore 3D globe projection expression if previously forced to 2D
        restoreSmoothGlobeProjection(map);

        // Stage 0: If currently zoomed in on 2D map, pull back out to 3D Globe first
        if (map.getZoom() > GLOBE_TO_2D_START_ZOOM) {
          onPhaseChangeRef.current(
            'world-overview',
            `Returning to 3D globe before locating ${label}…`,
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
            duration: 850,
            essential: true,
          });
          await waitForMoveEnd(950);
          if (animationRunIdRef.current !== runId) return;
        }

        // Stage 1: Rotate 3D globe directly to target location & show blue tile highlight on globe grid
        onPhaseChangeRef.current(
          'rotating-globe',
          `Step 1/3 · Rotating 3D globe to ${label} (tile ${tileLabel})`,
        );
        clearMarker();
        applySelectionHighlight(tile);

        map.easeTo({
          center: [tileCenter.lon, Math.max(-62, Math.min(62, tileCenter.lat))],
          zoom: GLOBE_FOCUS_ZOOM,
          pitch: 0,
          bearing: 0,
          padding: { top: 0, right: 0, bottom: 0, left: 0 },
          duration: 1150,
          essential: true,
        });
        await waitForMoveEnd(1250);
        if (animationRunIdRef.current !== runId) return;

        // Stage 2: Highlight & pulse the selected Web Mercator tile in blue on the 3D globe
        onPhaseChangeRef.current(
          'highlighting',
          `Step 2/3 · Highlighting Web Mercator tile ${tileLabel} on 3D globe`,
        );
        runPulseAnimation(950);
        await sleep(950);
        if (animationRunIdRef.current !== runId) return;

        // Stage 3: Smoothly unwrap from 3D globe -> flat 2D Mercator map & zoom into the tile
        onPhaseChangeRef.current(
          'zooming',
          `Step 3/3 · Transitioning to 2D map & zooming into tile ${tileLabel}`,
        );
        await zoomIntoTileAs2D(tile, lat, lon, label, 1950);
        if (animationRunIdRef.current !== runId) return;

        onPhaseChangeRef.current('focused', `Focused on tile ${tileLabel} (2D Map)`);
      } else {
        // Direct click selection on 3D Globe or 2D Map
        applySelectionHighlight(tile);
        setMarker(lat, lon, label);
        runPulseAnimation(700);

        if (map.getZoom() < GLOBE_TO_2D_END_ZOOM) {
          // Clicked directly on the 3D globe: rotate to tile, highlight, then smoothly flatten to 2D
          onPhaseChangeRef.current(
            'rotating-globe',
            `Rotating globe to tile ${tileLabel} & transitioning to 2D map…`,
          );
          map.easeTo({
            center: [tileCenter.lon, Math.max(-62, Math.min(62, tileCenter.lat))],
            zoom: GLOBE_FOCUS_ZOOM,
            padding: { top: 0, right: 0, bottom: 0, left: 0 },
            duration: 650,
            essential: true,
          });
          await waitForMoveEnd(720);
          if (animationRunIdRef.current !== runId) return;

          onPhaseChangeRef.current(
            'zooming',
            `Transitioning to 2D map for tile ${tileLabel}…`,
          );
          await zoomIntoTileAs2D(tile, lat, lon, label, 1550);
          if (animationRunIdRef.current !== runId) return;
        }

        onPhaseChangeRef.current('focused', `Selected tile ${tileLabel}`);
      }
    };

    void runChoreography();

    return () => {
      stopPulse();
    };
  }, [selection]);

  // Explicit "World / 3D Globe" reset action: smoothly zoom out and curl back into 3D Globe!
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
      center: [cur.lng, 20],
      zoom: GLOBE_WORLD_ZOOM,
      pitch: 0,
      bearing: 0,
      padding: { top: 0, right: 0, bottom: 0, left: 0 },
      duration: 1350,
      essential: true,
    });
    onPhaseChangeRef.current('idle');
  }, [worldResetNonce]);

  // Explicit "Fit Tile" action (frames the selected tile in 2D map view)
  const lastFitRef = useRef(fitTileNonce);
  useEffect(() => {
    if (fitTileNonce === lastFitRef.current) return;
    lastFitRef.current = fitTileNonce;

    const map = mapRef.current;
    const active = selectionRef.current;
    if (!map || !active) return;

    const bounds = tileToBounds(active.tile);
    const isCompactViewport = window.innerWidth < 760;
    const fitPadding = isCompactViewport
      ? { top: 110, right: 36, bottom: 230, left: 36 }
      : { top: 115, right: 250, bottom: 115, left: 400 };

    const camera = map.cameraForBounds(
      [
        [bounds.west, bounds.south],
        [bounds.east, bounds.north],
      ],
      {
        padding: fitPadding,
        maxZoom: Math.min(active.tile.z + 2.4, 13),
      },
    );

    map.easeTo({
      center: camera?.center ?? [active.lon, active.lat],
      zoom: Math.max(camera?.zoom ?? active.tile.z + 0.6, GLOBE_TO_2D_END_ZOOM + 0.15),
      pitch: 0,
      bearing: 0,
      padding: fitPadding,
      duration: 1200,
      essential: true,
    });
  }, [fitTileNonce]);

  // Update location marker label in place when reverse geocoding resolves
  useEffect(() => {
    if (!markerLabel || !markerRef.current) return;
    const tag = markerRef.current
      .getElement()
      .querySelector('.location-marker-tag');
    if (tag) {
      tag.textContent = markerLabel;
    }
  }, [markerLabel]);

  return (
    <div
      id="maplibre-canvas"
      ref={containerRef}
      className="map-viewport"
      aria-label="Interactive 3D globe and 2D Web Mercator tile map powered by local Protomaps"
    />
  );
}
