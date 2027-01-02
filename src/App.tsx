import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AirportCard } from './components/AirportCard';
import { AltitudeLegend } from './components/AltitudeLegend';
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
  fetchTilesets,
  reverseGeocodePoint,
  type GeocodeResult,
  type TilesetSummary,
} from './lib/api';
import { GLOBE_WORLD_ZOOM } from './components/map/constants';
import {
  initCarrierFilter,
  selectAllCarriersFilter,
  selectOnlyCarrierFilter,
  toggleCarrierFilter,
  type CarrierFilterState,
} from './lib/carrierFilter';
import { runDispatchCommand } from './lib/dispatchCommandRunner';
import { latLonToTile, mapZoomToGridZoom, type TileCoord } from './lib/mercator';
import { getAirspaceName } from './lib/sectorNames';
import { loadPrefs, savePrefs } from './lib/prefs';
import {
  applyDiversion,
  applySuggestedReroute,
  createSimulatorState,
} from './lib/simulator';
import { useAviationFeeds, useRouteEnrichment } from './lib/useAviationFeeds';
import { useDispatchSimulator } from './lib/useDispatchSimulator';
import { useIsMobile, useIsMobileLandscape } from './lib/useIsMobile';
import type {
  AirportStation,
  FlightSelectionStyle,
  OpsMode,
  SimulatorScenarioId,
  TrackableAsset,
} from './types/dispatch';

