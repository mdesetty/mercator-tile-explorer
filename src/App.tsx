import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DispatchRail } from './components/DispatchRail';
import { FlightCard } from './components/FlightCard';
import {
  MapCanvas,
  type AnimationPhase,
  type BasemapTheme,
  type HoverInfo,
  type ProjectionMode,
  type SelectionTarget,
} from './components/MapCanvas';
import { MapControls } from './components/MapControls';
import {
  MobileBottomSheet,
  MobileMapActions,
  type MobileSheetView,
  type SheetDetent,
} from './components/MobileBottomSheet';
import { SearchBar } from './components/SearchBar';
import { TileInspector } from './components/TileInspector';
import {
  fetchAviationWeather,
  fetchFlightRoute,
  fetchLiveFlights,
  fetchTilesets,
  geocodeLocation,
  reverseGeocodePoint,
  type GeocodeResult,
  type TilesetSummary,
} from './lib/api';
import { deadReckonLiveFlights, distanceNm } from './lib/geodesy';
import { latLonToTile, tileToCenter, type TileCoord } from './lib/mercator';
import {
  applyDiversion,
  applySuggestedReroute,
  createSimulatorState,
  stepSimulatorState,
  type SimulatorState,
} from './lib/simulator';
import { useIsMobile } from './lib/useIsMobile';
import { parseDispatchCommand } from './lib/voiceCommands';
import type {
  AirportStation,
  AviationWeatherPayload,
  OpsMode,
  SimulatorScenarioId,
  TrackableAsset,
} from './types/dispatch';

const PREFS_KEY = 'aerodispatch.prefs.v1';

interface SavedPrefs {
  theme?: BasemapTheme;
  carriers?: string[];
  includeAll?: boolean;
  showGrid?: boolean;
  showTileLabels?: boolean;
  showSigmets?: boolean;
  showRadar?: boolean;
  showAirports?: boolean;
  showTileCard?: boolean;
}

function loadPrefs(): SavedPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (!raw) return {};
    return JSON.parse(raw) as SavedPrefs;
  } catch {
    return {};
  }
}

