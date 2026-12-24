import { useCallback, useEffect, useRef, useState } from 'react';
import {
  MapCanvas,
  type AnimationPhase,
  type BasemapTheme,
  type HoverInfo,
  type ProjectionMode,
  type SelectionTarget,
} from './components/MapCanvas';
import { MapControls } from './components/MapControls';
import { SearchBar } from './components/SearchBar';
import { TileInspector } from './components/TileInspector';
import {
  fetchTilesets,
  reverseGeocodePoint,
  type GeocodeResult,
  type TilesetSummary,
} from './lib/api';
import { latLonToTile, type TileCoord } from './lib/mercator';

export function App() {
  const [tilesets, setTilesets] = useState<TilesetSummary[]>([]);
  const [tilesDir, setTilesDir] = useState('./tiles');
  const [activeTilesetId, setActiveTilesetId] = useState('world-z6');
  const [theme, setTheme] = useState<BasemapTheme>('light');
  const [projectionMode, setProjectionMode] = useState<ProjectionMode>('globe');

  const [gridZoom, setGridZoom] = useState<number>(4);
  const [showGrid, setShowGrid] = useState<boolean>(true);
  const [showTileLabels, setShowTileLabels] = useState<boolean>(true);

  const [selection, setSelection] = useState<SelectionTarget | null>(null);
  const [selectedPlace, setSelectedPlace] = useState<GeocodeResult | null>(null);
  const [isReverseGeocoding, setIsReverseGeocoding] = useState(false);

  const [hoverInfo, setHoverInfo] = useState<HoverInfo | null>(null);
  const [phase, setPhase] = useState<AnimationPhase>('idle');
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const [worldResetNonce, setWorldResetNonce] = useState(0);
  const [fitTileNonce, setFitTileNonce] = useState(0);

  const nextSelectionIdRef = useRef(1);
  const reverseAbortRef = useRef<AbortController | null>(null);

  // Load available local Protomaps archives from embedded service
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
      .catch((err) => {
        console.warn('Could not load local Protomaps tilesets:', err);
      });
    return () => {
      mounted = false;
    };
  }, [activeTilesetId]);

  // Trigger three-stage 3D Globe Rotate -> Blue Highlight -> Smooth 2D Map Zoom choreography
  const handleSelectPlace = useCallback(
    (place: GeocodeResult) => {
      reverseAbortRef.current?.abort();
      setIsReverseGeocoding(false);
      setErrorMessage(null);
      setSelectedPlace(place);

      const tile = latLonToTile(place.lat, place.lon, gridZoom);
      setSelection({
        id: nextSelectionIdRef.current++,
        lat: place.lat,
        lon: place.lon,
        label: place.name,
        tile,
        animateFromWorld: true,
      });
    },
    [gridZoom],
  );

  // Click any tile on the globe or map to highlight in blue and reverse-geocode it
  const handleMapClick = useCallback(
    async (lat: number, lon: number, tile: TileCoord) => {
      reverseAbortRef.current?.abort();
      const controller = new AbortController();
      reverseAbortRef.current = controller;

      setErrorMessage(null);
      setIsReverseGeocoding(true);
      setSelectedPlace(null);

      setSelection({
        id: nextSelectionIdRef.current++,
        lat,
        lon,
        label: `Tile ${tile.z}/${tile.x}/${tile.y}`,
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
    [],
  );

  // When Grid Zoom changes, keep any selected location synced to its new Z/X/Y tile
  const handleGridZoomChange = useCallback((nextZ: number) => {
    setGridZoom(nextZ);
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
    if (!selection) return;
    setSelection({
      ...selection,
      id: nextSelectionIdRef.current++,
      label: selectedPlace?.name || selection.label,
      animateFromWorld: true,
    });
  }, [selection, selectedPlace]);

  const handlePhaseChange = useCallback(
    (nextPhase: AnimationPhase, detail?: string) => {
      setPhase(nextPhase);
      setStatusMessage(detail ?? null);
    },
    [],
  );

  return (
    <main className="app-shell" data-theme={theme === 'dark' ? 'dark' : 'light'}>
      <h1 className="sr-only">
        Mercator Tile Explorer — 3D Globe &amp; 2D MapLibre GL with Local Protomaps Basemap
      </h1>

      <MapCanvas
        tilesetId={activeTilesetId}
        theme={theme}
        gridZoom={gridZoom}
        showGrid={showGrid}
        showTileLabels={showTileLabels}
        selection={selection}
        markerLabel={selectedPlace?.name}
        worldResetNonce={worldResetNonce}
        fitTileNonce={fitTileNonce}
        onMapClick={handleMapClick}
        onHoverChange={setHoverInfo}
        onPhaseChange={handlePhaseChange}
        onProjectionChange={setProjectionMode}
      />

      <SearchBar
        gridZoom={gridZoom}
        activeTilesetId={activeTilesetId}
        projectionMode={projectionMode}
        phase={phase}
        statusMessage={statusMessage}
        errorMessage={errorMessage}
        onSelectPlace={handleSelectPlace}
        onSearchError={setErrorMessage}
      />

      <MapControls
        gridZoom={gridZoom}
        onGridZoomChange={handleGridZoomChange}
        showGrid={showGrid}
        onToggleGrid={() => setShowGrid((prev) => !prev)}
        showTileLabels={showTileLabels}
        onToggleTileLabels={() => setShowTileLabels((prev) => !prev)}
        theme={theme}
        onThemeChange={setTheme}
        tilesets={tilesets}
        activeTilesetId={activeTilesetId}
        tilesDir={tilesDir}
        onTilesetChange={setActiveTilesetId}
        projectionMode={projectionMode}
        onResetWorld={() => setWorldResetNonce((n) => n + 1)}
      />

      <TileInspector
        tile={selection?.tile ?? null}
        place={selectedPlace}
        isReverseGeocoding={isReverseGeocoding}
        onReplayAnimation={handleReplayAnimation}
        onFitTile={() => setFitTileNonce((n) => n + 1)}
        onResetWorld={() => setWorldResetNonce((n) => n + 1)}
      />

      {hoverInfo && (
        <div className="cursor-readout" aria-hidden="true">
          <span>
            Tile{' '}
            <strong>
              {hoverInfo.tile.z}/{hoverInfo.tile.x}/{hoverInfo.tile.y}
            </strong>
          </span>
          <span>
            {hoverInfo.lat.toFixed(2)}°, {hoverInfo.lon.toFixed(2)}°
          </span>
        </div>
      )}
    </main>
  );
}

export default App;