export function App() {
  const initialPrefs = useMemo(() => loadPrefs(), []);

  // Local Protomaps tilesets & basemap theme (defaults to Dark Tactical Dispatch)
  const [tilesets, setTilesets] = useState<TilesetSummary[]>([]);
  const [tilesDir, setTilesDir] = useState('./tiles');
  const [activeTilesetId, setActiveTilesetId] = useState('world-z6');
  const [theme, setTheme] = useState<BasemapTheme>(initialPrefs.theme ?? 'dark');
  const [projectionMode, setProjectionMode] = useState<ProjectionMode>('globe');

  // Grid & aviation overlay toggles
  const [gridZoom, setGridZoom] = useState<number>(() => mapZoomToGridZoom(GLOBE_WORLD_ZOOM));
  const [showGrid, setShowGrid] = useState<boolean>(initialPrefs.showGrid ?? true);
  const [showTileLabels, setShowTileLabels] = useState<boolean>(initialPrefs.showTileLabels ?? false);
  const [showTileCard, setShowTileCard] = useState<boolean>(initialPrefs.showTileCard ?? false);
  const [showAltitudeLegend, setShowAltitudeLegend] = useState<boolean>(
    initialPrefs.showAltitudeLegend ?? true,
  );
  const [showSigmets, setShowSigmets] = useState<boolean>(initialPrefs.showSigmets ?? true);
  const [showRadar, setShowRadar] = useState<boolean>(initialPrefs.showRadar ?? false);
  const [showAirports, setShowAirports] = useState<boolean>(initialPrefs.showAirports ?? true);
  const [flightSelectionStyle, setFlightSelectionStyle] = useState<FlightSelectionStyle>(
    initialPrefs.flightSelectionStyle ?? 'box',
  );

  // Operations desk mode & filtering
  const [opsMode, setOpsMode] = useState<OpsMode>('live');
  const [railOpen, setRailOpen] = useState<boolean>(true);
  const [carrierFilter, setCarrierFilter] = useState<CarrierFilterState>(() =>
    initCarrierFilter(initialPrefs),
  );
  const selectedCarriers = carrierFilter.carriers;
  const includeAllCarriers = carrierFilter.includeAll;
  const [alertsOnly, setAlertsOnly] = useState<boolean>(false);

  // Live ADS-B + Aviation Weather feeds
  const {
    liveFlightsRendered,
    liveTotalTracked,
    liveUpstreamNote,
    liveWeather,
    setRawLiveFlights,
    setLiveFlightsRendered,
  } = useAviationFeeds(opsMode, selectedCarriers, includeAllCarriers);

  // Scenario Simulator state & physics loop
  const {
    scenarioId,
    setScenarioId,
    simPlaying,
    setSimPlaying,
    simSpeed,
    setSimSpeed,
    simState,
    setSimState,
  } = useDispatchSimulator(opsMode);

  const isMobile = useIsMobile();
  const isMobileLandscape = useIsMobileLandscape();
  const [mobileSheetView, setMobileSheetView] = useState<MobileSheetView>('queue');
  const [mobileSheetDetent, setMobileSheetDetent] = useState<SheetDetent>('peek');

  // Selection, cell filter, inspection & choreography state
  const [selection, setSelection] = useState<SelectionTarget | null>(null);
  const [selectedTileFilter, setSelectedTileFilter] = useState<TileCoord | null>(null);
  const [selectedFlightId, setSelectedFlightId] = useState<string | null>(null);
  const [selectedAirport, setSelectedAirport] = useState<AirportStation | null>(null);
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
    savePrefs({
      theme,
      carriers: selectedCarriers,
      includeAll: includeAllCarriers,
      showGrid,
      showTileLabels,
      showSigmets,
      showRadar,
      showAirports,
      showTileCard,
      showAltitudeLegend,
      flightSelectionStyle,
    });
  }, [
    theme,
    selectedCarriers,
    includeAllCarriers,
    showGrid,
    showTileLabels,
    showSigmets,
    showRadar,
    showAirports,
    showTileCard,
    showAltitudeLegend,
    flightSelectionStyle,
  ]);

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

  // Compute active flights, SIGMETs, and airports for current mode
  const activeFlights = useMemo<TrackableAsset[]>(() => {
    const base = opsMode === 'live' ? liveFlightsRendered : simState.flights;
    if (includeAllCarriers || selectedCarriers.length === 0) return base;
    const set = new Set(selectedCarriers);
    return base.filter((f) => set.has(f.carrierIcao));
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

  const resolvedSelectedAirport = useMemo(() => {
    if (!selectedAirport) return null;
    return activeAirports.find((a) => a.icao === selectedAirport.icao) ?? selectedAirport;
  }, [activeAirports, selectedAirport]);

  useRouteEnrichment(opsMode, selectedFlight, setRawLiveFlights, setLiveFlightsRendered);

  // Select a flight -> stay smoothly in 2D if already in 2D; only transition from 3D when on globe or replaying
  const handleSelectFlight = useCallback(
    (flight: TrackableAsset, animateFromWorld = false) => {
      reverseAbortRef.current?.abort();
      setIsReverseGeocoding(false);
      setErrorMessage(null);
      setSelectedPlace(null);
      setSelectedAirport(null);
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
    (place: GeocodeResult, airportOverride?: AirportStation) => {
      reverseAbortRef.current?.abort();
      setIsReverseGeocoding(false);
      setErrorMessage(null);
      setSelectedFlightId(null);
      setShowAlternatesDrawer(false);
      setSelectedPlace(place);

      const matchedAirport =
        airportOverride ??
        (place.type === 'airport'
          ? activeAirports.find((a) => a.icao === place.name.slice(0, 4).toUpperCase())
          : undefined);

      setSelectedAirport(matchedAirport ?? null);
      if (isMobile) {
        if (matchedAirport) {
          setMobileSheetView('airport');
          setMobileSheetDetent('half');
        } else {
          setMobileSheetView('queue');
          setMobileSheetDetent('peek');
        }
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
        airport: matchedAirport,
      });
    },
    [activeAirports, gridZoom, isMobile, projectionMode],
  );

  // Click an airport METAR dot on the map
  const handleSelectAirport = useCallback(
    (ap: AirportStation) => {
      const wxSummary = ap.metar
        ? `${ap.metar.fltCat}${ap.metar.windKt ? ` · ${ap.metar.windDir ?? 'VRB'}° ${ap.metar.windKt}kt` : ''}${ap.metar.wxString ? ` ${ap.metar.wxString}` : ''}`
        : `${ap.city}, ${ap.country}`;
      handleSelectPlace(
        {
          name: `${ap.icao}${ap.iata ? ` (${ap.iata})` : ''} · ${ap.name}`,
          displayName: `${wxSummary} · Max runway ${ap.runwayMaxFt.toLocaleString()} ft`,
          country: ap.country,
          lat: ap.lat,
          lon: ap.lon,
          type: 'airport',
          source: 'offline',
        },
        ap,
      );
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
      setSelectedAirport(null);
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
        label: getAirspaceName(tile).displayName,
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

  const handleCloseAirport = useCallback(() => {
    setSelectedAirport(null);
    if (isMobile) {
      setMobileSheetView('queue');
      setMobileSheetDetent('peek');
    }
  }, [isMobile]);

  const handleClearTileFilter = useCallback(() => {
    setSelectedTileFilter(null);
    setSelectedPlace(null);
    setSelectedAirport(null);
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
    setSelectedAirport(null);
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
      setSelectedAirport(null);
      setSelectedTileFilter(null);
      setSelectedPlace(null);
      setShowAlternatesDrawer(false);
      setErrorMessage(null);
      if (nextMode === 'simulator') {
        const sc = nextScenario ?? scenarioId;
        setScenarioId(sc);
        setSimState(createSimulatorState(sc));
        setSimPlaying(true);
        setCarrierFilter(selectAllCarriersFilter());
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
    setSelectedAirport(null);
    setSelectedTileFilter(null);
    setSelectedPlace(null);
    setShowAlternatesDrawer(false);
    setWorldResetNonce((n) => n + 1);
  }, []);

  // Carrier chip toggling
  const handleToggleCarrier = useCallback((icao: string) => {
    setCarrierFilter((prev) => toggleCarrierFilter(prev, icao));
  }, []);

  const handleSelectAllCarriers = useCallback(() => {
    setCarrierFilter(selectAllCarriersFilter());
  }, []);

  const handleSelectOnlyCarrier = useCallback((icao: string) => {
    setCarrierFilter(selectOnlyCarrierFilter(icao));
  }, []);

  // Structured voice & command bar execution
  const handleSubmitCommand = useCallback(
    async (rawText: string) =>
      runDispatchCommand(rawText, {
        activeFlights,
        opsMode,
        selectedFlightId,
        flashCommandFeedback,
        setErrorMessage,
        onSelectFlight: handleSelectFlight,
        onSelectPlace: handleSelectPlace,
        onResetWorld: handleResetWorld,
        onOpsModeChange: handleOpsModeChange,
        onSelectAllCarriers: handleSelectAllCarriers,
        onSelectOnlyCarrier: handleSelectOnlyCarrier,
        setAlertsOnly,
        setRailOpen,
        setShowRadar,
        setShowSigmets,
        setShowAirports,
        setShowGrid,
        applyReroute: (id) => setSimState((prev) => applySuggestedReroute(prev, id)),
        setShowAlternatesDrawer,
      }),
    [
      activeFlights,
      flashCommandFeedback,
      handleOpsModeChange,
      handleResetWorld,
      handleSelectAllCarriers,
      handleSelectFlight,
      handleSelectOnlyCarrier,
      handleSelectPlace,
      opsMode,
      selectedFlightId,
      setSimState,
    ],
  );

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
  const mobileBottomInsetPx = isMobileLandscape
    ? mobileSheetDetent === 'peek'
      ? 60
      : mobileSheetDetent === 'half'
        ? Math.min(Math.round(viewportH * 0.56), 240)
        : Math.max(200, viewportH - 64)
    : mobileSheetDetent === 'peek'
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
      className={`app-shell ${railOpen ? 'rail-open' : 'rail-closed'} ${opsMode === 'simulator' ? 'mode-sim' : 'mode-live'} ${isMobile ? `is-mobile ${isMobileLandscape ? 'is-mobile-landscape ' : ''}sheet-${mobileSheetDetent}` : ''}`}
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
        flightSelectionStyle={flightSelectionStyle}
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
        onGridZoomChange={setGridZoom}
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
            onSelectAllCarriers={handleSelectAllCarriers}
            onToggleAlertsOnly={() => setAlertsOnly((a) => !a)}
            onClearTileFilter={handleClearTileFilter}
            onSelectFlight={(f) => handleSelectFlight(f, false)}
            onSwitchToSimulator={() => handleOpsModeChange('simulator', 'convective-storm')}
          />

          <MapControls
            gridZoom={gridZoom}
            showGrid={showGrid}
            onToggleGrid={() => setShowGrid((prev) => !prev)}
            showTileLabels={showTileLabels}
            onToggleTileLabels={() => setShowTileLabels((prev) => !prev)}
            showTileCard={showTileCard}
            onToggleTileCard={() => setShowTileCard((prev) => !prev)}
            showAltitudeLegend={showAltitudeLegend}
            onToggleAltitudeLegend={() => setShowAltitudeLegend((prev) => !prev)}
            showSigmets={showSigmets}
            onToggleSigmets={() => setShowSigmets((prev) => !prev)}
            showRadar={showRadar}
            onToggleRadar={() => setShowRadar((prev) => !prev)}
            showAirports={showAirports}
            onToggleAirports={() => setShowAirports((prev) => !prev)}
            flightSelectionStyle={flightSelectionStyle}
            onFlightSelectionStyleChange={setFlightSelectionStyle}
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
              onSuggestReroute={rerouteFlight}
              onDivertToAlternate={divertFlight}
            />
          ) : resolvedSelectedAirport ? (
            <AirportCard
              airport={resolvedSelectedAirport}
              onClose={handleCloseAirport}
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

          {showAltitudeLegend && (
            <AltitudeLegend
              showMetar={showAirports}
              onClose={() => setShowAltitudeLegend(false)}
            />
          )}

          {hoverInfo && (
            <div
              className={`cursor-readout${showAltitudeLegend ? (showAirports ? ' above-legend-tall' : ' above-legend') : ''}`}
              aria-hidden="true"
            >
              <span>
                <strong>
                  {getAirspaceName(hoverInfo.tile).displayName}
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
          {showAltitudeLegend && mobileSheetDetent === 'peek' && (
            <AltitudeLegend
              compact
              raised={false}
              showMetar={showAirports}
              onClose={() => setShowAltitudeLegend(false)}
            />
          )}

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
            isLandscape={isMobileLandscape}
            onDetentChange={setMobileSheetDetent}
            onViewChange={setMobileSheetView}
            opsMode={opsMode}
            flightsCount={visibleFlights.length}
            alertCount={alertCount}
            criticalCount={criticalCount}
            selectedTileFilter={selectedTileFilter}
            selectedFlight={selectedFlight}
            selectedAirport={resolvedSelectedAirport}
            onClearTileFilter={handleClearTileFilter}
            onCloseFlight={handleCloseFlight}
            onCloseAirport={handleCloseAirport}
            gridZoom={gridZoom}
            showGrid={showGrid}
            onToggleGrid={() => setShowGrid((prev) => !prev)}
            showTileLabels={showTileLabels}
            onToggleTileLabels={() => setShowTileLabels((prev) => !prev)}
            showTileCard={showTileCard}
            onToggleTileCard={() => setShowTileCard((prev) => !prev)}
            showAltitudeLegend={showAltitudeLegend}
            onToggleAltitudeLegend={() => setShowAltitudeLegend((prev) => !prev)}
            showSigmets={showSigmets}
            onToggleSigmets={() => setShowSigmets((prev) => !prev)}
            showRadar={showRadar}
            onToggleRadar={() => setShowRadar((prev) => !prev)}
            showAirports={showAirports}
            onToggleAirports={() => setShowAirports((prev) => !prev)}
            flightSelectionStyle={flightSelectionStyle}
            onFlightSelectionStyleChange={setFlightSelectionStyle}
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
                onSelectAllCarriers={handleSelectAllCarriers}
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
                  onSuggestReroute={rerouteFlight}
                  onDivertToAlternate={divertFlight}
                />
              ) : null
            }
            airportContent={
              resolvedSelectedAirport ? (
                <AirportCard
                  embedded
                  airport={resolvedSelectedAirport}
                  onClose={handleCloseAirport}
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