export function App() {
  const initialPrefs = useMemo(() => loadPrefs(), []);

  // Local Protomaps tilesets & basemap theme (defaults to Dark Tactical Dispatch)
  const [tilesets, setTilesets] = useState<TilesetSummary[]>([]);
  const [tilesDir, setTilesDir] = useState('./tiles');
  const [activeTilesetId, setActiveTilesetId] = useState('world-z6');
  const [theme, setTheme] = useState<BasemapTheme>(initialPrefs.theme ?? 'dark');
  const [projectionMode, setProjectionMode] = useState<ProjectionMode>('globe');

  // Grid & aviation overlay toggles
  const [gridZoom, setGridZoom] = useState<number>(4);
  const [showGrid, setShowGrid] = useState<boolean>(initialPrefs.showGrid ?? true);
  const [showTileLabels, setShowTileLabels] = useState<boolean>(initialPrefs.showTileLabels ?? false);
  const [showTileCard, setShowTileCard] = useState<boolean>(initialPrefs.showTileCard ?? false);
  const [showSigmets, setShowSigmets] = useState<boolean>(initialPrefs.showSigmets ?? true);
  const [showRadar, setShowRadar] = useState<boolean>(initialPrefs.showRadar ?? false);
  const [showAirports, setShowAirports] = useState<boolean>(initialPrefs.showAirports ?? true);

  // Operations desk mode & filtering
  const [opsMode, setOpsMode] = useState<OpsMode>('live');
  const [railOpen, setRailOpen] = useState<boolean>(true);
  const [selectedCarriers, setSelectedCarriers] = useState<string[]>(
    initialPrefs.carriers ?? ['UAL', 'DAL', 'AAL'],
  );
  const [includeAllCarriers, setIncludeAllCarriers] = useState<boolean>(
    initialPrefs.includeAll ?? false,
  );
  const [alertsOnly, setAlertsOnly] = useState<boolean>(false);

  // Live ADS-B + Aviation Weather state
  const [rawLiveFlights, setRawLiveFlights] = useState<TrackableAsset[]>([]);
  const [liveFlightsRendered, setLiveFlightsRendered] = useState<TrackableAsset[]>([]);
  const [liveTotalTracked, setLiveTotalTracked] = useState<number>(0);
  const [liveUpstreamNote, setLiveUpstreamNote] = useState<string | undefined>(
    'Connecting to live adsb.lol corridors…',
  );
  const [liveWeather, setLiveWeather] = useState<AviationWeatherPayload>({
    updatedAtMs: 0,
    airports: [],
    sigmets: [],
    radar: null,
  });

  // Scenario Simulator state
  const [scenarioId, setScenarioId] = useState<SimulatorScenarioId>('convective-storm');
  const [simPlaying, setSimPlaying] = useState<boolean>(true);
  const [simSpeed, setSimSpeed] = useState<1 | 5 | 20>(5);
  const [simState, setSimState] = useState<SimulatorState>(() =>
    createSimulatorState('convective-storm'),
  );

  const isMobile = useIsMobile(860);
  const [mobileSheetView, setMobileSheetView] = useState<MobileSheetView>('queue');
  const [mobileSheetDetent, setMobileSheetDetent] = useState<SheetDetent>('peek');

  // Selection, cell filter, inspection & choreography state
  const [selection, setSelection] = useState<SelectionTarget | null>(null);
  const [selectedTileFilter, setSelectedTileFilter] = useState<TileCoord | null>(null);
  const [selectedFlightId, setSelectedFlightId] = useState<string | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<GeocodeResult | null>(null);
  const [isReverseGeocoding, setIsReverseGeocoding] = useState(false);
  const [showAlternatesDrawer, setShowAlternatesDrawer] = useState(false);

  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [phase, setPhase] = useState<AnimationPhase>('idle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [commandFeedback, setCommandFeedback] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [worldResetNonce, setWorldResetNonce] = useState(0);
  const [fitTileNonce, setFitTileNonce] = useState(0);

  const nextSelectionIdRef = useRef(1);
  const reverseAbortRef = useRef<AbortController | null>(null);
  const feedbackTimerRef = useRef<number | null>(null);

  const flashCommandFeedback = useCallback((msg: string) => {
    setCommandFeedback(msg);
    if (feedbackTimerRef.current) window.clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = window.setTimeout(() => {
      setCommandFeedback(null);
    }, 3600);
  }, []);

  // Persist user desk preferences in localStorage
  useEffect(() => {
    try {
      const payload: SavedPrefs = {
        theme,
        carriers: selectedCarriers,
        includeAll: includeAllCarriers,
        showGrid,
        showTileLabels,
        showSigmets,
        showRadar,
        showAirports,
        showTileCard,
      };
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(payload));
    } catch {
      // ignore storage quota errors
    }
  }, [theme, selectedCarriers, includeAllCarriers, showGrid, showTileLabels, showSigmets, showRadar, showAirports, showTileCard]);

  // Load local Protomaps archives
  useEffect(() => {
    let mounted = true;
    fetchTilesets()
      .then((data) => {
        if (!mounted) return;
        setTilesDir(data.tilesDir);
        setTilesets(data.tilesets);
        if (data.tilesets.length > 0 && !data.tilesets.some((t) => t.id === activeTilesetId)) {
          setActiveTilesetId(data.tilesets[0].id);
        }
      })
      .catch((err) => console.warn('Could not load local Protomaps tilesets:', err));
    return () => {
      mounted = false;
    };
  }, [activeTilesetId]);

  // Poll live Aviation Weather (METARs, SIGMETs, RainViewer radar) every 3 minutes
  useEffect(() => {
    let mounted = true;
    const load = () => {
      fetchAviationWeather()
        .then((data) => {
          if (mounted) setLiveWeather(data);
        })
        .catch(() => {});
    };
    load();
    const timer = window.setInterval(load, 180_000);
    return () => {
      mounted = false;
      window.clearInterval(timer);
    };
  }, []);

  // Poll live ADS-B flights every 10s when in Live mode
  useEffect(() => {
    if (opsMode !== 'live') return;
    let mounted = true;
    let controller = new AbortController();

    const poll = async () => {
      controller.abort();
      controller = new AbortController();
      try {
        const res = await fetchLiveFlights(selectedCarriers, includeAllCarriers, controller.signal);
        if (!mounted) return;
        setRawLiveFlights(res.flights);
        setLiveFlightsRendered(res.flights);
        setLiveTotalTracked(res.totalTracked);
        setLiveUpstreamNote(res.upstreamNote);
      } catch (err) {
        if ((err as Error).name !== 'AbortError' && mounted) {
          setLiveUpstreamNote('Live ADS-B feed temporarily unreachable — switch to Simulator');
        }
      }
    };

    void poll();
    const interval = window.setInterval(() => void poll(), 10_000);
    return () => {
      mounted = false;
      controller.abort();
      window.clearInterval(interval);
    };
  }, [opsMode, selectedCarriers, includeAllCarriers]);

  // Smooth dead-reckoning interpolation between live 10s ADS-B polls
  useEffect(() => {
    if (opsMode !== 'live' || rawLiveFlights.length === 0) return;
    const interval = window.setInterval(() => {
      setLiveFlightsRendered(deadReckonLiveFlights(rawLiveFlights, Date.now()));
    }, 350);
    return () => window.clearInterval(interval);
  }, [opsMode, rawLiveFlights]);

  // Scenario Simulator physics loop
  useEffect(() => {
    if (opsMode !== 'simulator' || !simPlaying) return;
    const tickMs = 250;
    const interval = window.setInterval(() => {
      const simDeltaSec = (tickMs / 1000) * simSpeed * 2.4;
      setSimState((prev) => stepSimulatorState(prev, simDeltaSec));
    }, tickMs);
    return () => window.clearInterval(interval);
  }, [opsMode, simPlaying, simSpeed]);

  // Compute active flights, SIGMETs, and airports for current mode
  const activeFlights = useMemo<TrackableAsset[]>(() => {
    if (opsMode === 'live') {
      return liveFlightsRendered;
    }
    const base = simState.flights;
    if (includeAllCarriers || selectedCarriers.length === 0) return base;
    const set = new Set(selectedCarriers);
    const filtered = base.filter((f) => set.has(f.carrierIcao));
    return filtered.length > 0 ? filtered : base;
  }, [opsMode, liveFlightsRendered, simState.flights, includeAllCarriers, selectedCarriers]);

  const activeSigmets = useMemo(() => {
    return opsMode === 'simulator' ? simState.hazards : liveWeather.sigmets;
  }, [opsMode, simState.hazards, liveWeather.sigmets]);

  const activeAirports = useMemo(() => {
    return opsMode === 'simulator' ? simState.airports : liveWeather.airports;
  }, [opsMode, simState.airports, liveWeather.airports]);

  // Filter flights strictly to the selected Web Mercator cell/tile when a cell is active
  const visibleFlights = useMemo<TrackableAsset[]>(() => {
    if (!selectedTileFilter) return activeFlights;
    return activeFlights.filter((f) => {
      const tile = latLonToTile(f.lat, f.lon, selectedTileFilter.z);
      return tile.x === selectedTileFilter.x && tile.y === selectedTileFilter.y;
    });
  }, [activeFlights, selectedTileFilter]);

  const selectedFlight = useMemo(() => {
    if (!selectedFlightId) return null;
    return (
      visibleFlights.find((f) => f.id === selectedFlightId) ||
      activeFlights.find((f) => f.id === selectedFlightId) ||
      null
    );
  }, [visibleFlights, activeFlights, selectedFlightId]);

  // On-demand origin/destination route enrichment when selecting any live flight
  const fetchedRouteCallsignsRef = useRef(new Set<string>());
  useEffect(() => {
    if (
      opsMode !== 'live' ||
      !selectedFlight ||
      (selectedFlight.origin && selectedFlight.destination)
    ) {
      return;
    }

    const callsign = selectedFlight.callsign;
    if (fetchedRouteCallsignsRef.current.has(callsign)) return;
    fetchedRouteCallsignsRef.current.add(callsign);

    const controller = new AbortController();
    fetchFlightRoute(
      callsign,
      {
        lat: selectedFlight.lat,
        lon: selectedFlight.lon,
        headingDeg: selectedFlight.headingDeg,
        altitudeFt: selectedFlight.altitudeFt,
        verticalRateFpm: selectedFlight.verticalRateFpm,
      },
      controller.signal,
    )
      .then((route) => {
        if (controller.signal.aborted || !route?.origin || !route?.destination) return;
        const orig = route.origin;
        const dest = route.destination;
        const patch = (list: TrackableAsset[]) =>
          list.map((f) => {
            if (f.callsign !== callsign) return f;
            const remNm = Math.round(distanceNm(f.lat, f.lon, dest.lat, dest.lon));
            const etaMinutes =
              f.groundSpeedKts > 60 ? Math.round((remNm / f.groundSpeedKts) * 60) : undefined;
            return {
              ...f,
              origin: orig,
              destination: dest,
              carrierName:
                route.carrierName && f.carrierName === f.carrierIcao
                  ? route.carrierName
                  : f.carrierName,
              remainingNm: remNm,
              etaMinutes,
            };
          });
        setRawLiveFlights(patch);
        setLiveFlightsRendered(patch);
      })
      .catch(() => {});

    return () => controller.abort();
  }, [opsMode, selectedFlight]);

  // Select a flight -> stay smoothly in 2D if already in 2D; only transition from 3D when on globe or replaying
  const handleSelectFlight = useCallback(
    (flight: TrackableAsset, animateFromWorld = false) => {
      reverseAbortRef.current?.abort();
      setIsReverseGeocoding(false);
      setErrorMessage(null);
      setSelectedPlace(null);
      setShowAlternatesDrawer(false);
      setSelectedFlightId(flight.id);
      if (isMobile) {
        setMobileSheetView('flight');
        setMobileSheetDetent('half');
      }

      const tile = latLonToTile(flight.lat, flight.lon, gridZoom);
      setSelection({
        id: nextSelectionIdRef.current++,
        lat: flight.lat,
        lon: flight.lon,
        label: flight.callsign,
        tile,
        animateFromWorld,
        flightId: flight.id,
      });
    },
    [gridZoom, isMobile],
  );

  // Select a geocoded city or airport -> highlights its cell and filters flights to that cell
  const handleSelectPlace = useCallback(
    (place: GeocodeResult) => {
      reverseAbortRef.current?.abort();
      setIsReverseGeocoding(false);
      setErrorMessage(null);
      setSelectedFlightId(null);
      setShowAlternatesDrawer(false);
      setSelectedPlace(place);
      if (isMobile) {
        setMobileSheetView('queue');
        setMobileSheetDetent('peek');
      }

      const tile = latLonToTile(place.lat, place.lon, gridZoom);
      setSelectedTileFilter(tile);
      setSelection({
        id: nextSelectionIdRef.current++,
        lat: place.lat,
        lon: place.lon,
        label: place.name,
        tile,
        animateFromWorld: projectionMode === 'globe',
      });
    },
    [gridZoom, isMobile, projectionMode],
  );

  // Click an airport METAR dot on the map
  const handleSelectAirport = useCallback(
    (ap: AirportStation) => {
      const wxSummary = ap.metar
        ? `${ap.metar.fltCat}${ap.metar.windKt ? ` · ${ap.metar.windDir ?? 'VRB'}° ${ap.metar.windKt}kt` : ''}${ap.metar.wxString ? ` ${ap.metar.wxString}` : ''}`
        : `${ap.city}, ${ap.country}`;
      handleSelectPlace({
        name: `${ap.icao}${ap.iata ? ` (${ap.iata})` : ''} · ${ap.name}`,
        displayName: `${wxSummary} · Max runway ${ap.runwayMaxFt.toLocaleString()} ft`,
        country: ap.country,
        lat: ap.lat,
        lon: ap.lon,
        type: 'airport',
        source: 'offline',
      });
    },
    [handleSelectPlace],
  );

  // Click any Web Mercator tile -> highlight in blue, filter flights to that cell, & reverse-geocode
  const handleMapClick = useCallback(
    async (lat: number, lon: number, tile: TileCoord) => {
      reverseAbortRef.current?.abort();
      const controller = new AbortController();
      reverseAbortRef.current = controller;

      setErrorMessage(null);
      setSelectedFlightId(null);
      setShowAlternatesDrawer(false);
      setIsReverseGeocoding(true);
      setSelectedPlace(null);
      setSelectedTileFilter(tile);
      if (isMobile) {
        setMobileSheetView('queue');
        setMobileSheetDetent('peek');
      }

      setSelection({
        id: nextSelectionIdRef.current++,
        lat,
        lon,
        label: `Sector ${tile.z}/${tile.x}/${tile.y}`,
        tile,
        animateFromWorld: false,
      });

      try {
        const reversed = await reverseGeocodePoint(lat, lon, controller.signal);
        if (!controller.signal.aborted) {
          setSelectedPlace(reversed);
        }
      } catch (err) {
        if ((err as Error).name !== 'AbortError') {
          setErrorMessage('Reverse geocoding failed for this point.');
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsReverseGeocoding(false);
        }
      }
    },
    [isMobile],
  );

  const handleCloseFlight = useCallback(() => {
    setSelectedFlightId(null);
    setShowAlternatesDrawer(false);
    if (isMobile) {
      setMobileSheetView('queue');
      setMobileSheetDetent('peek');
    }
  }, [isMobile]);

  const handleClearTileFilter = useCallback(() => {
    setSelectedTileFilter(null);
    setSelectedPlace(null);
    if (!selectedFlightId) {
      setSelection(null);
    }
    if (isMobile) {
      setMobileSheetView('queue');
      setMobileSheetDetent('peek');
    }
  }, [isMobile, selectedFlightId]);

  const handleResetWorld = useCallback(() => {
    setSelectedTileFilter(null);
    setSelectedPlace(null);
    setSelection(null);
    if (isMobile) {
      setMobileSheetView('queue');
      setMobileSheetDetent('peek');
    }
    setWorldResetNonce((n) => n + 1);
  }, [isMobile]);

  // Switch between Live ADS-B and Scenario Simulator
  const handleOpsModeChange = useCallback(
    (nextMode: OpsMode, nextScenario?: SimulatorScenarioId) => {
      setOpsMode(nextMode);
      setSelectedFlightId(null);
      setSelectedTileFilter(null);
      setSelectedPlace(null);
      setShowAlternatesDrawer(false);
      setErrorMessage(null);
      if (nextMode === 'simulator') {
        const sc = nextScenario ?? scenarioId;
        setScenarioId(sc);
        setSimState(createSimulatorState(sc));
        setSimPlaying(true);
        setIncludeAllCarriers(true);
        setAlertsOnly(false);
        setShowSigmets(true);
        setWorldResetNonce((n) => n + 1);
      }
    },
    [scenarioId],
  );

  const handleScenarioChange = useCallback((nextScenario: SimulatorScenarioId) => {
    setScenarioId(nextScenario);
    setSimState(createSimulatorState(nextScenario));
    setSimPlaying(true);
    setSelectedFlightId(null);
    setSelectedTileFilter(null);
    setSelectedPlace(null);
    setShowAlternatesDrawer(false);
    setWorldResetNonce((n) => n + 1);
  }, []);

  // Structured voice & command bar execution
  const handleSubmitCommand = useCallback(
    async (rawText: string) => {
      setErrorMessage(null);
      const intent = parseDispatchCommand(rawText, activeFlights);

      switch (intent.type) {
        case 'focus-flight':
          flashCommandFeedback(intent.summary);
          handleSelectFlight(intent.flight, false);
          return;

        case 'return-globe':
          flashCommandFeedback(intent.summary);
          handleResetWorld();
          return;

        case 'switch-mode':
          flashCommandFeedback(intent.summary);
          handleOpsModeChange(intent.mode, intent.scenarioId);
          return;

        case 'filter-carrier':
          flashCommandFeedback(intent.summary);
          if (intent.carrierIcao === 'ALL') {
            setIncludeAllCarriers(true);
            setAlertsOnly(false);
          } else {
            setIncludeAllCarriers(false);
            setSelectedCarriers([intent.carrierIcao]);
            setAlertsOnly(false);
          }
          setRailOpen(true);
          return;

        case 'toggle-alerts-only':
          flashCommandFeedback(intent.summary);
          setAlertsOnly(intent.enabled);
          setRailOpen(true);
          return;

        case 'toggle-overlay':
          flashCommandFeedback(intent.summary);
          if (intent.overlay === 'radar') setShowRadar(intent.enabled);
          if (intent.overlay === 'sigmets') setShowSigmets(intent.enabled);
          if (intent.overlay === 'airports') setShowAirports(intent.enabled);
          if (intent.overlay === 'grid') setShowGrid(intent.enabled);
          return;

        case 'action-reroute':
          if (opsMode === 'simulator' && selectedFlightId) {
            setSimState((prev) => applySuggestedReroute(prev, selectedFlightId));
            flashCommandFeedback('Applied weather detour reroute');
          } else {
            setErrorMessage('Select an alerted flight in Simulator mode to compute a weather reroute.');
          }
          return;

        case 'action-divert':
          if (opsMode === 'simulator' && selectedFlightId) {
            setShowAlternatesDrawer(true);
            flashCommandFeedback(intent.summary);
          } else {
            setErrorMessage('Select a flight in Simulator mode to view ranked diversion alternates.');
          }
          return;

        case 'search-location': {
          try {
            const results = await geocodeLocation(intent.query, 6);
            if (results.length === 0) {
              setErrorMessage(
                `No flight, airport, or place found for "${intent.query}". Try a callsign (UAL418), ICAO code (KJFK), or city.`,
              );
              return;
            }
            handleSelectPlace(results[0]);
          } catch (err) {
            setErrorMessage((err as Error).message || 'Could not locate target.');
          }
          return;
        }
      }
    },
    [
      activeFlights,
      flashCommandFeedback,
      handleOpsModeChange,
      handleResetWorld,
      handleSelectFlight,
      handleSelectPlace,
      opsMode,
      selectedFlightId,
    ],
  );

  // Carrier chip toggling
  const handleToggleCarrier = useCallback((icao: string) => {
    setIncludeAllCarriers(false);
    setSelectedCarriers((prev) => {
      if (prev.includes(icao)) {
        const next = prev.filter((c) => c !== icao);
        return next.length > 0 ? next : [icao];
      }
      return [...prev, icao];
    });
  }, []);

  const handleGridZoomChange = useCallback((nextZ: number) => {
    setGridZoom(nextZ);
    setSelectedTileFilter((prev) => {
      if (!prev) return null;
      const center = tileToCenter(prev);
      return latLonToTile(center.lat, center.lon, nextZ);
    });
    setSelection((prev) => {
      if (!prev) return null;
      const updatedTile = latLonToTile(prev.lat, prev.lon, nextZ);
      return {
        ...prev,
        id: nextSelectionIdRef.current++,
        tile: updatedTile,
        animateFromWorld: false,
      };
    });
  }, []);

  const handleReplayAnimation = useCallback(() => {
    if (selectedFlight) {
      handleSelectFlight(selectedFlight, true);
      return;
    }
    if (!selection) return;
    setSelection({
      ...selection,
      id: nextSelectionIdRef.current++,
      label: selectedPlace?.name || selection.label,
      animateFromWorld: true,
    });
  }, [selectedFlight, selection, selectedPlace, handleSelectFlight]);

  const handlePhaseChange = useCallback((nextPhase: AnimationPhase, detail?: string) => {
    setPhase(nextPhase);
    setStatusMessage(detail ?? null);
  }, []);

  const alertCount = visibleFlights.filter((f) => f.severity !== 'nominal').length;
  const criticalCount = visibleFlights.filter((f) => f.severity === 'critical').length;
  const viewportH = typeof window !== 'undefined' ? window.innerHeight || 844 : 844;
  const mobileBottomInsetPx =
    mobileSheetDetent === 'peek'
      ? 80
      : mobileSheetDetent === 'half'
        ? Math.round(viewportH * 0.46)
        : Math.round(viewportH * 0.65);

  const rerouteFlight = (id: string) => {
    setSimState((prev) => applySuggestedReroute(prev, id));
    flashCommandFeedback('Weather detour reroute plotted around convective cell');
  };
  const divertFlight = (id: string, alt: AirportStation) => {
    setSimState((prev) => applyDiversion(prev, id, alt));
    flashCommandFeedback(`Diversion leg plotted to ${alt.icao} (${alt.city})`);
  };

  return (
    <main
      className={`app-shell ${railOpen ? 'rail-open' : 'rail-closed'} ${opsMode === 'simulator' ? 'mode-sim' : 'mode-live'} ${isMobile ? `is-mobile sheet-${mobileSheetDetent}` : ''}`}
      data-theme={theme === 'dark' ? 'dark' : 'light'}
    >
      <h1 className="sr-only">
        AeroDispatch — Commercial Airline Flight Dispatcher 3D Globe &amp; Web Mercator Tracker
      </h1>

      <MapCanvas
        tilesetId={activeTilesetId}
        theme={theme}
        gridZoom={gridZoom}
        showGrid={showGrid}
        showTileLabels={showTileLabels}
        showSigmets={showSigmets}
        showRadar={showRadar}
        showAirports={showAirports}
        hasRadarData={Boolean(liveWeather.radar)}
        flights={visibleFlights}
        sectorFlights={activeFlights}
        selectedFlightId={selectedFlightId}
        selectedTileFilter={selectedTileFilter}
        sigmets={activeSigmets}
        airports={activeAirports}
        selection={selection}
        markerLabel={selectedPlace?.name}
        worldResetNonce={worldResetNonce}
        fitTileNonce={fitTileNonce}
        bottomInsetPx={isMobile ? mobileBottomInsetPx : undefined}
        onMapClick={handleMapClick}
        onSelectFlight={(f) => handleSelectFlight(f, false)}
        onSelectAirport={handleSelectAirport}
        onHoverChange={setHoverInfo}
        onPhaseChange={handlePhaseChange}
        onProjectionChange={setProjectionMode}
      />

      <SearchBar
        gridZoom={gridZoom}
        activeTilesetId={activeTilesetId}
        projectionMode={projectionMode}
        opsMode={opsMode}
        scenarioId={scenarioId}
        simPlaying={simPlaying}
        simSpeed={simSpeed}
        flights={activeFlights}
        phase={phase}
        statusMessage={statusMessage}
        commandFeedback={commandFeedback}
        errorMessage={errorMessage}
        onOpsModeChange={(m) => handleOpsModeChange(m)}
        onScenarioChange={handleScenarioChange}
        onToggleSimPlay={() => setSimPlaying((p) => !p)}
        onSimSpeedChange={setSimSpeed}
        onResetScenario={() => handleScenarioChange(scenarioId)}
        onSubmitCommand={(cmd) => void handleSubmitCommand(cmd)}
        onSelectPlace={handleSelectPlace}
        onSelectFlight={(f) => handleSelectFlight(f, false)}
        onSearchError={setErrorMessage}
      />

      {!isMobile ? (
        <>
          <DispatchRail
            isOpen={railOpen}
            onToggleOpen={() => setRailOpen((o) => !o)}
            opsMode={opsMode}
            flights={visibleFlights}
            unfilteredCount={activeFlights.length}
            totalTracked={opsMode === 'live' ? liveTotalTracked : simState.flights.length}
            sigmetCount={activeSigmets.length}
            selectedFlightId={selectedFlightId}
            selectedTileFilter={selectedTileFilter}
            selectedTilePlaceName={selectedPlace?.name ?? null}
            selectedCarriers={selectedCarriers}
            includeAllCarriers={includeAllCarriers}
            alertsOnly={alertsOnly}
            upstreamNote={liveUpstreamNote}
            onToggleCarrier={handleToggleCarrier}
            onSelectAllCarriers={() => setIncludeAllCarriers(true)}
            onToggleAlertsOnly={() => setAlertsOnly((a) => !a)}
            onClearTileFilter={handleClearTileFilter}
            onSelectFlight={(f) => handleSelectFlight(f, false)}
            onSwitchToSimulator={() => handleOpsModeChange('simulator', 'convective-storm')}
          />

          <MapControls
            gridZoom={gridZoom}
            onGridZoomChange={handleGridZoomChange}
            showGrid={showGrid}
            onToggleGrid={() => setShowGrid((prev) => !prev)}
            showTileLabels={showTileLabels}
            onToggleTileLabels={() => setShowTileLabels((prev) => !prev)}
            showTileCard={showTileCard}
            onToggleTileCard={() => setShowTileCard((prev) => !prev)}
            showSigmets={showSigmets}
            onToggleSigmets={() => setShowSigmets((prev) => !prev)}
            showRadar={showRadar}
            onToggleRadar={() => setShowRadar((prev) => !prev)}
            showAirports={showAirports}
            onToggleAirports={() => setShowAirports((prev) => !prev)}
            theme={theme}
            onThemeChange={setTheme}
            tilesets={tilesets}
            activeTilesetId={activeTilesetId}
            tilesDir={tilesDir}
            onTilesetChange={setActiveTilesetId}
            projectionMode={projectionMode}
            onResetWorld={handleResetWorld}
          />

          {selectedFlight ? (
            <FlightCard
              flight={selectedFlight}
              gridZoom={gridZoom}
              opsMode={opsMode}
              airports={activeAirports}
              showAlternatesDrawer={showAlternatesDrawer}
              onToggleAlternatesDrawer={setShowAlternatesDrawer}
              onClose={handleCloseFlight}
              onReplayAnimation={handleReplayAnimation}
              onResetGlobe={handleResetWorld}
              onSuggestReroute={rerouteFlight}
              onDivertToAlternate={divertFlight}
            />
          ) : showTileCard ? (
            <TileInspector
              tile={selectedTileFilter ?? selection?.tile ?? null}
              place={selectedPlace}
              isReverseGeocoding={isReverseGeocoding}
              onReplayAnimation={handleReplayAnimation}
              onFitTile={() => setFitTileNonce((n) => n + 1)}
              onResetWorld={handleResetWorld}
            />
          ) : null}

          {hoverInfo && (
            <div className="cursor-readout" aria-hidden="true">
              <span>
                Sector{' '}
                <strong>
                  {hoverInfo.tile.z}/{hoverInfo.tile.x}/{hoverInfo.tile.y}
                </strong>
              </span>
              <span>
                {hoverInfo.lat.toFixed(2)}°, {hoverInfo.lon.toFixed(2)}°
              </span>
            </div>
          )}
        </>
      ) : (
        <>
          <MobileMapActions
            sheetView={mobileSheetView}
            sheetDetent={mobileSheetDetent}
            projectionMode={projectionMode}
            alertCount={alertCount}
            criticalCount={criticalCount}
            onToggleLayers={() => {
              if (mobileSheetView === 'layers' && mobileSheetDetent !== 'peek') {
                setMobileSheetView('queue');
                setMobileSheetDetent('peek');
              } else {
                setMobileSheetView('layers');
                setMobileSheetDetent('half');
              }
            }}
            onResetWorld={handleResetWorld}
            onToggleQueue={() => {
              if (mobileSheetView === 'queue' && mobileSheetDetent !== 'peek') {
                setMobileSheetDetent('peek');
              } else {
                setMobileSheetView('queue');
                setMobileSheetDetent('half');
              }
            }}
          />

          <MobileBottomSheet
            view={mobileSheetView}
            detent={mobileSheetDetent}
            onDetentChange={setMobileSheetDetent}
            onViewChange={setMobileSheetView}
            opsMode={opsMode}
            flightsCount={visibleFlights.length}
            alertCount={alertCount}
            criticalCount={criticalCount}
            selectedTileFilter={selectedTileFilter}
            selectedFlight={selectedFlight}
            onClearTileFilter={handleClearTileFilter}
            onCloseFlight={handleCloseFlight}
            gridZoom={gridZoom}
            onGridZoomChange={handleGridZoomChange}
            showGrid={showGrid}
            onToggleGrid={() => setShowGrid((prev) => !prev)}
            showTileLabels={showTileLabels}
            onToggleTileLabels={() => setShowTileLabels((prev) => !prev)}
            showTileCard={showTileCard}
            onToggleTileCard={() => setShowTileCard((prev) => !prev)}
            showSigmets={showSigmets}
            onToggleSigmets={() => setShowSigmets((prev) => !prev)}
            showRadar={showRadar}
            onToggleRadar={() => setShowRadar((prev) => !prev)}
            showAirports={showAirports}
            onToggleAirports={() => setShowAirports((prev) => !prev)}
            theme={theme}
            onThemeChange={setTheme}
            tilesets={tilesets}
            activeTilesetId={activeTilesetId}
            onTilesetChange={setActiveTilesetId}
            queueContent={
              <DispatchRail
                embedded
                isOpen
                onToggleOpen={() => {}}
                opsMode={opsMode}
                flights={visibleFlights}
                unfilteredCount={activeFlights.length}
                totalTracked={opsMode === 'live' ? liveTotalTracked : simState.flights.length}
                sigmetCount={activeSigmets.length}
                selectedFlightId={selectedFlightId}
                selectedTileFilter={selectedTileFilter}
                selectedTilePlaceName={selectedPlace?.name ?? null}
                selectedCarriers={selectedCarriers}
                includeAllCarriers={includeAllCarriers}
                alertsOnly={alertsOnly}
                upstreamNote={liveUpstreamNote}
                onToggleCarrier={handleToggleCarrier}
                onSelectAllCarriers={() => setIncludeAllCarriers(true)}
                onToggleAlertsOnly={() => setAlertsOnly((a) => !a)}
                onClearTileFilter={handleClearTileFilter}
                onSelectFlight={(f) => handleSelectFlight(f, false)}
                onSwitchToSimulator={() => handleOpsModeChange('simulator', 'convective-storm')}
              />
            }
            flightContent={
              selectedFlight ? (
                <FlightCard
                  embedded
                  flight={selectedFlight}
                  gridZoom={gridZoom}
                  opsMode={opsMode}
                  airports={activeAirports}
                  showAlternatesDrawer={showAlternatesDrawer}
                  onToggleAlternatesDrawer={setShowAlternatesDrawer}
                  onClose={handleCloseFlight}
                  onReplayAnimation={handleReplayAnimation}
                  onResetGlobe={handleResetWorld}
                  onSuggestReroute={rerouteFlight}
                  onDivertToAlternate={divertFlight}
                />
              ) : null
            }
            tileContent={
              <TileInspector
                embedded
                tile={selectedTileFilter ?? selection?.tile ?? null}
                place={selectedPlace}
                isReverseGeocoding={isReverseGeocoding}
                onReplayAnimation={handleReplayAnimation}
                onFitTile={() => setFitTileNonce((n) => n + 1)}
                onResetWorld={handleResetWorld}
              />
            }
          />
        </>
      )}
    </main>
  );
}

export default App;
