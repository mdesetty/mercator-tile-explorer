import { useEffect, useRef } from 'react';
import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import { getAirportCategoryColor } from '../lib/airportWeather';
import {
  generateMercatorGridGeoJson,
  latLonToTile,
  mapZoomToGridZoom,
  tileToBounds,
  tileToCenter,
  tileToLabelFeature,
  tileToPolygonFeature,
  type TileCoord,
} from '../lib/mercator';
import { getAirspaceName } from '../lib/sectorNames';
import { isMobileLandscapeViewport, isMobileViewport } from '../lib/useIsMobile';
import type {
  AirportStation,
  FlightSelectionStyle,
  SigmetHazard,
  TrackableAsset,
} from '../types/dispatch';
import {
  buildAirportGeoJson,
  buildFlightGeoJson,
  buildSelectedRouteGeoJson,
  buildSigmetGeoJson,
} from './map/aviationLayers';
import {
  EMPTY_FC,
  GLOBE_FOCUS_ZOOM,
  GLOBE_TO_2D_END_ZOOM,
  GLOBE_TO_2D_START_ZOOM,
  GLOBE_WORLD_ZOOM,
  SMOOTH_GLOBE_PROJECTION,
  SOURCE_AIRPORTS,
  SOURCE_FLIGHTS,
  SOURCE_GRID_LABELS,
  SOURCE_GRID_LINES,
  SOURCE_HOVER,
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
  escapeHtml,
  registerAircraftIcon,
  registerSelectionBoxIcon,
  sleep,
  type BasemapTheme,
  type ProjectionMode,
} from './map/constants';
import { buildProtomapsStyle, buildSectorHeatGeoJson } from './map/protomapsStyle';

export type { BasemapTheme, ProjectionMode };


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
  airport?: AirportStation;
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
  flightSelectionStyle?: FlightSelectionStyle;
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
  onGridZoomChange: (gridZoom: number) => void;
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
  flightSelectionStyle = 'box',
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
  onGridZoomChange,
}: MapCanvasProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const markerRef = useRef<maplibregl.Marker | null>(null);
  const styleReadyRef = useRef(false);
  const forcedMercatorRef = useRef(false);
  const animationRunIdRef = useRef(0);
  const pulseFrameRef = useRef<number | null>(null);
  const lastReportedProjectionRef = useRef<ProjectionMode>('globe');
  const lastGridSignatureRef = useRef<string>('');

  const gridZoomRef = useRef(gridZoom);
  const showGridRef = useRef(showGrid);
  const showTileLabelsRef = useRef(showTileLabels);
  const showSigmetsRef = useRef(showSigmets);
  const showRadarRef = useRef(showRadar);
  const showAirportsRef = useRef(showAirports);
  const flightSelectionStyleRef = useRef<FlightSelectionStyle>(flightSelectionStyle);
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
  const onGridZoomChangeRef = useRef(onGridZoomChange);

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

  const getFitPadding = (hasFloatingCard = false) => {
    if (isMobileLandscapeViewport()) {
      const maxBottom = Math.max(72, Math.round((window.innerHeight || 393) * 0.45));
      return {
        top: 64,
        right: 72,
        bottom: Math.min(maxBottom, Math.max(68, (bottomInsetPxRef.current ?? 60) + 12)),
        left: 28,
      };
    }
    if (isMobileViewport()) {
      return {
        top: 118,
        right: 24,
        bottom: Math.max(96, (bottomInsetPxRef.current ?? 84) + 24),
        left: 24,
      };
    }
    if (hasFloatingCard && window.innerWidth >= 1120) {
      return { top: 112, right: 432, bottom: 90, left: 340 };
    }
    if (hasFloatingCard) {
      return { top: 112, right: 260, bottom: 100, left: 260 };
    }
    return { top: 120, right: 250, bottom: 140, left: 340 };
  };
  sigmetsRef.current = sigmets;
  airportsRef.current = airports;
  selectionRef.current = selection;
  onMapClickRef.current = onMapClick;
  onSelectFlightRef.current = onSelectFlight;
  onSelectAirportRef.current = onSelectAirport;
  onHoverChangeRef.current = onHoverChange;
  onPhaseChangeRef.current = onPhaseChange;
  onProjectionChangeRef.current = onProjectionChange;
  onGridZoomChangeRef.current = onGridZoomChange;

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

  const setMarker = (lat: number, lon: number, label: string, airport?: AirportStation) => {
    const map = mapRef.current;
    if (!map) return;
    clearMarker();

    const el = document.createElement('div');
    el.className = 'location-marker-wrap';

    if (airport) {
      const catColor = getAirportCategoryColor(airport);
      const shortTag = `${airport.icao}${airport.iata ? ` (${airport.iata})` : ''}`;
      el.innerHTML = `
        <div class="location-marker-ring" style="border-color:${catColor};background:${catColor}33;"></div>
        <div class="location-marker-dot" style="background:${catColor};"></div>
        <div class="location-marker-tag">${escapeHtml(shortTag)}</div>
      `;
    } else {
      el.innerHTML = `
        <div class="location-marker-ring"></div>
        <div class="location-marker-dot"></div>
        <div class="location-marker-tag">${escapeHtml(label)}</div>
      `;
    }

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

  const syncGridZoomForCamera = (zoom: number, redrawNow = true) => {
    const nextGridZoom = mapZoomToGridZoom(zoom);
    if (nextGridZoom !== gridZoomRef.current) {
      gridZoomRef.current = nextGridZoom;
      if (redrawNow) {
        refreshGridAndSectorHeat();
      }
      onGridZoomChangeRef.current(nextGridZoom);
    }
  };

  const restoreSmoothGlobeProjection = (map: maplibregl.Map) => {
    if (forcedMercatorRef.current) {
      forcedMercatorRef.current = false;
      map.setProjection(SMOOTH_GLOBE_PROJECTION);
    }
  };

  const refreshGridAndSectorHeat = (force = true) => {
    const map = mapRef.current;
    if (!map) return;

    const lineSrc = map.getSource(SOURCE_GRID_LINES) as maplibregl.GeoJSONSource | undefined;
    const labelSrc = map.getSource(SOURCE_GRID_LABELS) as maplibregl.GeoJSONSource | undefined;
    const heatSrc = map.getSource(SOURCE_SECTOR_HEAT) as maplibregl.GeoJSONSource | undefined;
    if (!lineSrc || !labelSrc || !heatSrc) return;

    if (!showGridRef.current) {
      const sig = 'hidden';
      if (!force && lastGridSignatureRef.current === sig) return;
      lastGridSignatureRef.current = sig;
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
    const countSig = Array.from(countsByKey.entries())
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([k, v]) => `${k}:${v.count}:${v.maxSeverity}`)
      .join(',');
    const sig = `${gridZoomRef.current}|${showTileLabelsRef.current ? 1 : 0}|${countSig}`;
    if (!force && sig === lastGridSignatureRef.current) return;
    lastGridSignatureRef.current = sig;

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
        const z = Number(f.properties?.z);
        const x = Number(f.properties?.x);
        const y = Number(f.properties?.y);
        const short = getAirspaceName({ z, x, y }).shortLabel;
        const stats = countsByKey.get(key);
        const displayLabel =
          stats && stats.count > 0 ? `${short} · ${stats.count}✈` : short;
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

  const refreshFlightLayers = () => {
    const map = mapRef.current;
    if (!map) return;

    const flightSrc = map.getSource(SOURCE_FLIGHTS) as maplibregl.GeoJSONSource | undefined;
    const beaconSrc = map.getSource(SOURCE_SELECTED_BEACON) as maplibregl.GeoJSONSource | undefined;
    const { flightsFc, beaconFc, selectedFlight } = buildFlightGeoJson(
      flightsRef.current,
      selectedFlightIdRef.current,
    );
    flightSrc?.setData(flightsFc);
    beaconSrc?.setData(beaconFc);

    const activeRouteSrc = map.getSource(SOURCE_ROUTES_ACTIVE) as maplibregl.GeoJSONSource | undefined;
    const remainingRouteSrc = map.getSource(SOURCE_ROUTES_REMAINING) as maplibregl.GeoJSONSource | undefined;
    const origRouteSrc = map.getSource(SOURCE_ROUTES_ORIGINAL) as maplibregl.GeoJSONSource | undefined;
    const endpointsSrc = map.getSource(SOURCE_ROUTE_ENDPOINTS) as maplibregl.GeoJSONSource | undefined;
    if (activeRouteSrc && origRouteSrc) {
      const routes = buildSelectedRouteGeoJson(selectedFlight);
      activeRouteSrc.setData(routes.activeFc);
      remainingRouteSrc?.setData(routes.remainingFc);
      origRouteSrc.setData(routes.originalFc);
      endpointsSrc?.setData(routes.endpointsFc);
    }
  };

  const refreshSigmetLayers = () => {
    const map = mapRef.current;
    if (!map) return;

    const sigmetSrc = map.getSource(SOURCE_SIGMETS) as maplibregl.GeoJSONSource | undefined;
    const sigmetLabelSrc = map.getSource(SOURCE_SIGMET_LABELS) as maplibregl.GeoJSONSource | undefined;
    if (!sigmetSrc || !sigmetLabelSrc) return;

    if (!showSigmetsRef.current) {
      sigmetSrc.setData(EMPTY_FC);
      sigmetLabelSrc.setData(EMPTY_FC);
    } else {
      const { polygonsFc, labelsFc } = buildSigmetGeoJson(sigmetsRef.current);
      sigmetSrc.setData(polygonsFc);
      sigmetLabelSrc.setData(labelsFc);
    }
  };

  const refreshAirportLayers = () => {
    const map = mapRef.current;
    if (!map) return;

    const apSrc = map.getSource(SOURCE_AIRPORTS) as maplibregl.GeoJSONSource | undefined;
    if (apSrc) {
      apSrc.setData(showAirportsRef.current ? buildAirportGeoJson(airportsRef.current) : EMPTY_FC);
    }
  };

  const refreshLayerVisibility = () => {
    const map = mapRef.current;
    if (!map) return;

    if (map.getLayer('aviation-radar-layer')) {
      map.setLayoutProperty(
        'aviation-radar-layer',
        'visibility',
        showRadarRef.current ? 'visible' : 'none',
      );
    }

    const selStyle = flightSelectionStyleRef.current;
    if (map.getLayer('aviation-selected-box')) {
      map.setLayoutProperty(
        'aviation-selected-box',
        'visibility',
        selStyle === 'box' ? 'visible' : 'none',
      );
    }
    if (map.getLayer('aviation-selected-beacon-pulse')) {
      map.setLayoutProperty(
        'aviation-selected-beacon-pulse',
        'visibility',
        selStyle === 'pulse' ? 'visible' : 'none',
      );
    }
    if (map.getLayer('aviation-selected-beacon-halo')) {
      map.setLayoutProperty(
        'aviation-selected-beacon-halo',
        'visibility',
        selStyle === 'pulse' ? 'visible' : 'none',
      );
    }
  };

  const refreshAviationLayers = () => {
    refreshFlightLayers();
    refreshSigmetLayers();
    refreshAirportLayers();
    refreshLayerVisibility();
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
    const labelFeature = tileToLabelFeature(tile);
    labelSrc.setData(
      showTileLabelsRef.current
        ? {
            type: 'FeatureCollection',
            features: [
              {
                ...labelFeature,
                properties: {
                  ...labelFeature.properties,
                  displayLabel: getAirspaceName(tile).displayName,
                },
              },
            ],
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
      registerSelectionBoxIcon(map);
      syncGridZoomForCamera(map.getZoom(), false);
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
      const zoom = map.getZoom();
      syncGridZoomForCamera(zoom);
      reportProjectionForZoom(zoom);
    });

    map.on('moveend', () => {
      const zoom = map.getZoom();
      syncGridZoomForCamera(zoom, false);
      refreshGridAndSectorHeat();
      reportProjectionForZoom(zoom);
    });

    map.on('mousemove', (e) => {
      const hitFeatures = map.queryRenderedFeatures(e.point, {
        layers: [
          'aviation-flights-layer',
          'aviation-airports-circle',
          'aviation-airports-label',
          'aviation-route-endpoints-circle',
          'aviation-route-endpoints-label',
        ].filter((id) => Boolean(map.getLayer(id))),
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

      // 2. Check if user clicked an airport METAR station, ICAO label, or route DEP/ARR endpoint
      const airportLayers = [
        'aviation-airports-circle',
        'aviation-airports-label',
        'aviation-route-endpoints-circle',
        'aviation-route-endpoints-label',
      ].filter((id) => Boolean(map.getLayer(id)));
      if (airportLayers.length > 0) {
        const hitAirports = map.queryRenderedFeatures(e.point, {
          layers: airportLayers,
        });
        if (hitAirports.length > 0) {
          const props = hitAirports[0].properties || {};
          const icao = String(props.icao || '').trim().toUpperCase();
          if (icao) {
            const match = airportsRef.current.find((a) => a.icao === icao);
            if (match) {
              onSelectAirportRef.current(match);
              return;
            }
            const lat = Number(props.lat);
            const lon = Number(props.lon);
            if (Number.isFinite(lat) && Number.isFinite(lon)) {
              onSelectAirportRef.current({
                icao,
                iata: props.iata ? String(props.iata) : undefined,
                name: props.name ? String(props.name) : icao,
                city: '',
                country: '',
                lat,
                lon,
                runwayMaxFt: 0,
              });
              return;
            }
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
    lastGridSignatureRef.current = '';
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

  // 350ms dead-reckoning updates ONLY flight, beacon, and selected-route GeoJSON sources
  useEffect(() => {
    refreshFlightLayers();
  }, [flights, selectedFlightId]);

  // Update sector heat & grid labels only when per-tile counts or severities change
  useEffect(() => {
    refreshGridAndSectorHeat(false);
  }, [sectorFlights]);

  // Update SIGMET polygons/labels & sector heat when weather changes
  useEffect(() => {
    refreshSigmetLayers();
    refreshGridAndSectorHeat(true);
  }, [sigmets, showSigmets]);

  // Update airport METAR station markers when weather/visibility changes
  useEffect(() => {
    refreshAirportLayers();
  }, [airports, showAirports]);

  // Update radar and selection reticle layer visibility flags
  useEffect(() => {
    flightSelectionStyleRef.current = flightSelectionStyle;
    refreshLayerVisibility();
  }, [showRadar, flightSelectionStyle]);

  // Update Mercator grid lines, labels, and hover highlight when grid controls change
  useEffect(() => {
    refreshGridAndSectorHeat(true);
    const map = mapRef.current;
    if (map && !showGrid) {
      const hoverSrc = map.getSource(SOURCE_HOVER) as maplibregl.GeoJSONSource | undefined;
      if (hoverSrc) hoverSrc.setData(EMPTY_FC);
    }
  }, [gridZoom, showGrid, showTileLabels]);

  // Keep blue Web Mercator tile highlight strictly synced to the active cell/tile filter
  useEffect(() => {
    applySelectionHighlight(selectedTileFilter);
    if (!selectedTileFilter) {
      clearMarker();
    }
  }, [selectedTileFilter, showTileLabels]);

  // Continuous 60fps pulsating radar beacon animation around the selected aircraft (only in 'pulse' mode)
  useEffect(() => {
    if (!selectedFlightId || flightSelectionStyle !== 'pulse') return;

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
  }, [selectedFlightId, flightSelectionStyle]);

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
      airport?: AirportStation,
    ) => {
      const bounds = tileToBounds(tile);
      const fitPadding = getFitPadding(isFlight || Boolean(airport));

      if (!isFlight) {
        setMarker(lat, lon, label, airport);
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
      const { tile, lat, lon, label, animateFromWorld, flightId, airport } = selection;
      const isFlight = Boolean(flightId);
      const sectorName = getAirspaceName(tile).displayName;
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
          `Step 1/3 · Rotating 3D globe to ${label} (${sectorName})`,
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
          `Step 2/3 · Highlighting ${sectorName} on 3D globe`,
        );
        runPulseAnimation(850);
        await sleep(850);
        if (animationRunIdRef.current !== runId) return;

        // Stage 3: Smoothly unwrap to 2D tactical map & zoom in
        onPhaseChangeRef.current(
          'zooming',
          `Step 3/3 · Transitioning to 2D tactical map (${label})`,
        );
        await zoomIntoTileAs2D(tile, lat, lon, label, isFlight, 1750, airport);
        if (animationRunIdRef.current !== runId) return;

        // Restore persistent cell filter highlight (if any) once flight replay finishes
        if (isFlight) {
          applySelectionHighlight(selectedTileFilterRef.current);
        }
        onPhaseChangeRef.current('focused', `Focused on ${label}`);
      } else {
        const fitPadding = getFitPadding(isFlight || Boolean(airport));

        if (!isFlight) {
          applySelectionHighlight(tile);
          setMarker(lat, lon, label, airport);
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
          await zoomIntoTileAs2D(tile, lat, lon, label, isFlight, 1350, airport);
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
            await zoomIntoTileAs2D(tile, lat, lon, label, false, 780, airport);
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
